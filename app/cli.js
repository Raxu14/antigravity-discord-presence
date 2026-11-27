#!/usr/bin/env node
'use strict';
// Command line: node app/cli.js <command>
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { P, PIPE, IS_WIN, GEMINI_DIR, readConfig, writeConfig, ensureDir } = require('./common');
const { findHub } = require('./antigravity');
const { ipcPaths } = require('./discord');

const DAEMON = path.join(__dirname, 'daemon.js');
const say = (...a) => console.log(...a);

function send(cmd) {
  return new Promise((resolve) => {
    const s = net.createConnection(PIPE);
    let out = '';
    s.on('connect', () => s.write(cmd));
    s.on('data', (d) => (out += d));
    s.on('end', () => resolve(out.trim()));
    s.on('error', () => resolve(null));
    setTimeout(() => { s.destroy(); resolve(out.trim() || null); }, 2000);
  });
}

async function start() {
  if ((await send('ping')) === 'pong') return say('Already running.');
  ensureDir();
  const child = spawn(process.execPath, [DAEMON], { detached: true, stdio: 'ignore', windowsHide: true, cwd: P.data });
  child.unref();
  for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 150)); if ((await send('ping')) === 'pong') return say('Started.'); }
  say('Could not confirm the start. Check the log: node app/cli.js logs');
}

// Start at login, without a console window.
function autostartFile() {
  if (IS_WIN) return path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'antigravity-discord-presence.vbs');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'LaunchAgents', 'io.github.raxu14.antigravity-discord-presence.plist');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'antigravity-discord-presence.desktop');
}
function autostart(on) {
  const f = autostartFile();
  if (!on) { try { fs.unlinkSync(f); } catch {} return say('Autostart off.'); }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const node = process.execPath;
  if (IS_WIN) fs.writeFileSync(f, `CreateObject("WScript.Shell").Run """${node}"" ""${DAEMON}""", 0, False\r\n`);
  else if (process.platform === 'darwin') fs.writeFileSync(f, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>io.github.raxu14.antigravity-discord-presence</string>
  <key>ProgramArguments</key><array><string>${node}</string><string>${DAEMON}</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
`);
  else fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=Antigravity Discord Presence\nExec="${node}" "${DAEMON}"\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n`);
  say('Autostart on:', f);
}

async function doctor() {
  const cfg = readConfig();
  const ok = (b, m, fix) => say(`${b ? '[ok]  ' : '[!!]  '}${m}${!b && fix ? `\n      ${fix}` : ''}`);
  const [maj] = process.versions.node.split('.').map(Number);
  ok(maj >= 18, `Node.js ${process.versions.node}`, 'Install Node.js 18 or newer from nodejs.org');
  ok(fs.existsSync(GEMINI_DIR), `Antigravity data folder: ${GEMINI_DIR}`, 'Open Antigravity at least once on this computer');
  const hub = findHub();
  ok(!!hub, hub ? `Antigravity is running (language server ${hub.lsVersion || '?'})` : 'Antigravity is running', 'Start Antigravity');
  const pipes = ipcPaths().filter((p) => IS_WIN || fs.existsSync(p));
  ok(IS_WIN || pipes.length > 0, 'Discord desktop app socket', 'Start the Discord desktop app (the browser version does not work)');
  ok(!!cfg.applicationId, cfg.applicationId ? `Discord Application ID: ${cfg.applicationId}` : 'Discord Application ID', 'Run: node app/cli.js set-app-id <ID>  (see README, step 2)');
  ok((await send('ping')) === 'pong', 'Background process is running', 'Run: node app/cli.js start');
  try { const s = JSON.parse(fs.readFileSync(P.status, 'utf8')); ok(s.discord, 'Connected to Discord', s.error || 'Is Discord open?'); } catch {}
  ok(fs.existsSync(autostartFile()), 'Starts at login', 'Optional: node app/cli.js autostart on');
}

