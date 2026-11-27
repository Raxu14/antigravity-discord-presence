'use strict';
// End-to-end test with a fake Discord and a fake Antigravity. Run: npm test
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agdp-test-'));
const gem = path.join(tmp, 'gemini'), data = path.join(tmp, 'data');
const CONV = '11111111-2222-3333-4444-555555555555';
for (const d of ['daemon', 'conversations', 'annotations']) fs.mkdirSync(path.join(gem, d), { recursive: true });
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ applicationId: '123456789012345678', largeImageKey: 'logo' }));
fs.writeFileSync(path.join(gem, 'conversations', `${CONV}.db`), 'x');
fs.writeFileSync(path.join(gem, 'annotations', `${CONV}.pbtxt`), 'title:"Zaj\\304\\231cia" last_user_view_time:{seconds:1}');

const ipcPath = process.platform === 'win32' ? `\\\\?\\pipe\\agdp-test-discord-${process.pid}` : path.join(tmp, 'discord-ipc-0');
const ctlPath = process.platform === 'win32' ? `\\\\.\\pipe\\agdp-test-ctl-${process.pid}` : path.join(tmp, 'ctl.sock');

let stepStatus = 'CORTEX_STEP_STATUS_RUNNING';
let runStatus = 'CASCADE_RUN_STATUS_RUNNING', endReason = '';
const ls = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    assert.strictEqual(req.headers['x-codeium-csrf-token'], 'tok');
    const m = req.url.split('/').pop();
    const out = {
      GetConversationMetadata: { numSteps: 3, metadata: { projectId: 'p1' } },
      ReadProject: { project: { name: 'my-app' } },
      GetCascadeTrajectorySteps: { steps: [{ type: 'CORTEX_STEP_TYPE_USER_INPUT', status: 'CORTEX_STEP_STATUS_DONE' }, { type: 'CORTEX_STEP_TYPE_CODE_ACTION', status: stepStatus }] },
      GetCascadeTrajectoryGeneratorMetadata: JSON.parse(body).generatorMetadataOffset ? {} : { generatorMetadata: [{ chatModel: { modelDisplayName: 'Gemini Test', usage: { inputTokens: '1000', outputTokens: '234' } } }] },
      GetAllCascadeTrajectories: { trajectorySummaries: { [CONV]: {
        summary: 'x', stepCount: 3, status: runStatus, lastModifiedTime: new Date().toISOString(),
        latestExecutorTerminationReason: endReason, trajectoryMetadata: { projectId: 'p1' },
        annotations: { title: 'Zajęcia', lastUserViewTime: new Date(1000).toISOString() } } } },
      RetrieveUserQuotaSummary: { response: { groups: [
        { description: 'Models within this group: Other Model', buckets: [{ window: 'weekly', remainingFraction: 0.1 }] },
        { description: 'Models within this group: Gemini Test, Gemini Other', buckets: [
          { window: 'weekly', remainingFraction: 0.77, resetTime: '2026-12-03T10:00:00Z' }, { window: '5h', remainingFraction: 0.95 }] }] } },
      GetUserStatus: { userStatus: { email: 'secret@example.com', planStatus: { planInfo: { planName: 'Pro' } } } },
    }[m];
    res.writeHead(out ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out || {}));
  });
});

const activities = [];
const discord = net.createServer((s) => {
  let buf = Buffer.alloc(0);
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      const msg = JSON.parse(buf.subarray(8, 8 + len).toString());
      buf = buf.subarray(8 + len);
      const reply = (o) => { const j = Buffer.from(JSON.stringify(o)); const h = Buffer.alloc(8); h.writeInt32LE(1, 0); h.writeInt32LE(j.length, 4); s.write(Buffer.concat([h, j])); };
      if (op === 0) { assert.strictEqual(msg.client_id, '123456789012345678'); reply({ cmd: 'DISPATCH', evt: 'READY', data: { user: { username: 'tester' } } }); }
      else if (msg.cmd === 'SET_ACTIVITY') { activities.push(msg.args.activity || null); reply({ cmd: 'SET_ACTIVITY', nonce: msg.nonce, data: {} }); }
    }
  });
});

const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timed out'); };

(async () => {
  if (process.platform !== 'win32') try { fs.unlinkSync(ipcPath); } catch {}
  await new Promise((r) => discord.listen(ipcPath, r));
  await new Promise((r) => ls.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(gem, 'daemon', 'hub_1.json'), JSON.stringify({ pid: process.pid, httpPort: ls.address().port, csrfToken: 'tok', lsVersion: 'test' }));

  const env = { ...process.env, AGDP_GEMINI_DIR: gem, AGDP_DATA_DIR: data, AGDP_DISCORD_IPC: ipcPath, AGDP_PIPE: ctlPath };
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'app', 'daemon.js')], { env, stdio: 'inherit' });
  try {
    const a = await waitFor(() => activities.find((x) => x && /tokens/.test(x.state || '')));
    assert.strictEqual(a.details, 'Project: my-app');
    assert.strictEqual(a.state, 'Editing files · 1.2K tokens');
    assert.strictEqual(a.assets.large_image, 'logo');
    assert.strictEqual(a.assets.large_text, 'Gemini Test · Pro plan · Weekly limit resets Dec 3');
    assert.ok(!JSON.stringify(a).includes('secret@example.com'), 'email must never be sent');
    assert.ok(!JSON.stringify(a).includes('Zajęcia'), 'title is off by default');
    console.log('ok  working state:', a.details, '|', a.state);

    const u = await waitFor(() => activities.find((x) => x && /Weekly/.test(x.state || '')), 40000);
    assert.strictEqual(u.state, 'Weekly limit 23% used · 5h limit 5%');
    console.log('ok  usage line:', u.state);

    stepStatus = 'CORTEX_STEP_STATUS_WAITING';
    const b = await waitFor(() => activities.find((x) => x && /approval/.test(x.state || '')));
    console.log('ok  approval state:', b.state);

    stepStatus = 'CORTEX_STEP_STATUS_DONE'; runStatus = 'CASCADE_RUN_STATUS_IDLE'; endReason = 'EXECUTOR_TERMINATION_REASON_NO_TOOL_CALL';
    const d = await waitFor(() => activities.find((x) => x && /Task done/.test(x.state || '')), 40000);
    console.log('ok  done state:', d.state);

    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ applicationId: '123456789012345678', largeImageKey: 'logo', language: 'pl', showTitle: true }));
    const c = await waitFor(() => activities.find((x) => x && /Zajęcia/.test(x.details || '')));
    assert.strictEqual(c.details, 'my-app · Zajęcia');
    assert.match(c.state, /tokenów|Limit tygodniowy/);
    console.log('ok  polish + title:', c.details, '|', c.state);

    fs.writeFileSync(path.join(gem, 'daemon', 'hub_1.json'), JSON.stringify({ pid: 999999, httpPort: 1, csrfToken: 'x' }));
    await waitFor(() => activities.length && activities[activities.length - 1] === null);
    console.log('ok  cleared when Antigravity closes');
    console.log('\nall tests passed');
  } finally {
    child.kill(); discord.close(); ls.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
