'use strict';
// Turns an Antigravity snapshot into a Discord activity.
const { strings, REPO } = require('./common');

const TYPES = { playing: 0, listening: 2, watching: 3, competing: 5 };
const clip = (s, n = 128) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);
const compact = (n, lang = 'en') => new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: n >= 1e6 ? 1 : n >= 1e4 ? 0 : 1 }).format(n);

const ROTATE_MS = 15000; // status line and usage line take turns this often
const pct = (f) => `${Math.round(f * 100)}%`;

function usageLine(q, L) {
  if (!q) return null;
  const parts = [];
  if (q.weekly) parts.push(`${L.weekly} ${pct(q.weekly.used)} ${L.used}`);
  if (q.fiveHour) parts.push(`${L.fiveHour} ${pct(q.fiveHour.used)}`);
  return parts.join(' · ') || null;
}

function resetText(q, L, lang) {
  const w = q && q.weekly && q.weekly.resetAt;
  if (!w) return null;
  return `${L.weekly} ${L.resets} ${new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).format(new Date(w))}`;
}

function buildActivity(snap, cfg, iconUrl, now = Date.now()) {
  if (!snap || !snap.running) return null;
  const L = strings(cfg.language);

  let name = snap.project || null;
  if (name && cfg.aliases[name]) name = cfg.aliases[name];
  let details = cfg.showProject && name ? `${L.project}: ${name}` : L.inAntigravity;
  if (cfg.showTitle && snap.title) details = cfg.showProject && name ? `${name} · ${snap.title}` : snap.title;

  const parts = [];
  if (cfg.showStatus) {
    if (snap.status === 'working') parts.push(L[snap.category] || L.working);
    else parts.push(L[snap.status] || L.waiting);
  }
  if (cfg.showTokens) parts.push(snap.tokens != null ? `${compact(snap.tokens, cfg.language)} ${L.tokens}` : L.noTokens);

  const a = { type: TYPES[cfg.activityType] ?? 3, details: clip(details), timestamps: { start: Math.floor(snap.startedAt) } };
  const usage = cfg.showUsage ? usageLine(snap.quota, L) : null;
  const showUsageNow = usage && (!parts.length || Math.floor(now / ROTATE_MS) % 2 === 1);
  if (showUsageNow) a.state = clip(usage);
  else if (parts.length) a.state = clip(parts.join(' · '));

  const image = cfg.largeImageKey || iconUrl;
  if (image && image !== 'none') {
    const tip = [
      cfg.showModel && snap.model,
      cfg.showModel && snap.plan && `${snap.plan} ${L.planSuffix}`,
      cfg.showUsage && resetText(snap.quota, L, cfg.language),
    ].filter(Boolean).join(' · ');
    a.assets = { large_image: image, large_text: clip(tip || cfg.largeImageText || 'Antigravity') };
  }
  if (cfg.promoButton) a.buttons = [{ label: L.getPlugin, url: REPO }];
  return a;
}

module.exports = { buildActivity, compact };
