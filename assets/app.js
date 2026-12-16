// SIGAP (Sistem Informasi Gambaran Prioritas) Kesejahteraan — front-end tanpa framework (ringan, tanpa build).
// Data: data/indikator_provinsi.json, data/indikator_kabkota.json (BPS), data/direktori_solusi.json (link dicek manual).
// Peta: data/peta_provinsi.json & data/peta_kabkota.json = path SVG siap pakai (dibuat oleh tools/bangun_peta.py).

import * as maskot from "./maskot.js";
import { xlsx, ST } from "./xlsx.js";

const DIMS = [
  { key: "ekonomi", label: "Ekonomi", color: "#F2B84B" },
  { key: "pendidikan", label: "Pendidikan", color: "#5A5FD1" },
  { key: "kesehatan", label: "Kesehatan", color: "#3FB37F" },
  { key: "rumah", label: "Rumah", color: "#F26B4B" },
  { key: "kerja", label: "Kerja", color: "#9AA0EE" },
];
const KAB_DIMS = DIMS.filter((d) => d.key !== "kesehatan");
const PULAU = {
  "Sumatera": ["ACE", "SUT", "SUB", "RIA", "JAM", "SUS", "BKL", "LPG", "BBL", "KRI"],
  "Jawa": ["DKI", "JBR", "JTG", "DIY", "JTM", "BTN"],
  "Bali & Nusa Tenggara": ["BAL", "NTB", "NTT"],
  "Kalimantan": ["KBR", "KTG", "KSL", "KTM", "KTR"],
  "Sulawesi": ["SLU", "STG", "SLS", "SRA", "GOR", "SBR"],
  "Maluku": ["MAL", "MUT"],
  "Papua": ["PBR", "PBD", "PPA", "PSL", "PTG", "PPG"],
};
const CATS = [
  // warna kondisi: merah = paling perlu perhatian, hijau = paling baik
  { key: "st", label: "Sangat tinggi", fill: "#D9483B" },
  { key: "t", label: "Tinggi", fill: "#F08C3C" },
  { key: "s", label: "Sedang", fill: "#F4C542" },
  { key: "r", label: "Rendah", fill: "#6DBE6E" },
];
const ICON = {
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  no: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="11" height="11"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
};

