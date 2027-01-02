/* Market maths tests (no network). Run: node --test tests/market.test.cjs */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../market.js");
const { H, D } = M, DAY = Date.UTC(2026, 11, 26);
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const hours = (from, n, v) => Array.from({ length: n }, (_, i) => ({ t: from + i * H, v: v(i) }));

test("dayVolume: running day vs previous day up to the same minute", () => {
  // yesterday 100/h, today 200/h for 5 full hours + 100 in the running half hour
  const h = [...hours(DAY - D, 24, () => 100), ...hours(DAY, 5, () => 200), { t: DAY + 5 * H, v: 100 }];
  const r = M.dayVolume(h, DAY + 5.5 * H);
  assert.equal(r.mode, "running"); near(r.vol, 1100); near(r.prev, 550); near(r.chg, 1);
});
test("dayVolume: first hour after 07:00 WIB uses the last closed day", () => {
  const h = [...hours(DAY - 2 * D, 24, () => 100), ...hours(DAY - D, 24, () => 150), { t: DAY, v: 5 }];
  const r = M.dayVolume(h, DAY + 0.5 * H);
  assert.equal(r.mode, "closed"); near(r.vol, 3600); near(r.chg, 0.5);
});
test("dayVolume: missing previous day gives null, never a made-up change", () => {
  assert.equal(M.dayVolume(hours(DAY, 6, () => 1), DAY + 6 * H), null);
});
test("the trading day starts at 07:00 WIB", () => {
  assert.equal(M.dayStart(Date.parse("2026-12-26T06:59:00+07:00")), Date.parse("2026-12-25T07:00:00+07:00"));
  assert.equal(M.dayStart(Date.parse("2026-12-26T07:00:00+07:00")), Date.parse("2026-12-26T07:00:00+07:00"));
});

const mk = (rets, p0 = 100) => { let p = p0; const out = [{ t: DAY - (rets.length + 1) * D, o: p, h: p, l: p, c: p, v: 1 }]; rets.forEach((r, i) => { const o = p; p *= Math.exp(r); out.push({ t: DAY - (rets.length - i) * D, o, h: o * 1.03, l: o * 0.99, c: p, v: 1 }); }); return out; };
const wave = Array.from({ length: 60 }, (_, i) => Math.sin(i * 1.7) * 0.03);
test("riskStats: twice BTC's moves = correlation 1, beta 2; inverse = -1", () => {
  const btc = mk(wave), a = M.riskStats(mk(wave.map(x => 2 * x)), btc, 30), b = M.riskStats(mk(wave.map(x => -x)), btc, 30);
  near(a.corr, 1, 1e-6); near(a.beta, 2, 1e-6); near(b.corr, -1, 1e-6); near(a.range, 0.04, 1e-9);
  assert.equal(a.days, 30); near(a.vol / M.riskStats(btc, btc, 30).vol, 2, 1e-6);
});
test("riskStats: matches days by date and refuses short history", () => {
  const btc = mk(wave), coin = mk(wave).filter((_, i) => i !== 40);
  near(M.riskStats(coin, btc, 30).corr, 1, 1e-6);
  assert.equal(M.riskStats(mk(wave.slice(0, 10)), btc, 30), null);
});
test("rollingCorr returns the last points only", () => { const b = mk(wave); assert.equal(M.rollingCorr(b, b, 30, 10).length, 11); });

test("treemap: area proportional to volume, inside the box, no overlap", () => {
  const items = [10000, 6000, 1500, 900, 400, 300, 120, 80, 30].map((value, id) => ({ id, value })), r = M.treemap(items, 360, 500), tot = items.reduce((s, i) => s + i.value, 0);
  assert.equal(r.length, items.length);
  for (const b of r) { near(b.w * b.h / (360 * 500), b.value / tot, 1e-9); assert.ok(b.x >= -1e-6 && b.y >= -1e-6 && b.x + b.w <= 360 + 1e-6 && b.y + b.h <= 500 + 1e-6); }
  for (const a of r) for (const b of r) if (a.id < b.id) assert.ok(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6);
  assert.deepEqual(M.treemap([{ value: 0 }], 10, 10), []);
});

