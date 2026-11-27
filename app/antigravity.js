'use strict';
// Reads what Antigravity is doing from its own local files and its local language server.
// Read-only: nothing is changed in Antigravity and nothing is sent anywhere.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { GEMINI_DIR } = require('./common');

const SVC = 'exa.language_server_pb.LanguageServerService';
const BUSY = new Set(['CORTEX_STEP_STATUS_RUNNING', 'CORTEX_STEP_STATUS_GENERATING', 'CORTEX_STEP_STATUS_PENDING', 'CORTEX_STEP_STATUS_QUEUED']);
const RECENT_WRITE_MS = 8000;      // conversation file written this recently = agent is active
const STALE_MS = 15 * 60 * 1000;   // "busy" with no file writes for this long = treat as idle

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };

// The running language server writes daemon/hub_<port>.json with its port and a local CSRF token.
function findHub() {
  const dir = path.join(GEMINI_DIR, 'daemon');
  let files = [];
  try { files = fs.readdirSync(dir).filter((n) => /^hub_\d+\.json$/.test(n)).map((n) => path.join(dir, n)); } catch { return null; }
  files.sort((a, b) => mtime(b) - mtime(a));
  for (const f of files) {
    try {
      const h = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (h.pid && h.httpPort && alive(h.pid)) return { ...h, startedAt: mtime(f) };
    } catch {}
  }
  return null;
}

function api(hub, method, body = {}, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: hub.httpPort, path: `/${SVC}/${method}`, method: 'POST', timeout,
      headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': hub.csrfToken || '', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const s = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) return reject(new Error(`${method}: HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(s || '{}')); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`${method}: timeout`)));
    req.on('error', reject);
    req.end(data);
  });
}

// Protobuf text format escapes non-ASCII as octal bytes (\303\263); turn them back into UTF-8.
function unescapePb(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') { bytes.push(...Buffer.from(c, 'utf8')); continue; }
    const n = s[++i];
    if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i]; bytes.push(parseInt(o, 8)); }
    else bytes.push(({ n: 10, t: 9, r: 13 })[n] || n.charCodeAt(0));
  }
  return Buffer.from(bytes).toString('utf8');
}

function readAnnotation(id) {
  try {
    const t = fs.readFileSync(path.join(GEMINI_DIR, 'annotations', `${id}.pbtxt`), 'utf8');
    const title = t.match(/title:"((?:[^"\\]|\\.)*)"/);
    const seen = t.match(/last_user_view_time:\{seconds:(\d+)/);
    return { title: title ? unescapePb(title[1]) : null, viewedAt: seen ? +seen[1] * 1000 : 0 };
  } catch { return { title: null, viewedAt: 0 }; }
}

// The conversation the user is on: the one written to or opened most recently.
function activeConversation() {
  const dir = path.join(GEMINI_DIR, 'conversations');
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.db')); } catch { return null; }
  let best = null;
  for (const n of names) {
    const id = n.slice(0, -3);
    const f = path.join(dir, n);
    const writtenAt = Math.max(mtime(f), mtime(f + '-wal'), mtime(f + '-journal'));
    const a = readAnnotation(id);
    const score = Math.max(writtenAt, a.viewedAt);
    if (!best || score > best.score) best = { id, writtenAt, viewedAt: a.viewedAt, title: a.title, score };
  }
  return best;
}

function category(type) {
  const t = String(type || '').replace('CORTEX_STEP_TYPE_', '');
  if (/^(CODE_ACTION|FILE_CHANGE|PROPOSE_CODE|WRITE|EDIT|MOVE|DELETE)/.test(t)) return 'edit';
  if (/^(VIEW_|GREP|FIND|LIST_DIRECTORY|CODE_SEARCH|INTERNAL_SEARCH|READ_)/.test(t) && !/BROWSER/.test(t)) return 'read';
  if (/^(RUN_COMMAND|COMMAND_STATUS|SEND_COMMAND|COMPILE|GIT_)/.test(t)) return 'run';
  if (/BROWSER|URL|WEB|SEARCH_WEB/.test(t)) return 'web';
  if (/SUBAGENT/.test(t)) return 'agent';
  if (/^(MCP_TOOL|AGENCY_TOOL_CALL|GENERIC)/.test(t)) return 'tool';
  if (/^(PLAN|TASK|BRAIN_UPDATE)/.test(t)) return 'plan';
  return null;
}

