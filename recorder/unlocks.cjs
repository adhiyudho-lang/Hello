/* data/unlocks.json for "Alts Monitor": token releases of the next 12 months per coin.
   Reviewed facts live in config/unlocks.json; coins with a slug take their dated schedule from DefiLlama's
   public dataset. Amounts nobody has published stay null, never guessed. Run: node recorder/unlocks.cjs */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, ".."), OUT = path.join(ROOT, "data", "unlocks.json"), D = 86400;
const iso = t => new Date(t * 1000).toISOString().slice(0, 10);
async function get(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(45000) }); if (r.ok) return await r.json(); } catch {}
    await new Promise(r => setTimeout(r, 2000 * (i + 1)));
  }
  throw new Error("gagal " + url);
}
// daily cumulative series -> big single-day releases plus a monthly total of the steady part
function schedule(json, now) {
  const day = new Map();
  for (const s of json.documentedData.data) for (let i = 1; i < s.data.length; i++) {
    const p = s.data[i], x = p.unlocked - s.data[i - 1].unlocked;
    if (p.timestamp >= now && p.timestamp < now + 365 * D && x > 0) day.set(iso(p.timestamp), (day.get(iso(p.timestamp)) || 0) + x);
  }
  const vals = [...day.values()].sort((a, b) => a - b), med = vals.length > 60 ? vals[vals.length >> 1] : 0, out = [], month = {};
  for (const [d, x] of day) { if (x > 5 * med) out.push({ date: d, tokens: Math.round(x) }); else month[d.slice(0, 7)] = (month[d.slice(0, 7)] || 0) + x; }
  for (const m in month) out.push({ date: m + "-15", tokens: Math.round(month[m]), month: true });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function manual(c, now) {
  const out = [], a = new Date(now * 1000);
  for (let i = 0; i <= 12; i++) {
    const t = Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + i, c.monthly.day) / 1000; if (t < now - D || t >= now + 365 * D) continue;
    const d = iso(t), fixed = c.dates && c.dates[d];
    out.push({ date: d, tokens: fixed || c.monthly.tokens, est: !fixed && !!c.monthly.tokens && d > (c.confirmedUntil || "") });
  }
  return out;
}
async function build() {
  const C = JSON.parse(fs.readFileSync(path.join(ROOT, "config", "unlocks.json"), "utf8")), now = Math.floor(Date.now() / 1000);
  let old = { coins: {} }; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch {}
  const errs = [], coins = {};
  await Promise.all(Object.keys(C.coins).map(async s => {
    const c = C.coins[s], o = (coins[s] = { kind: c.kind, note: c.note, src: c.src, at: now * 1000, events: [] });
    if (c.monthly) o.events = manual(c, now);
    if (c.slug) try { o.events = schedule(await get("https://defillama-datasets.llama.fi/emissions/" + c.slug), now); if (!o.events.length) errs.push(s + ": jadwal kosong"); }
    catch (e) { errs.push(s + ": " + e.message); if (old.coins[s]) { o.events = old.coins[s].events; o.at = old.coins[s].at; } }
  }));
  fs.writeFileSync(OUT, JSON.stringify({ updated: now * 1000, asOf: C.asOf, coins, errors: errs }));
  return errs;
}
module.exports = { build, schedule, manual };
if (require.main === module) build().then(e => console.log("unlocks:", e.length ? e.join("; ") : "ok"));