const line = (n, f) => Array.from({ length: n }, (_, i) => ({ t: DAY - (n - i) * D, o: f(i), h: f(i), l: f(i), c: f(i), v: 1 }));
test("regime: uptrend BULLISH, downtrend BEARISH, short history null", () => {
  assert.equal(M.regime(line(260, i => 100 + i), DAY).state, "BULLISH");
  assert.equal(M.regime(line(260, i => 400 - i), DAY).state, "BEARISH");
  assert.equal(M.regime(line(100, i => i + 1), DAY), null);
});
test("phases and their history", () => {
  assert.equal(M.phaseOf(true, .1), "bull"); assert.equal(M.phaseOf(true, .6), "recover"); assert.equal(M.phaseOf(false, .3), "decline"); assert.equal(M.phaseOf(false, .61), "accum");
  const h = M.phaseHistory(line(700, i => 100 + i));
  assert.equal(h.bull.days, 501); assert.equal(h.bull.episodes, 1); assert.equal(h.bull.f[90].win, 1); assert.equal(h.accum.f[90], null);
});
test("conditionScore: reweights missing parts and refuses below 50% coverage", () => {
  const full = M.conditionScore({ dist200: .25, ema50Up: true, breadth: 1, etf: 100, stable30: .03 }); assert.equal(full.score, 100); assert.equal(full.coverage, 100);
  const part = M.conditionScore({ dist200: -.25, ema50Up: false, breadth: 0 }); assert.equal(part.score, 0); assert.equal(part.coverage, 60);
  assert.equal(M.conditionScore({ dist200: 0, ema50Up: true }).score, null);
});
test("valueScore: deeper drawdown and more fear = cheaper", () => { assert.equal(M.valueScore(.75, 0), 100); assert.ok(M.valueScore(.6, 20) > M.valueScore(.1, 80)); });