// ---------- utilitas ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v, d = 2) => v == null || Number.isNaN(v) ? "NA" : Number(v).toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
const dec = (k) => (k === "p1" ? 3 : 2);
const safeUrl = (u) => /^https:\/\/[^\s"'<>]+$/i.test(u || "") ? u : null;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });

const S = {
  meta: null, kab: null, dir: null, rows: [], byKode: {}, kabRows: [], kabIndex: {},
  weights: loadWeights(), pulau: "Semua", lensa: "indeks", sel: null, selKab: null, level: "prov", solDim: null,
  rankMode: "prov", rankProv: "ALL", rankQuery: "", insTab: "insight", solTab: "program", docTab: "dataset",
  sort: { key: "rank", dir: 1 }, kabSort: { key: "rankNas", dir: 1 },
};
function loadWeights() {
  try {
    const w = JSON.parse(localStorage.getItem("ppk-bobot"));
    if (w && DIMS.every((d) => typeof w[d.key] === "number")) return w;
  } catch {}
  return Object.fromEntries(DIMS.map((d) => [d.key, 20]));
}

// ---------- perhitungan indeks ----------
function normalizer(items, ind) {
  const vals = items.map((p) => p[ind.key]).filter((v) => v != null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return (v) => {
    if (v == null) return null;
    const t = hi === lo ? 0 : (v - lo) / (hi - lo);
    return 100 * (ind.arah === "naik_buruk" ? t : 1 - t);
  };
}
function scoreAll(items, indikator, dims, weights) {
  const norm = Object.fromEntries(indikator.map((i) => [i.key, normalizer(items, i)]));
  return items.map((p) => {
    const dim = {};
    for (const d of dims) {
      const xs = indikator.filter((i) => i.dimensi === d.key).map((i) => norm[i.key](p[i.key])).filter((v) => v != null);
      dim[d.key] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    }
    const used = dims.filter((d) => dim[d.key] != null);
    const tw = used.reduce((a, d) => a + weights[d.key], 0) || 1;
    const indeks = used.reduce((a, d) => a + dim[d.key] * weights[d.key], 0) / tw;
    const lemah = used.reduce((a, d) => (dim[d.key] > dim[a.key] ? d : a), used[0]).key;
    return { ...p, dim, indeks, lemah };
  });
}
function recompute() {
  const rows = scoreAll(S.meta.provinsi, S.meta.indikator, DIMS, S.weights).sort((a, b) => b.indeks - a.indeks);
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.cat = r.rank <= 10 ? CATS[0] : r.rank <= 19 ? CATS[1] : r.rank <= 29 ? CATS[2] : CATS[3];
    r.pulau = Object.keys(PULAU).find((k) => PULAU[k].includes(r.kode));
  });
  S.rows = rows;
  S.byKode = Object.fromEntries(rows.map((r) => [r.kode, r]));
  const kab = scoreAll(S.kab.kabkota, S.kab.indikator, KAB_DIMS, S.weights).sort((a, b) => b.indeks - a.indeks);
  kab.forEach((r, i) => { r.rankNas = i + 1; r.cat = CATS[Math.min(3, Math.floor((i / kab.length) * 4))]; r.id = r.prov + "-" + r.no; });
  const per = {};
  kab.forEach((r) => (per[r.prov] ??= []).push(r));
  Object.values(per).forEach((list) => list.forEach((r, i) => (r.rankProv = i + 1)));
  S.kabRows = kab;
  S.kabIndex = Object.fromEntries(kab.map((k) => [k.id, k]));
}
const visible = () => S.rows.filter((r) => S.pulau === "Semua" || r.pulau === S.pulau);
const kabOf = (kode) => S.kabRows.filter((k) => k.prov === kode);
const kabById = (id) => S.kabIndex[id];
const dimMeta = (k) => DIMS.find((d) => d.key === k);
const catBadge = (c) => `<span class="cat cat-${c.key}">${c.label}</span>`;
const dimChip = (k) => { const d = dimMeta(k); return `<span class="chip"><i style="background:${d.color}"></i>${d.label}</span>`; };
const worse = (ind, v, ref) => (ind.arah === "naik_buruk" ? v > ref : v < ref);
function indRow(ind, label, v, ref, unit) {
  const d = dec(ind.key), [nama, ket] = NAMA_MUDAH[ind.key] || [label, ""];
  const sub = ket;
  if (v == null) return `<li><span class="ic">–</span><span class="lbl">${esc(nama)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b class="num">NA</b><span class="ref">data tidak tersedia</span></li>`;
  const bad = worse(ind, v, ref.v), same = Math.abs(v - ref.v) < 1e-9;
  const kata = same ? "sama dengan" : bad ? "lebih buruk dari" : "lebih baik dari";
  return `<li class="${bad ? "bad" : "good"}" title="Sumber: ${esc(ind.sumber)}"><span class="ic">${bad ? ICON.no : ICON.ok}</span><span class="lbl">${esc(nama)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b class="num">${fmt(v, d)}${esc(unit)}</b><span class="ref num ${bad ? "cmp-bad" : "cmp-good"}"><b>${kata}</b> ${ref.label} (${fmt(ref.v, d)}${esc(unit)})</span></li>`;
}
function median(a) { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function refValue(ind) {
  const n = S.meta.nasional[ind.key];
  return n != null ? { v: n, label: "nasional" } : { v: median(S.meta.provinsi.map((p) => p[ind.key])), label: "median provinsi" };
}
function kabRef(ind) {
  const vals = S.kab.kabkota.map((k) => k[ind.key]).filter((v) => v != null);
  return ind.key === "miskin" ? { v: S.meta.nasional.miskin, label: "nasional" } : { v: median(vals), label: "median kab/kota" };
}
function pearson(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}
const NAMA_MUDAH = {
  miskin: ["Penduduk miskin", "persen penduduk di bawah garis kemiskinan"],
  p1: ["Seberapa jauh warga miskin dari garis kemiskinan", "indeks kedalaman kemiskinan; makin besar makin jauh"],
  rls: ["Rata-rata lama sekolah", "penduduk umur 15 tahun ke atas"],
  aps1618: ["Remaja 16–18 tahun yang masih sekolah", "angka partisipasi sekolah"],
  tanpa_jaminan: ["Penduduk tanpa jaminan kesehatan", "tidak punya BPJS atau asuransi"],
  imunisasi: ["Anak 12–23 bulan dengan imunisasi dasar lengkap", ""],
  rlh: ["Rumah tangga yang tinggal di rumah layak huni", ""],
  air_minum: ["Rumah tangga dengan air minum layak", ""],
  miskin_formal: ["Warga miskin yang bekerja di sektor formal", "punya gaji tetap, bukan kerja serabutan"],
};
const ARAH_TXT = (ind) => (ind.arah === "naik_buruk" ? "makin kecil makin baik" : "makin besar makin baik");
const KAB_LABEL = { miskin: "Penduduk miskin", p1: "Kedalaman kemiskinan", miskin_sma: "Penduduk miskin lulus ≥SMA", aps1315_miskin: "Anak miskin usia 13–15 yang sekolah", air_minum_miskin: "Penduduk miskin dengan air minum layak", sanitasi_miskin: "Penduduk miskin dengan sanitasi layak", miskin_formal: "Penduduk miskin bekerja formal" };

// ======================================================================
// PETA: path siap pakai, zoom/geser halus, cubit (pinch) di HP
// ======================================================================
const MAP = { k: 1, tx: 0, ty: 0, W: 1000, H: 380, svg: null, vp: null, gKab: null, gMk: null, centers: {}, kabState: "none", anim: 0 };
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v);
  if (parent) parent.appendChild(e);
  return e;
};
async function loadMap() {
  try {
    const m = await getJSON("data/peta_provinsi.json");
    MAP.W = m.W; MAP.H = m.H;
    const svg = el("svg", { viewBox: `0 0 ${m.W} ${m.H}`, role: "img", "aria-label": "Peta indeks prioritas kesejahteraan Indonesia" });
    MAP.vp = el("g", {}, svg);
    MAP.gKab = el("g", { id: "kabLayer" }, MAP.vp);
    for (const p of m.prov) {
      MAP.centers[p.kode] = p.c;
      const path = el("path", { d: p.d, class: "prov", tabindex: "0", role: "button", "aria-label": S.byKode[p.kode].nama }, MAP.vp);
      path.dataset.kode = p.kode;
    }
    MAP.gMk = el("g", { id: "markers" }, svg);
    MAP.svg = svg;
    $("#mapLoading").remove();
    $("#mapWrap").prepend(svg);
    bindMap($("#mapWrap"), svg);
    paintMap();
    if (S.level === "kab") loadKabMap();
  } catch (e) {
    $("#mapLoading").textContent = "Peta tidak bisa dimuat. Data tetap ada di menu Ranking.";
    console.error(e);
  }
}
async function loadKabMap() {
  if (MAP.kabState !== "none" || !MAP.svg) return;
  MAP.kabState = "loading";
  $("#levelNote").textContent = "Memuat 514 kab/kota…";
  try {
    const m = await getJSON("data/peta_kabkota.json");
    const frag = document.createDocumentFragment();
    for (const k of m.kab) {
      if (!S.kabIndex[k.id]) continue;
      const p = el("path", { d: k.d, class: "kab" });
      p.dataset.kab = k.id;
      frag.appendChild(p);
    }
    MAP.gKab.appendChild(frag);
    MAP.kabState = "ready";
    $("#levelNote").textContent = "";
    paintMap();
    if (S.level === "kab" && S.sel) zoomToProv(S.sel);
  } catch (e) {
    MAP.kabState = "none";
    $("#levelNote").textContent = "Peta kab/kota gagal dimuat.";
    console.error(e);
  }
}
function setLevel(level) {
  S.level = level;
  $$("#levelSeg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.level === level));
  if (level === "kab" && S.lensa === "kesehatan") S.lensa = "indeks";
  renderLens();
  if (level === "kab") { loadKabMap(); if (MAP.kabState === "ready" && S.sel) zoomToProv(S.sel); }
  else { S.selKab = null; resetZoom(); renderDashboard(); }
  paintMap();
}
const kabMode = () => S.level === "kab" && MAP.kabState === "ready";
const lensValue = (x) => (S.lensa === "indeks" ? x.indeks : x.dim[S.lensa]);
function fillFor(x, isKab) {
  if (S.lensa === "indeks") return x.cat.fill;
  const v = x.dim[S.lensa];
  if (v == null) return "#EEF3EB";
  return v >= 75 ? CATS[0].fill : v >= 50 ? CATS[1].fill : v >= 25 ? CATS[2].fill : CATS[3].fill;
}
function paintMap() {
  if (!MAP.svg) return;
  const km = kabMode();
  for (const p of $$(".prov", MAP.svg)) {
    const r = S.byKode[p.dataset.kode];
    p.style.fill = km ? "transparent" : fillFor(r);
    p.classList.toggle("outline", km);
    p.classList.toggle("dim", !km && S.pulau !== "Semua" && r.pulau !== S.pulau);
    p.classList.toggle("sel", r.kode === S.sel);
  }
  MAP.gKab.style.display = km ? "" : "none";
  if (km) {
    const inPulau = (prov) => S.pulau === "Semua" || PULAU[S.pulau].includes(prov);
    for (const p of MAP.gKab.children) {
      const k = S.kabIndex[p.dataset.kab];
      p.style.fill = fillFor(k, true);
      p.classList.toggle("dim", !inPulau(k.prov));
      p.classList.toggle("sel", k.id === S.selKab);
    }
    const sel = S.selKab && MAP.gKab.querySelector(`[data-kab="${S.selKab}"]`);
    if (sel) MAP.gKab.appendChild(sel);
  }
  drawMarkers();
  const lbls = S.lensa === "indeks" ? (km ? ["Kuartil teratas", "Kuartil 2", "Kuartil 3", "Kuartil terbawah"] : CATS.map((c) => c.label)) : ["≥ 75", "50–75", "25–50", "< 25"];
  $("#mapLegend").innerHTML = lbls.map((t, i) => `<span><i style="background:${CATS[i].fill}"></i>${t}</span>`).join("");
}
// Penanda digambar di luar grup zoom, jadi ukurannya tetap dan cukup digeser saat zoom.
function drawMarkers() {
  const g = MAP.gMk;
  if (!g) return;
  g.innerHTML = "";
  if (kabMode()) return;
  const vis = visible();
  for (const r of vis) {
    const c = MAP.centers[r.kode];
    if (!c) continue;
    const d = el("circle", { r: 2.8, class: "map-dot" + (r.cat.key === "st" ? " warn" : "") }, g);
    d.dataset.at = r.kode;
  }
  const list = [...new Set([...vis.slice(0, 3).map((r) => r.kode), S.sel].filter(Boolean))];
  for (const kode of list) {
    const r = S.byKode[kode];
    if (!MAP.centers[kode]) continue;
    const active = kode === S.sel;
    const grp = el("g", {}, g);
    grp.dataset.at = kode;
    if (active) { el("circle", { r: 26, class: "marker-glow" }, grp); el("circle", { r: 19, fill: "rgba(126,211,33,.18)" }, grp); }
    el("circle", { r: 12, class: "marker-ring" }, grp);
    el("text", { "text-anchor": "middle", y: 4, class: "marker-num" }, grp).textContent = r.rank;
    if (active) {
      const left = MAP.centers[kode][0] > MAP.W * 0.7;
      el("text", { x: left ? -17 : 17, y: 4, "text-anchor": left ? "end" : "start", class: "marker-label" }, grp).textContent = `${r.nama} · ${fmt(r.indeks, 1)}`;
    }
  }
  placeMarkers();
}
function placeMarkers() {
  if (!MAP.gMk) return;
  for (const n of MAP.gMk.children) {
    const [x, y] = MAP.centers[n.dataset.at];
    n.setAttribute("transform", `translate(${(x * MAP.k + MAP.tx).toFixed(1)},${(y * MAP.k + MAP.ty).toFixed(1)})`);
  }
}
function clampView() {
  const m = 0.35;
  MAP.k = Math.min(12, Math.max(1, MAP.k));
  MAP.tx = Math.min(MAP.W * m, Math.max(MAP.W * (1 - MAP.k) - MAP.W * m, MAP.tx));
  MAP.ty = Math.min(MAP.H * m, Math.max(MAP.H * (1 - MAP.k) - MAP.H * m, MAP.ty));
  if (MAP.k === 1) { MAP.tx = Math.max(-MAP.W * 0.05, Math.min(MAP.W * 0.05, MAP.tx)); MAP.ty = Math.max(-MAP.H * 0.05, Math.min(MAP.H * 0.05, MAP.ty)); }
}
function applyTransform() {
  if (!MAP.vp) return;
  MAP.vp.setAttribute("transform", `translate(${MAP.tx.toFixed(2)},${MAP.ty.toFixed(2)}) scale(${MAP.k.toFixed(4)})`);
  MAP.svg.style.setProperty("--k", MAP.k);
  placeMarkers();
}
function animateTo(k, tx, ty, dur = 320) {
  cancelAnimationFrame(MAP.anim);
  const from = { k: MAP.k, tx: MAP.tx, ty: MAP.ty };
  const to = (() => { const s = { ...MAP }; MAP.k = k; MAP.tx = tx; MAP.ty = ty; clampView(); const t = { k: MAP.k, tx: MAP.tx, ty: MAP.ty }; Object.assign(MAP, { k: s.k, tx: s.tx, ty: s.ty }); return t; })();
  if (reduceMotion) { Object.assign(MAP, to); applyTransform(); return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - (1 - p) ** 3;
    MAP.k = from.k + (to.k - from.k) * e; MAP.tx = from.tx + (to.tx - from.tx) * e; MAP.ty = from.ty + (to.ty - from.ty) * e;
    applyTransform();
    if (p < 1) MAP.anim = requestAnimationFrame(step);
  };
  MAP.anim = requestAnimationFrame(step);
}
function zoomAt(f, cx = MAP.W / 2, cy = MAP.H / 2, animate = true) {
  const k = Math.min(12, Math.max(1, MAP.k * f));
  const tx = cx - (cx - MAP.tx) * (k / MAP.k), ty = cy - (cy - MAP.ty) * (k / MAP.k);
  if (animate) animateTo(k, k === 1 ? 0 : tx, k === 1 ? 0 : ty);
  else { cancelAnimationFrame(MAP.anim); MAP.k = k; MAP.tx = tx; MAP.ty = ty; clampView(); applyTransform(); }
}
function zoomToProv(kode) {
  const p = MAP.svg && MAP.svg.querySelector(`.prov[data-kode="${kode}"]`);
  if (!p) return;
  const b = p.getBBox(), wb = MAP.svg.getBoundingClientRect();
  // ruang tampil sebenarnya (svg memakai "meet", jadi sisi panjang bisa lebih lega)
  const sc = Math.max(MAP.W / wb.width, MAP.H / wb.height), vw = wb.width * sc, vh = wb.height * sc;
  const k = Math.min(4, Math.max(1, Math.min(vw / (b.width * 2), vh / (b.height * 2))));
  animateTo(k, MAP.W / 2 - (b.x + b.width / 2) * k, MAP.H / 2 - (b.y + b.height / 2) * k, 450);
}
function resetZoom() { if (MAP.vp) animateTo(1, 0, 0); }
function bindMap(wrap, svg) {
  const tip = $("#mapTip"), ptrs = new Map();
  let drag = null, pinch = null, moved = false;
  const box = () => { const b = svg.getBoundingClientRect(); return { b, sc: Math.max(MAP.W / b.width, MAP.H / b.height) }; };
  const toSvg = (x, y) => { const { b, sc } = box(); return [(x - b.left) * sc - (b.width * sc - MAP.W) / 2, (y - b.top) * sc - (b.height * sc - MAP.H) / 2]; };
  const showTip = (e) => {
    if (e.pointerType === "touch" || drag || pinch) return tip.classList.remove("show");
    const kp = e.target.closest(".kab"), p = e.target.closest(".prov");
    if (!kp && !p) return tip.classList.remove("show");
    const lab = S.lensa === "indeks" ? "Indeks" : dimMeta(S.lensa).label, b = wrap.getBoundingClientRect();
    if (kp) {
      const k = kabById(kp.dataset.kab);
      tip.innerHTML = `<b>${esc(k.nama)}</b> · ${esc(S.byKode[k.prov].nama)}<br>${lab} ${fmt(lensValue(k), 1)} · Miskin ${fmt(k.miskin, 1)}%`;
    } else {
      const r = S.byKode[p.dataset.kode];
      tip.innerHTML = `<b>${esc(r.nama)}</b> · #${r.rank}<br>${lab} ${fmt(lensValue(r), 1)} · Miskin ${fmt(r.miskin, 1)}%`;
    }
    tip.style.left = e.clientX - b.left + "px"; tip.style.top = e.clientY - b.top + "px";
    tip.classList.add("show");
  };
  svg.addEventListener("pointerleave", () => tip.classList.remove("show"));
  svg.addEventListener("pointerdown", (e) => {
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    cancelAnimationFrame(MAP.anim);
    if (ptrs.size === 1) { drag = { x: e.clientX, y: e.clientY }; moved = false; }
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const mid = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: MAP.k, ax: (mid[0] - MAP.tx) / MAP.k, ay: (mid[1] - MAP.ty) / MAP.k };
      drag = null; moved = true;
      ptrs.forEach((_, id) => { try { svg.setPointerCapture(id); } catch {} });
    }
  });
  svg.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return showTip(e);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const mid = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      MAP.k = pinch.k * (Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d);
      MAP.k = Math.min(12, Math.max(1, MAP.k));
      MAP.tx = mid[0] - pinch.ax * MAP.k; MAP.ty = mid[1] - pinch.ay * MAP.k;
      clampView(); applyTransform(); return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    if (!moved) { try { svg.setPointerCapture(e.pointerId); } catch {} }
    moved = true; wrap.classList.add("dragging"); tip.classList.remove("show");
    const { sc } = box();
    MAP.tx += dx * sc; MAP.ty += dy * sc; drag.x = e.clientX; drag.y = e.clientY;
    clampView(); applyTransform();
  });
  const end = (e) => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 0) { drag = null; wrap.classList.remove("dragging"); }
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("pointerleave", (e) => { if (!svg.hasPointerCapture?.(e.pointerId)) end(e); });
  svg.addEventListener("click", (e) => {
    if (moved) { moved = false; return; }
    const kp = e.target.closest(".kab");
    if (kp) return selectKab(kp.dataset.kab, false);
    const p = e.target.closest(".prov");
    if (p) select(p.dataset.kode);
  });
  svg.addEventListener("dblclick", (e) => { e.preventDefault(); const [x, y] = toSvg(e.clientX, e.clientY); zoomAt(1.8, x, y); });
  svg.addEventListener("keydown", (e) => { const p = e.target.closest(".prov"); if (p && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(p.dataset.kode); } });
  let wheelAcc = 0, wheelAt = null, wheelRaf = 0;
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    wheelAcc += e.deltaY; wheelAt = toSvg(e.clientX, e.clientY);
    if (!wheelRaf) wheelRaf = requestAnimationFrame(() => {
      zoomAt(Math.exp(-wheelAcc * 0.0018), wheelAt[0], wheelAt[1], false);
      wheelAcc = 0; wheelRaf = 0;
    });
  }, { passive: false });
  $("#zoomIn").onclick = () => zoomAt(1.6);
  $("#zoomOut").onclick = () => zoomAt(1 / 1.6);
  $("#zoomReset").onclick = resetZoom;
}

