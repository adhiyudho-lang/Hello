/* Adhi Whale Terminal: pure market maths shared by the browser (home.js, cycle.js, fund.js, brief.js)
   and the recorder (recorder/market.cjs). No network, no DOM. Candles are { t, o, h, l, c, v } with
   v = quote volume in USD; the trading day is the daily candle that closes at 07:00 WIB (00:00 UTC). */
(function (root) {
"use strict";
const H = 3600e3, D = 24 * H;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const ema = (v, n) => { const a = 2 / (n + 1); let e = v[0]; return v.map(x => (e = x * a + e * (1 - a))); };
const dayStart = t => Math.floor(t / D) * D;

/* ---------- volume per trading day, compared at the same time of day ---------- */
// h1 = hourly candles covering at least the previous full day. The running day is compared with the
// previous day up to the same minute; in the first hour (too little data) the last closed day is used.
function dayVolume(h1, now) {
  const d0 = dayStart(now), sum = (a, b) => h1.filter(c => c.t >= a && c.t < b).reduce((s, c) => s + c.v, 0);
  const has = t => h1.some(c => c.t === t);
  if (now - d0 < H) {
    if (!has(d0 - 2 * D)) return null;
    const vol = sum(d0 - D, d0), prev = sum(d0 - 2 * D, d0 - D);
    return { vol, prev, chg: prev > 0 ? vol / prev - 1 : null, mode: "closed", from: d0 - D, to: d0 };
  }
  if (!has(d0 - D)) return null;
  const hr = Math.floor((now - d0) / H), frac = (now - d0 - hr * H) / H;
  const partial = h1.find(c => c.t === d0 - D + hr * H);
  const vol = sum(d0, d0 + D), prev = sum(d0 - D, d0 - D + hr * H) + (partial ? partial.v * frac : 0);
  return { vol, prev, chg: prev > 0 ? vol / prev - 1 : null, mode: "running", from: d0, to: now };
}

/* ---------- price range and volume change of one coin ---------- */
// low and high of the last 24 hours; the live price widens the range when it breaks out
function range24(cs, price, now) {
  const w = cs.filter(c => c.t > now - D - (cs.length > 1 ? cs[1].t - cs[0].t : 0) && c.t <= now); if (!w.length || !(price > 0) || w[0].t > now - D + H) return null;
  const lo = Math.min(price, ...w.map(c => c.l)), hi = Math.max(price, ...w.map(c => c.h));
  return { lo, hi, pos: hi > lo ? (price - lo) / (hi - lo) : 0.5 };
}
// low and high of the last n daily candles, the running one included; "day" (range24) and the live price can only widen it
function rangeDays(d1, n, price, now, day) {
  const w = d1.slice(-n); if (w.length < n || !(price > 0) || w[n - 1].t < dayStart(now) - D || w[n - 1].t - w[0].t !== (n - 1) * D) return null;
  const lo = Math.min(price, day ? day.lo : price, ...w.map(c => c.l)), hi = Math.max(price, day ? day.hi : price, ...w.map(c => c.h));
  return { lo, hi, pos: hi > lo ? (price - lo) / (hi - lo) : 0.5 };
}
// how many closed days in a row the close has been on the same side of its own 200-day average.
// capped: the side did not change within the available history, so the real number can be higher
function maStreak(d, n = 200) {
  if (!d || d.length < n) return null;
  let s = 0; for (let i = d.length - n; i < d.length; i++) s += d[i].c;
  let up = null, days = 0;
  for (let i = d.length - 1; i >= n - 1; i--) {
    const u = d[i].c > s / n; if (up == null) up = u; else if (u !== up) return { up, days, capped: false };
    days++; s += (i - n >= 0 ? d[i - n].c : 0) - d[i].c;
  }
  return { up, days, capped: true };
}
// trading candidates around the 200-day average, from closed daily candles only (rules chosen by the owner):
//   hold   - more than 60 closes in a row above MA200
//   golden - MA50 crossed above MA200 at most 14 closes ago and is still above it (value = closes since, 1 = latest)
//   brk    - closed above MA200 at most 7 closes ago, with volume on that day at least 1.5 x the 20 days before it
const MA_RULE = { hold: 60, golden: 14, brk: 7, vol: 1.5, base: 20 };
function maSignals(d, R = MA_RULE) {
  const s = maStreak(d), out = { hold: false, golden: 0, brk: null }; if (!s) return out;
  const n = d.length, avg = (i, m) => mean(d.slice(i - m + 1, i + 1).map(c => c.c)), over = i => avg(i, 50) > avg(i, 200);
  out.hold = s.up && s.days > R.hold;
  for (let k = 1; k <= R.golden && n - k - 1 >= 199; k++) { if (!over(n - k)) break; if (!over(n - k - 1)) { out.golden = k; break; } }
  const i = n - s.days;
  if (s.up && !s.capped && s.days <= R.brk && i >= R.base) { const base = mean(d.slice(i - R.base, i).map(c => c.v)), x = base > 0 ? d[i].v / base : 0; if (x >= R.vol) out.brk = { days: s.days, x }; }
  return out;
}
// volume of the last span against the span before it; an hour on the border counts for the part inside. Null when a candle is missing.
function volRolling(h1, span, now) {
  const need = Math.floor((now - 2 * span) / H) * H; for (let t = need; t <= now - 1; t += H) if (!h1.some(c => c.t === t)) return null;
  const sum = (a, b) => h1.reduce((s, c) => { const end = Math.min(c.t + H, now), part = Math.min(end, b) - Math.max(c.t, a); return part > 0 ? s + c.v * part / (end - c.t) : s; }, 0);
  const prev = sum(now - 2 * span, now - span); return prev > 0 ? sum(now - span, now) / prev - 1 : null;
}
// the last n closed days against the n days before them
function volDays(d1, n, now) {
  const w = closedDays(d1, now).slice(-2 * n); if (w.length < 2 * n || w[w.length - 1].t !== dayStart(now) - D || w[0].t !== dayStart(now) - 2 * n * D) return null;
  const s = a => a.reduce((x, c) => x + c.v, 0), prev = s(w.slice(0, n)); return prev > 0 ? s(w.slice(n)) / prev - 1 : null;
}

/* ---------- volatility and correlation with BTC (closed daily candles only) ---------- */
const closedDays = (cs, now) => cs.filter(c => c.t + D <= now);
function returns(cs) { const m = new Map(); for (let i = 1; i < cs.length; i++) if (cs[i].t - cs[i - 1].t === D) m.set(cs[i].t, Math.log(cs[i].c / cs[i - 1].c)); return m; }
function sd(a) { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }
function pair(x, y) {
  const n = x.length; if (n < 2) return null;
  const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx > 0 && syy > 0 ? { corr: sxy / Math.sqrt(sxx * syy), beta: sxy / syy } : null;
}
// stats over the last `win` closed days: range = average (high-low)/open, vol = daily standard deviation
function riskStats(cs, btc, win) {
  const c = cs.slice(-win); if (c.length < Math.min(win, 20)) return null;
  const rc = returns(cs.slice(-(win + 1))), rb = returns(btc), x = [], y = [];
  for (const [t, r] of rc) if (rb.has(t)) { x.push(r); y.push(rb.get(t)); }
  if (x.length < 20) return null;
  const p = pair(x, y), s = sd(x);
  return { days: x.length, short: c.length < win, range: mean(c.map(k => (k.h - k.l) / k.o)), vol: s, volYear: s * Math.sqrt(365), corr: p ? p.corr : null, beta: p ? p.beta : null };
}
function rollingCorr(cs, btc, span, points) {
  const rc = returns(cs), rb = returns(btc), ts = [...rc.keys()].filter(t => rb.has(t)), out = [];
  for (let i = Math.max(span, ts.length - points); i <= ts.length; i++) {
    const w = ts.slice(i - span, i); if (w.length < span) continue;
    const p = pair(w.map(t => rc.get(t)), w.map(t => rb.get(t))); if (p) out.push({ t: w[w.length - 1], v: p.corr });
  }
  return out;
}

/* ---------- treemap (squarified): area proportional to value ---------- */
function treemap(items, W, Hh) {
  const xs = items.filter(i => i.value > 0).sort((a, b) => b.value - a.value), total = xs.reduce((s, i) => s + i.value, 0), out = [];
  if (!total || W <= 0 || Hh <= 0) return out;
  const k = W * Hh / total; let x = 0, y = 0, w = W, h = Hh, i = 0;
  const worst = (row, sum, side) => { const s2 = sum * sum, w2 = side * side; return Math.max(w2 * row[0] / s2, s2 / (w2 * row[row.length - 1])); };
  while (i < xs.length) {
    const side = Math.min(w, h), row = [xs[i].value * k]; let sum = row[0], j = i + 1;
    while (j < xs.length) { const a = xs[j].value * k; if (worst([...row, a], sum + a, side) > worst(row, sum, side)) break; row.push(a); sum += a; j++; }
    const thick = sum / side; let off = 0;
    row.forEach((a, n) => { const len = a / thick; out.push(Object.assign({}, xs[i + n], w >= h ? { x, y: y + off, w: thick, h: len } : { x: x + off, y, w: len, h: thick })); off += len; });
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i = j;
  }
  return out;
}

/* ---------- BTC regime (Telegram alert) and cycle phase ---------- */
function regime(d1, now) {
  const cs = closedDays(d1, now); if (cs.length < 200) return null;
  const cl = cs.map(c => c.c), e50 = ema(cl, 50), e200 = ema(cl, 200), i = cl.length - 1, p = cl[i], up = e50[i] > e50[i - 5];
  const state = p > e50[i] && p > e200[i] && up ? "BULLISH" : p < e50[i] && p < e200[i] ? "BEARISH" : "NEUTRAL";
  return { state, price: p, ema50: e50[i], ema200: e200[i], up, dist200: p / e200[i] - 1 };
}
// Bitcoin cycles: a cycle peak is an all-time high that then fell at least 50% and stood for a year or more.
// Phase lengths use completed stretches of 14+ days, so one-day flips around the average do not count.
function cycles(cs) {
  const N = cs.length, D = 864e5, peaks = []; let p = 0;
  const close = q => { let g = p; for (let i = p; i < q; i++) if (cs[i].l < cs[g].l) g = i; if (cs[Math.min(q, N - 1)].t - cs[p].t >= 365 * D && cs[g].l <= cs[p].h * 0.5) peaks.push({ i: p, low: g }); };
  for (let i = 1; i < N; i++) if (cs[i].h > cs[p].h) { close(i); p = i; }
  close(N);
  if (!peaks.length) return null;
  const list = peaks.map((k, j) => {
    const end = j + 1 < peaks.length ? peaks[j + 1].i : N - 1, px = cs[k.i].h;
    return { peak: { t: cs[k.i].t, px }, low: { t: cs[k.low].t, px: cs[k.low].l, day: k.low - k.i, dd: +(cs[k.low].l / px - 1).toFixed(4) }, len: j + 1 < peaks.length ? end - k.i : null };
  });
  const cur = list[list.length - 1], day = N - 1 - peaks[peaks.length - 1].i, done = list.slice(0, -1);
  const ep = []; let ath = 0, sum = 0;
  cs.forEach((c, i) => { ath = Math.max(ath, c.h); sum += c.c; if (i >= 200) sum -= cs[i - 200].c; if (i < 199) return; const k = phaseOf(c.c > sum / 200, 1 - c.c / ath), e = ep[ep.length - 1]; if (e && e.k === k) e.n++; else ep.push({ k, n: 1 }); });
  const phases = {}; for (const k in PHASES) { const a = ep.slice(0, -1).filter(e => e.k === k && e.n >= 14).map(e => e.n).sort((x, y) => x - y), m = a.length >> 1; phases[k] = a.length ? { n: a.length, med: Math.round(a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2), lo: a[0], hi: a[a.length - 1] } : null; }
  return { at: cs[N - 1].t, day, est: done.length ? Math.round(done.reduce((s, c) => s + c.len, 0) / done.length) : null, list, phases, phase: { key: ep[ep.length - 1].k, n: ep[ep.length - 1].n }, close: cs[N - 1].c, peak: cur.peak };
}
// Same calendar date in earlier 4-year cycles, one year back and one year ahead. Values are ratios to the close on
// that date; mid / lo / hi = median, lowest and highest of the earlier cycles on each day ahead. px: Map "YYYY-MM-DD" -> close.
function sameDate(px, today, back = [12, 8, 4], span = 365, step = 5) {
  const D = 864e5, iso = t => new Date(t).toISOString().slice(0, 10), t0 = Date.parse(today), y = +today.slice(0, 4), r4 = v => +v.toFixed(4), at = (b, o) => px.get(iso(b + o * D));
  const off = []; for (let o = -span; o <= span; o += step) off.push(o);
  const line = (b, year) => {
    const p = at(b, 0); if (!p) return null;
    let peak = 0, low = 1, lowAt = null; for (const [d, v] of px) if (d <= iso(b) && v > peak) peak = v;
    const past = b < t0; if (past) for (let o = 1; o <= span; o++) { const v = at(b, o); if (v && v / p < low) { low = v / p; lowAt = iso(b + o * D); } }
    return { year, date: iso(b), px: p, dd: r4(p / peak - 1), low: past ? r4(low - 1) : null, lowAt, v: off.map(o => { const v = o > 0 && !past ? null : at(b, o); return v ? r4(v / p) : null; }) };
  };
  const old = back.map(k => { const d = new Date(t0); return line(Date.UTC(y - k, d.getUTCMonth(), d.getUTCDate()), y - k); }).filter(Boolean), cur = line(t0, y);
  if (!cur || old.length < 2) return null;
  const proj = off.map((o, i) => { if (o < 0) return null; const a = old.map(l => l.v[i]).filter(v => v != null).sort((m, n) => m - n), h = a.length >> 1; return a.length < old.length ? null : { mid: r4(a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2), lo: a[0], hi: a[a.length - 1] }; });
  // calendar-year results: the bear year of each cycle and the year after it
  const end = k => px.get(k + "-12-31") || (k === y ? cur.px : null), ret = k => (end(k) && px.get(k - 1 + "-12-31") ? r4(end(k) / px.get(k - 1 + "-12-31") - 1) : null), bear = y - ((y - 2) % 4);
  const pairs = back.concat(0).map(k => ({ bear: bear - k, r: ret(bear - k), next: bear - k + 1, rn: ret(bear - k + 1) }));
  return { today, off, old, cur, proj, pairs };
}
/* ---------- BTC forecast for the next 12 months ----------
   Equal-weight mean of three simple forecasts of the log price change over h days:
     1. trend   - power law of price vs age of Bitcoin, with the distance to it shrinking at the speed seen so far
     2. cycle   - median change after the same date 4, 8 and 12 years earlier (15-day average of the end point)
     3. no change
   The spread comes from a walk-forward test: every 10 days since 2015 the same forecast is made with only the data
   known then, and its real errors give the quantiles. The ranges of that test were too narrow for long horizons, so the
   spread is widened (factor g, never smaller for a longer horizon) until the 80% range really held 80% of the time. */
const QS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95];
const quant = (sorted, p) => { const x = p * (sorted.length - 1), i = Math.floor(x); return sorted[i] + (x - i) * ((sorted[i + 1] ?? sorted[i]) - sorted[i]); };
function forecast(px, knots = [10, 30, 60, 90, 120, 180, 240, 300, 365], from = "2015-01-01") {
  const D0 = 864e5, GEN = Date.UTC(2009, 0, 3) / D0, CY = 1461, WARM = 200, days = [...px.keys()].sort(), t0 = Date.parse(days[0]) / D0, n = Date.parse(days[days.length - 1]) / D0 - t0 + 1;
  const L = []; for (let i = 0; i < n; i++) { const v = px.get(new Date((t0 + i) * D0).toISOString().slice(0, 10)); L.push(v > 0 ? Math.log(v) : L[i - 1]); }
  const X = L.map((_, i) => Math.log(t0 + i - GEN)), lx = i => Math.log(t0 + i - GEN), start = Date.parse(from) / D0 - t0; if (n < start + 730) return null;
  const line = (xs, ys) => { const mx = mean(xs), my = mean(ys); let a = 0, b = 0; for (let i = 0; i < xs.length; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; } const k = b ? a / b : 0; return [my - k * mx, k]; };
  // the trend as known on day i, and how much of the distance to it was left after h days (0..1)
  const trend = i => { const xs = [], ys = []; for (let j = WARM; j <= i; j += 5) { xs.push(X[j]); ys.push(L[j]); } return line(xs, ys); };
  const keep = (i, h, [a, b]) => { const xs = [], ys = []; for (let j = WARM; j + h <= i; j += 5) { xs.push(L[j] - a - b * X[j]); ys.push(L[j + h] - a - b * X[j + h]); } return xs.length > 20 ? clamp(line(xs, ys)[1], 0, 1) : 1; };
  const byTrend = (i, h, T, k) => T[1] * (lx(i + h) - X[i]) + (k - 1) * (L[i] - T[0] - T[1] * X[i]);
  const byCycle = (i, h) => { const w = Math.min(7, h - 1), v = [1, 2, 3].map(k => i - k * CY).filter(j => j >= 0).map(j => { let s = 0; for (let o = -w; o <= w; o++) s += L[j + h + o]; return s / (2 * w + 1) - L[j]; }).sort((a, b) => a - b), m = v.length >> 1; return v.length ? (v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) : 0; };
  const origins = []; for (let i = start; i < n; i += 10) origins.push([i, trend(i)]);
  const r4 = v => +v.toFixed(4), i = n - 1, T = trend(i), K = [], rep = []; let g = 1;
  for (const h of knots) {
    const E = [], old = [], flat = [], hit = [], ups = [], need = [];
    for (const [o, t] of origins) {
      if (o + h >= n) break;
      const c = byCycle(o, h), f = (byTrend(o, h, t, keep(o, h, t)) + c) / 3, act = L[o + h] - L[o], e = act - f;
      // was the real price inside the 80% range given at that time? uses only errors that were known by then
      const known = E.filter(x => x.o + h <= o).map(x => x.e); if (known.length >= 60) { known.sort((a, b) => a - b); const m = quant(known, 0.5); need.push(e >= m ? (e - m) / (quant(known, 0.9) - m) : (m - e) / (m - quant(known, 0.1))); }
      E.push({ o, e }); old.push(Math.abs(act - c)); flat.push(Math.abs(act)); hit.push(Math.sign(f) === Math.sign(act) ? 1 : 0); ups.push(act > 0 ? 1 : 0);
    }
    const es = E.map(x => x.e).sort((a, b) => a - b);
    need.sort((a, b) => a - b); g = Math.max(g, need.length ? quant(need, 0.8) : 1); // need = widening that would just have included the real price
    const m = quant(es, 0.5); K.push({ h, k: keep(i, h, T), q: QS.map(p => m + g * (quant(es, p) - m)) });
    rep.push({ h, n: E.length, err: r4(mean(es.map(Math.abs))), old: r4(mean(old)), flat: r4(mean(flat)), raw: need.length ? r4(need.filter(v => v <= 1).length / need.length) : null, cov: need.length ? r4(need.filter(v => v <= g + 1e-9).length / need.length) : null, g: r4(g), hit: r4(mean(hit)), up: r4(mean(ups)) });
  }
  // every 5 days: centre exactly, spread between the tested horizons by interpolation (zero today, growing with the square root at first)
  const at = (h, f) => { const j = K.findIndex(k => k.h >= h), b = K[j]; if (j === 0) return [b, b, 0]; const a = K[j - 1]; return [a, b, (h - a.h) / (b.h - a.h)]; };
  const off = [], q = [];
  for (let h = 0; h <= 365; h += 5) {
    off.push(h); if (!h) { q.push(QS.map(() => 1)); continue; }
    const [a, b, w] = at(h), s = h < K[0].h ? Math.sqrt(h / K[0].h) : 1, k = h < K[0].h ? 1 - (1 - b.k) * h / b.h : a.k + (b.k - a.k) * w, c = (byTrend(i, h, T, k) + byCycle(i, h)) / 3;
    q.push(QS.map((_, m) => r4(Math.exp(c + s * (a.q[m] + (b.q[m] - a.q[m]) * w)))));
  }
  const res = L.map((v, j) => v - T[0] - T[1] * X[j]).slice(WARM);
  return { day: new Date((t0 + i) * D0).toISOString().slice(0, 10), px: px.get(days[days.length - 1]), from: days[0], qs: QS, off, q, rep, trend: { px: Math.round(Math.exp(T[0] + T[1] * X[i])), pct: r4(res.filter(v => v < res[res.length - 1]).length / res.length) } };
}
// the forecast is renewed once a week, Saturday 07:00 WIB = 00:00 UTC (1 Jan 1970 was a Thursday)
const weekStart = now => (Math.floor((Math.floor(now / 864e5) - 2) / 7) * 7 + 2) * 864e5;
// forecast factors on day h (between the 5-day points), and the chance that the price is above factor x on that day
function fcAt(F, h) { const j = clamp(h / 5, 0, F.off.length - 1), a = Math.floor(j), w = j - a, A = F.q[a], B = F.q[Math.min(a + 1, F.q.length - 1)]; return A.map((v, m) => Math.exp(Math.log(v) * (1 - w) + Math.log(B[m]) * w)); }
function fcAbove(F, h, x) {
  const v = fcAt(F, h); if (h < 1) return x < 1 ? 1 : 0;
  if (x <= v[0]) return 0.97; if (x >= v[v.length - 1]) return 0.03;      // outside the tested range: only "under 5%" can be said
  const i = v.findIndex(y => y >= x), w = (Math.log(x) - Math.log(v[i - 1])) / (Math.log(v[i]) - Math.log(v[i - 1]) || 1); return 1 - (F.qs[i - 1] + w * (F.qs[i] - F.qs[i - 1]));
}
/* ---------- which events are big enough for the Event tab ---------- */
const YEAR_ROLE = { 2: "bear", 3: "pemulihan", 0: "halving", 1: "puncak" }; // year % 4, from the 2013-2025 cycles
const PORTO = ["BTC", "ETH", "SOL", "HYPE", "LINK", "NEAR", "TAO", "ONDO", "INJ", "PENDLE"];
const isLastFriday = day => { const d = new Date(day + "T00:00:00Z"); return d.getUTCDay() === 5 && new Date(+d + 7 * 864e5).getUTCMonth() !== d.getUTCMonth(); };
// kind of a brief event, or null when it is not on the strict list
function eventKind(e) {
  const t = e.title || "", s = t + " " + (e.scope || "");
  if (/minutes|notulen|risalah/i.test(t)) return null;
  if (/FOMC|(suku bunga|keputusan)( the)? fed\b/i.test(t)) return "fomc";
  if (/\bCPI\b/i.test(t)) return "cpi";
  if (/non-?farm|payroll|\bNFP\b/i.test(t)) return "nfp";
  if (/\bPCE\b/i.test(t)) return "pce";
  if (/\bBoJ\b|Bank of Japan/i.test(t)) return "boj";
  if (/expiry|kedaluwarsa/i.test(t)) return isLastFriday(e.day) ? "expiry" : null;
  if (/upgrade|hard ?fork|mainnet/i.test(t) && PORTO.some(c => new RegExp("\\b" + c + "\\b").test(s))) return "upgrade";
  return null;
}
// calendar + brief: the brief's text wins over the calendar's for the same event (same kind within 2 days)
function bigEvents(cal, brief) {
  const own = brief.map(e => Object.assign({}, e, { kind: eventKind(e) })).filter(e => e.kind), near = (a, b) => a.kind === b.kind && Math.abs(Date.parse(a.day) - Date.parse(b.day)) <= 2 * 864e5;
  return own.concat(cal.filter(c => !own.some(o => near(o, c)))).sort((a, b) => a.day.localeCompare(b.day) || String(a.time).localeCompare(String(b.time)));
}
// EMA20/50/200 of the last closed day; dir compares with 5 days earlier (0.2% dead zone)
function emaSet(cs) {
  const cl = cs.map(c => c.c), i = cl.length - 1;
  return { at: cs[i].t, close: cl[i], ema: [20, 50, 200].map(n => { const e = ema(cl, n), r = e[i] / e[i - 5] - 1; return { n, v: +e[i].toPrecision(8), dir: r > 0.002 ? "up" : r < -0.002 ? "down" : "flat" }; }) };
}
// Large A-B-C count since the all-time high, by fixed rules: C = lowest low since the peak, A and B = the low and
// high of the biggest rebound (>= 25%) before that low. No such rebound yet: the market is still in A, or in B.
function elliott(cs) {
  let p = 0; cs.forEach((c, i) => { if (c.h >= cs[p].h) p = i; });
  const s = cs.slice(p), pt = (c, k) => ({ t: c.t, px: c[k] }), last = s[s.length - 1];
  if (s.length < 3) return { peak: pt(s[0], "h"), state: "none" };
  let g = 1; for (let i = 1; i < s.length; i++) if (s[i].l < s[g].l) g = i;
  if (1 - s[g].l / s[0].h < 0.2) return { peak: pt(s[0], "h"), low: pt(s[g], "l"), state: "none" };
  let lo = 1, best = null;
  for (let i = 2; i < g; i++) { const r = s[i].h / s[lo].l - 1; if (r >= 0.25 && (!best || r > best.r)) best = { r, a: lo, b: i }; if (s[i].l < s[lo].l) lo = i; }
  const out = { peak: pt(s[0], "h"), at: last.t };
  if (!best) { out.a = pt(s[g], "l"); let h = g; for (let i = g + 1; i < s.length; i++) if (s[i].h > s[h].h || h === g) h = i; if (h > g && s[h].h / s[g].l - 1 >= 0.25) { out.b = pt(s[h], "h"); out.state = "B"; } else out.state = "A"; return out; }
  return Object.assign(out, { a: pt(s[best.a], "l"), b: pt(s[best.b], "h"), c: pt(s[g], "l"), state: "C" });
}
// where the live price stands inside that count
function waveNow(w, price, ema200) {
  if (!w || w.state !== "C") return w ? w.state : null;
  if (price < w.c.px) return "C-run";
  return price > w.c.px + 0.382 * (w.b.px - w.c.px) && price > ema200 ? "C-done" : "C-maybe";
}
const PHASES = {
  bull: { name: "Bull", tone: "up", short: "Tren naik, dekat puncak" },
  recover: { name: "Pemulihan", tone: "up", short: "Tren naik, masih jauh dari puncak" },
  decline: { name: "Penurunan", tone: "down", short: "Tren turun, belum jauh dari puncak" },
  accum: { name: "Akumulasi", tone: "swing", short: "Tren turun, sudah ≥ 50% dari puncak" }
};
const phaseOf = (above200, dd) => (above200 ? (dd >= 0.5 ? "recover" : "bull") : dd >= 0.5 ? "accum" : "decline");
// what BTC did after each phase: every historical day, forward returns; days overlap, so also count separate episodes
function phaseHistory(cs) {
  const cl = cs.map(c => c.c), n = 200, out = {}; let ath = 0, sum = 0, prev = null;
  for (const k in PHASES) out[k] = { days: 0, episodes: 0, f: { 90: [], 180: [], 365: [] } };
  for (let i = 0; i < cl.length; i++) {
    ath = Math.max(ath, cs[i].h); sum += cl[i]; if (i >= n) sum -= cl[i - n];
    if (i < n - 1) continue;
    const ph = phaseOf(cl[i] > sum / n, 1 - cl[i] / ath), o = out[ph];
    o.days++; if (ph !== prev) o.episodes++; prev = ph;
    for (const h in o.f) if (i + +h < cl.length) o.f[h].push(cl[i + +h] / cl[i] - 1);
  }
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };
  for (const k in out) for (const h in out[k].f) { const a = out[k].f[h]; out[k].f[h] = a.length ? { n: a.length, med: +q(a, .5).toFixed(4), lo: +q(a, .1).toFixed(4), hi: +q(a, .9).toFixed(4), win: +(a.filter(x => x > 0).length / a.length).toFixed(3) } : null; }
  return out;
}