const HELP = `Antigravity Discord Presence

  node app/cli.js install            start now and at every login
  node app/cli.js uninstall          stop and remove autostart
  node app/cli.js start | stop       start or stop the background process
  node app/cli.js status             what is shown on Discord right now
  node app/cli.js usage on|off       weekly / 5h limit usage on Discord
  node app/cli.js doctor             check that everything is set up
  node app/cli.js set-app-id <ID>    your Discord Application ID
  node app/cli.js language en|pl
  node app/cli.js project on|off     show or hide the project name
  node app/cli.js title on|off       show or hide the conversation title (off by default)
  node app/cli.js tokens on|off
  node app/cli.js alias "<project>" "<shown name>"
  node app/cli.js pause [minutes]    hide the activity (no number = until resume)
  node app/cli.js resume
  node app/cli.js autostart on|off
  node app/cli.js logs`;

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  const onoff = (v) => v === 'on' || v === 'true';
  switch (cmd) {
    case 'start': return start();
    case 'stop': return say((await send('stop')) ? 'Stopped.' : 'Not running.');
    case 'install': autostart(true); return start();
    case 'uninstall': autostart(false); await send('stop'); return say(`Removed autostart. Settings are kept in ${P.data} (delete that folder to remove them).`);
    case 'autostart': return autostart(onoff(a));
    case 'doctor': return doctor();
    case 'status': {
      let s = null;
      try { s = JSON.parse(fs.readFileSync(P.status, 'utf8')); } catch {}
      if (!s || (await send('ping')) !== 'pong') return say('Not running. Start it with: node app/cli.js start');
      say(`Discord: ${s.discord ? 'connected' : 'not connected'}${s.error ? ` (${s.error})` : ''}`);
      say(`Antigravity: ${s.antigravity && s.antigravity.running ? `running, ${s.antigravity.status}` : 'not running'}`);
      const q = s.antigravity && s.antigravity.quota;
      if (q) say(`Usage: ${[q.weekly && `weekly ${Math.round(q.weekly.used * 100)}% used`, q.fiveHour && `5h ${Math.round(q.fiveHour.used * 100)}% used`].filter(Boolean).join(', ')}`);
      if (s.activity) say(`Shown: ${s.activity.details}${s.activity.state ? `\n       ${s.activity.state}` : ''}`);
      else say('Shown: nothing');
      return;
    }
    case 'set-app-id':
      if (!/^\d{15,22}$/.test(a || '')) return say('Usage: set-app-id <ID>  (the Application ID is a long number from discord.com/developers/applications)');
      writeConfig({ applicationId: a }); return say('Saved. It is used within a few seconds.');
    case 'language': if (!['en', 'pl'].includes(a)) return say('Usage: language en|pl'); writeConfig({ language: a }); return say('Saved.');
    case 'project': writeConfig({ showProject: onoff(a) }); return say('Saved.');
    case 'title': writeConfig({ showTitle: onoff(a) }); return say('Saved.');
    case 'usage': writeConfig({ showUsage: onoff(a) }); return say('Saved.');
    case 'tokens': writeConfig({ showTokens: onoff(a) }); return say('Saved.');
    case 'alias': {
      if (!a) return say('Usage: alias "<project>" "<shown name>"  (no shown name = remove)');
      const al = readConfig().aliases; if (b) al[a] = b; else delete al[a];
      writeConfig({ aliases: al }); return say('Saved.');
    }
    case 'pause': writeConfig({ pausedUntil: a ? Date.now() + Number(a) * 60000 : -1 }); return say(a ? `Paused for ${a} min.` : 'Paused until resume.');
    case 'resume': writeConfig({ pausedUntil: 0 }); return say('Resumed.');
    case 'logs': try { return say(fs.readFileSync(P.log, 'utf8').split('\n').slice(-40).join('\n')); } catch { return say('No log yet.'); }
    default: return say(HELP);
  }
})();