// ======================================================================
// DASHBOARD
// ======================================================================
function select(kode, point = false) {
  S.sel = kode; S.solDim = null; S.selKab = null;
  renderDashboard();
  if (kabMode()) zoomToProv(kode);
  const r = S.byKode[kode];
  if (point && current === "dashboard") setTimeout(() => maskot.say(`${r.nama}: peringkat ${r.rank} dari 38, paling tertinggal di ${dimMeta(r.lemah).label.toLowerCase()}.`, "peta", { el: MAP.svg?.querySelector(`.prov[data-kode="${kode}"]`) }), kabMode() ? 380 : 0);
}
function selectKab(id, zoom = true, point = false) {
  const k = kabById(id);
  if (!k) return;
  const provChanged = S.sel !== k.prov;
  S.sel = k.prov; S.selKab = id; S.solDim = null;
  if (S.level !== "kab") setLevel("kab");
  renderDashboard();
  if ((zoom || provChanged) && kabMode()) zoomToProv(k.prov);
  if (point && current === "dashboard") setTimeout(() => maskot.say(`${k.nama}: peringkat ${k.rankNas} dari 514 kab/kota, paling tertinggal di ${dimMeta(k.lemah).label.toLowerCase()}.`, "peta", { el: MAP.svg?.querySelector(`.kab[data-kab="${id}"]`) }), 400);
}
function renderLens() {
  $("#lens").innerHTML = [["indeks", "Indeks"], ...DIMS.map((d) => [d.key, d.label])]
    .map(([k, l]) => `<button type="button" data-lens="${k}" aria-pressed="${S.lensa === k}" ${S.level === "kab" && k === "kesehatan" ? "disabled title=\"Tidak ada data kesehatan per kab/kota\"" : ""}>${l}</button>`).join("");
}
function focusItem() {
  const sk = S.selKab && kabById(S.selKab);
  return sk && sk.prov === S.sel ? { kab: true, x: sk, dims: KAB_DIMS } : { kab: false, x: S.byKode[S.sel], dims: DIMS };
}
const dimBarsHtml = (x, dims) => dims.map((d) => `<div class="dimbar ${d.key === x.lemah ? "weak" : ""}"><span>${d.label}</span><span class="track"><i style="width:${x.dim[d.key] ?? 0}%;background:${d.color}"></i></span><span class="num">${fmt(x.dim[d.key], 0)}</span></div>`).join("");
const rankItem = (attr, id, r, nm, v, fill, on) => `<li ${attr}="${id}" class="${on ? "on" : ""}" tabindex="0"><span class="r">${r}</span><span class="nm">${esc(nm)}</span><span class="bar"><i style="width:${v}%;background:${fill}"></i></span><span class="v num">${fmt(v, 1)}</span></li>`;
function renderDashboard() {
  if (!S.sel || !visible().some((r) => r.kode === S.sel)) S.sel = visible()[0].kode;
  const vis = visible(), nat = S.meta.nasional.miskin;
  $("#kpiBad").textContent = vis.filter((r) => r.miskin >= nat).length;
  $("#kpiOk").textContent = vis.filter((r) => r.miskin < nat).length;
  const { kab, x } = focusItem(), pr = S.byKode[S.sel];
  $("#selCard").innerHTML = `
    <div class="card-h"><h2>${kab ? "Kab/Kota Terpilih" : "Provinsi Terpilih"}</h2>${kab ? `<button class="link" type="button" data-back-prov>‹ ${esc(pr.nama)}</button>` : `<span class="when">${esc(pr.pulau)}</span>`}</div>
    <div class="sel-name">${esc(x.nama)}</div>
    <div class="sel-meta">${catBadge(x.cat)}<span class="muted">${kab ? `#${x.rankNas} dari 514` : `#${x.rank} dari 38`} · indeks ${fmt(x.indeks, 1)}</span></div>
    <p class="sel-line">Paling tertinggal: ${dimChip(x.lemah)}</p>
    <div class="sel-actions"><button class="btn soft" type="button" data-view="detail">Detail</button><button class="btn" type="button" data-view="solusi">Solusi ${ICON.arrow}</button></div>`;
  renderGauge(x);
  const list = kabOf(S.sel);
  $("#kabTitle").textContent = `Kab/Kota di ${pr.nama}`;
  $("#kabList").innerHTML = list.map((k) => rankItem("data-kab", k.id, k.rankProv, k.nama, k.indeks, k.cat.fill, k.id === S.selKab)).join("");
  renderDonut(vis);
  paintMap();
}
function renderGauge(x) {
  const v = x.indeks, cx = 65, cy = 68, R = 52;
  const arc = (a0, a1) => {
    const p = (a) => [cx + R * Math.cos(Math.PI * (1 - a)), cy - R * Math.sin(Math.PI * (1 - a))];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 0 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  };
  const segs = [["#7ED321", 0, 0.25], ["#F2C94C", 0.25, 0.5], ["#F58220", 0.5, 0.75], ["#E5484D", 0.75, 1]];
  $("#gauge").innerHTML = `
    <svg viewBox="0 0 130 78" aria-hidden="true">
      ${segs.map(([c, a0, a1]) => `<path d="${arc(a0 + 0.008, a1 - 0.008)}" stroke="${c}" stroke-width="13" fill="none"/>`).join("")}
      <g class="needle" style="transform:rotate(${(v / 100) * 180 - 90}deg)"><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - R + 14}" stroke="#1F3A2C" stroke-width="3" stroke-linecap="round"/></g>
      <circle cx="${cx}" cy="${cy}" r="5" fill="#1F3A2C"/>
    </svg>
    <div><div class="k">${esc(x.nama)}</div><div class="v num">${fmt(v, 1)}</div><div style="margin-top:4px">${catBadge(x.cat)}</div></div>
    <p class="gauge-hint">Skala 0–100. Makin tinggi = makin perlu dibantu.</p>`;
}
function renderDonut(vis) {
  const tot = vis.length, R = 38, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = DIMS.map((d) => ({ d, n: vis.filter((r) => r.lemah === d.key).length })).filter((x) => x.n).map(({ d, n }) => {
    const len = (n / tot) * C;
    const s = `<circle cx="48" cy="48" r="${R}" fill="none" stroke="${d.color}" stroke-width="14" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 48 48)"><title>${d.label}: ${n} provinsi</title></circle>`;
    off += len; return s;
  }).join("");
  $("#donutWhen").textContent = `${tot} provinsi`;
  $("#donut").innerHTML = `<svg viewBox="0 0 96 96" role="img" aria-label="Sebaran dimensi paling tertinggal">${arcs}<text x="48" y="46" text-anchor="middle" class="donut-n">${tot}</text><text x="48" y="60" text-anchor="middle" class="donut-l">provinsi</text></svg>
    <ul class="donut-legend">${DIMS.map((d) => `<li><i style="background:${d.color}"></i>${d.label}<b class="num">${vis.filter((r) => r.lemah === d.key).length}</b></li>`).join("")}</ul>`;
}

// ======================================================================
// DETAIL WILAYAH
// ======================================================================
function renderDetail() {
  const { kab, x, dims } = focusItem(), pr = S.byKode[S.sel];
  $("#fDetProv").value = S.sel;
  $("#detName").textContent = x.nama;
  $("#detBadge").textContent = x.cat.label;
  $("#detSub").innerHTML = kab
    ? `Kab/kota di ${esc(pr.nama)} · #${x.rankNas} dari 514 · ${fmt(x.jumlah_miskin_ribu, 1)} ribu jiwa miskin · <button class="link-inline" type="button" data-back-prov>kembali ke ${esc(pr.nama)}</button>`
    : `Provinsi di ${esc(pr.pulau)} · #${x.rank} dari 38 · ${fmt(x.jumlah_miskin_ribu, 1)} ribu jiwa miskin`;
  const lemah = dimMeta(x.lemah);
  $("#detDim").innerHTML = `
    <div class="card-h"><h2>Skor per Bidang</h2><span class="when">0–100</span></div>
    <div class="det-index"><span class="big num">${fmt(x.indeks, 1)}</span><span class="muted">indeks prioritas</span></div>
    <p class="hint">Makin tinggi skornya, makin <b>tertinggal</b> dan makin perlu dibantu. Paling lemah: <b>${esc(lemah.label.toLowerCase())}</b>.</p>
    <div class="dimbars">${dimBarsHtml(x, dims)}</div>
    ${kab ? '<p class="muted" style="margin:8px 0 0">Data kesehatan per kab/kota tidak tersedia.</p>' : ""}
    <button class="btn block" type="button" data-view="solusi">Solusi ${esc(lemah.label.toLowerCase())} ${ICON.arrow}</button>`;
  const rows = kab
    ? S.kab.indikator.map((ind) => ({ label: KAB_LABEL[ind.key], v: x[ind.key], ref: kabRef(ind), ind, unit: ind.key === "p1" ? "" : "%" }))
    : S.meta.indikator.map((ind) => ({ label: ind.label, v: x[ind.key], ref: refValue(ind), ind, unit: ind.satuan === "%" ? "%" : ind.satuan ? " " + ind.satuan : "" }));
  const nBad = rows.filter((r) => r.v != null && worse(r.ind, r.v, r.ref.v)).length;
  $("#detInd").innerHTML = `
    <div class="card-h"><h2>Data Lengkap</h2><span class="when">dibanding ${kab ? "nasional/median kab-kota" : "nasional"}</span></div>
    <p class="hint"><b>${nBad} dari ${rows.length}</b> angka ${esc(x.nama)} lebih buruk dari ${kab ? "pembanding" : "rata-rata nasional"}. ✕ merah = lebih buruk, ✓ hijau = lebih baik.</p>
    <ul class="ind-rows">${rows.map(({ label, v, ref, ind, unit }) => indRow(ind, label, v, ref, unit)).join("")}</ul>
    <p class="muted" style="margin:8px 0 0">Arahkan kursor ke baris untuk melihat tabel sumber BPS.</p>`;
  const list = kabOf(S.sel);
  $("#detKab").innerHTML = `
    <div class="card-h"><h2>Kab/Kota di ${esc(pr.nama)}</h2><span class="when">${list.length}</span></div>
    <ol class="rank-list scroll-y">${list.map((k) => rankItem("data-kab", k.id, k.rankProv, k.nama, k.indeks, k.cat.fill, k.id === S.selKab)).join("")}</ol>`;
}