/* ---------- market condition score (0-100) from whichever parts have data ---------- */
const lin = (v, lo, hi) => Math.round(clamp((v - lo) / (hi - lo), 0, 1) * 100);
function conditionScore(x) {
  const parts = [
    { key: "trend", name: "Tren BTC", w: 35, score: x.dist200 == null ? null : Math.round(lin(x.dist200, -0.25, 0.25) * 0.7 + (x.ema50Up ? 100 : 0) * 0.3) },
    { key: "breadth", name: "Coin di atas MA200", w: 25, score: x.breadth == null ? null : Math.round(x.breadth * 100) },
    { key: "etf", name: "Arus ETF BTC", w: 20, score: x.etf == null ? null : x.etf },
    { key: "stable", name: "Pasokan stablecoin", w: 20, score: x.stable30 == null ? null : lin(x.stable30, -0.03, 0.03) }
  ];
  const ok = parts.filter(p => p.score != null), w = ok.reduce((s, p) => s + p.w, 0);
  return { parts, coverage: w, score: w >= 50 ? Math.round(ok.reduce((s, p) => s + p.w * p.score, 0) / w) : null };
}
// how cheap: distance from the peak (60%) and fear (40%); 100 = cheapest
function valueScore(dd, fng) { const a = lin(dd, 0, 0.75); return fng == null ? a : Math.round(a * 0.6 + (100 - fng) * 0.4); }

