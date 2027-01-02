/* Compact mode for phones and foldables (below 1000 px). Every tab is grouped into "windows" that fit one screen of
   an unfolded Galaxy Z Fold, with a row of chips in the top bar to jump between them. Nothing is hidden: the same
   cards are only regrouped after each render. Styles: fold.css. Desktop is untouched. */
"use strict";
const FOLD = (() => {
  const mq = matchMedia("(max-width: 999px)"), inner = matchMedia("(min-width: 540px) and (max-width: 999px)");
  const on = () => mq.matches, two = () => inner.matches, q = (r, s) => r.querySelector(s), qa = (r, s) => [...r.querySelectorAll(s)];
  const bar = document.getElementById("winbar"), head = document.querySelector(".appbar"), nav = document.querySelector(".bnav");
  // height left for one window between the top bar and the bottom menu, for the screen as it is now
  // (Chrome's address bar comes and goes: size() is called again once it has settled)
  let H = 0; const h = () => H || size();
  const full = e => { if (e) e.classList.add("w-full"); return e; };
  // view -> { root, wins(root) -> [name, elements, two columns?] }
  const PLAN = {
    home: { root: "v-home", wins: r => { const [s1, s2] = qa(r, ":scope > .sec-h"); return [["Ringkasan", [q(r, ".home-top")]], ["Heatmap", [s1, q(r, ":scope > .seg"), q(r, "#heat"), q(r, ":scope > .foot")]], ["MA200", [q(r, "#maBox")]], ["Peta risiko", [q(r, "#riskMap")]], ["Volatilitas", [s2, q(r, "#riskBox"), q(r, ":scope > .disclaimer")]]]; } },
    cycle: { root: "cycleBox", wins: r => {
      const c = [...r.children], cmp = c.find(e => q(e, "#cyCmp")), i = c.findIndex(e => e.matches(".mstats")); if (i < 0) return null;
      const g1 = c[i - 1], g2 = c[i + 1], first = c[0] === cmp || c[0] === g1 ? null : c[0], hist = c[i + 2] && c[i + 2].matches("article") ? c[i + 2] : null;
      return [["Hari & fase", [full(first), ...g1.children], 1], cmp && ["Grafik siklus", [cmp]], q(r, "#cyFc") && [q(r, "#cyFc").dataset.w, [q(r, "#cyFc")]], cmp && ["Angka siklus", [q(r, ".cmpn")]], ["Kondisi pasar", [full(c[i]), ...g2.children], 1], hist && ["Riwayat fase", [hist, q(r, ":scope > .disclaimer")]]];
    } },
    brief: { root: "bfBody", wins: r => {
      const alt = q(r, ".alt-list"), g = qa(r, ":scope > .bf-grid");
      if (alt) { const f = q(r, ":scope > .foot"); return qa(alt, ":scope > article").map((a, i) => [q(a, "[data-altchart]").dataset.altchart, i ? [a] : [f, a]]); }
      if (q(r, "[data-flow]")) { const rest = [...r.children].filter(e => e !== g[0]); return [...[...g[0].children].map(a => [q(a, "[data-flow]").dataset.flow, [a]]), ["Penerbit & skor", rest, 1]]; }
      return g.length < 2 ? null : [["Harga & skor", [...g[0].children, full(q(r, ".risk-box"))], 1], ["Kabar pasar", [...g[1].children, full(q(r, ":scope > details"))], 1]];
    } },
    tech: { root: "tkBody", wins: r => {
      const g = qa(r, ":scope > .bf-grid"), a = qa(r, ":scope > article"); if (g.length < 3) return null;
      return [["Chart", [q(r, ":scope > .mstats"), a[0]]], ["Elliott & EMA", [...g[0].children], "c2 lw"], ["Level & skenario", [a[1], ...g[2].children, ...g[1].children], 1]];
    } },
    fund: { root: "fundBox", wins: r => {
      const g = q(r, ":scope > .bf-grid"); if (!g) return null; const c = [...g.children], end = document.createElement("div"); end.className = "view"; end.append(...qa(r, ":scope > details, :scope > .disclaimer"));
      return [["Ringkasan", [full(q(r, ":scope > .panel")), full(q(r, ":scope > .fbar")), ...c.slice(0, 4)], 1], ["Coin lain", [...c.slice(4), end], 1]];
    } },
    alts: { root: "altsBox", wins: r => {
      const p = qa(r, ":scope > .panel"); if (p.length < 3) return null;
      const near = document.createElement("article"), rest = qa(p[2], ":scope > .k, :scope > .tbl, :scope > details"); near.className = "panel"; near.append(...rest);
      return [["Harga", [p[0]]], ["TVL & pendapatan", [p[1]]], ["Jadwal unlock", [p[2]]], ["Unlock terdekat", [near, q(r, ":scope > .disclaimer")]]];
    } },
    whale: { root: "v-whale", wins: r => { const s = qa(r, ":scope > .sec-h"); return [["Posisi per coin", [q(r, ":scope > .panel"), s[0], q(r, "#hlCoins")]], ["Aktivitas", [s[1], q(r, "#hlEvents")]], ["Wallet", [s[2], q(r, "#hlSeg"), q(r, ":scope > .fbar"), q(r, "#hlList")]]]; } }
  };
  function layout(v) {
    const P = PLAN[v], r = P && document.getElementById(P.root); if (!r || !on() || q(r, ":scope > .win")) return;
    const ws = P.wins(r); if (!ws) return;
    const old = [...r.children], made = ws.filter(Boolean).map(([name, els, cols]) => { const s = document.createElement("section"); s.className = "win" + (cols ? " " + (cols === 1 ? "c2" : cols) : ""); s.dataset.w = name; s.append(...els.filter(Boolean)); return s; });
    // whatever the plan did not name stays visible in the last window; emptied grids go
    made[made.length - 1].append(...old.filter(e => e.parentNode === r && (e.children.length || e.textContent.trim())));
    r.replaceChildren(...made);
    document.dispatchEvent(new CustomEvent("fold", { detail: v }));
  }
  const wins = () => (on() && PLAN[VIEW] ? qa(document.getElementById(PLAN[VIEW].root), ":scope > .win") : []);
  let key = "";
  function chips() {
    const ws = wins(), k = ws.length > 1 ? VIEW + "|" + ws.map(w => w.dataset.w).join("|") : "";
    if (k !== key) { key = k; bar.hidden = !k; bar.innerHTML = k ? ws.map((w, i) => `<button type="button" data-win="${i}">${esc(w.dataset.w)}</button>`).join("") : ""; bar.scrollLeft = 0; const was = H; if (size() !== was) document.dispatchEvent(new Event("foldsize")); }
    mark();
  }
  let cur = -1, st = 0, was = innerHeight, wide = innerWidth;
  function mark() {
    if (innerWidth !== wide) return; // being folded: settle() puts the reader back on this window first
    const ws = wins(); if (ws.length < 2) return;
    const y = head.offsetHeight + h() * 0.35, end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && scrollY > 0;
    let i = end ? ws.length - 1 : 0; if (!end) ws.forEach((w, k) => { if (w.getBoundingClientRect().top <= y) i = k; });
    const bs = bar.children; if (!bs[i] || (i === cur && bs[i].hasAttribute("aria-current"))) return;
    cur = i; [...bs].forEach((b, k) => (k === i ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
    bar.scrollTo({ left: bs[i].offsetLeft - (bar.clientWidth - bs[i].offsetWidth) / 2, behavior: "smooth" });
  }
  function size() { const s = document.documentElement.style; H = Math.max(300, innerHeight - head.offsetHeight - nav.offsetHeight - 12); s.setProperty("--top", head.offsetHeight + "px"); s.setProperty("--win", H + "px"); return H; }
  // after the address bar appeared or left: refit the windows and stay on the one being read
  function settle() {
    if (innerHeight === was && innerWidth === wide) return; const turned = innerWidth !== wide; was = innerHeight; wide = innerWidth;
    const w = wins()[cur], near = w && cur > 0 && (turned || Math.abs(w.getBoundingClientRect().top - head.offsetHeight - 6) < 110);
    size(); document.dispatchEvent(new Event("foldsize"));
    if (near && w.isConnected) window.scrollTo({ top: w.getBoundingClientRect().top + scrollY - head.offsetHeight - 6, behavior: "instant" });
  }
  const later = () => { clearTimeout(st); st = setTimeout(settle, 260); };
  bar.addEventListener("click", e => { const b = e.target.closest("[data-win]"); if (!b) return; const w = wins()[+b.dataset.win]; if (w) window.scrollTo({ top: +b.dataset.win ? w.getBoundingClientRect().top + scrollY - head.offsetHeight - 6 : 0, behavior: "smooth" }); });
  let raf = 0; addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; mark(); }); if (innerHeight !== was) later(); }, { passive: true });
  addEventListener("resize", later);
  for (const v in PLAN) {
    const r = document.getElementById(PLAN[v].root);
    if (r.id.startsWith("v-")) layout(v);      // fixed markup: group once
    else new MutationObserver(() => { layout(v); if (v === VIEW) chips(); }).observe(r, { childList: true });
  }
  // the desktop layout needs the original order again: rebuilding the page is the simplest way back
  mq.addEventListener("change", () => location.reload());
  size();
  return { on, two, h, chips };
})();