// ======================================================================
// RANKING (provinsi + kab/kota) & INSIGHT
// ======================================================================
function sortTable(data, sort, val) {
  return [...data].sort((a, b) => {
    const x = val(a, sort.key), y = val(b, sort.key);
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * sort.dir;
  });
}
const th = (c, sort) => `<th class="${c.num ? "n" : ""}" aria-sort="${sort.key === c.key ? (sort.dir > 0 ? "ascending" : "descending") : "none"}"><button type="button" data-sort="${c.key}">${c.label}${sort.key === c.key ? (sort.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
const ibar = (v) => `<span class="ib"><i style="width:${v}%"></i></span>${fmt(v, 1)}`;
function renderRanking() {
  const kabM = S.rankMode === "kab";
  $$("#rankSeg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.rank === S.rankMode));
  $("#fPulau2").hidden = kabM; $("#fRankProv").hidden = !kabM; $("#rankSearchWrap").hidden = !kabM;
  if (!kabM) {
    const cols = [{ key: "rank", label: "#", num: true }, { key: "nama", label: "Provinsi" }, { key: "indeks", label: "Indeks (0–100)", num: true }, { key: "lemah", label: "Bidang terlemah" }, { key: "miskin", label: "Penduduk miskin (%)", num: true }];
    const data = sortTable(visible(), S.sort, (r, k) => r[k]);
    $("#rankCount").textContent = `${data.length} provinsi`;
    $("#rankTable").innerHTML = `<thead><tr>${cols.map((c) => th(c, S.sort)).join("")}</tr></thead><tbody>${data.map((r) => `
      <tr data-kode="${r.kode}" tabindex="0"><td class="n">${r.rank}</td><td><b>${esc(r.nama)}</b> ${catBadge(r.cat)}</td><td class="n">${ibar(r.indeks)}</td><td>${dimChip(r.lemah)}</td><td class="n">${fmt(r.miskin)}</td></tr>`).join("")}</tbody>`;
  } else {
    const all = S.rankProv === "ALL", q = S.rankQuery.trim().toLowerCase();
    let list = all ? S.kabRows : kabOf(S.rankProv);
    if (q) list = list.filter((k) => k.nama.toLowerCase().includes(q));
    const cols = [{ key: "rankNas", label: "#", num: true }, { key: "nama", label: "Kab/Kota" }, ...(all ? [{ key: "prov", label: "Provinsi" }] : []), { key: "indeks", label: "Indeks (0–100)", num: true }, { key: "lemah", label: "Bidang terlemah" }, { key: "miskin", label: "Penduduk miskin (%)", num: true }];
    const data = sortTable(list, S.kabSort, (r, k) => (k === "prov" ? S.byKode[r.prov].nama : r[k]));
    $("#rankCount").textContent = `${data.length} kab/kota`;
    $("#rankTable").innerHTML = `<thead><tr>${cols.map((c) => th(c, S.kabSort)).join("")}</tr></thead><tbody>${data.map((k) => `
      <tr data-kab="${k.id}" tabindex="0"><td class="n">${k.rankNas}</td><td><b>${esc(k.nama)}</b></td>${all ? `<td class="muted">${esc(S.byKode[k.prov].nama)}</td>` : ""}<td class="n">${ibar(k.indeks)}</td><td>${dimChip(k.lemah)}</td><td class="n">${fmt(k.miskin)}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Tidak ada kab/kota yang cocok.</td></tr>`}</tbody>`;
  }
  renderInsights();
}
function insightData() {
  const R = S.rows, nat = S.meta.nasional, P = S.meta.provinsi, top = R.slice(0, 3);
  const pulauAvg = Object.keys(PULAU).map((k) => { const rs = R.filter((r) => r.pulau === k); return { k, v: rs.reduce((a, r) => a + r.indeks, 0) / rs.length }; }).sort((a, b) => b.v - a.v);
  const sum = (list, key) => list.reduce((a, p) => a + (p[key] || 0), 0);
  const totMiskin = sum(P, "jumlah_miskin_ribu");
  const jawaMiskin = sum(P.filter((p) => PULAU.Jawa.includes(p.kode)), "jumlah_miskin_ribu");
  const papuaMiskin = sum(P.filter((p) => PULAU.Papua.includes(p.kode)), "jumlah_miskin_ribu");
  const rRls = pearson(P.map((p) => p.miskin), P.map((p) => p.rls));
  const rImu = pearson(P.map((p) => p.miskin), P.map((p) => p.imunisasi));
  const jkn = P.filter((p) => p.tanpa_jaminan > 25).sort((a, b) => b.tanpa_jaminan - a.tanpa_jaminan);
  const lemahCount = DIMS.map((d) => ({ d, n: R.slice(0, 10).filter((r) => r.lemah === d.key).length })).sort((a, b) => b.n - a.n);
  const K = S.kab.kabkota.filter((k) => k.miskin != null);
  const kMax = [...K].sort((a, b) => b.miskin - a.miskin)[0], kMin = [...K].sort((a, b) => a.miskin - b.miskin)[0];
  const gaps = Object.keys(S.byKode).map((kode) => {
    const ks = K.filter((k) => k.prov === kode);
    return { kode, ks, gap: Math.max(...ks.map((k) => k.miskin)) - Math.min(...ks.map((k) => k.miskin)) };
  }).sort((a, b) => b.gap - a.gap);
  const g0 = gaps[0], gHi = [...g0.ks].sort((a, b) => b.miskin - a.miskin)[0], gLo = [...g0.ks].sort((a, b) => a.miskin - b.miskin)[0];
  const above = K.filter((k) => k.miskin > nat.miskin).length;
  const insight = [
    [`Prioritas tertinggi: ${top.map((r) => r.nama).join(", ")}`, `Kemiskinan ${top[0].nama} ${fmt(top[0].miskin)}%, sekitar ${fmt(top[0].miskin / nat.miskin, 1)} kali angka nasional. Rata-rata lama sekolahnya ${fmt(top[0].rls)} tahun (nasional ${fmt(nat.rls)}).`],
    [`${above} dari ${K.length} kab/kota di atas angka kemiskinan nasional`, `Tertinggi ${kMax.nama} (${S.byKode[kMax.prov].nama}) ${fmt(kMax.miskin)}%, terendah ${kMin.nama} (${S.byKode[kMin.prov].nama}) ${fmt(kMin.miskin)}%.`],
    [`Ketimpangan dalam provinsi terbesar di ${S.byKode[g0.kode].nama}`, `Dari ${fmt(gLo.miskin)}% (${gLo.nama}) sampai ${fmt(gHi.miskin)}% (${gHi.nama}). Selisihnya ${fmt(g0.gap, 1)} poin persen, padahal masih satu provinsi.`],
    [`${pulauAvg[0].k} tertinggi, ${pulauAvg.at(-1).k} terendah`, `Rata-rata indeks prioritas ${fmt(pulauAvg[0].v, 1)} dibanding ${fmt(pulauAvg.at(-1).v, 1)} (dari 100). Di 10 provinsi teratas, dimensi yang paling sering tertinggal: ${lemahCount[0].d.label.toLowerCase()} (${lemahCount[0].n} provinsi).`],
    [`${fmt((jawaMiskin / totMiskin) * 100, 0)}% penduduk miskin tinggal di Jawa`, `Persentasenya rendah, tapi jumlahnya ${fmt(jawaMiskin / 1000, 2)} juta jiwa. Papua persentasenya tertinggi dengan ${fmt(papuaMiskin / 1000, 2)} juta jiwa.`],
    [`Kemiskinan sejalan dengan pendidikan dan imunisasi`, `Provinsi yang lebih miskin cenderung lama sekolahnya lebih pendek dan imunisasi anaknya lebih rendah (korelasi ${fmt(rRls, 2)} dan ${fmt(rImu, 2)}, skala −1 sampai 1). Ini hubungan, belum tentu sebab-akibat.`],
    [`${jkn.length} provinsi: >25% penduduk tanpa jaminan kesehatan`, `${jkn.slice(0, 3).map((p) => `${p.nama} ${fmt(p.tanpa_jaminan, 1)}%`).join(", ")}. Sebagian bukan provinsi termiskin.`],
    [`Rumah layak huni rendah ≠ miskin`, `DKI Jakarta (${fmt(S.byKode.DKI.rlh)}%) dan Bangka Belitung (${fmt(S.byKode.BBL.rlh)}%) rendah karena banyak atap asbes (Statistik Perumahan 2026, Tabel 2.7).`],
  ];
  const st = R.filter((r) => r.cat.key === "st");
  const lowImu = [...P].sort((a, b) => a.imunisasi - b.imunisasi).slice(0, 3);
  const rek = [
    ["Fokus ke 10 provinsi prioritas sangat tinggi", `${st.map((r) => r.nama).join(", ")}, sesuai dimensi terlemah masing-masing (menu Solusi).`],
    ["Turunkan target sampai kab/kota", `Indeks tertinggi: ${S.kabRows.slice(0, 5).map((k) => k.nama).join(", ")}. Alokasi per kab/kota lebih tepat sasaran.`],
    ["Bedakan strategi Jawa dan Indonesia Timur", "Jawa: perluas bansos dan pelatihan kerja karena jumlah orang miskinnya besar. Papua, Maluku, NTT: bangun layanan dasar (sekolah menengah, imunisasi, air minum, rumah)."],
    ["Perluas JKN-PBI lewat pendataan DTSEN", `Mulai dari provinsi dengan penduduk tanpa jaminan >25% (${jkn.slice(0, 3).map((p) => p.nama).join(", ")}).`],
    ["Kejar imunisasi dasar lengkap", `${lowImu.map((p) => `${p.nama} ${fmt(p.imunisasi, 1)}%`).join(", ")}, jauh di bawah nasional ${fmt(nat.imunisasi)}%.`],
  ];
  return { insight, rek };
}
function renderInsights() {
  const d = insightData(), items = S.insTab === "insight" ? d.insight : d.rek;
  $$("#insTabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.ins === S.insTab));
  $("#insBody").innerHTML = items.map(([h, p], i) => `<div class="insight"><span class="k">${i + 1}</span><div><h3>${esc(h)}</h3><p>${esc(p)}</p></div></div>`).join("")
    + (S.insTab === "rek" ? '<p class="muted">Rekomendasi disusun dari data di dashboard ini, bukan kebijakan resmi.</p>' : '<p class="muted">Dihitung otomatis dari data BPS, ikut berubah saat bobot diubah.</p>');
}

// ======================================================================
// SOLUSI
// ======================================================================
const CARA = {
  ekonomi: ["Siapkan KTP (NIK) dan Kartu Keluarga.", "Cek apakah keluargamu terdaftar penerima bansos di Cek Bansos Kemensos.", "Belum terdata? Minta diusulkan lewat kantor desa/kelurahan atau Dinas Sosial.", "Ada penerima yang tidak layak? Gunakan fitur usul/sanggah atau hubungi Kemensos."],
  pendidikan: ["Siswa SD–SMA/SMK: cek status Program Indonesia Pintar memakai NISN dan NIK.", "Belum terdaftar? Tanyakan operator atau wali kelas, karena usulan PIP lewat sekolah.", "Mau kuliah: buat akun KIP Kuliah sebelum ikut seleksi masuk perguruan tinggi.", "Ke kampus keagamaan negeri: gunakan KIP Kuliah Kemenag."],
  kesehatan: ["Cek kepesertaan BPJS Kesehatan lewat situs resmi atau Care Center 165.", "Tidak mampu bayar iuran? Minta Dinas Sosial mengusulkanmu sebagai peserta PBI.", "Bawa anak 0–23 bulan ke posyandu atau puskesmas untuk imunisasi dasar lengkap.", "Butuh informasi kesehatan? Hubungi HALO Kemenkes."],
  rumah: ["Program Bedah Rumah (dulu BSPS) membantu perbaikan rumah tidak layak huni milik sendiri.", "Ajukan lewat kantor desa/kelurahan; usulan diverifikasi pemerintah daerah.", "Tanyakan program rumah, air minum, dan sanitasi ke dinas perumahan setempat."],
  kerja: ["Buat akun SIAPkerja, satu akun untuk semua layanan Kemnaker.", "Cari lowongan kerja di KarirHub.", "Ikut pelatihan atau sertifikasi lewat SkillHub, termasuk di Balai Latihan Kerja.", "Lulusan baru: cari program magang di MagangHub.", "Tanyakan bursa kerja dan pelatihan daerah ke Dinas Tenaga Kerja."],
};
const DINAS_LABEL = { dinsos: "Dinas Sosial", disdik: "Dinas Pendidikan", dinkes: "Dinas Kesehatan", perkim: "Dinas Perumahan & Permukiman", naker: "Dinas Tenaga Kerja" };
const linkBtn = (u, label = "Buka situs") => { const url = safeUrl(u); return url ? `<a class="btn soft sm" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ${ICON.ext}</a>` : ""; };
const linkA = (u) => { const url = safeUrl(u); return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https:\/\//, ""))} ${ICON.ext}</a>` : ""; };
function svcRow(s) {
  const warn = /konfirmasi|menolak|tutup|maintenance/i.test(s.status || "");
  return `<div class="svc"><div><h4>${esc(s.layanan)}</h4><p>${esc(s.fungsi)}</p>${s.kontak ? `<p class="muted">${esc(s.kontak)}</p>` : ""}${warn ? `<span class="tag warn">${esc(s.status)}</span>` : ""}</div>${linkBtn(s.link)}</div>`;
}
function renderSolusi() {
  const r = S.byKode[S.sel];
  const dims = [...DIMS].sort((a, b) => r.dim[b.key] - r.dim[a.key]);
  if (!S.solDim) S.solDim = dims[0].key;
  const dk = S.solDim, D = dimMeta(dk);
  $("#solProvName").textContent = r.nama;
  $("#fSolProv").value = r.kode;
  $("#dimTabs").innerHTML = dims.map((d, i) => `<button class="tab" role="tab" type="button" aria-selected="${d.key === dk}" data-dim="${d.key}"><i style="background:${d.color}"></i>${d.label} <span class="num">${fmt(r.dim[d.key], 0)}</span>${i === 0 ? " ★" : ""}</button>`).join("");
  const why = S.meta.indikator.filter((i) => i.dimensi === dk).map((ind) => {
    return indRow(ind, ind.label, r[ind.key], refValue(ind), ind.satuan === "%" ? "%" : ind.satuan ? " " + ind.satuan : "");
  }).join("");
  const kabInd = { ekonomi: "miskin", pendidikan: "miskin_sma", rumah: "sanitasi_miskin", kerja: "miskin_formal" }[dk];
  let kabNote = "";
  if (kabInd) {
    const ki = S.kab.indikator.find((i) => i.key === kabInd);
    const ks = kabOf(r.kode).filter((k) => k[kabInd] != null).sort((a, b) => (ki.arah === "naik_buruk" ? b[kabInd] - a[kabInd] : a[kabInd] - b[kabInd])).slice(0, 3);
    kabNote = `<h3 class="sub">Kab/kota yang paling perlu</h3><p class="hint">Diukur dari <b>${esc((KAB_LABEL[kabInd] || ki.label).toLowerCase())}</b> (${ARAH_TXT(ki)}), jadi yang paling atas angkanya paling ${ki.arah === "naik_buruk" ? "besar" : "kecil"}.</p><ol class="plain">${ks.map((k) => `<li><span>${esc(k.nama)}</span><b class="num">${fmt(k[kabInd], 1)}%</b></li>`).join("")}</ol>`;
  }
  $("#solWhy").innerHTML = `
    <div class="card-h"><h2>Kenapa ${esc(D.label.toLowerCase())}?</h2><span class="when">skor ${fmt(r.dim[dk], 0)}/100</span></div>
    <p class="hint">Skor ${esc(D.label.toLowerCase())} ${esc(r.nama)}: <b>${fmt(r.dim[dk], 0)} dari 100</b> (makin tinggi makin tertinggal). Ini angka-angka penyebabnya:</p>
    <ul class="ind-rows">${why}</ul>${kabNote}`;
  const prov = S.dir.provinsi.find((p) => p.kode === r.kode) || {};
  const jenis = S.dir.dinasMenurutDimensi[dk];
  $$("#solTabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.sol === S.solTab));
  $("#solTabs [data-sol=program]").textContent = dk === "kerja" ? "Loker & pelatihan" : "Program bantuan";
  let body = "";
  if (S.solTab === "program") body = S.dir.nasional.filter((s) => s.dimensi === dk).map(svcRow).join("");
  if (S.solTab === "cara") body = `<ol class="steps big">${CARA[dk].map((t) => `<li>${esc(t)}</li>`).join("")}</ol><div class="note">Semua program ini gratis. Jangan beri NIK, foto KTP, atau uang ke pihak yang mengaku bisa “meloloskan” bantuan.</div>`;
  if (S.solTab === "kontak") body = `
    <div class="svc"><div><h4>${esc(DINAS_LABEL[jenis])} Prov. ${esc(r.nama)}</h4><p>${safeUrl(prov[jenis]) ? "Situs resmi dinas provinsi." : "Situs dinas belum ditemukan, gunakan portal provinsi."}</p></div>${linkBtn(prov[jenis])}</div>
    <div class="svc"><div><h4>Portal Pemerintah Provinsi</h4>${prov.catatan ? `<p>${esc(prov.catatan)}</p>` : "<p>Informasi dan kontak pemprov.</p>"}</div>${linkBtn(prov.portal)}</div>
    ${S.dir.nasional.filter((s) => s.dimensi === "umum").map(svcRow).join("")}`;
  $("#solBody").innerHTML = body + `<p class="muted" style="margin-top:10px">Link dicek manual ${esc(S.dir.dicek)}. Syarat lengkap selalu cek di situs resmi.</p>`;
}

// ======================================================================
// ASISTEN AI & LAPOR WARGA
// ======================================================================
async function postJSON(url, body) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("Tidak bisa terhubung ke server. Cek koneksi internetmu."); }
  const j = await r.json().catch(() => null);
  if (!j) throw new Error(r.status === 404 || r.status === 501 || r.status === 405 ? "Fitur AI belum aktif di pratinjau ini. Fitur ini berjalan setelah website di-deploy ke Vercel." : `Server mengirim balasan yang tidak dikenal (${r.status}).`);
  if (!r.ok) throw new Error(j.error || `Terjadi kesalahan (${r.status}).`);
  return j;
}
function bindCounter(input, out) { const f = () => (out.textContent = input.value.length); input.addEventListener("input", f); f(); }
function initAsisten() {
  const form = $("#aiForm"), out = $("#aiOut"), btn = $("#aiBtn"), txt = $("#aiText");
  bindCounter(txt, $("#aiCount"));
  $$("[data-contoh]").forEach((b) => b.addEventListener("click", () => { txt.value = b.dataset.contoh; txt.dispatchEvent(new Event("input")); txt.focus(); }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pesan = txt.value.trim();
    if (pesan.length < 10) { out.innerHTML = `<div class="alert err">Ceritakan kondisimu minimal 10 karakter.</div>`; txt.focus(); return; }
    btn.disabled = true; btn.textContent = "Mencari solusi…";
    maskot.say("Sebentar, aku baca ceritamu dulu…", "mikir", { stay: true, el: out });
    out.innerHTML = `<div class="alert info">AI sedang membaca ceritamu…</div>`;
    try {
      const j = await postJSON("/api/asisten", { pesan, provinsi: $("#aiProv").value || undefined });
      if (!j.relevan) { maskot.say("Coba ceritakan lagi soal ekonomi, pendidikan, kesehatan, rumah, atau pekerjaan ya.", "mikir", { el: txt }); out.innerHTML = `<div class="alert info">${esc(j.pesan_tambahan || j.ringkasan || "Ceritakan kebutuhanmu soal ekonomi, pendidikan, kesehatan, rumah, atau pekerjaan.")}</div>`; return; }
      out.innerHTML = `<div class="alert ok">${esc(j.ringkasan)}</div>
        ${j.rekomendasi.map((s) => `<div class="svc"><div><h4>${esc(s.layanan)}</h4><p>${esc(s.alasan)}</p>${s.langkah ? `<p><b>Langkah:</b> ${esc(s.langkah)}</p>` : ""}${s.kontak ? `<p class="muted">${esc(s.kontak)}</p>` : ""}</div>${linkBtn(s.link)}</div>`).join("")}
        ${(j.dinas || []).map((d) => safeUrl(d.link) ? `<div class="svc"><div><h4>${esc(DINAS_LABEL[d.jenis] || "Dinas")} ${j.provinsi ? esc(j.provinsi.nama) : ""}${d.cadangan ? " (portal provinsi)" : ""}</h4></div>${linkBtn(d.link)}</div>` : "").join("")}
        ${j.pesan_tambahan ? `<div class="alert info">${esc(j.pesan_tambahan)}</div>` : ""}
        <p class="muted" style="margin-top:8px">${esc(j.catatan)}</p>`;
      maskot.say(`Ketemu ${j.rekomendasi.length} program yang cocok. Ini daftarnya!`, "jempol", { el: out });
    } catch (err) { out.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; maskot.say("Waduh, ada kendala. Baca pesannya, lalu coba lagi ya.", "mikir", { el: out }); }
    finally { btn.disabled = false; btn.textContent = "Cari solusi"; }
  });
}
function initLapor() {
  const form = $("#lpForm"), out = $("#lpOut"), btn = $("#lpBtn"), txt = $("#lpText");
  bindCounter(txt, $("#lpCount"));
  $("#lpProv").addEventListener("change", (e) => {
    const ks = kabOf(e.target.value).slice().sort((a, b) => a.no - b.no);
    $("#lpKab").innerHTML = `<option value="">${ks.length ? "Tidak disebutkan" : "Pilih provinsi dulu"}</option>` + ks.map((k) => `<option>${esc(k.nama)}</option>`).join("");
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const provinsi = $("#lpProv").value, cerita = txt.value.trim();
    if (!provinsi) { out.innerHTML = `<div class="alert err">Pilih provinsi dulu.</div>`; $("#lpProv").focus(); return; }
    if (cerita.length < 20) { out.innerHTML = `<div class="alert err">Ceritakan kejadiannya minimal 20 karakter.</div>`; txt.focus(); return; }
    btn.disabled = true; btn.textContent = "Mengirim…";
    maskot.say("Aku periksa dulu, data pribadimu kusamarkan…", "mikir", { stay: true, el: out });
    out.innerHTML = `<div class="alert info">AI sedang memeriksa dan menyamarkan data pribadi…</div>`;
    try {
      const j = await postJSON("/api/lapor", { provinsi, kabkota: $("#lpKab").value, cerita });
      out.innerHTML = `${j.darurat_info ? `<div class="alert err"><b>${esc(j.darurat_info)}</b></div>` : ""}
        <div class="alert ok">${esc(j.pesan)}</div>
        <p class="muted">Kategori <b>${esc(j.dimensi)}</b>, urgensi <b>${esc(j.urgensi)}</b>${j.ada_data_pribadi ? ". Data pribadi sudah disamarkan." : "."}</p>
        <div class="copybox" id="lpCopy"></div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn soft" type="button" id="lpCopyBtn">Salin teks</button><a class="btn" href="https://www.lapor.go.id" target="_blank" rel="noopener">Buka LAPOR! ${ICON.ext}</a></div>`;
      $("#lpCopy").textContent = j.teks_untuk_lapor;
      $("#lpCopyBtn").onclick = async () => { try { await navigator.clipboard.writeText(j.teks_untuk_lapor); $("#lpCopyBtn").textContent = "Tersalin ✓"; } catch { $("#lpCopyBtn").textContent = "Salin manual"; } };
      form.reset(); $("#lpCount").textContent = "0";
      loadSuara();
      maskot.say("Terima kasih! Suaramu sudah tercatat. Teksnya bisa kamu salin ke LAPOR!", "sorak", { el: out });
    } catch (err) { out.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; maskot.say("Laporannya belum terkirim. Baca pesannya, lalu coba lagi ya.", "mikir", { el: out }); }
    finally { btn.disabled = false; btn.textContent = "Kirim laporan"; }
  });
}
async function loadSuara() {
  const box = $("#suaraList");
  try {
    const r = await fetch("/api/lapor"), j = await r.json();
    if (!r.ok) throw new Error(j.error);
    $("#suaraBadge").textContent = j.total; $("#suaraBadge").hidden = !j.total;
    const list = j.laporan_disetujui || [];
    box.innerHTML = `<p class="muted">${fmt(j.total, 0)} laporan masuk${j.total_data_contoh ? `, termasuk ${fmt(j.total_data_contoh, 0)} data contoh (bukan laporan asli)` : ""}.</p>` +
      (list.length ? list.map((x) => `<div class="report"><div class="meta"><b>${esc(x.nama_provinsi)}</b>${x.kabkota ? ` · ${esc(x.kabkota)}` : ""} <span class="tag">${esc(x.dimensi)}</span><span class="tag ${x.urgensi === "tinggi" ? "warn" : ""}">urgensi ${esc(x.urgensi)}</span>${x.sumber === "contoh" ? '<span class="tag warn">data contoh</span>' : ""}</div>${esc(x.ringkasan)}</div>`).join("") : `<p class="muted">Belum ada laporan yang lolos moderasi.</p>`);
  } catch {
    box.innerHTML = `<p class="muted">Suara Warga tampil di sini setelah website di-deploy ke Vercel.</p>`;
  }
}