const F = { criteria: [{ key: "dev", w: 50 }, { key: "mcap", w: 50 }], coins: { X: { s: { dev: 8, mcap: 2 }, unlock: { date: "2027-01-18", tokens: 1.9e9 } }, Y: { s: { dev: 8, mcap: 2 } } } };
test("fundTotal: market cap criterion follows live market cap", () => {
  near(M.fundTotal(F, "Y", null).tot, 5); near(M.fundTotal(F, "Y", { coins: { Y: { mcap: 5e8 } } }).tot, 8.5);
  assert.equal(M.fundTotal(F, "Z", null), null);
});
test("fundFlags: large unlock inside 90 days rejects even a high score, and clears after the date", () => {
  const r = M.fundTotal(F, "X", { coins: { X: { mcap: 7e8, fdv: 15e8, circ: 4.85e9 } } }), f = M.fundFlags(r, DAY);
  assert.ok(f[0].reject && /39%/.test(f[0].text)); assert.equal(M.fundVerdict(r, f), "TOLAK");
  assert.equal(M.fundVerdict(r, M.fundFlags(r, Date.UTC(2027, 1, 1))), "KANDIDAT KUAT");
});
const path_ = pts => { const out = []; let i = 0; for (let k = 1; k < pts.length; k++) for (let j = 0; j < 20; j++) { const v = pts[k - 1] + (pts[k] - pts[k - 1]) * j / 20; out.push({ t: DAY - 1000 * D + i++ * D, o: v, h: v, l: v, c: v }); } const v = pts[pts.length - 1]; out.push({ t: DAY - 1000 * D + i * D, o: v, h: v, l: v, c: v }); return out; };
test("elliott: finds A, B, C from the largest rebound before the lowest low", () => {
  const w = M.elliott(path_([50, 126, 80, 97, 58, 87, 41, 50]));
  assert.equal(w.state, "C"); near(w.peak.px, 126); near(w.a.px, 58); near(w.b.px, 87); near(w.c.px, 41);
  assert.equal(M.waveNow(w, 50, 68), "C-maybe"); assert.equal(M.waveNow(w, 40, 68), "C-run"); assert.equal(M.waveNow(w, 70, 68), "C-done");
});
test("elliott: still A without a rebound, B during one, none near the peak", () => {
  assert.equal(M.elliott(path_([50, 126, 80, 85])).state, "A"); assert.equal(M.elliott(path_([50, 126, 60, 85])).state, "B"); assert.equal(M.elliott(path_([50, 126, 115])).state, "none");
});
const U = require("../recorder/unlocks.cjs");
test("unlocks: one-day release stays dated, steady releases become monthly totals", () => {
  const now = Math.floor(DAY / 1000), ser = f => { let u = 0; return { data: Array.from({ length: 366 }, (_, i) => ({ timestamp: now + i * 86400, unlocked: (u += f(i)) })) }; };
  const cl = U.schedule({ documentedData: { data: [ser(i => i === 22 ? 1000 : 0), ser(i => i === 22 ? 500 : 0)] } }, now);
  assert.deepEqual(cl, [{ date: "2027-01-17", tokens: 1500 }]);
  const li = U.schedule({ documentedData: { data: [ser(() => 10)] } }, now); assert.ok(li.every(e => e.month)); near(li.reduce((s, e) => s + e.tokens, 0), 3640);
});
test("unlocks: unpublished amounts stay null, repeated amounts are marked as estimates", () => {
  const now = Math.floor(DAY / 1000), h = U.manual({ monthly: { day: 6, tokens: null }, dates: { "2027-01-06": 226376 } }, now);
  assert.equal(h.length, 12); assert.equal(h[0].tokens, 226376); assert.equal(h[1].tokens, null); assert.equal(h[1].est, false);
  const s = U.manual({ monthly: { day: 1, tokens: 5 }, confirmedUntil: "2027-01-01" }, now); assert.equal(s[0].est, false); assert.equal(s[1].est, true);
});
test("cycles: finds peaks that fell 50% and lasted a year, with days to the low and to the next peak", () => {
  const cs = []; let t = DAY; const seg = (a, b, n) => { for (let j = 0; j < n; j++) { const v = a + (b - a) * j / n; cs.push({ t: t += D, o: v, h: v, l: v, c: v }); } };
  seg(10, 100, 250); seg(100, 20, 360); seg(20, 200, 1000); seg(200, 70, 400); seg(70, 90, 50);
  const c = M.cycles(cs); assert.equal(c.list.length, 2); assert.equal(c.est, 1360); assert.equal(c.list[0].low.day, 360); assert.equal(c.day, 449); assert.equal(c.list[1].low.day, 400); assert.equal(c.list[1].len, null);
});
test("events: only big ones pass, weekly expiries and minor data do not", () => {
  const k = (title, day = "2027-01-13", scope = "US") => M.eventKind({ title, day, scope });
  assert.equal(k("Keputusan FOMC, lalu CPI November"), "fomc"); assert.equal(k("Notulen FOMC"), null); assert.equal(k("PPI November + Empire State"), null); assert.equal(k("PCE + GDP Q3"), "pce");
  assert.equal(k("Expiry opsi bulanan", "2027-01-29"), "expiry"); assert.equal(k("Expiry opsi mingguan", "2027-01-01"), null); assert.equal(k("Close mingguan BTC"), null);
  assert.equal(k("Upgrade mainnet", "2027-01-26", "ETH"), "upgrade"); assert.equal(k("Upgrade mainnet", "2027-01-26", "WLD"), null);
  const m = M.bigEvents([{ kind: "cpi", day: "2027-01-13", time: "20:30" }, { kind: "cpi", day: "2027-02-11", time: "20:30" }], [{ title: "CPI Desember", day: "2027-01-13", time: "20:30" }]); assert.equal(m.length, 2); assert.equal(m[0].title, "CPI Desember");
});
test("sameDate: aligns calendar dates, projects median and range, never invents the current future", () => {
  const px = new Map(); for (let i = -13 * 366; i <= 0; i++) { const d = new Date(DAY + i * D), y = d.getUTCFullYear(); px.set(d.toISOString().slice(0, 10), 100); }
  const today = new Date(DAY).toISOString().slice(0, 10), md = today.slice(4), Y = +today.slice(0, 4), later = k => new Date(Date.parse(`${Y - k}${md}`) + 365 * D).toISOString().slice(0, 10), dip = k => new Date(Date.parse(`${Y - k}${md}`) + 33 * D).toISOString().slice(0, 10);
  px.set(later(12), 150); px.set(later(8), 200); px.set(later(4), 400); px.set(dip(12), 60);
  const r = M.sameDate(px, today), z = r.off.length - 1;
  assert.deepEqual(r.old.map(x => x.year), [Y - 12, Y - 8, Y - 4]); assert.deepEqual(r.proj[z], { mid: 2, lo: 1.5, hi: 4 }); near(r.old[0].low, -0.4); assert.equal(r.cur.v[z], null); assert.equal(r.proj[r.off.indexOf(0)].mid, 1);
  assert.ok(r.pairs.every(p => p.bear % 4 === 2 && p.next === p.bear + 1)); assert.equal(r.pairs[3].bear, 2026); assert.equal(r.pairs[3].rn, null);
});

