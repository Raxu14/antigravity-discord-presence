'use strict';
// Turns an Antigravity snapshot into a Discord activity.
const { strings, REPO } = require('./common');

const TYPES = { playing: 0, listening: 2, watching: 3, competing: 5 };
const clip = (s, n = 128) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);
const compact = (n, lang = 'en') => new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: n >= 1e6 ? 1 : n >= 1e4 ? 0 : 1 }).format(n);

function buildActivity(snap, cfg, iconUrl) {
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
  if (parts.length) a.state = clip(parts.join(' · '));

  const image = cfg.largeImageKey || iconUrl;
  if (image && image !== 'none') {
    const tip = cfg.showModel ? [snap.model, snap.plan && `${snap.plan} ${L.planSuffix}`].filter(Boolean).join(' · ') : '';
    a.assets = { large_image: image, large_text: clip(tip || cfg.largeImageText || 'Antigravity') };
  }
  if (cfg.promoButton) a.buttons = [{ label: L.getPlugin, url: REPO }];
  return a;
}

module.exports = { buildActivity, compact };