// ======================================================================
// BOBOT & TENTANG DATA
// ======================================================================
function renderWeights() {
  $("#weights").innerHTML = DIMS.map((d) => `<div class="w-row"><label for="w-${d.key}">${d.label}</label><input type="range" id="w-${d.key}" min="0" max="100" step="5" value="${S.weights[d.key]}" data-w="${d.key}"><output id="o-${d.key}"></output></div>`).join("");
  updateWeightOutputs();
}
function updateWeightOutputs() {
  const tot = DIMS.reduce((a, d) => a + S.weights[d.key], 0) || 1;
  DIMS.forEach((d) => ($(`#o-${d.key}`).textContent = fmt((S.weights[d.key] / tot) * 100, 0) + "%"));
  $("#bobotBadge").textContent = DIMS.every((d) => S.weights[d.key] === S.weights.ekonomi) ? "Seimbang" : "Disesuaikan";
}
function renderDoc() {
  const M = S.meta, K = S.kab;
  $$("#docTabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.doc === S.docTab));
  $$(".doc-pane").forEach((p) => (p.hidden = p.dataset.pane !== S.docTab));
  if (S.docTab === "dataset" && !$("#docData").dataset.done) {
    const row = (i, dimLabel) => `<tr><td>${esc(i.label)}${i.satuan ? ` (${esc(i.satuan)})` : ""}</td><td>${esc(dimLabel)}</td><td>${i.arah === "naik_buruk" ? "Tinggi = buruk" : i.arah ? "Rendah = buruk" : "Konteks"}</td><td>${esc(i.sumber)}</td></tr>`;
    $("#docData").innerHTML = `
      <h3>Provinsi (38 wilayah)</h3>
      <table><thead><tr><th>Variabel</th><th>Dimensi</th><th>Arah</th><th>Sumber BPS</th></tr></thead>
      <tbody>${M.indikator.map((i) => row(i, dimMeta(i.dimensi).label)).join("")}${M.konteks.map((i) => row(i, "Konteks")).join("")}</tbody></table>
      <h3>Kab/kota (514 wilayah)</h3>
      <table><thead><tr><th>Variabel</th><th>Dimensi</th><th>Arah</th><th>Sumber BPS</th></tr></thead>
      <tbody>${K.indikator.map((i) => row(i, dimMeta(i.dimensi).label)).join("")}</tbody></table>
      <p class="muted" style="margin-top:6px">${esc(M.catatan)} ${esc(K.catatan)}</p>`;
    $("#docData").dataset.done = "1";
  }
}

// ======================================================================
// NAVIGASI
// ======================================================================
const VIEWS = ["beranda", "dashboard", "detail", "ranking", "solusi", "asisten", "lapor", "metodologi"];
const ALIAS = { kab: "ranking" };
let current = "dashboard";
function show(view, quiet = false) {
  if (ALIAS[view]) { if (view === "kab") S.rankMode = "kab"; view = ALIAS[view]; }
  if (!VIEWS.includes(view)) view = "beranda";
  current = view;
  $$(".view").forEach((v) => v.classList.toggle("is-active", v.id === "view-" + view));
  $$("#nav button").forEach((b) => (b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("#nav").classList.remove("open");
  $("#menuBtn").setAttribute("aria-expanded", "false");
  if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
  renderCurrent();
  window.scrollTo({ top: 0 });
  maskot.onView(view, MASKOT_POSE[view], MASKOT_TOUR[view], quiet);
}
const MASKOT_POSE = { beranda: "sapa", dashboard: "sapa", detail: "yakin", ranking: "jempol", solusi: "peta", asisten: "laptop", lapor: "bendera", metodologi: "mikir" };

// ======================================================================
// BERANDA (landing page)
// ======================================================================
const B = { lv: "prov", pulau: "Semua", lens: "indeks", kabar: 0, prov: null, kabD: null, kabLoading: false };
const lensVal = (x, lens) => (lens === "indeks" ? x.indeks : x.dim[lens]);
const lensFill = (x, lens) => {
  if (lens === "indeks") return x.cat.fill;
  const v = x.dim[lens];
  return v == null ? "#EEF3EB" : v >= 75 ? CATS[0].fill : v >= 50 ? CATS[1].fill : v >= 25 ? CATS[2].fill : CATS[3].fill;
};
const DIM_ICON = {
  ekonomi: '<path d="M3 7h15a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z"/><path d="M3 7l12-4 1 4"/><circle cx="16" cy="13.5" r="1.4"/>',
  pendidikan: '<path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/><path d="M22 9v6"/>',
  kesehatan: '<path d="M12 21s-8-4.6-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.4-8 11-8 11Z"/><path d="M9 12h2l1-2 1.5 4 1-2H17"/>',
  rumah: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  kerja: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
};

/** Pergi ke dashboard lalu pilih provinsi / kab-kota (maskot ikut menunjuk). */
function goPlace(kode, kabId) {
  show("dashboard", true);
  if (kabId) {
    if (S.level !== "kab") setLevel("kab");
    const go = () => (MAP.kabState === "ready" ? selectKab(kabId) : setTimeout(go, 150));
    setTimeout(go, 200);
  } else {
    if (S.level !== "prov") setLevel("prov");
    const go = () => (MAP.svg ? select(kode) : setTimeout(go, 150));
    setTimeout(go, 200);
  }
}

function renderKabar() {
  const list = insightData().insight, n = list.length, k = ((B.kabar % n) + n) % n;
  $("#kabarList").innerHTML = [0, 1, 2].map((i) => {
    const idx = (k + i) % n, [t, d] = list[idx];
    return `<button type="button" class="kabar-item" data-kabar="${idx}" title="${esc(d)}"><span class="tag">Insight ${idx + 1} dari ${n}</span><b>${esc(t)}</b><small>Data BPS 2025–2026</small></button>`;
  }).join("");
}

function renderPulauTabs() {
  $("#pulauTabs").innerHTML = ["Semua", ...Object.keys(PULAU)].map((p) =>
    `<button type="button" role="tab" data-lpulau="${esc(p)}" aria-selected="${B.pulau === p}">${esc(p)}</button>`).join("");
  $$("#lvToggle button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.lv === B.lv));
}

async function ensureKabShapes() {
  if (B.kabD || B.kabLoading) return;
  B.kabLoading = true;
  try { const m = await getJSON("data/peta_kabkota.json"); B.kabD = Object.fromEntries(m.kab.map((k) => [k.id, k.d])); }
  catch (e) { B.kabD = {}; console.error(e); }
  B.kabLoading = false;
  if (current === "beranda" && B.lv === "kab") renderCarousel();
}
function fitShapes(root) {
  root.querySelectorAll("svg[data-fit]").forEach((sv) => {
    const p = sv.querySelector("path");
    try {
      const b = p.getBBox(), pad = Math.max(b.width, b.height) * 0.08;
      sv.setAttribute("viewBox", `${b.x - pad} ${b.y - pad} ${b.width + pad * 2} ${b.height + pad * 2}`);
      sv.removeAttribute("data-fit");
    } catch {}
  });
}
function renderCarousel() {
  const track = $("#carTrack");
  const inPulau = (kode) => B.pulau === "Semua" || PULAU[B.pulau].includes(kode);
  let cards;
  if (B.lv === "prov") {
    if (!B.prov) { track.innerHTML = `<p class="muted">Memuat bentuk wilayah…</p>`; return; }
    cards = S.rows.filter((r) => inPulau(r.kode)).map((r) =>
      card(`data-goprov="${r.kode}"`, B.prov[r.kode], r.cat, `#${r.rank}`, r.nama, `Indeks ${fmt(r.indeks, 1)} · ${r.cat.label}`));
  } else {
    if (!B.kabD) { track.innerHTML = `<p class="muted">Memuat bentuk kab/kota…</p>`; ensureKabShapes(); return; }
    cards = S.kabRows.filter((k) => inPulau(k.prov)).slice(0, 24).map((k) =>
      card(`data-gokab="${k.id}" data-kprov="${k.prov}"`, B.kabD[k.id], k.cat, `#${k.rankNas}`, k.nama, `${S.byKode[k.prov].nama} · indeks ${fmt(k.indeks, 1)}`));
  }
  track.innerHTML = cards.join("");
  track.scrollLeft = 0;
  fitShapes(track);
  function card(attr, d, cat, rank, nama, sub) {
    return `<button type="button" class="pcard" ${attr}><span class="pc-img"><svg data-fit viewBox="0 0 1000 400" aria-hidden="true"><path d="${d || ""}" fill="${cat.fill}"/></svg><i class="pc-rank">${rank}</i><i class="cat cat-${cat.key} pc-cat">${cat.label}</i></span><b>${esc(nama)}</b><small>${esc(sub)}</small></button>`;
  }
}

function renderSekilas() {
  $("#sekilasLens").innerHTML = [["indeks", "Indeks"], ...DIMS.map((d) => [d.key, d.label])]
    .map(([k, l]) => `<button type="button" data-sklens="${k}" aria-pressed="${B.lens === k}">${l}</button>`).join("");
  const box = $("#sekilasMap");
  if (!B.map) { box.innerHTML = `<p class="muted">Memuat peta…</p>`; return; }
  const top = [...S.rows].filter((r) => lensVal(r, B.lens) != null).sort((a, b) => lensVal(b, B.lens) - lensVal(a, B.lens)).slice(0, 5);
  const label = B.lens === "indeks" ? "indeks prioritas" : `dimensi ${dimMeta(B.lens).label.toLowerCase()}`;
  box.style.aspectRatio = `${B.map.W} / ${B.map.H}`;
  box.innerHTML = `<svg viewBox="0 0 ${B.map.W} ${B.map.H}" role="img" aria-label="Peta ${esc(label)} per provinsi">${B.map.prov.map((p) =>
    `<path d="${p.d}" fill="${lensFill(S.byKode[p.kode], B.lens)}" data-goprov="${p.kode}"><title>${esc(S.byKode[p.kode].nama)}</title></path>`).join("")}</svg>${top.map((r, i) => {
    const c = B.map.prov.find((p) => p.kode === r.kode).c;
    return `<button type="button" class="pin" style="left:${(c[0] / B.map.W) * 100}%;top:${(c[1] / B.map.H) * 100}%" data-goprov="${r.kode}" aria-label="${i + 1}. ${esc(r.nama)}">${i + 1}</button>`;
  }).join("")}`;
  $("#sekilasList").innerHTML = top.map((r, i) =>
    `<li><button type="button" data-goprov="${r.kode}"><i>${i + 1}</i><span>${esc(r.nama)}</span><b>${fmt(lensVal(r, B.lens), 1)}</b></button></li>`).join("");
  $("#sekilasNote").textContent = `5 provinsi dengan skor ${label} tertinggi (0–100, makin tinggi makin tertinggal). Sumber: BPS.`;
}

function renderBantu() {
  const count = (k) => S.rows.filter((r) => r.lemah === k).length;
  const dimCards = DIMS.map((d) => `<button type="button" class="bcard" data-gosol="${d.key}">
      <span class="bc-top" style="--c:${d.color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DIM_ICON[d.key]}</svg></span>
      <span class="bc-body"><b>${d.label}</b><small>Dimensi paling tertinggal di ${count(d.key)} provinsi</small><span class="cta">Lihat program ›</span></span></button>`);
  const extra = [
    ["asisten", "laptop", "Tanya Asisten AI", "Ceritakan kondisimu, AI pilihkan program resmi"],
    ["lapor", "bendera", "Lapor Warga", "Laporkan masalah di daerahmu, anonim"],
  ].map(([v, pose, t, d]) => `<button type="button" class="bcard" data-view="${v}"><span class="bc-top mk"><img src="assets/maskot/${pose}.webp" alt="" loading="lazy" height="110"></span><span class="bc-body"><b>${t}</b><small>${d}</small><span class="cta">Buka ›</span></span></button>`);
  $("#bantuTrack").innerHTML = [...dimCards, ...extra].join("");
  updateBantuCount();
}
function updateBantuCount() {
  const t = $("#bantuTrack"), cards = t.children.length, w = t.firstElementChild?.getBoundingClientRect().width || 1;
  $("#bantuCount").textContent = `${Math.min(cards, Math.round(t.scrollLeft / (w + 14)) + 1)} / ${cards}`;
}

function renderBeranda() {
  renderKabar(); renderPulauTabs(); renderCarousel(); renderSekilas(); renderBantu();
}
async function initBeranda() {
  const v = $("#view-beranda");
  v.addEventListener("click", (e) => {
    const t = e.target;
    const kb = t.closest("[data-kabar]");
    if (kb) { S.insTab = "insight"; show("ranking"); return; }
    const gp = t.closest("[data-goprov]");
    if (gp) return goPlace(gp.dataset.goprov);
    const gk = t.closest("[data-gokab]");
    if (gk) return goPlace(gk.dataset.kprov, gk.dataset.gokab);
    const gs = t.closest("[data-gosol]");
    if (gs) { S.solDim = gs.dataset.gosol; show("solusi"); S.solDim = gs.dataset.gosol; renderSolusi(); return; }
    const pl = t.closest("[data-lpulau]");
    if (pl) { B.pulau = pl.dataset.lpulau; renderPulauTabs(); renderCarousel(); return; }
    const lv = t.closest("[data-lv]");
    if (lv) { B.lv = lv.dataset.lv; renderPulauTabs(); renderCarousel(); return; }
    const sk = t.closest("[data-sklens]");
    if (sk) { B.lens = sk.dataset.sklens; renderSekilas(); return; }
  });
  $("#kabarPrev").onclick = () => { B.kabar -= 1; renderKabar(); };
  $("#kabarNext").onclick = () => { B.kabar += 1; renderKabar(); };
  const scrollBy = (el, dir) => el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: reduceMotion ? "auto" : "smooth" });
  $("#carPrev").onclick = () => scrollBy($("#carTrack"), -1);
  $("#carNext").onclick = () => scrollBy($("#carTrack"), 1);
  $("#bantuPrev").onclick = () => scrollBy($("#bantuTrack"), -1);
  $("#bantuNext").onclick = () => scrollBy($("#bantuTrack"), 1);
  $("#bantuTrack").addEventListener("scroll", () => requestAnimationFrame(updateBantuCount), { passive: true });
  $("#heroSearch").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#heroQ").value.trim();
    $("#heroMsg").textContent = "";
    if (!q) return $("#heroQ").focus();
    if (!maskotFind(q)) $("#heroMsg").textContent = `"${q}" belum ketemu. Coba nama lengkapnya, misalnya "Kota Kupang".`;
  });
  try {
    B.map = await getJSON("data/peta_provinsi.json");
    B.prov = Object.fromEntries(B.map.prov.map((p) => [p.kode, p.d]));
  } catch (e) { console.error(e); }
  if (current === "beranda") { renderCarousel(); renderSekilas(); }
}