test("range24: position in the 24-hour range, live price widens it, no old candles", () => {
  const now = DAY + 10 * H + 5 * 60e3, cs = Array.from({ length: 97 }, (_, i) => ({ t: DAY + 10 * H - (96 - i) * H / 4, l: 90, h: 110 }));
  near(M.range24(cs, 95, now).pos, 0.25);
  const up = M.range24(cs, 130, now); assert.equal(up.hi, 130); assert.equal(up.pos, 1);
  assert.equal(M.range24(cs.slice(-10), 95, now), null);
  assert.equal(M.range24([{ t: now - 40 * H, l: 1, h: 999 }, ...cs], 95, now).hi, 110);
});
test("volRolling: last 24 hours vs the 24 before, border hour shared, gap gives null", () => {
  const now = DAY + 10.5 * H, h = [...hours(DAY - 38 * H, 24, () => 100), ...hours(DAY - 14 * H, 24, () => 200), { t: DAY + 10 * H, v: 100 }];
  near(M.volRolling(h, D, now), (50 * 2 + 23 * 200 + 100) / (50 + 23 * 100 + 100) - 1);
  assert.equal(M.volRolling(h.filter((_, i) => i !== 12), D, now), null);
});
test("volDays: closed days only", () => {
  const d = Array.from({ length: 15 }, (_, i) => ({ t: DAY - (14 - i) * D, v: i < 7 ? 100 : i < 14 ? 150 : 9999 }));
  near(M.volDays(d, 7, DAY + 5 * H), 0.5); assert.equal(M.volDays(d, 30, DAY + 5 * H), null); assert.equal(M.volDays(d, 7, DAY + 2 * D + H), null);
});

test("maStreak: closed days on the same side of MA200", () => {
  const mk = a => a.map((c, i) => ({ t: DAY + i * D, c }));
  const down = Array.from({ length: 250 }, (_, i) => 500 - i), r = M.maStreak(mk([...down, ...Array(5).fill(900)]));
  assert.deepEqual(r, { up: true, days: 5, capped: false });
  assert.deepEqual(M.maStreak(mk(down)), { up: false, days: 51, capped: true });
  assert.equal(M.maStreak(mk(down.slice(0, 199))), null);
  // same answer as recomputing every average from scratch
  const w = mk(Array.from({ length: 420 }, (_, i) => 100 + 20 * Math.sin(i / 23))), side = i => w[i].c > M.mean(w.slice(i - 199, i + 1).map(c => c.c));
  let n = 1; while (side(419 - n) === side(419)) n++;
  assert.deepEqual(M.maStreak(w), { up: side(419), days: n, capped: false });
});

test("rangeDays: last 30 daily candles with the running one, never narrower than the 24-hour range", () => {
  const d = Array.from({ length: 40 }, (_, i) => ({ t: DAY - (39 - i) * D, l: i < 10 ? 1 : 80, h: i < 10 ? 999 : 120 })), now = DAY + 3 * H;
  assert.deepEqual(M.rangeDays(d, 30, 90, now), { lo: 80, hi: 120, pos: 0.25 });
  assert.equal(M.rangeDays(d, 30, 90, now, { lo: 70, hi: 100 }).lo, 70);
  assert.equal(M.rangeDays(d.slice(-29), 30, 90, now), null);
  assert.equal(M.rangeDays(d, 30, 90, now + 3 * D), null);
});

