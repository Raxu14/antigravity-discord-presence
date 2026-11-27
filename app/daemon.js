'use strict';
// Background process: watches Antigravity and keeps the Discord activity up to date.
const fs = require('fs');
const net = require('net');
const { P, PIPE, IS_WIN, readConfig, ensureDir, log } = require('./common');
const { Antigravity } = require('./antigravity');
const { DiscordRPC, appIconUrl } = require('./discord');
const { buildActivity } = require('./presence');

const T = { tick: 3000, idleTick: 6000, minGap: 4000, window: 20000, maxPerWindow: 5 };

const ag = new Antigravity();
let rpc = null, rpcId = null, connecting = false, backoff = 2000, nextTry = 0;
let lastSent = null, sentAt = [], pending = undefined, lastSnap = null, lastError = null;

async function ensureDiscord(cfg) {
  if (!cfg.applicationId) { lastError = 'No Discord Application ID set (run: node app/cli.js set-app-id <ID>)'; return null; }
  if (rpc && rpc.ready && rpcId === cfg.applicationId) return rpc;
  if (rpc && rpcId !== cfg.applicationId) { rpc.close(); rpc = null; }
  if (connecting || Date.now() < nextTry) return null;
  connecting = true;
  const c = new DiscordRPC(cfg.applicationId);
  try {
    await c.connect();
    rpc = c; rpcId = cfg.applicationId; backoff = 2000; lastSent = null; lastError = null;
    log('connected to Discord as', (c.user && c.user.username) || 'user');
    c.on('close', () => { log('Discord connection closed'); if (rpc === c) rpc = null; });
    c.on('rpc-error', (m) => { lastError = m; log('Discord error:', m); });
  } catch (e) {
    lastError = e.message;
    nextTry = Date.now() + backoff; backoff = Math.min(backoff * 2, 60000);
  } finally { connecting = false; }
  return rpc;
}

function canSend() {
  const now = Date.now();
  sentAt = sentAt.filter((t) => now - t < T.window);
  return sentAt.length < T.maxPerWindow && (!sentAt.length || now - sentAt[sentAt.length - 1] >= T.minGap);
}

async function tick() {
  const cfg = readConfig();
  let activity = null;
  try {
    lastSnap = await ag.snapshot();
    const paused = cfg.pausedUntil && (cfg.pausedUntil === -1 || Date.now() < cfg.pausedUntil);
    if (cfg.enabled && !paused && lastSnap.running) {
      const icon = cfg.largeImageKey || !cfg.applicationId ? null : await appIconUrl(cfg.applicationId);
      activity = buildActivity(lastSnap, cfg, icon);
    }
  } catch (e) { log('snapshot failed:', e.message); }

  const c = await ensureDiscord(cfg);
  const key = JSON.stringify(activity);
  if (c && key !== lastSent) {
    if (canSend()) {
      c.setActivity(activity);
      lastSent = key; sentAt.push(Date.now()); pending = undefined;
    } else pending = activity;
  }
  writeStatus(cfg, activity);
  setTimeout(tick, lastSnap && lastSnap.running ? T.tick : T.idleTick);
}

function writeStatus(cfg, activity) {
  try {
    fs.writeFileSync(P.status, JSON.stringify({
      pid: process.pid, updatedAt: Date.now(), discord: !!(rpc && rpc.ready), error: lastError,
      antigravity: lastSnap ? { running: lastSnap.running, status: lastSnap.status, api: lastSnap.api, quota: lastSnap.quota || null } : null,
      activity,
    }, null, 2));
  } catch {}
}

function serveControl() {
  return new Promise((resolve) => {
    if (!IS_WIN) { try { fs.unlinkSync(PIPE); } catch {} }
    const srv = net.createServer((sock) => {
      sock.on('data', (d) => {
        const cmd = d.toString().trim();
        if (cmd === 'stop') { sock.end('ok\n'); shutdown(); }
        else if (cmd === 'ping') sock.end('pong\n');
        else sock.end('unknown\n');
      });
      sock.on('error', () => {});
    });
    srv.once('error', (e) => resolve(e.code === 'EADDRINUSE' ? null : srv));
    srv.listen(PIPE, () => resolve(srv));
  });
}

function shutdown() {
  log('stopping');
  try { if (rpc) { rpc.setActivity(null); setTimeout(() => process.exit(0), 300); return; } } catch {}
  process.exit(0);
}

(async () => {
  ensureDir();
  const srv = await serveControl();
  if (!srv) { process.exit(0); } // another instance is already running
  log('started, pid', process.pid);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('uncaughtException', (e) => log('error:', e.stack || e.message));
  tick();
  setInterval(() => { if (pending !== undefined && rpc && rpc.ready && canSend()) { rpc.setActivity(pending); lastSent = JSON.stringify(pending); sentAt.push(Date.now()); pending = undefined; } }, 1000);
})();
