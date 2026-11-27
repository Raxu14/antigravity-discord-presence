'use strict';
// Shared paths, config and strings. No dependencies.
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';
const REPO = 'https://github.com/Raxu14/antigravity-discord-presence';

const DATA_DIR = process.env.AGDP_DATA_DIR || (IS_WIN
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Antigravity Discord Presence')
  : process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'antigravity-discord-presence')
    : path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'antigravity-discord-presence'));

const GEMINI_DIR = process.env.AGDP_GEMINI_DIR || path.join(os.homedir(), '.gemini', 'antigravity');

const P = {
  data: DATA_DIR,
  config: path.join(DATA_DIR, 'config.json'),
  log: path.join(DATA_DIR, 'presence.log'),
  status: path.join(DATA_DIR, 'status.json'),
};

let user = 'user';
try { user = os.userInfo().username.replace(/[^\w.-]/g, '') || 'user'; } catch {}
const PIPE = process.env.AGDP_PIPE || (IS_WIN
  ? `\\\\.\\pipe\\antigravity-discord-presence-${user}`
  : path.join(os.tmpdir(), `agdp-${process.getuid ? process.getuid() : user}.sock`));

const DEFAULT_CONFIG = {
  enabled: true,
  applicationId: '',      // your Discord Application ID (Developer Portal)
  language: 'en',         // en | pl
  activityType: 'watching', // playing | listening | watching | competing
  showProject: true,      // project name from Antigravity
  aliases: {},            // { "real name": "shown name" }
  showTitle: false,       // conversation title (off by default: titles can be private)
  showStatus: true,       // Working / Waiting and the current kind of work
  showTokens: true,       // tokens used in the current conversation
  showModel: true,        // model and plan in the image tooltip
  showUsage: true,        // weekly / 5-hour limit usage, shown in turn with the status line
  largeImageKey: '',      // Art Asset key; empty = the application's own icon
  largeImageText: 'Antigravity',
  promoButton: true,      // "Get this plugin" button
  pausedUntil: 0,
};

function ensureDir() { fs.mkdirSync(P.data, { recursive: true }); }

function readConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(P.config, 'utf8')); } catch {}
  return { ...DEFAULT_CONFIG, ...c, aliases: { ...(c.aliases || {}) } };
}

function writeConfig(patch) {
  ensureDir();
  const c = { ...readConfig(), ...patch };
  fs.writeFileSync(P.config, JSON.stringify(c, null, 2) + '\n');
  return c;
}

function log(...a) {
  try {
    ensureDir();
    try { if (fs.statSync(P.log).size > 256 * 1024) fs.renameSync(P.log, P.log + '.1'); } catch {}
    fs.appendFileSync(P.log, `[${new Date().toISOString()}] ${a.join(' ')}\n`);
  } catch {}
}

const STRINGS = {
  en: {
    project: 'Project', inAntigravity: 'Working in Antigravity', tokens: 'tokens', noTokens: 'Tokens: no data',
    working: 'Working', thinking: 'Thinking', waiting: 'Waiting for you', approval: 'Waiting for approval',
    edit: 'Editing files', read: 'Reading code', run: 'Running commands', web: 'Browsing the web',
    agent: 'Running agents', tool: 'Using tools', plan: 'Planning', getPlugin: 'Get this plugin', planSuffix: 'plan',
    done: 'Task done', stopped: 'Stopped', error: 'Hit an error', limit: 'Hit a step limit', canceling: 'Stopping',
    weekly: 'Weekly limit', fiveHour: '5h limit', used: 'used', resets: 'resets',
  },
  pl: {
    project: 'Projekt', inAntigravity: 'Pracuje w Antigravity', tokens: 'tokenów', noTokens: 'Tokeny: brak danych',
    working: 'Pracuje', thinking: 'Myśli', waiting: 'Czeka na Ciebie', approval: 'Czeka na zgodę',
    edit: 'Edytuje pliki', read: 'Czyta kod', run: 'Uruchamia komendy', web: 'Przegląda internet',
    agent: 'Uruchamia agentów', tool: 'Używa narzędzi', plan: 'Planuje', getPlugin: 'Pobierz wtyczkę', planSuffix: 'plan',
    done: 'Zadanie skończone', stopped: 'Zatrzymane', error: 'Wystąpił błąd', limit: 'Limit kroków', canceling: 'Zatrzymuje',
    weekly: 'Limit tygodniowy', fiveHour: 'Limit 5h', used: 'zużyte', resets: 'reset',
  },
};
const strings = (lang) => STRINGS[lang] || STRINGS.en;

module.exports = { IS_WIN, REPO, P, PIPE, GEMINI_DIR, DEFAULT_CONFIG, readConfig, writeConfig, ensureDir, log, strings };