test("maSignals: hold, golden cross and breakout on volume", () => {
  const mk = (cs, v = () => 100) => cs.map((c, i) => ({ t: DAY + i * D, c, v: v(i) })), rep = (n, c) => Array(n).fill(c);
  // 61 closes above qualifies, 60 does not
  assert.equal(M.maSignals(mk([...rep(260, 100), ...rep(61, 130)])).hold, true);
  assert.equal(M.maSignals(mk([...rep(260, 100), ...rep(60, 130)])).hold, false);
  // breakout: volume of the day it closed above, within 7 closes
  const b = (n, x) => M.maSignals(mk([...rep(260, 100), ...rep(n, 130)], i => (i === 260 ? x : 100))).brk;
  assert.deepEqual(b(3, 180), { days: 3, x: 1.8 }); assert.equal(b(3, 140), null); assert.equal(b(7, 150).days, 7); assert.equal(b(8, 500), null);
  // golden cross: falling, then rising; compare with a full recomputation
  const w = [...Array.from({ length: 230 }, (_, i) => 300 - i), ...Array.from({ length: 120 }, (_, i) => 70 + 3 * i)], d = mk(w), av = (i, m) => M.mean(w.slice(i - m + 1, i + 1));
  let x = 200; while (!(av(x, 50) > av(x, 200) && av(x - 1, 50) <= av(x - 1, 200))) x++;
  assert.equal(M.maSignals(d.slice(0, x + 1)).golden, 1); assert.equal(M.maSignals(d.slice(0, x + 14)).golden, 14); assert.equal(M.maSignals(d.slice(0, x + 15)).golden, 0); assert.equal(M.maSignals(d.slice(0, x)).golden, 0);
  assert.deepEqual(M.maSignals(d.slice(0, 150)), { hold: false, golden: 0, brk: null });
});
test("forecast: ordered ranges, 80% range calibrated, chances fall with the level", () => {
  // power-law growth with a 4-year wave and repeatable noise, 2011-08 to 2026-12
  const px = new Map(), t0 = Date.UTC(2011, 7, 18), n = 5600; let z = 0, s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647 - 0.5;
  for (let i = 0; i < n; i++) { z = z * 0.995 + rnd() * 0.12; const t = t0 + i * D; px.set(new Date(t).toISOString().slice(0, 10), Math.exp(5.5 * Math.log((t - Date.UTC(2009, 0, 3)) / D) - 38 + 0.6 * Math.sin(2 * Math.PI * i / 1461) + z)); }
  const F = M.forecast(px), last = F.rep[F.rep.length - 1];
  assert.equal(F.day, [...px.keys()].pop()); assert.equal(F.off.length, F.q.length); assert.ok(F.q[0].every(v => v === 1));
  for (const q of F.q) for (let i = 1; i < q.length; i++) assert.ok(q[i] >= q[i - 1]);
  for (const r of F.rep) assert.ok(r.cov >= 0.79, `h${r.h} ${r.cov}`); assert.ok(last.err < last.flat);
  assert.ok(M.fcAbove(F, 200, 0.7) > M.fcAbove(F, 200, 1) && M.fcAbove(F, 200, 1) > M.fcAbove(F, 200, 1.6)); near(M.fcAbove(F, 200, M.fcAt(F, 200)[9]), 0.5);
  assert.equal(M.forecast(new Map([...px].slice(0, 1500))), null);
});
test("weekStart: latest Saturday 07:00 WIB", () => {
  const S = Date.UTC(2027, 0, 9); // Saturday
  assert.equal(new Date(S).getUTCDay(), 6); assert.equal(M.weekStart(S), S); assert.equal(M.weekStart(S - 1), S - 7 * D); assert.equal(M.weekStart(S + 6.9 * D), S);
});