// ======================================================================
// EKSPOR EXCEL: satu file .xlsx, kolom rapi, angka tetap angka (tidak rusak di Excel Indonesia)
// ======================================================================
const KAB_EXTRA = {
  jumlah_miskin_ribu: ["Jumlah penduduk miskin", "ribu jiwa"],
  p2: ["Indeks keparahan kemiskinan (P2)", ""],
  garis_kemiskinan: ["Garis kemiskinan", "Rp/kapita/bulan"],
  miskin_kurang_sd: ["Penduduk miskin 15+ tidak tamat SD", "%"],
  miskin_sd_smp: ["Penduduk miskin 15+ tamat SD/SMP", "%"],
  aps712_miskin: ["APS 7–12 tahun penduduk miskin", "%"],
  miskin_tidak_bekerja: ["Penduduk miskin 15+ tidak bekerja", "%"],
  miskin_informal: ["Penduduk miskin 15+ bekerja informal", "%"],
  makanan_miskin: ["Porsi pengeluaran untuk makanan, penduduk miskin", "%"],
  makanan_semua: ["Porsi pengeluaran untuk makanan, seluruh penduduk", "%"],
};
const pulauOf = (kode) => Object.keys(PULAU).find((p) => PULAU[p].includes(kode)) || "";
const numStyle = (key, unit) => (key === "garis_kemiskinan" ? ST.int : key === "p1" || key === "p2" ? ST.dec3 : unit === "ribu jiwa" ? ST.dec2 : ST.dec2);
const head = (a) => a.map((v) => ({ v, s: ST.head }));
const num = (v, s = ST.dec2) => ({ v: v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 1e4) / 1e4, s });
const lbl = (label, unit) => (unit ? `${label} (${unit})` : label);