class Antigravity {
  constructor() { this.tokens = new Map(); this.projects = new Map(); this.plan = { at: 0, name: null }; }

  async tokensFor(hub, id) {
    let t = this.tokens.get(id) || { offset: 0, input: 0, output: 0, model: null };
    const r = await api(hub, 'GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: t.offset }, 8000);
    const list = r.generatorMetadata || [];
    t = { ...t };
    for (const g of list) {
      const m = g.chatModel || {};
      const u = m.usage || {};
      t.input += Number(u.inputTokens) || 0;
      t.output += Number(u.outputTokens) || 0;
      if (m.modelDisplayName) t.model = m.modelDisplayName;
    }
    t.offset += list.length;
    this.tokens.set(id, t);
    return t;
  }

  async projectName(hub, projectId) {
    if (!projectId || projectId === 'outside-of-project') return null;
    if (this.projects.has(projectId)) return this.projects.get(projectId);
    const r = await api(hub, 'ReadProject', { id: projectId });
    const name = (r.project && r.project.name) || null;
    this.projects.set(projectId, name);
    return name;
  }

  async planName(hub) {
    if (Date.now() - this.plan.at < 10 * 60 * 1000) return this.plan.name;
    let name = null;
    try {
      const r = await api(hub, 'GetUserStatus');
      const s = r.userStatus || {};
      name = (s.planStatus && s.planStatus.planInfo && s.planStatus.planInfo.planName) || null; // name and email are never read
    } catch {}
    this.plan = { at: Date.now(), name };
    return name;
  }

  // One snapshot of the current state. Falls back to file timestamps when the local API is unavailable.
  async snapshot() {
    const hub = findHub();
    if (!hub) return { running: false };
    const now = Date.now();
    const conv = activeConversation();
    const s = { running: true, startedAt: hub.startedAt, status: 'waiting', category: null, project: null, title: null, tokens: null, model: null, plan: null, api: true };
    if (!conv) return s;
    s.title = conv.title;
    const recentlyWritten = now - conv.writtenAt < RECENT_WRITE_MS;
    try {
      const meta = await api(hub, 'GetConversationMetadata', { conversationId: conv.id });
      const n = Number(meta.numSteps) || 0;
      s.project = await this.projectName(hub, meta.metadata && meta.metadata.projectId).catch(() => null);
      if (n) {
        const r = await api(hub, 'GetCascadeTrajectorySteps', { cascadeId: conv.id, stepOffset: Math.max(0, n - 3) });
        const steps = r.steps || [];
        const last = steps[steps.length - 1] || {};
        const busy = steps.some((x) => BUSY.has(x.status));
        if (last.status === 'CORTEX_STEP_STATUS_WAITING') s.status = 'approval';
        else if ((busy || recentlyWritten) && now - conv.writtenAt < STALE_MS) {
          s.status = 'working';
          const lastTool = [...steps].reverse().map((x) => category(x.type)).find(Boolean);
          s.category = last.type === 'CORTEX_STEP_TYPE_USER_INPUT' ? 'thinking' : lastTool || null;
        }
      }
      const t = await this.tokensFor(hub, conv.id);
      s.tokens = t.input + t.output; // fresh input + output; cached context re-reads are not counted
      s.model = t.model;
      s.plan = await this.planName(hub);
    } catch {
      s.api = false;
      if (recentlyWritten) s.status = 'working';
    }
    return s;
  }
}

module.exports = { Antigravity, findHub, activeConversation, category, unescapePb };