/* ---------- Adhi's fundamental framework ---------- */
// market cap criterion follows live market cap; the other six are reviewed scores in data/fundamental.json
const MCAP = [[50e6, 3], [1.5e9, 9], [5e9, 7], [15e9, 6], [40e9, 5], [100e9, 4], [200e9, 3], [Infinity, 2]];
const mcapScore = m => MCAP.find(([lim]) => m < lim)[1];
function fundTotal(F, sym, live) {
  const c = F && F.coins && F.coins[sym]; if (!c) return null;
  const L = live && live.coins && live.coins[sym], s = Object.assign({}, c.s);
  if (L && L.mcap > 0) s.mcap = mcapScore(L.mcap);
  return { tot: F.criteria.reduce((a, k) => a + (s[k.key] || 0) * k.w, 0) / 100, s, c, live: L || null, criteria: F.criteria };
}
// framework red flags; `reject` disqualifies whatever the score is
function fundFlags(r, now) {
  const out = [], L = r.live, u = r.c.unlock;
  if (u) {
    const days = Math.ceil((Date.parse(u.date) - now) / D), share = L && L.circ ? u.tokens / L.circ : null;
    if (days >= 0 && days <= 90) out.push({ reject: share == null || share >= 0.1, text: `Unlock besar ${days === 0 ? "hari ini" : `${days} hari lagi`}: ±${(u.tokens / 1e9).toFixed(1).replace(".", ",")} miliar token${share ? ` (${Math.round(share * 100)}% dari yang beredar)` : ""}` });
  }
  if (L) {
    if (L.fdv && L.mcap && L.fdv / L.mcap >= 3) out.push({ text: `Baru ${Math.round(L.mcap / L.fdv * 100)}% supply beredar` });
    if (L.tvl && L.tvl.d90 && L.tvl.now / L.tvl.d90 - 1 <= -0.3) out.push({ text: `TVL turun ${Math.round((1 - L.tvl.now / L.tvl.d90) * 100)}% dalam 90 hari` });
    if (L.rev30 != null && L.revPrev > 100e3 && L.rev30 / L.revPrev - 1 <= -0.3) out.push({ text: `Pendapatan turun ${Math.round((1 - L.rev30 / L.revPrev) * 100)}% dalam 30 hari` });
  }
  return out;
}
const fundVerdict = (r, flags) => (flags.some(f => f.reject) ? "TOLAK" : r.tot >= 7 ? "KANDIDAT KUAT" : r.tot >= 6 ? "PANTAU" : "LEWATI");

const api = { H, D, clamp, mean, ema, dayStart, dayVolume, range24, rangeDays, volRolling, volDays, maStreak, maSignals, MA_RULE, closedDays, returns, riskStats, rollingCorr, treemap, regime, cycles, sameDate, forecast, weekStart, fcAt, fcAbove, YEAR_ROLE, PORTO, eventKind, bigEvents, emaSet, elliott, waveNow, PHASES, phaseOf, phaseHistory, conditionScore, valueScore, mcapScore, fundTotal, fundFlags, fundVerdict };
if (typeof module === "object" && module.exports) module.exports = api;
else root.MARKET = api;
})(typeof self !== "undefined" ? self : this);