function buildWorkbook() {
  const M = S.meta, K = S.kab, W = S.weights, tw = DIMS.reduce((a, d) => a + W[d.key], 0) || 1;
  const provInd = [...M.indikator, ...M.konteks];
  const dimScore = (x, dims) => dims.map((d) => num(x.dim[d.key], ST.dec1));

  // 1. Provinsi
  const provHead = ["Peringkat", "Kode", "Provinsi", "Pulau", "Kategori prioritas", "Indeks prioritas (0–100)",
    ...DIMS.map((d) => `Skor ${d.label} (0–100)`), "Dimensi paling tertinggal", ...provInd.map((i) => lbl(i.label, i.satuan))];
  const provRows = S.rows.map((r) => [num(r.rank, ST.int), r.kode, r.nama, pulauOf(r.kode), r.cat.label, num(r.indeks, ST.dec1),
    ...dimScore(r, DIMS), dimMeta(r.lemah).label, ...provInd.map((i) => num(r[i.key], numStyle(i.key, i.satuan)))]);
  const nat = M.nasional;
  provRows.push([], ["", "", "Indonesia (nasional)", "", "", null, ...DIMS.map(() => null), "", ...provInd.map((i) => num(nat[i.key], numStyle(i.key, i.satuan)))]);

  // 2. Kab/kota
  const kabKeys = [...K.indikator.map((i) => i.key), ...Object.keys(KAB_EXTRA).filter((k) => !K.indikator.some((i) => i.key === k))];
  const kabLabel = (k) => { const i = K.indikator.find((x) => x.key === k); return i ? lbl(i.label, i.satuan) : lbl(...KAB_EXTRA[k]); };
  const kabUnit = (k) => K.indikator.find((x) => x.key === k)?.satuan ?? KAB_EXTRA[k]?.[1];
  const kabHead = ["Peringkat nasional", "Peringkat di provinsi", "Provinsi", "Kabupaten/Kota", "Jenis", "Pulau", "Kategori prioritas", "Indeks prioritas (0–100)",
    ...KAB_DIMS.map((d) => `Skor ${d.label} (0–100)`), "Dimensi paling tertinggal", ...kabKeys.map(kabLabel)];
  const kabRows = S.kabRows.map((k) => [num(k.rankNas, ST.int), num(k.rankProv, ST.int), S.byKode[k.prov].nama, k.nama, k.jenis === "kota" ? "Kota" : "Kabupaten",
    pulauOf(k.prov), k.cat.label, num(k.indeks, ST.dec1), ...dimScore(k, KAB_DIMS), dimMeta(k.lemah).label, ...kabKeys.map((key) => num(k[key], numStyle(key, kabUnit(key))))]);

  // 3. Layanan nasional  4. Dinas provinsi
  const dimLabel = (k) => (k === "umum" ? "Umum" : dimMeta(k)?.label || k);
  const svcRows = S.dir.nasional.map((x) => [dimLabel(x.dimensi), x.layanan, x.fungsi, x.link ? { v: x.link, s: ST.link } : "", x.kontak, x.status, x.catatan].map((v) => (typeof v === "string" ? { v, s: ST.wrap } : v)));
  const dinas = [["portal", "Portal pemerintah provinsi"], ["dinsos", "Dinas Sosial"], ["disdik", "Dinas Pendidikan"], ["dinkes", "Dinas Kesehatan"], ["perkim", "Dinas Perumahan & Permukiman"], ["naker", "Dinas Tenaga Kerja"]];
  const dinasRows = S.dir.provinsi.map((p) => [p.kode, p.nama, ...dinas.map(([k]) => (p[k] ? { v: p[k], s: ST.link } : "")), p.catatan || ""]);

  // 5. Keterangan
  const today = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const info = [
    [{ v: "SIGAP — Sistem Informasi Gambaran Prioritas Kesejahteraan Indonesia", s: ST.title }],
    [`Diekspor ${today} dari dashboard. Sumber data: Badan Pusat Statistik (BPS).`],
    [],
    head(["Hal", "Keterangan"]),
    ["Indeks prioritas", { v: "Skor 0–100. Makin tinggi = makin tertinggal (makin perlu diprioritaskan). Tiap indikator dinormalisasi 0–100 antarwilayah, dirata-rata per dimensi, lalu digabung dengan bobot di bawah.", s: ST.wrap }],
    ["Bobot yang dipakai", DIMS.map((d) => `${d.label} ${Math.round((W[d.key] / tw) * 100)}%`).join(", ")],
    ["Kategori prioritas", { v: "Provinsi: peringkat 1–10 Sangat tinggi, 11–19 Tinggi, 20–29 Sedang, 30–38 Rendah. Kab/kota: kuartil peringkat (25% teratas = Sangat tinggi).", s: ST.wrap }],
    ["Kab/kota", { v: "Dimensi kesehatan tidak tersedia di tingkat kab/kota, jadi indeksnya memakai 4 dimensi.", s: ST.wrap }],
    ["Sel kosong", { v: "Data tidak ditampilkan BPS (misalnya sampel terlalu kecil).", s: ST.wrap }],
    ["Catatan data provinsi", { v: M.catatan, s: ST.wrap }],
    ["Catatan data kab/kota", { v: K.catatan, s: ST.wrap }],
    ["Angka nasional", { v: M.sumber_nasional, s: ST.wrap }],
    ["Direktori layanan", { v: `Link dicek manual per ${S.dir.dicek}. Status "perlu konfirmasi" berarti belum bisa dipastikan.`, s: ST.wrap }],
    [],
    head(["Kolom", "Dimensi", "Arah", "Periode", "Sumber"]),
    ...provInd.map((i) => [lbl(i.label, i.satuan), i.dimensi ? dimMeta(i.dimensi).label : "Konteks", i.arah === "naik_buruk" ? "Tinggi = buruk" : i.arah ? "Rendah = buruk" : "Konteks", i.periode || "", { v: i.sumber || "", s: ST.wrap }]),
    ...K.indikator.map((i) => [`${lbl(i.label, i.satuan)} [kab/kota]`, dimMeta(i.dimensi).label, i.arah === "naik_buruk" ? "Tinggi = buruk" : "Rendah = buruk", K.periode, { v: i.sumber, s: ST.wrap }]),
  ];

  const wide = (n, base) => Array.from({ length: n }, (_, i) => base[i] ?? 16);
  return [
    { name: "Provinsi", rows: [head(provHead), ...provRows], filter: true, freezeCols: 3, heights: [48], widths: wide(provHead.length, [10, 7, 26, 20, 16, 14, 12, 12, 12, 12, 12, 16]) },
    { name: "Kab-Kota", rows: [head(kabHead), ...kabRows], filter: true, freezeCols: 4, heights: [48], widths: wide(kabHead.length, [11, 11, 24, 28, 12, 20, 16, 14, 12, 12, 12, 12, 16]) },
    { name: "Layanan Nasional", rows: [head(["Dimensi", "Layanan", "Fungsi", "Link", "Kontak", "Status", "Catatan"]), ...svcRows], filter: true, widths: [13, 34, 48, 36, 22, 16, 40] },
    { name: "Dinas Provinsi", rows: [head(["Kode", "Provinsi", ...dinas.map(([, l]) => l), "Catatan"]), ...dinasRows], filter: true, freezeCols: 2, widths: [7, 26, 34, 34, 34, 34, 34, 34, 30] },
    { name: "Keterangan", rows: info, freeze: 0, widths: [44, 70, 16, 14, 60] },
  ];
}

