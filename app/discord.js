'use strict';
// Minimal Discord desktop RPC client over the local IPC socket / named pipe.
const net = require('net');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };

function ipcPaths() {
  if (process.env.AGDP_DISCORD_IPC) return [process.env.AGDP_DISCORD_IPC];
  const out = [];
  if (process.platform === 'win32') {
    for (let i = 0; i < 10; i++) out.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    return out;
  }
  const e = process.env;
  const dirs = [e.XDG_RUNTIME_DIR, e.TMPDIR, e.TMP, e.TEMP, '/tmp'].filter(Boolean);
  for (const d of dirs) for (const sub of ['', 'app/com.discordapp.Discord', 'snap.discord', 'app/dev.vencord.Vesktop'])
    for (let i = 0; i < 10; i++) out.push(path.join(d, sub, `discord-ipc-${i}`));
  return [...new Set(out)];
}

function encode(op, data) {
  const json = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

class DiscordRPC extends EventEmitter {
  constructor(clientId) {
    super();
    this.clientId = clientId;
    this.sock = null;
    this.ready = false;
    this.buf = Buffer.alloc(0);
    this.nonce = 0;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const paths = ipcPaths();
      let i = 0;
      const tryNext = () => {
        if (i >= paths.length) return reject(new Error('Discord is not running (no IPC socket found)'));
        const s = net.createConnection(paths[i++]);
        const fail = () => { s.removeAllListeners(); s.destroy(); tryNext(); };
        s.once('error', fail);
        s.once('connect', () => {
          s.removeListener('error', fail);
          this.sock = s;
          const timer = setTimeout(() => { reject(new Error('Discord handshake timed out')); this.close(); }, 8000);
          this.once('ready', () => { clearTimeout(timer); resolve(); });
          this.once('handshake-error', (m) => { clearTimeout(timer); reject(new Error(m)); this.close(); });
          s.on('data', (d) => this.onData(d));
          s.on('error', () => {});
          s.on('close', () => { const was = this.sock; this.sock = null; this.ready = false; if (was) this.emit('close'); });
          s.write(encode(OP.HANDSHAKE, { v: 1, client_id: this.clientId }));
        });
      };
      tryNext();
    });
  }

  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0), len = this.buf.readInt32LE(4);
      if (this.buf.length < 8 + len) return;
      let msg = null;
      try { msg = JSON.parse(this.buf.subarray(8, 8 + len).toString('utf8')); } catch {}
      this.buf = this.buf.subarray(8 + len);
      if (op === OP.PING) { this.write(OP.PONG, msg); continue; }
      if (op === OP.CLOSE) { this.emit('handshake-error', (msg && msg.message) || 'Discord closed the connection'); continue; }
      if (!msg) continue;
      if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') { this.ready = true; this.user = msg.data && msg.data.user; this.emit('ready'); }
      else if (msg.evt === 'ERROR') this.emit('rpc-error', (msg.data && msg.data.message) || 'RPC error');
    }
  }

  write(op, data) { if (this.sock) this.sock.write(encode(op, data)); }

  setActivity(activity) {
    if (!this.ready) return false;
    this.write(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: activity || undefined }, nonce: String(++this.nonce) });
    return true;
  }

  close() {
    const s = this.sock;
    this.sock = null; this.ready = false;
    if (s) { try { s.end(); s.destroy(); } catch {} }
  }
}

// The application's own icon from the Developer Portal, so no image hosting is needed.
const iconCache = new Map();
function appIconUrl(clientId) {
  if (iconCache.has(clientId)) return Promise.resolve(iconCache.get(clientId));
  return new Promise((resolve) => {
    const req = https.get(`https://discord.com/api/v10/applications/${clientId}/rpc`, { timeout: 5000 }, (res) => {
      let s = '';
      res.on('data', (c) => (s += c));
      res.on('end', () => {
        let url = null;
        try { const j = JSON.parse(s); if (j.icon) url = `https://cdn.discordapp.com/app-icons/${clientId}/${j.icon}.png?size=512`; } catch {}
        if (res.statusCode === 200) iconCache.set(clientId, url);
        resolve(url);
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

module.exports = { DiscordRPC, appIconUrl, ipcPaths };
