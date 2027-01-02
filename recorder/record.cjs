/* Background recorder (GitHub Actions). Read-only: it never places orders and needs no exchange keys.
   - every pollSec: Hyperliquid whale positions and events -> data/hl.json (recorder/hl.cjs)
   - every hour: market cycle data (market.cjs) and ETF flows (etf.cjs); every 3 hours: fundamentals (fundamental.cjs);
     every Saturday 07:00 WIB: BTC forecast -> data/forecast.json (market.cjs); every 12 hours: unlock schedule (unlocks.cjs)
   - Telegram (optional secrets): whale events and changes of the BTC regime
   Data is committed when there are new whale events (at most every 5 minutes), otherwise every 20 minutes.
   Each push starts from the newest branch state, so briefs and wallets added meanwhile are never overwritten. */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const W = require("../engine.js");
// a run started before Dec 2026 still ends with "merge <journal>"; that journal format no longer exists
if (process.argv[2] === "merge") { console.log("merge: tidak dipakai lagi"); process.exit(0); }

const ROOT = path.join(__dirname, ".."), DATA = path.join(ROOT, "data");
const OWN = ["hl.json", "market.json", "forecast.json", "fundamental-live.json", "etf.json", "unlocks.json"];
const RUN_MS = +(process.env.RUN_MINUTES || 330) * 60e3, MIN = 60e3, start = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const NOTIFY = readJSON(path.join(ROOT, "config/notify.json"), { regime: true, whale: true });
async function tgSend(title, body, kind) {
  const tok = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!tok || !chat || (kind && NOTIFY[kind] === false)) return;
  try {
    const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: title + "\n" + body }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) log("telegram gagal: HTTP " + r.status);
  } catch { log("telegram gagal: jaringan"); }
}
const HLR = require("./hl.cjs")({ sleep, log, tgSend, usd: W.usd, wib: W.wib, DATA });
const saveHL = () => { if (HLR.S.updated) fs.writeFileSync(path.join(DATA, "hl.json"), JSON.stringify(HLR.snapshot())); };

async function market() {
  const old = (readJSON(path.join(DATA, "market.json"), {}).regime || {}).state;
  const { S, errs } = await require("./market.cjs").build();
  log("market:", errs.length ? errs.join("; ") : "ok", S.regime && S.regime.state);
  if (old && S.regime && S.regime.state !== old) await tgSend(`🧭 Rezim BTC berubah: ${old} → ${S.regime.state}`, `BTC ${W.px(S.regime.price)}, EMA50 ${W.px(S.regime.ema50)}, EMA200 ${W.px(S.regime.ema200)} (candle harian)`, "regime");
}
async function fundamental() { const e = await require("./fundamental.cjs").build(); log("fundamental:", e.length ? e.join("; ") : "ok"); }
async function unlocks() { const e = await require("./unlocks.cjs").build(); log("unlocks:", e.length ? e.join("; ") : "ok"); }
async function etf() { try { log(execFileSync(process.execPath, [path.join(__dirname, "etf.cjs")], { encoding: "utf8", timeout: 120e3 }).trim().split("\n").join(" | ")); } catch (e) { log("etf gagal:", e.message.split("\n")[0]); } }

let pushedAt = 0, pushedEv = 0;
const lastEv = () => HLR.S.events.reduce((m, e) => Math.max(m, e.t), 0);
async function push(why) {
  saveHL();
  const br = process.env.BRANCH || process.env.GITHUB_REF_NAME;
  if (!process.env.GITHUB_ACTIONS || !br) return log("push dilewati (bukan GitHub Actions)");
  const git = (...a) => execFileSync("git", a, { cwd: ROOT, stdio: "pipe", timeout: 120e3 });
  const files = OWN.filter(f => fs.existsSync(path.join(DATA, f))).map(f => [f, fs.readFileSync(path.join(DATA, f))]);
  for (let i = 1; i <= 5; i++) {
    try {
      git("fetch", "-q", "origin", br); git("reset", "-q", "--hard", "origin/" + br);
      for (const [f, b] of files) fs.writeFileSync(path.join(DATA, f), b);
      git("add", ...files.map(([f]) => "data/" + f));
      try { git("diff", "--cached", "--quiet"); } catch {
        git("commit", "-q", "-m", `Data whale ${W.wib(Date.now())}`); git("push", "-q", "origin", "HEAD:" + br);
        log("push:", why);
      }
      pushedAt = Date.now(); pushedEv = lastEv(); return true;
    } catch (e) { log("push gagal " + i, String(e.stderr || e.message).slice(0, 160)); for (const [f, b] of files) fs.writeFileSync(path.join(DATA, f), b); await sleep(i * 4000); }
  }
  return false;
}

(async () => {
  log(`mulai, ${RUN_MS / MIN} menit`);
  const due = new Map(), every = async (name, min, fn) => { if (Date.now() - (due.get(name) || 0) < min * MIN) return; due.set(name, Date.now()); try { await fn(); } catch (e) { log(name, e.message); } };
  let stop = false; for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { stop = true; });
  pushedEv = lastEv();
  while (!stop && Date.now() - start < RUN_MS) {
    const t = Date.now();
    await Promise.all([HLR.tick(), every("market", require("./market.cjs").forecastDue() ? 5 : 60, market), every("etf", 60, etf), every("fundamental", 180, fundamental), every("unlocks", 720, unlocks)]);
    const age = Date.now() - pushedAt;
    if (age >= 20 * MIN || (lastEv() > pushedEv && age >= 5 * MIN)) await push(lastEv() > pushedEv ? "aktivitas whale baru" : "rutin");
    while (!stop && Date.now() - t < (HLR.C.pollSec || 90) * 1000 && Date.now() - start < RUN_MS) await sleep(1000);
  }
  const ok = await push("akhir sesi");
  log("selesai"); process.exit(process.env.GITHUB_ACTIONS && !ok ? 1 : 0);
})();