function exportExcel(btn) {
  const old = btn.textContent;
  try {
    const bytes = xlsx(buildWorkbook(), { title: "SIGAP — Prioritas Kesejahteraan Indonesia" });
    const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `SIGAP_Prioritas_Kesejahteraan_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    btn.textContent = "Terunduh ✓";
  } catch (e) {
    console.error(e);
    btn.textContent = "Gagal, coba lagi";
  }
  setTimeout(() => (btn.textContent = old), 2200);
}

// Langkah tur per halaman: maskot berjalan ke elemen `sel` lalu menjelaskannya.
const MASKOT_TOUR = {
  beranda: [
    { sel: "#heroSearch", pose: "sapa", text: "Ketik nama provinsi atau kab/kotamu di sini, nanti langsung aku tunjukkan di peta." },
    { sel: "#kabarList", pose: "mikir", text: "Ini temuan penting dari data BPS. Klik untuk membaca lengkapnya." },
    { sel: "#carTrack", pose: "jempol", text: "Wilayah yang paling perlu perhatian. Pilih pulau, lalu klik kartunya." },
    { sel: "#sekilasMap", pose: "peta", text: "Peta sekilas. Ganti dimensinya di atas untuk melihat masalah yang berbeda." },
    { sel: "#bantuTrack", pose: "jempol", text: "Mau cari bantuan? Pilih masalahnya, nanti muncul program resminya." },
  ],
  dashboard: [
    { sel: "#mapWrap", pose: "peta", text: "Halo! Ini peta prioritasnya. Klik provinsi untuk melihat skornya. Makin gelap, makin perlu diprioritaskan." },
    { sel: "#levelSeg", pose: "sapa", text: "Mau lebih rinci? Pilih Kab/Kota untuk melihat 514 kab/kota." },
    { sel: "#lens", pose: "sapa", text: "Pilih dimensi di sini untuk melihat peta khusus ekonomi, pendidikan, kesehatan, rumah, atau kerja." },
    { sel: "#selCard", pose: "yakin", text: "Ringkasan wilayah yang kamu pilih ada di sini. Tekan Solusi untuk melihat program bantuannya." },
    { sel: "#openBobot", pose: "mikir", text: "Bobot tiap dimensi bisa kamu atur sendiri lewat tombol ini." },
  ],
  detail: [
    { sel: "#fDetProv", pose: "sapa", text: "Ganti wilayah yang mau dilihat di sini." },
    { sel: "#detDim", pose: "yakin", text: "Ini skor tiap dimensi untuk wilayah ini. Makin tinggi, makin tertinggal." },
    { sel: "#detInd", pose: "mikir", text: "Ini angka asli tiap indikator dari BPS." },
  ],
  ranking: [
    { sel: "#rankSeg", pose: "jempol", text: "Pilih Provinsi atau Kab/Kota. Di mode Kab/Kota ada kolom pencarian." },
    { sel: "#rankTable", pose: "jempol", text: "Klik satu baris untuk melihat detailnya. Judul kolom bisa diklik untuk mengurutkan." },
    { sel: "#insTabs", pose: "yakin", text: "Insight dan rekomendasi dari data ada di sini." },
  ],
  solusi: [
    { sel: "#dimTabs", pose: "peta", text: "Pilih dimensi yang mau dibantu." },
    { sel: "#solWhy", pose: "mikir", text: "Ini alasan kenapa dimensi itu perlu diperhatikan di wilayah ini." },
    { sel: "#solTabs", pose: "jempol", text: "Buka Program, Cara daftar, atau Hubungi pemerintah. Link-nya dari situs resmi." },
  ],
  asisten: [
    { sel: "#aiText", pose: "laptop", text: "Ceritakan kondisimu di sini. Jangan tulis NIK, nomor HP, atau alamat lengkap, ya." },
    { sel: "#aiBtn", pose: "jempol", text: "Lalu tekan ini. Aku carikan program resmi yang cocok." },
  ],
  lapor: [
    { sel: "#lpText", pose: "bendera", text: "Ceritakan masalah di daerahmu. Laporanmu anonim, data pribadi disamarkan." },
    { sel: "#suaraList", pose: "sapa", text: "Laporan warga lain yang sudah dicek muncul di sini. Kalau darurat, telepon 112." },
  ],
  metodologi: [
    { sel: "#docTabs", pose: "mikir", text: "Dataset, cara hitung, penggunaan AI, serta sumber ada di tab-tab ini." },
    { sel: "#docData", pose: "jempol", text: "Datanya bisa diunduh dalam CSV, jadi bisa kamu cek sendiri." },
  ],
};
function maskotFind(q) {
  const [name, provPart = ""] = q.toLowerCase().replace(/\s+/g, " ").split(",").map((t) => t.trim());
  const inProv = (k) => !provPart || S.byKode[k.prov].nama.toLowerCase() === provPart;
  const prov = !provPart && S.rows.find((r) => r.nama.toLowerCase() === name);
  const kabExact = !prov && S.kabRows.find((k) => k.nama.toLowerCase() === name && inProv(k));
  const provLoose = !prov && !kabExact && !provPart && S.rows.find((r) => r.nama.toLowerCase().includes(name));
  const kab = kabExact || (!prov && !provLoose && S.kabRows.find((k) => k.nama.toLowerCase().includes(name) && inProv(k)));
  if (!prov && !kab && !provLoose) return false;
  if (current !== "dashboard") show("dashboard", true);
  if (kab) {
    if (S.level !== "kab") setLevel("kab");
    const go = () => (MAP.kabState === "ready" ? selectKab(kab.id, true, true) : setTimeout(go, 150));
    go();
  } else select((prov || provLoose).kode, true);
  return true;
}
function renderCurrent() {
  if (current === "beranda") renderBeranda();
  if (current === "dashboard") renderDashboard();
  if (current === "detail") renderDetail();
  if (current === "ranking") renderRanking();
  if (current === "solusi") renderSolusi();
  if (current === "metodologi") renderDoc();
}
function fillSelects() {
  const pulau = ["Semua", ...Object.keys(PULAU)].map((k) => `<option value="${esc(k)}">${k === "Semua" ? "Semua wilayah" : esc(k)}</option>`).join("");
  $("#fPulau").innerHTML = pulau; $("#fPulau2").innerHTML = pulau;
  const provOpts = [...S.meta.provinsi].sort((a, b) => a.nama.localeCompare(b.nama)).map((p) => `<option value="${p.kode}">${esc(p.nama)}</option>`).join("");
  for (const id of ["#fSolProv", "#fDetProv"]) $(id).innerHTML = provOpts;
  $("#fRankProv").innerHTML = `<option value="ALL">Semua provinsi</option>` + provOpts;
  $("#aiProv").insertAdjacentHTML("beforeend", provOpts);
  $("#lpProv").insertAdjacentHTML("beforeend", provOpts);
}
function setPulau(v) { S.pulau = v; $("#fPulau").value = v; $("#fPulau2").value = v; renderCurrent(); }
function toggleBobot(force) {
  const o = $("#bobot").classList.toggle("open", force);
  $("#openBobot").setAttribute("aria-expanded", o);
}
function bindUI() {
  document.addEventListener("click", (e) => {
    const t = e.target;
    const nav = t.closest("[data-view]");
    if (nav) { show(nav.dataset.view); return; }
    const lens = t.closest("[data-lens]");
    if (lens) { S.lensa = lens.dataset.lens; renderLens(); paintMap(); return; }
    const lv = t.closest("[data-level]");
    if (lv) { setLevel(lv.dataset.level); return; }
    const rk = t.closest("[data-rank]");
    if (rk) { S.rankMode = rk.dataset.rank; renderRanking(); return; }
    const ins = t.closest("[data-ins]");
    if (ins) { S.insTab = ins.dataset.ins; renderInsights(); return; }
    const sol = t.closest("[data-sol]");
    if (sol) { S.solTab = sol.dataset.sol; renderSolusi(); return; }
    if (t.closest("[data-export]")) { exportExcel(t.closest("[data-export]")); return; }
    const doc = t.closest("[data-doc]");
    if (doc) { S.docTab = doc.dataset.doc; renderDoc(); return; }
    const sb = t.closest("[data-sort]");
    if (sb) {
      const k = sb.dataset.sort, tgt = S.rankMode === "kab" ? "kabSort" : "sort";
      const asc = ["nama", "rank", "rankNas", "lemah", "prov"].includes(k);
      S[tgt] = { key: k, dir: S[tgt].key === k ? -S[tgt].dir : asc ? 1 : -1 };
      renderRanking(); return;
    }
    const tab = t.closest("[data-dim]");
    if (tab) { S.solDim = tab.dataset.dim; renderSolusi(); return; }
    if (t.closest("[data-back-prov]")) { S.selKab = null; renderCurrent(); paintMap(); return; }
    const pr = t.closest("[data-kode]");
    if (pr && !pr.closest("svg")) {
      S.sel = pr.dataset.kode; S.selKab = null; S.solDim = null;
      if (current === "ranking") show("detail"); else renderCurrent();
      return;
    }
    const kb = t.closest("[data-kab]");
    if (kb && !kb.closest("svg")) {
      const k = kabById(kb.dataset.kab);
      if (!k) return;
      if (current === "dashboard") return selectKab(k.id);
      S.sel = k.prov; S.selKab = k.id; S.solDim = null;
      if (current === "ranking") show("detail"); else renderCurrent();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches?.("li[data-kode], li[data-kab], tr[data-kode], tr[data-kab]")) e.target.click();
    if (e.key === "Escape") toggleBobot(false);
  });
  $("#fPulau").onchange = (e) => setPulau(e.target.value);
  $("#fPulau2").onchange = (e) => setPulau(e.target.value);
  $("#fRankProv").onchange = (e) => { S.rankProv = e.target.value; renderRanking(); };
  let qT;
  $("#rankSearch").oninput = (e) => { clearTimeout(qT); qT = setTimeout(() => { S.rankQuery = e.target.value; renderRanking(); }, 120); };
  $("#fSolProv").onchange = (e) => { S.sel = e.target.value; S.selKab = null; S.solDim = null; renderSolusi(); };
  $("#fDetProv").onchange = (e) => { S.sel = e.target.value; S.selKab = null; S.solDim = null; renderDetail(); };
  $("#menuBtn").onclick = () => { const o = $("#nav").classList.toggle("open"); $("#menuBtn").setAttribute("aria-expanded", o); };
  $("#openBobot").onclick = () => toggleBobot();
  $("#closeBobot").onclick = () => toggleBobot(false);
  let wRaf = 0;
  $("#weights").addEventListener("input", (e) => {
    const k = e.target.dataset.w;
    if (!k) return;
    S.weights[k] = Number(e.target.value);
    updateWeightOutputs();
    cancelAnimationFrame(wRaf);
    wRaf = requestAnimationFrame(() => {
      try { localStorage.setItem("ppk-bobot", JSON.stringify(S.weights)); } catch {}
      recompute(); renderCurrent();
    });
  });
  $("#wReset").onclick = () => {
    S.weights = Object.fromEntries(DIMS.map((d) => [d.key, 20]));
    try { localStorage.removeItem("ppk-bobot"); } catch {}
    recompute(); renderWeights(); renderCurrent();
  };
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
}

async function init() {
  try {
    [S.meta, S.kab, S.dir] = await Promise.all([getJSON("data/indikator_provinsi.json"), getJSON("data/indikator_kabkota.json"), getJSON("data/direktori_solusi.json")]);
  } catch (e) {
    $("#main").insertAdjacentHTML("afterbegin", `<div class="alert err" style="margin:20px">Data tidak bisa dimuat. Buka website lewat server, bukan file langsung.</div>`);
    throw e;
  }
  recompute();
  S.sel = S.rows[0].kode;
  fillSelects(); bindUI(); renderLens(); renderWeights();
  initAsisten(); initLapor();
  maskot.init({
    places: [...S.rows.map((r) => r.nama), ...S.kabRows.map((k) => `${k.nama}, ${S.byKode[k.prov].nama}`)],
    find: maskotFind,
    actions: [
      { label: "Paling prioritas", run: () => { if (current !== "dashboard") show("dashboard", true); setTimeout(() => select(S.rows[0].kode), 300); } },
      { label: "Cari bantuan", run: () => { show("asisten", true); setTimeout(() => maskot.say("Ceritakan kondisimu di sini, nanti aku carikan program resmi yang cocok.", "laptop", { el: $("#aiText") }), 350); } },
      { label: "Lapor masalah", run: () => { show("lapor", true); setTimeout(() => maskot.say("Tulis masalah di daerahmu di sini. Laporanmu anonim.", "bendera", { el: $("#lpText") }), 350); } },
    ],
  });
  initBeranda();
  show(location.hash.slice(1) || "beranda");
  const mkBtn = $("#mkToggle");
  const syncMk = (on) => {
    mkBtn.setAttribute("aria-pressed", on);
    mkBtn.title = mkBtn.ariaLabel = on ? "Matikan maskot" : "Nyalakan maskot";
  };
  addEventListener("maskot:state", (e) => syncMk(e.detail.on));
  syncMk(maskot.isEnabled());
  mkBtn.addEventListener("click", () => maskot.setEnabled(!maskot.isEnabled()));
  // sapaan hanya sekali, di kunjungan pertama
  let greeted = false;
  try { greeted = localStorage.getItem("maskot-hi") === "1"; localStorage.setItem("maskot-hi", "1"); } catch {}
  if (!greeted) setTimeout(() => maskot.say("Halo! Klik aku kalau mau tur atau cari wilayah. Kalau mengganggu, matikan lewat tombol wajah di atas.", "sapa"), 1200);
  loadMap();
  ("requestIdleCallback" in window ? requestIdleCallback : setTimeout)(() => loadSuara());
}
init();
