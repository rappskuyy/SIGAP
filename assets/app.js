// SIGAP (Sistem Informasi Gambaran Prioritas) Kesejahteraan — front-end tanpa framework (ringan, tanpa build).
// Data: data/indikator_provinsi.json, data/indikator_kabkota.json (BPS), data/direktori_solusi.json (link dicek manual).
// Peta: data/peta_provinsi.json & data/peta_kabkota.json = path SVG siap pakai (dibuat oleh tools/bangun_peta.py).

import * as maskot from "./maskot.js";
import { xlsx, ST } from "./xlsx.js";
import { normalizer, scoreAll, simulate, similar } from "./hitung.js";
import { PERTANYAAN, cekKelayakan } from "./kelayakan.js";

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
function normWeights(w) {
  const t = DIMS.reduce((a, d) => a + (w[d.key] || 0), 0) || 1;
  return Object.fromEntries(DIMS.map((d) => [d.key, ((w[d.key] || 0) / t) * 100]));
}
function loadWeights() {
  try {
    const w = JSON.parse(localStorage.getItem("ppk-bobot"));
    if (w && DIMS.every((d) => typeof w[d.key] === "number")) return normWeights(w);
  } catch {}
  return Object.fromEntries(DIMS.map((d) => [d.key, 20]));
}
/** Geser satu bobot; bobot lain menyesuaikan sebanding supaya total selalu 100%. */
function setWeight(k, v) {
  v = Math.max(0, Math.min(100, v));
  const others = DIMS.filter((d) => d.key !== k), rest = others.reduce((a, d) => a + S.weights[d.key], 0), left = 100 - v;
  others.forEach((d) => (S.weights[d.key] = rest > 0 ? (S.weights[d.key] / rest) * left : left / others.length));
  S.weights[k] = v;
}

// ---------- perhitungan indeks (assets/hitung.js) ----------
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
  if (v == null) return `<li><span class="ic">–</span><span class="lbl">${esc(nama)}${srcBtn()}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b class="num">NA</b><span class="ref">data tidak tersedia</span><span class="src">Sumber: ${esc(ind.sumber)}</span></li>`;
  const bad = worse(ind, v, ref.v), same = Math.abs(v - ref.v) < 1e-9;
  const kata = same ? "sama dengan" : bad ? "lebih buruk dari" : "lebih baik dari";
  return `<li class="${bad ? "bad" : "good"}"><span class="ic">${bad ? ICON.no : ICON.ok}</span><span class="lbl">${esc(nama)}${srcBtn()}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b class="num">${fmt(v, d)}${esc(unit)}</b><span class="ref num ${bad ? "cmp-bad" : "cmp-good"}"><b>${kata}</b> ${ref.label} (${fmt(ref.v, d)}${esc(unit)})</span><span class="src">Sumber: ${esc(ind.sumber)}</span></li>`;
}
const srcBtn = () => `<button type="button" class="src-btn" data-src aria-label="Lihat tabel sumber BPS" title="Lihat tabel sumber BPS">i</button>`;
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
  asi_eksklusif: ["Bayi 0–5 bulan yang dapat ASI eksklusif", "hanya ASI, tanpa makanan atau minuman lain"],
  cuci_tangan: ["Rumah tangga dengan tempat cuci tangan, air, dan sabun", "kesehatan lingkungan"],
  rlh: ["Rumah tangga yang tinggal di rumah layak huni", ""],
  air_minum: ["Rumah tangga dengan air minum layak", ""],
  sanitasi: ["Rumah tangga dengan sanitasi (jamban) layak", ""],
  miskin_formal: ["Warga miskin yang bekerja di sektor formal", "punya gaji tetap, bukan kerja serabutan"],
};
const ARAH_TXT = (ind) => (ind.arah === "naik_buruk" ? "makin kecil makin baik" : "makin besar makin baik");
const KAB_LABEL = { miskin: "Penduduk miskin", p1: "Kedalaman kemiskinan", miskin_sma: "Penduduk miskin lulus ≥SMA", aps1315_miskin: "Anak miskin usia 13–15 yang sekolah", air_minum_miskin: "Rumah tangga miskin dengan air minum layak", sanitasi_miskin: "Rumah tangga miskin dengan sanitasi layak", miskin_formal: "Penduduk miskin bekerja formal" };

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
    MAP.gHi = el("g", { id: "hiLayer" }, MAP.vp); // sorotan kab/kota terpilih, di atas garis provinsi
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
    if (S.level === "kab" && S.sel && S.touched) zoomFocus(); // zoom hanya kalau pengguna sudah memilih wilayah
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
  if (level === "kab") { loadKabMap(); if (MAP.kabState === "ready" && S.sel && S.touched) zoomFocus(); }
  else { S.selKab = null; resetZoom(); renderDashboard(); }
  paintMap();
  if (typeof syncWeightsUI === "function") syncWeightsUI();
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
  // Sorotan kab/kota terpilih digambar di lapisan teratas (di atas garis provinsi), jadi tetap jelas saat zoom out.
  MAP.gHi.innerHTML = "";
  const hiKab = km && S.selKab && MAP.gKab.querySelector(`[data-kab="${S.selKab}"]`);
  MAP.svg.classList.toggle("has-kab", !!hiKab);
  if (hiKab) {
    const d = hiKab.getAttribute("d");
    el("path", { d, class: "kab-hi-halo" }, MAP.gHi);
    el("path", { d, class: "kab-hi" }, MAP.gHi);
  }
  drawMarkers();
  const lbls = S.lensa === "indeks" ? (km ? ["Kuartil 1 (paling perlu)", "Kuartil 2", "Kuartil 3", "Kuartil 4 (paling baik)"] : ["Sangat tinggi (#1–10)", "Tinggi (#11–19)", "Sedang (#20–29)", "Rendah (#30–38)"]) : ["≥ 75", "50–75", "25–50", "< 25"];
  $("#mapLegend").innerHTML = lbls.map((t, i) => `<span><i style="background:${CATS[i].fill}"></i>${t}</span>`).join("");
}
// Penanda digambar di luar grup zoom, jadi ukurannya tetap dan cukup digeser saat zoom.
function drawMarkers() {
  const g = MAP.gMk;
  if (!g) return;
  g.innerHTML = "";
  if (kabMode()) {
    const k = S.selKab && S.kabIndex[S.selKab], c = k && kabCenter(k.id);
    if (!c) return;
    MAP.centers["k:" + k.id] = c;
    const grp = el("g", { class: "kab-pin" }, g);
    grp.dataset.at = "k:" + k.id;
    el("circle", { r: 7, class: "kab-pin-dot" }, grp);
    const left = c[0] > MAP.W * 0.7, label = `${k.nama} · ${fmt(k.indeks, 1)}`;
    const tx = el("text", { x: left ? -13 : 13, y: 4, "text-anchor": left ? "end" : "start", class: "marker-label kab-pin-label" }, grp);
    tx.textContent = label;
    placeMarkers();
    return;
  }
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
  if (reduceMotion) { Object.assign(MAP, to); applyTransform(); maskot.refresh(); return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - (1 - p) ** 3;
    MAP.k = from.k + (to.k - from.k) * e; MAP.tx = from.tx + (to.tx - from.tx) * e; MAP.ty = from.ty + (to.ty - from.ty) * e;
    applyTransform();
    if (p < 1) MAP.anim = requestAnimationFrame(step);
    else maskot.refresh(); // maskot yang sedang menunjuk ikut ke posisi akhir wilayah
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
function kabCenter(id) {
  const p = MAP.gKab?.querySelector(`[data-kab="${id}"]`);
  if (!p) return null;
  const b = p.getBBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
}
/** Zoom ke kab/kota: cukup dekat supaya batasnya jelas, tetap menyisakan tetangga sebagai konteks. */
function zoomToKab(id) {
  const p = MAP.gKab?.querySelector(`[data-kab="${id}"]`);
  if (!p) return;
  const b = p.getBBox(), wb = MAP.svg.getBoundingClientRect();
  const sc = Math.max(MAP.W / wb.width, MAP.H / wb.height), vw = wb.width * sc, vh = wb.height * sc;
  const k = Math.min(10, Math.max(1.5, Math.min(vw / (Math.max(b.width, 2) * 4), vh / (Math.max(b.height, 2) * 4))));
  animateTo(k, MAP.W / 2 - (b.x + b.width / 2) * k, MAP.H / 2 - (b.y + b.height / 2) * k, 500);
}
const zoomFocus = () => (S.selKab && S.kabIndex[S.selKab]?.prov === S.sel ? zoomToKab(S.selKab) : zoomToProv(S.sel));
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
  S.sel = kode; S.solDim = null; S.selKab = null; S.touched = true;
  renderDashboard();
  if (kabMode()) zoomToProv(kode);
  const r = S.byKode[kode];
  if (point && current === "dashboard") setTimeout(() => maskot.say(`${r.nama}: peringkat ${r.rank} dari 38, paling tertinggal di ${dimMeta(r.lemah).label.toLowerCase()}.`, "peta", { el: MAP.svg?.querySelector(`.prov[data-kode="${kode}"]`) }), kabMode() ? 520 : 0); // setelah zoom selesai
}
// Kab/kota yang sangat kecil di peta (mis. pulau-pulau) bisa tak punya luas: tunjuk labelnya saja.
function kabTarget(id) {
  const p = MAP.svg?.querySelector(`.kab[data-kab="${id}"]`);
  return p && p.getBBox().width > 0.5 ? p : MAP.svg?.querySelector(".kab-pin") || p;
}
function selectKab(id, zoom = true, point = false) {
  const k = kabById(id);
  if (!k) return;
  const provChanged = S.sel !== k.prov;
  S.sel = k.prov; S.selKab = id; S.solDim = null; S.touched = true;
  if (S.level !== "kab") setLevel("kab");
  renderDashboard();
  if (kabMode()) { if (zoom) zoomToKab(id); else if (provChanged) zoomToProv(k.prov); }
  if (point && current === "dashboard") setTimeout(() => maskot.say(`${k.nama}: peringkat ${k.rankNas} dari 514 kab/kota, paling tertinggal di ${dimMeta(k.lemah).label.toLowerCase()}.`, "peta", { el: kabTarget(id) }), 560); // setelah zoom selesai
}
function renderLens() {
  $("#lens").innerHTML = [["indeks", "Indeks"], ...DIMS.map((d) => [d.key, d.label])]
    .map(([k, l]) => `<button type="button" data-lens="${k}" aria-pressed="${S.lensa === k}" ${S.level === "kab" && k === "kesehatan" ? "aria-disabled=\"true\" class=\"is-off\" title=\"Data kesehatan tidak tersedia di level kab/kota\"" : ""}>${l}</button>`).join("");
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
  renderGauge(x, kab);
  const list = kabOf(S.sel);
  $("#kabTitle").textContent = `Kab/Kota di ${pr.nama}`;
  $("#kabList").innerHTML = list.map((k) => rankItem("data-kab", k.id, k.rankProv, k.nama, k.indeks, k.cat.fill, k.id === S.selKab)).join("");
  renderDonut(vis);
  paintMap();
}
function renderGauge(x, kab = false) {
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
    <p class="gauge-hint">Skala 0–100. Makin tinggi = makin perlu dibantu.</p>${kab ? '<p class="idx-note">Indeks kab/kota (4 bidang) tidak sebanding dengan indeks provinsi.</p>' : ""}`;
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
  $("#detBadge").className = `badge cat-${x.cat.key}`;
  $("#detSub").innerHTML = kab
    ? `Kab/kota di ${esc(pr.nama)} · #${x.rankNas} dari 514 · ${fmt(x.jumlah_miskin_ribu, 1)} ribu jiwa miskin · <button class="link-inline" type="button" data-back-prov>kembali ke ${esc(pr.nama)}</button>`
    : `Provinsi di ${esc(pr.pulau)} · #${x.rank} dari 38 · ${fmt(x.jumlah_miskin_ribu, 1)} ribu jiwa miskin`;
  const lemah = dimMeta(x.lemah);
  $("#detDim").innerHTML = `
    <div class="card-h"><h2>Skor per Bidang</h2><span class="when">0–100</span></div>
    <div class="det-index"><span class="big num">${fmt(x.indeks, 1)}</span><span class="muted">indeks prioritas</span></div>
    <p class="hint">Makin tinggi skornya, makin <b>tertinggal</b> dan makin perlu dibantu. Paling lemah: <b>${esc(lemah.label.toLowerCase())}</b>.</p>
    ${kab ? '<p class="idx-note">Indeks kab/kota memakai 4 bidang dan indikator berbeda, jadi <b>tidak bisa dibandingkan</b> dengan indeks provinsi.</p>' : ""}
    <div class="dimbars">${dimBarsHtml(x, dims)}</div>
    ${kab ? '<p class="muted" style="margin:8px 0 0">Data kesehatan per kab/kota tidak tersedia.</p>' : ""}
    <button class="btn block" type="button" data-view="solusi">Solusi ${esc(lemah.label.toLowerCase())} ${ICON.arrow}</button>
    <button class="btn soft block" type="button" data-view="simulasi" style="margin-top:8px">Simulasi dan wilayah serupa</button>`;
  const rows = kab
    ? S.kab.indikator.map((ind) => ({ label: KAB_LABEL[ind.key], v: x[ind.key], ref: kabRef(ind), ind, unit: ind.key === "p1" ? "" : "%" }))
    : S.meta.indikator.map((ind) => ({ label: ind.label, v: x[ind.key], ref: refValue(ind), ind, unit: ind.satuan === "%" ? "%" : ind.satuan ? " " + ind.satuan : "" }));
  const nBad = rows.filter((r) => r.v != null && worse(r.ind, r.v, r.ref.v)).length;
  $("#detInd").innerHTML = `
    <div class="card-h"><h2>Data Lengkap</h2><span class="when">dibanding ${kab ? "nasional/median kab-kota" : "nasional"}</span></div>
    <p class="hint"><b>${nBad} dari ${rows.length}</b> angka ${esc(x.nama)} lebih buruk dari ${kab ? "pembanding" : "rata-rata nasional"}. ✕ merah = lebih buruk, ✓ hijau = lebih baik.</p>
    <ul class="ind-rows">${rows.map(({ label, v, ref, ind, unit }) => indRow(ind, label, v, ref, unit)).join("")}</ul>
    <p class="muted" style="margin:8px 0 0">Ketuk tombol <b>i</b> di tiap baris untuk melihat tabel sumber BPS.</p>`;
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
const isPhone = () => matchMedia("(max-width: 680px)").matches;

// ---------- petunjuk geser ke samping ----------
// Elemen yang bisa digeser ke samping diberi tepi memudar di sisi yang masih ada isinya,
// dan sekali per sesi "mengintip" sedikit ke kanan supaya orang tahu bisa digeser.
const HS_SEL = ".tabs, .lens, .l-tabs, .table-card, .doc, .seg";
const hsNudged = new WeakSet();
function hsUpdate(el) {
  const max = el.scrollWidth - el.clientWidth, can = max > 4;
  el.classList.toggle("hs", can);
  el.classList.toggle("hs-r", can && el.scrollLeft < max - 4);
  el.classList.toggle("hs-l", can && el.scrollLeft > 4);
}
function hsAll(nudge = false) {
  $$(HS_SEL).forEach((el) => {
    if (!el.offsetParent) return;
    hsUpdate(el);
    if (nudge && el.classList.contains("hs-r") && !hsNudged.has(el) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const r = el.getBoundingClientRect();
      if (r.top > innerHeight || r.bottom < 0) return; // belum terlihat: tunggu sampai digulir ke sana
      hsNudged.add(el);
      el.scrollTo({ left: 56, behavior: "smooth" });
      setTimeout(() => el.scrollTo({ left: 0, behavior: "smooth" }), 650);
    }
  });
}
document.addEventListener("scroll", (e) => {
  const el = e.target;
  if (el instanceof Element && el.matches(HS_SEL)) hsUpdate(el);
  else if (el === document) { clearTimeout(hsAll.t); hsAll.t = setTimeout(() => hsAll(true), 250); }
}, { passive: true, capture: true });
addEventListener("resize", () => { clearTimeout(hsAll.t); hsAll.t = setTimeout(() => hsAll(), 200); });
function renderRanking() {
  const kabM = S.rankMode === "kab";
  $$("#rankSeg button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.rank === S.rankMode));
  $("#fPulau2").hidden = kabM; $("#fRankProv").hidden = !kabM; $("#rankSearchWrap").hidden = !kabM;
  if (!kabM) {
    const cols = [{ key: "rank", label: "#", num: true }, { key: "nama", label: "Provinsi" }, { key: "indeks", label: "Indeks (0–100)", num: true }, { key: "lemah", label: "Bidang terlemah" }, { key: "miskin", label: "Penduduk miskin (%)", num: true }];
    const data = sortTable(visible(), S.sort, (r, k) => r[k]);
    $("#rankCount").textContent = `${data.length} provinsi`;
    $("#rankTable").innerHTML = `<thead><tr>${cols.map((c) => th(c, S.sort)).join("")}</tr></thead><tbody>${data.map((r) => `
      <tr data-kode="${r.kode}" tabindex="0"><td class="n c-rank">${r.rank}</td><td class="c-name"><b>${esc(r.nama)}</b> ${catBadge(r.cat)}</td><td class="n c-idx">${ibar(r.indeks)}</td><td class="c-dim">${dimChip(r.lemah)}</td><td class="n c-pov" data-m="miskin ${fmt(r.miskin)}%">${fmt(r.miskin)}</td></tr>`).join("")}</tbody>`;
  } else {
    const all = S.rankProv === "ALL", q = S.rankQuery.trim().toLowerCase();
    let list = all ? S.kabRows : kabOf(S.rankProv);
    if (q) list = list.filter((k) => k.nama.toLowerCase().includes(q));
    const cols = [{ key: "rankNas", label: "#", num: true }, { key: "nama", label: "Kab/Kota" }, ...(all ? [{ key: "prov", label: "Provinsi" }] : []), { key: "indeks", label: "Indeks (0–100)", num: true }, { key: "lemah", label: "Bidang terlemah" }, { key: "miskin", label: "Penduduk miskin (%)", num: true }];
    const data = sortTable(list, S.kabSort, (r, k) => (k === "prov" ? S.byKode[r.prov].nama : r[k]));
    $("#rankCount").textContent = `${data.length} kab/kota`;
    // HP: tampilkan bertahap supaya halaman tidak sangat panjang
    const lim = isPhone() ? S.rankLimit || 25 : Infinity, shown = data.slice(0, lim);
    $("#rankTable").innerHTML = `<thead><tr>${cols.map((c) => th(c, S.kabSort)).join("")}</tr></thead><tbody>${shown.map((k) => `
      <tr data-kab="${k.id}" tabindex="0"><td class="n c-rank">${k.rankNas}</td><td class="c-name"><b>${esc(k.nama)}</b>${all ? `<small class="c-provm">${esc(S.byKode[k.prov].nama)}</small>` : ""}</td>${all ? `<td class="muted c-prov">${esc(S.byKode[k.prov].nama)}</td>` : ""}<td class="n c-idx">${ibar(k.indeks)}</td><td class="c-dim">${dimChip(k.lemah)}</td><td class="n c-pov" data-m="miskin ${fmt(k.miskin)}%">${fmt(k.miskin)}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Tidak ada kab/kota yang cocok.</td></tr>`}${data.length > shown.length ? `<tr class="more-row"><td colspan="6"><button type="button" class="btn soft" data-rankmore>Tampilkan ${Math.min(25, data.length - shown.length)} lagi <span class="muted">(${shown.length} dari ${data.length})</span></button></td></tr>` : ""}</tbody>`;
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
  kesehatan: ["Cek kepesertaan BPJS Kesehatan lewat situs resmi atau Care Center 165.", "Tidak mampu bayar iuran? Minta Dinas Sosial mengusulkanmu sebagai peserta PBI.", "Bawa anak 0–23 bulan ke posyandu atau puskesmas untuk imunisasi dasar lengkap.", "Ikut Cek Kesehatan Gratis (CKG) di puskesmas terdekat. Daftar lewat aplikasi SATUSEHAT Mobile atau datang langsung.", "Butuh informasi kesehatan? Hubungi HALO Kemenkes."],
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
const kabFull = (nama) => nama.replace(/^Kab\. /, "Kabupaten ");
const mapsUrl = (q) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
const searchUrl = (q) => "https://www.google.com/search?q=" + encodeURIComponent(q);
// Tempat yang dicari di peta per bidang, untuk kecamatan terpilih. Ini pencarian Google Maps, bukan daftar resmi.
const TEMPAT = {
  kesehatan: [["Puskesmas", "Puskesmas {kec}"], ["Posyandu", "Posyandu {kec}"]],
  ekonomi: [["Kantor desa/kelurahan", "Kantor Desa {kec}"], ["Kantor kecamatan", "Kantor {kec}"]],
  pendidikan: [["SMA/SMK negeri", "SMA Negeri {kec}"], ["PKBM (Paket A/B/C)", "PKBM {kec}"]],
  rumah: [["Kantor desa/kelurahan", "Kantor Desa {kec}"], ["Kantor kecamatan", "Kantor {kec}"]],
  kerja: [["Balai Latihan Kerja", "Balai Latihan Kerja {kab}"], ["Kantor kecamatan", "Kantor {kec}"]],
};
const LANGKAH_LOKAL = {
  kesehatan: "Datang ke puskesmas di kecamatanmu dengan KTP/KK. Tanyakan jadwal Cek Kesehatan Gratis (CKG), imunisasi anak, dan cara jadi peserta BPJS PBI.",
  ekonomi: "Belum terdata bansos? Usulkan diri lewat kantor desa/kelurahan (musyawarah desa) atau Dinas Sosial kab/kota. Cek status dengan NIK di situs Cek Bansos.",
  pendidikan: "Anak putus sekolah bisa lanjut lewat Paket A/B/C di PKBM terdekat. Tanyakan PIP/KIP ke sekolah atau Dinas Pendidikan.",
  rumah: "Rumah tidak layak huni diusulkan lewat kantor desa/kelurahan ke dinas perumahan kab/kota. Siapkan bukti kepemilikan rumah/tanah dan foto kondisi rumah.",
  kerja: "Buat akun SIAPkerja, lalu tanyakan Kartu Pencari Kerja (AK-1), pelatihan gratis, dan bursa kerja di Dinas Tenaga Kerja kab/kota.",
};
const PROGRAM_UTAMA = { kesehatan: "ckg", ekonomi: "cek-bansos", pendidikan: "pip", rumah: "bedah-rumah-pkp", kerja: "siapkerja" };
async function loadLokal() {
  if (S.lokal || S.lokalLoading) return;
  S.lokalLoading = true;
  try {
    const [kec, dk] = await Promise.all([getJSON("data/kecamatan.json"), getJSON("data/direktori_kab.json")]);
    S.lokal = { kec: kec.kecamatan, dir: dk };
  } catch (e) { console.error(e); S.lokal = { kec: {}, dir: { kab: {} }, gagal: true }; }
  S.lokalLoading = false;
  if (current === "solusi") renderSolusi();
}
function lokalBody(x, r, dk) {
  if (!S.lokal) { loadLokal(); return `<p class="muted">Memuat data ${esc(x.nama)}…</p>`; }
  const jenis = S.dir.dinasMenurutDimensi[dk], full = kabFull(x.nama);
  const dir = S.lokal.dir.kab[x.id] || null;
  const kecs = S.lokal.kec[x.id] || [];
  S.solKec = S.solKec || {};
  const kec = kecs.includes(S.solKec[x.id]) ? S.solKec[x.id] : "";
  const fakta = dir?.fakta?.[dk];
  const dinas = dir && safeUrl(dir[jenis])
    ? `<div class="svc"><div><h4>${esc(DINAS_LABEL[jenis])} ${esc(x.nama)}</h4><p>Situs resmi dinas ${esc(x.nama)}.</p><span class="tag ok-tag">dicek ${esc(S.lokal.dir.dicek)}</span></div>${linkBtn(dir[jenis])}</div>`
    : `<div class="svc"><div><h4>${esc(DINAS_LABEL[jenis])} ${esc(x.nama)}</h4><p>Situs dinas ${esc(x.nama)} belum ada di direktori SIGAP. Tombol ini mencari situs resminya; pilih alamat yang berakhiran <b>.go.id</b>.</p></div>${linkBtn(searchUrl(`${DINAS_LABEL[jenis]} ${full} site:go.id`), "Cari situs resmi")}</div>`;
  const ekstra = (dir?.layanan || []).filter((l) => l.dimensi === dk).map(svcRow).join("");
  const utama = S.dir.nasional.find((s) => s.id === PROGRAM_UTAMA[dk]);
  const tempat = kec ? TEMPAT[dk].map(([lbl, q]) => linkBtn(mapsUrl(q.replace("{kec}", `Kecamatan ${kec}`).replace("{kab}", full) + (q.includes("{kab}") ? "" : `, ${full}`)), `${lbl} di peta`)).join("") : "";
  return `
    <div class="lokal-h"><h3>Langkah di ${esc(x.nama)}</h3><p>${esc(LANGKAH_LOKAL[dk])}</p>${fakta ? `<p class="lokal-fakta">${esc(fakta)}</p>` : ""}</div>
    <h3 class="sub">Cari di kecamatanmu</h3>
    ${kecs.length ? `<label class="sr-only" for="solKec">Pilih kecamatan</label><select class="input" id="solKec" data-kab="${esc(x.id)}"><option value="">Pilih kecamatan (${kecs.length} di ${esc(x.nama)})</option>${kecs.map((k) => `<option${k === kec ? " selected" : ""}>${esc(k)}</option>`).join("")}</select>
      <div class="lokal-tempat">${tempat || `<p class="muted">Pilih kecamatan, lalu buka ${esc(TEMPAT[dk].map((t) => t[0].toLowerCase()).join(" atau "))} terdekat di peta.</p>`}</div>` : `<p class="muted">Daftar kecamatan untuk ${esc(x.nama)} belum tersedia.</p>`}
    <h3 class="sub">Hubungi pemerintah ${esc(x.nama)}</h3>
    ${dinas}${ekstra}
    ${dir && safeUrl(dir.portal) ? `<div class="svc"><div><h4>Portal Pemerintah ${esc(x.nama)}</h4><p>Berita, layanan, dan kontak resmi pemda.</p></div>${linkBtn(dir.portal)}</div>` : ""}
    ${utama ? `<h3 class="sub">Program nasional yang berlaku di ${esc(x.nama)}</h3>${svcRow(utama)}` : ""}
    <p class="muted" style="margin-top:8px">Tombol peta membuka pencarian Google Maps, bukan daftar resmi pemerintah. Cek jam buka dan syarat langsung ke tempatnya. Daftar kecamatan: Kepmendagri No 300.2.2-2430 Tahun 2025.</p>`;
}
function renderSolusi() {
  const f = focusItem(), kab = f.kab, x = f.x, r = S.byKode[S.sel];
  // Kab/kota: 4 bidang dari data kab/kota, ditambah kesehatan dari data provinsinya (BPS tidak punya data kesehatan per kab/kota).
  const score = (d) => (kab && d.key === "kesehatan" ? r.dim.kesehatan : x.dim[d.key]);
  const dims = [...(kab ? KAB_DIMS : DIMS)].sort((a, b) => x.dim[b.key] - x.dim[a.key]);
  if (kab) dims.push(dimMeta("kesehatan"));
  if (!S.solDim || !dims.some((d) => d.key === S.solDim)) S.solDim = dims[0].key;
  if (kab && S.solFor !== x.id) { S.solFor = x.id; S.solTab = "lokal"; }
  if (!kab) { S.solFor = null; if (S.solTab === "lokal") S.solTab = "program"; }
  const dk = S.solDim, D = dimMeta(dk), provHealth = kab && dk === "kesehatan";
  $("#solProvName").textContent = x.nama;
  $("#fSolProv").value = r.kode;
  $("#dimTabs").innerHTML = dims.map((d, i) => `<button class="tab" role="tab" type="button" aria-selected="${d.key === dk}" data-dim="${d.key}"><i style="background:${d.color}"></i>${d.label} <span class="num">${fmt(score(d), 0)}</span>${kab && d.key === "kesehatan" ? ' <small>prov.</small>' : i === 0 ? " ★" : ""}</button>`).join("");
  let why, extra = "";
  const provRows = () => S.meta.indikator.filter((i) => i.dimensi === dk).map((ind) => indRow(ind, ind.label, r[ind.key], refValue(ind), ind.satuan === "%" ? "%" : ind.satuan ? " " + ind.satuan : "")).join("");
  if (provHealth) {
    why = provRows();
    extra = `<p class="idx-note">BPS belum menerbitkan data kesehatan per kab/kota. Angka di atas milik <b>Provinsi ${esc(r.nama)}</b>, jadi kondisi ${esc(x.nama)} bisa lebih baik atau lebih buruk.</p>`;
  } else if (kab) {
    why = S.kab.indikator.filter((i) => i.dimensi === dk).map((ind) => indRow(ind, KAB_LABEL[ind.key], x[ind.key], kabRef(ind), ind.key === "p1" ? "" : "%")).join("");
    const sib = kabOf(r.kode).filter((k) => k.dim[dk] != null).sort((a, b) => b.dim[dk] - a.dim[dk]);
    const pos = sib.findIndex((k) => k.id === x.id) + 1;
    extra = `<h3 class="sub">Di ${esc(r.nama)}</h3><p class="hint">Bidang ${esc(D.label.toLowerCase())} ${esc(x.nama)} peringkat <b>${pos || "–"} dari ${sib.length}</b> kab/kota di provinsi ini (1 = paling tertinggal).</p>`;
  } else {
    why = provRows();
    const kabInd = { ekonomi: "miskin", pendidikan: "miskin_sma", rumah: "sanitasi_miskin", kerja: "miskin_formal" }[dk];
    if (kabInd) {
      const ki = S.kab.indikator.find((i) => i.key === kabInd);
      const ks = kabOf(r.kode).filter((k) => k[kabInd] != null).sort((a, b) => (ki.arah === "naik_buruk" ? b[kabInd] - a[kabInd] : a[kabInd] - b[kabInd])).slice(0, 3);
      extra = `<h3 class="sub">Kab/kota yang paling perlu</h3><p class="hint">Diukur dari <b>${esc((KAB_LABEL[kabInd] || ki.label).toLowerCase())}</b> (${ARAH_TXT(ki)}), jadi yang paling atas angkanya paling ${ki.arah === "naik_buruk" ? "besar" : "kecil"}.</p><ol class="plain">${ks.map((k) => `<li><span>${esc(k.nama)}</span><b class="num">${fmt(k[kabInd], 1)}%</b></li>`).join("")}</ol>`;
    }
  }
  const nInd = (provHealth || !kab ? S.meta.indikator : S.kab.indikator).filter((i) => i.dimensi === dk).length;
  const sc = score(D), who = provHealth ? `Provinsi ${r.nama}` : x.nama;
  $("#solWhy").innerHTML = `
    <div class="card-h"><h2>Kenapa ${esc(D.label.toLowerCase())}?</h2><span class="when">skor ${fmt(sc, 0)}/100${provHealth ? " (prov.)" : ""}</span></div>
    ${kab ? `<p class="hint"><button class="link-inline" type="button" data-back-prov>‹ Lihat level provinsi (${esc(r.nama)})</button></p>` : ""}
    <p class="hint">Skor ${esc(D.label.toLowerCase())} ${esc(who)}: <b>${fmt(sc, 0)} dari 100</b> (makin tinggi makin tertinggal). ${nInd > 1 ? "Ini angka-angka penyebabnya:" : "Skor ini dihitung dari satu indikator saja:"}</p>
    <ul class="ind-rows">${why}</ul>${extra}`;
  const prov = S.dir.provinsi.find((p) => p.kode === r.kode) || {};
  const jenis = S.dir.dinasMenurutDimensi[dk];
  const lk = $("#solTabs [data-sol=lokal]");
  lk.hidden = !kab;
  if (kab) lk.textContent = `Di ${x.nama}`;
  $$("#solTabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.sol === S.solTab));
  $("#solTabs [data-sol=program]").textContent = dk === "kerja" ? "Loker & pelatihan" : "Program bantuan";
  let body = "";
  if (S.solTab === "lokal" && kab) body = lokalBody(x, r, dk);
  if (S.solTab === "program") body = S.dir.nasional.filter((s) => s.dimensi === dk).map(svcRow).join("");
  if (S.solTab === "cara") body = `<ol class="steps big">${CARA[dk].map((t) => `<li>${esc(t)}</li>`).join("")}</ol><div class="note">Semua program ini gratis. Jangan beri NIK, foto KTP, atau uang ke pihak yang mengaku bisa “meloloskan” bantuan.</div>`;
  if (S.solTab === "kontak") {
    const dinasLink = safeUrl(prov[jenis]);
    body = `
    ${dinasLink ? `<div class="svc"><div><h4>${esc(DINAS_LABEL[jenis])} Prov. ${esc(r.nama)}</h4><p>Situs resmi dinas provinsi.</p></div>${linkBtn(prov[jenis])}</div>` : ""}
    <div class="svc"><div><h4>Portal Pemerintah Provinsi</h4>${prov.catatan ? `<p>${esc(prov.catatan)}</p>` : `<p>${dinasLink ? "Informasi dan kontak pemprov." : `Situs khusus ${esc(DINAS_LABEL[jenis])} belum tercatat. Cari lewat portal provinsi ini.`}</p>`}</div>${linkBtn(prov.portal)}</div>
    ${S.dir.nasional.filter((s) => s.dimensi === "umum").map(svcRow).join("")}
    ${kab ? `<p class="muted" style="margin-top:8px">Kontak dinas ${esc(x.nama)} ada di tab <b>Di ${esc(x.nama)}</b>.</p>` : ""}`;
  }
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
  if (!j) throw new Error(r.status === 404 || r.status === 501 || r.status === 405 ? "Fitur ini belum tersedia di pratinjau. Fitur ini berjalan di versi yang sudah di-deploy." : `Server mengirim balasan yang tidak dikenal (${r.status}).`);
  if (!r.ok) throw new Error(j.error || `Terjadi kesalahan (${r.status}).`);
  return j;
}
function bindCounter(input, out) { const f = () => (out.textContent = input.value.length); input.addEventListener("input", f); f(); }
function initAsisten() {
  const form = $("#aiForm"), out = $("#aiOut"), btn = $("#aiBtn"), txt = $("#aiText"), btnLabel = btn.querySelector("span");
  txt.addEventListener("input", () => { $("#aiErr").hidden = true; });
  bindCounter(txt, $("#aiCount"));
  $$("[data-contoh]").forEach((b) => b.addEventListener("click", () => { txt.value = b.dataset.contoh; txt.dispatchEvent(new Event("input")); txt.focus(); }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pesan = txt.value.trim(), err = $("#aiErr");
    err.hidden = true; txt.removeAttribute("aria-invalid");
    if (pesan.length < 10) { err.textContent = "Ceritakan kondisimu minimal 10 karakter."; err.hidden = false; txt.setAttribute("aria-invalid", "true"); txt.focus(); return; }
    btn.disabled = true; btnLabel.textContent = "Mencari bantuan…";
    maskot.say("Sebentar, aku baca ceritamu dulu…", "mikir", { stay: true, el: out });
    out.innerHTML = `<div class="alert info">AI sedang membaca ceritamu…</div>`;
    try {
      const j = await postJSON("/api/asisten", { pesan, provinsi: $("#aiProv").value || undefined });
      if (!j.relevan) { maskot.say("Coba ceritakan lagi soal ekonomi, pendidikan, kesehatan, rumah, atau pekerjaan ya.", "mikir", { el: txt }); out.innerHTML = `<div class="alert info">${esc(j.pesan_tambahan || j.ringkasan || "Ceritakan kebutuhanmu soal ekonomi, pendidikan, kesehatan, rumah, atau pekerjaan.")}</div>`; return; }
      out.innerHTML = `<div class="alert ok">${esc(j.ringkasan)}</div>
        ${j.rekomendasi.map((s) => `<div class="svc"><div><h4>${esc(s.layanan)}</h4><p>${esc(s.alasan)}</p>${s.langkah ? `<p><b>Langkah:</b> ${esc(s.langkah)}</p>` : ""}${s.kontak ? `<p class="muted">${esc(s.kontak)}</p>` : ""}</div>${linkBtn(s.link)}</div>`).join("")}
        ${(j.dinas || []).map((d) => safeUrl(d.link) ? `<div class="svc"><div><h4>${esc(DINAS_LABEL[d.jenis] || "Dinas")} ${j.provinsi ? esc(j.provinsi.nama) : ""}${d.cadangan ? " (portal provinsi)" : ""}</h4></div>${linkBtn(d.link)}</div>` : "").join("")}
        ${j.mode === "cadangan" ? `<div class="alert info">Asisten AI sedang tidak tersedia, jadi daftar ini dipilih otomatis dari direktori layanan resmi.</div>` : ""}
        ${j.pesan_tambahan ? `<div class="alert info">${esc(j.pesan_tambahan)}</div>` : ""}
        <p class="muted" style="margin-top:8px">${esc(j.catatan)}</p>`;
      maskot.say(`Ketemu ${j.rekomendasi.length} program yang cocok. Ini daftarnya!`, "jempol", { el: out });
    } catch (err) { out.innerHTML = `<div class="alert err">${esc(err.message)} Kamu juga bisa pakai tab <b>Cek kelayakan</b>, yang tidak butuh AI.</div>`; maskot.say("Waduh, ada kendala. Kamu bisa coba tab Cek kelayakan, tanpa AI.", "mikir", { el: out }); }
    finally { btn.disabled = false; btnLabel.textContent = "Cari bantuan"; }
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
    if (!r.ok) { const e = new Error(j.error); e.belumAktif = !!j.belum_aktif; throw e; }
    $("#suaraBadge").textContent = j.total; $("#suaraBadge").hidden = !j.total;
    const list = j.laporan_disetujui || [];
    box.innerHTML = `<p class="muted">${fmt(j.total, 0)} laporan masuk${j.total_data_contoh ? `, termasuk ${fmt(j.total_data_contoh, 0)} data contoh (bukan laporan asli)` : ""}.</p>` +
      (list.length ? list.map((x) => `<div class="report"><div class="meta"><b>${esc(x.nama_provinsi)}</b>${x.kabkota ? ` · ${esc(x.kabkota)}` : ""} <span class="tag">${esc(x.dimensi)}</span><span class="tag ${x.urgensi === "tinggi" ? "warn" : ""}">urgensi ${esc(x.urgensi)}</span>${x.sumber === "contoh" ? '<span class="tag warn">data contoh</span>' : ""}</div>${esc(x.ringkasan)}</div>`).join("") : `<p class="muted">Belum ada laporan yang lolos moderasi.</p>`);
  } catch (e) {
    box.innerHTML = `<p class="muted">${e?.belumAktif ? "Suara Warga belum aktif. Laporan yang sudah lolos moderasi akan tampil di sini." : "Laporan warga belum bisa dimuat saat ini. Coba lagi nanti."}</p>`;
  }
}

// ======================================================================
// BOBOT & TENTANG DATA
// ======================================================================
function renderWeights() {
  $("#weights").innerHTML = DIMS.map((d) => `<div class="w-row" id="wr-${d.key}"><label for="w-${d.key}">${d.label}</label><input type="range" id="w-${d.key}" min="0" max="100" step="1" value="${Math.round(S.weights[d.key])}" data-w="${d.key}"><output id="o-${d.key}"></output></div>`).join("") + '<p class="muted" id="wNote" hidden>Bobot Kesehatan tidak dipakai di tingkat kab/kota (datanya tidak ada). Empat bidang lain dihitung proporsional.</p>';
  updateWeightOutputs(); syncWeightsUI();
}
function updateWeightOutputs() {
  DIMS.forEach((d) => { $(`#o-${d.key}`).textContent = fmt(S.weights[d.key], 0) + "%"; $(`#w-${d.key}`).value = Math.round(S.weights[d.key]); });
  $("#bobotBadge").textContent = DIMS.every((d) => Math.abs(S.weights[d.key] - 20) < 0.5) ? "Seimbang" : "Disesuaikan";
}
/** Slider Kesehatan disembunyikan saat tampilan sedang memakai data kab/kota. */
function kabContext() {
  return (current === "dashboard" && S.level === "kab") || (current === "ranking" && S.rankMode === "kab") || (["detail", "solusi", "simulasi"].includes(current) && !!S.selKab);
}
function syncWeightsUI() {
  const k = kabContext();
  $("#wr-kesehatan") && ($("#wr-kesehatan").hidden = k);
  $("#wNote") && ($("#wNote").hidden = !k);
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
      <p class="muted" style="margin-top:6px">${[...new Set([M.catatan, K.catatan].flatMap((t) => String(t).split(/(?<=\.)\s+/)))].map(esc).join(" ")}</p>`;
    $("#docData").dataset.done = "1";
  }
}

// ======================================================================
// SIMULASI "BAGAIMANA JIKA" + WILAYAH SERUPA
// ======================================================================
const SIM = { key: "", vals: {}, dim: null };
function simUnit() {
  const f = focusItem(), isKab = f.kab;
  const items = isKab ? S.kab.kabkota : S.meta.provinsi;
  const indikator = isKab ? S.kab.indikator : S.meta.indikator;
  const target = isKab ? items.findIndex((k) => k.prov === f.x.prov && k.no === f.x.no) : items.findIndex((p) => p.kode === f.x.kode);
  return { isKab, items, indikator, dims: f.dims, target, x: f.x, key: isKab ? "k:" + f.x.id : "p:" + f.x.kode };
}
const indLabel = (ind, isKab) => (isKab ? KAB_LABEL[ind.key] || ind.label : (NAMA_MUDAH[ind.key] || [ind.label])[0]);
const indUnit = (ind) => (ind.satuan === "%" ? "%" : ind.satuan ? " " + ind.satuan : "");
const bestVal = (ind, vals) => (ind.arah === "naik_buruk" ? Math.min(...vals) : Math.max(...vals));
function simRange(u, ind) {
  const vals = u.items.map((p) => p[ind.key]).filter((v) => v != null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return { lo, hi, med: median(vals), best: bestVal(ind, vals), step: Math.max(0.01, Math.round(((hi - lo) / 400) * 100) / 100) };
}
function simFill() {
  const sel = S.sel, selK = S.selKab;
  $("#fSimProv").value = sel;
  const ks = kabOf(sel).slice().sort((a, b) => a.no - b.no);
  $("#fSimKab").innerHTML = `<option value="">Tingkat provinsi</option>` + ks.map((k) => `<option value="${k.id}">${esc(k.nama)}</option>`).join("");
  $("#fSimKab").value = selK || "";
}
function renderSimulasi() {
  simFill();
  const u = simUnit();
  if (SIM.key !== u.key) { SIM.key = u.key; SIM.vals = {}; SIM.dim = null; SIM.open = new Set([u.x.lemah]); }
  SIM.open ??= new Set([u.x.lemah]);
  const row = (ind) => {
    const cur = u.x[ind.key], nm = indLabel(ind, u.isKab);
    if (cur == null) return `<div class="sr na"><div class="sr-top"><span class="sr-lbl">${esc(nm)}</span><span class="sr-val muted">data tidak tersedia</span></div></div>`;
    const r = simRange(u, ind), v = SIM.vals[ind.key] ?? cur, d = dec(ind.key), un = esc(indUnit(ind));
    return `<div class="sr${SIM.vals[ind.key] != null ? " changed" : ""}" data-row="${ind.key}">
      <div class="sr-top"><span class="sr-lbl">${esc(nm)} <span class="sr-dir" title="${ARAH_TXT(ind)}">${ind.arah === "naik_buruk" ? "↓ baik" : "↑ baik"}</span></span><span class="sr-val" data-val="${ind.key}">${simValTxt(ind, cur, SIM.vals[ind.key])}</span></div>
      <div class="sr-in"><span class="sr-track"><input type="range" min="${r.lo}" max="${r.hi}" step="${r.step}" value="${v}" data-sim="${ind.key}" aria-label="${esc(nm)}" style="--p:${(((v - r.lo) / (r.hi - r.lo || 1)) * 100).toFixed(1)}%"><button type="button" class="sr-med" data-simset="${ind.key}:med" style="left:${(((r.med - r.lo) / (r.hi - r.lo || 1)) * 100).toFixed(1)}%" title="Klik: samakan dengan median (${fmt(r.med, d)}${un})" aria-label="Samakan dengan median ${fmt(r.med, d)}${un}"></button></span>
        <input type="number" class="sim-num" min="${r.lo}" max="${r.hi}" step="${r.step}" value="${Number(v).toFixed(d)}" data-simnum="${ind.key}" aria-label="Nilai baru ${esc(nm)}"></div>
    </div>`;
  };
  const groups = u.dims.map((dm) => {
    const inds = u.indikator.filter((i) => i.dimensi === dm.key);
    if (!inds.length) return "";
    const n = inds.filter((i) => SIM.vals[i.key] != null).length;
    return `<details class="sg" data-sg="${dm.key}"${SIM.open.has(dm.key) ? " open" : ""}>
      <summary><i style="background:${dm.color}"></i><span>${dm.label}</span>${dm.key === u.x.lemah ? '<em class="sg-weak">terlemah</em>' : ""}${n ? `<em class="sg-n">${n} diubah</em>` : ""}<b class="num">${fmt(u.x.dim[dm.key], 0)}</b></summary>
      ${inds.map(row).join("")}
    </details>`;
  }).join("");
  $("#simCtl").innerHTML = `<div class="sim-live" id="simLive" role="status"></div>
    <div class="card-h"><h2>1. Ubah angka</h2><span class="when">${esc(u.x.nama)}</span></div>
    <div class="sim-pre"><button type="button" class="chip-btn" data-simpre="lemah">Coba: bidang terlemah ke median</button>${Object.keys(SIM.vals).length ? '<button type="button" class="chip-btn" data-simpre="reset">Reset semua</button>' : ""}</div>
    <div class="sim-groups">${groups}</div>`;
  renderSimResult();
  renderSama();
}
function simValTxt(ind, cur, nv) {
  const d = dec(ind.key), un = esc(indUnit(ind));
  return nv == null ? `<b>${fmt(cur, d)}${un}</b>` : `<s>${fmt(cur, d)}</s> → <b>${fmt(nv, d)}${un}</b>`;
}
function simSetVal(key, v) {
  const u = simUnit(), ind = u.indikator.find((i) => i.key === key), r = simRange(u, ind);
  v = Math.min(r.hi, Math.max(r.lo, Number(v)));
  if (Number.isNaN(v)) return;
  if (Math.abs(v - u.x[key]) < 1e-9) delete SIM.vals[key]; else SIM.vals[key] = v;
  const d = dec(key);
  const rg = $(`[data-sim="${key}"]`), nm = $(`[data-simnum="${key}"]`), val = $(`[data-val="${key}"]`);
  if (rg) { rg.value = v; rg.style.setProperty("--p", (((v - r.lo) / (r.hi - r.lo || 1)) * 100).toFixed(1) + "%"); }
  if (nm && document.activeElement !== nm) nm.value = Number(v).toFixed(d);
  if (val) val.innerHTML = simValTxt(ind, u.x[key], SIM.vals[key]);
  rg?.closest(".sr")?.classList.toggle("changed", SIM.vals[key] != null);
}
function renderSimResult() {
  const u = simUnit(), box = $("#simRes");
  const base = { items: u.items, indikator: u.indikator, dims: u.dims, weights: S.weights, target: u.target, isKab: u.isKab };
  const before = simulate(base);
  const changed = Object.keys(SIM.vals);
  const after = changed.length ? simulate({ ...base, override: SIM.vals }) : before;
  const diff = after.indeks - before.indeks, dr = after.rank - before.rank;
  const stat = (t, r, cls = "") => `<div class="sim-box ${cls}"><div class="k">${t}</div><div class="v num">${fmt(r.indeks, 1)}</div><div class="r">#${r.rank} <span>dari ${r.n}</span></div>${catBadge(CATS[r.cat])}</div>`;
  const delta = !changed.length ? `<div class="sim-delta idle">Belum ada perubahan</div>`
    : `<div class="sim-delta ${diff < -0.05 ? "good" : diff > 0.05 ? "bad" : ""}"><b class="num">${diff > 0 ? "+" : ""}${fmt(diff, 1)}</b><span>poin indeks</span><b class="num">${dr === 0 ? "tetap" : (dr > 0 ? "↓ " : "↑ ") + Math.abs(dr)}</b><span>${dr === 0 ? "peringkat" : "peringkat prioritas"}</span></div>`;
  const msg = !changed.length ? "Geser satu slider di kiri."
    : Math.abs(diff) < 0.05 ? "Indeks hampir tidak berubah. Coba ubah indikator di bidang terlemah."
    : diff < 0 ? `<b>Lebih baik.</b> Indeks turun ${fmt(-diff, 1)} poin${dr > 0 ? `, peringkat prioritas #${before.rank} → #${after.rank}` : ""}.`
    : `<b>Lebih buruk.</b> Indeks naik ${fmt(diff, 1)} poin.`;
  const bars = u.dims.map((dm) => {
    const a = before.dim[dm.key], b = after.dim[dm.key];
    if (a == null) return "";
    const ch = Math.abs(a - b) >= 0.05;
    return `<div class="db"><span class="db-l"><i style="background:${dm.color}"></i>${dm.label}</span>
      <span class="db-t"><i class="db-a" style="width:${a.toFixed(1)}%"></i>${ch ? `<i class="db-b" style="width:${b.toFixed(1)}%;background:${dm.color}"></i>` : `<i class="db-b" style="width:${a.toFixed(1)}%;background:${dm.color}"></i>`}</span>
      <span class="db-n num">${ch ? `<s>${fmt(a, 0)}</s> <b class="${b < a ? "up-good" : "up-bad"}">${fmt(b, 0)}</b>` : `<b>${fmt(a, 0)}</b>`}</span></div>`;
  }).join("");
  const live = $("#simLive");
  if (live) live.innerHTML = changed.length ? `Indeks <b class="num">${fmt(before.indeks, 1)} → ${fmt(after.indeks, 1)}</b> · peringkat <b class="num">#${before.rank} → #${after.rank}</b>` : "Geser slider, hasilnya muncul di sini";
  box.innerHTML = `<div class="card-h"><h2>2. Hasilnya</h2><span class="when">indeks 0–100, kecil = baik</span></div>
    <div class="sim-cmp">${stat("Sekarang", before)}${delta}${stat("Sesudah", after, changed.length ? "after" : "")}</div>
    <p class="sim-msg" role="status">${msg}</p>
    <div class="dbs">${bars}</div>
    <p class="sim-note">Hitungan ulang rumus SIGAP, bukan ramalan hasil program.</p>`;
}

const kemiripan = (j) => (j < 8 ? "sangat mirip" : j < 15 ? "mirip" : "cukup mirip");
function renderSama() {
  const u = simUnit(), box = $("#simSama");
  const dk = SIM.dim && u.dims.some((d) => d.key === SIM.dim) ? SIM.dim : u.x.lemah;
  SIM.dim = dk;
  const D = dimMeta(dk);
  const res = similar({ items: u.items, indikator: u.indikator, dims: u.dims, weights: S.weights, target: u.target, dimKey: dk, limit: 3 });
  const tabs = u.dims.map((d) => `<button class="tab" role="tab" type="button" aria-selected="${d.key === dk}" data-simdim="${d.key}"><i style="background:${d.color}"></i>${d.label}</button>`).join("");
  const kindInds = u.indikator.filter((i) => i.dimensi === dk);
  const jenis = S.dir.dinasMenurutDimensi[dk];
  const card = ({ item, jarak, gap }) => {
    const prov = S.byKode[u.isKab ? item.prov : item.kode];
    const go = u.isKab ? `kab:${item.prov}-${item.no}` : `prov:${item.kode}`;
    const nm = u.isKab ? S.kabIndex[item.prov + "-" + item.no].nama : item.nama;
    const dp = S.dir.provinsi.find((p) => p.kode === prov.kode) || {};
    const rows = kindInds.map((i) => {
      const a = u.x[i.key], b = item[i.key], d = dec(i.key), un = esc(indUnit(i));
      return `<tr><td>${esc(indLabel(i, u.isKab))}</td><td class="num">${a == null ? "–" : fmt(a, d) + un}</td><td class="num ${a != null && b != null && worse(i, a, b) ? "better" : ""}">${b == null ? "–" : fmt(b, d) + un}</td></tr>`;
    }).join("");
    return `<div class="sama">
      <div class="sama-h"><div><b>${esc(nm)}</b>${u.isKab ? `<small>${esc(prov.nama)}</small>` : ""}</div><span class="tag">${kemiripan(jarak)}</span></div>
      <div class="sama-gap">${esc(D.label)}: <s class="num">${fmt(u.x.dim[dk], 0)}</s> → <b class="num">${fmt(item.dim[dk], 0)}</b><em>${fmt(gap, 0)} poin lebih baik</em></div>
      <details class="sama-more"><summary>Bandingkan angkanya</summary><table class="sama-t"><thead><tr><th>Indikator</th><th>${esc(u.x.nama)}</th><th>${esc(nm)}</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="sama-act"><button type="button" class="btn soft sm" data-simgo="${go}">Lihat detail</button>${safeUrl(dp[jenis]) ? linkBtn(dp[jenis], `${DINAS_LABEL[jenis]} ${prov.nama}`) : linkBtn(dp.portal, `Portal ${prov.nama}`)}</div></details>
    </div>`;
  };
  box.innerHTML = `<div class="card-h"><h2>3. Contoh wilayah serupa</h2></div>
    <div class="tabs small" role="tablist" aria-label="Bidang yang dibandingkan">${tabs}</div>
    <p class="sim-help">Mirip ${esc(u.x.nama)}, tapi <b>${esc(D.label.toLowerCase())}</b>-nya lebih baik.</p>
    ${res.length ? res.map(card).join("") : `<p class="muted">Tidak ada wilayah serupa yang bidang ${esc(D.label.toLowerCase())}-nya jelas lebih baik. Artinya ${esc(u.x.nama)} sudah termasuk yang terbaik di antara wilayah yang mirip.</p>`}
    <p class="sim-note">Tanyakan ke dinasnya program apa yang dipakai.</p>`;
}
function initSimulasi() {
  const v = $("#view-simulasi");
  v.addEventListener("input", (e) => {
    const k = e.target.dataset.sim ?? e.target.dataset.simnum;
    if (!k) return;
    if (e.target.dataset.simnum != null && e.target.value === "") return;
    simSetVal(k, e.target.value);
    cancelAnimationFrame(SIM.raf);
    SIM.raf = requestAnimationFrame(renderSimResult);
  });
  v.addEventListener("click", (e) => {
    const t = e.target, u = simUnit();
    const st = t.closest("[data-simset]");
    if (st) {
      const [k, how] = st.dataset.simset.split(":"), ind = u.indikator.find((i) => i.key === k), r = simRange(u, ind);
      simSetVal(k, how === "med" ? r.med : how === "best" ? r.best : u.x[k]);
      renderSimulasi(); return;
    }
    const pre = t.closest("[data-simpre]");
    if (pre) {
      SIM.vals = {};
      if (pre.dataset.simpre === "lemah") for (const ind of u.indikator.filter((i) => i.dimensi === u.x.lemah)) {
        const r = simRange(u, ind), cur = u.x[ind.key];
        if (cur != null && worse(ind, cur, r.med)) SIM.vals[ind.key] = r.med;
      }
      renderSimulasi(); return;
    }
    const sg = t.closest(".sg > summary");
    if (sg) { const g = sg.parentElement; requestAnimationFrame(() => { SIM.open[g.open ? "add" : "delete"](g.dataset.sg); }); return; }
    const dm = t.closest("[data-simdim]");
    if (dm) { SIM.dim = dm.dataset.simdim; renderSama(); return; }
    const go = t.closest("[data-simgo]");
    if (go) {
      const [kind, id] = go.dataset.simgo.split(":");
      S.solDim = null;
      if (kind === "kab") { const k = kabById(id); S.sel = k.prov; S.selKab = id; } else { S.sel = id; S.selKab = null; }
      show("detail");
    }
  });
  $("#fSimProv").onchange = (e) => { S.sel = e.target.value; S.selKab = null; S.solDim = null; renderSimulasi(); syncWeightsUI(); };
  $("#fSimKab").onchange = (e) => { S.selKab = e.target.value || null; S.solDim = null; renderSimulasi(); syncWeightsUI(); };
}

// ======================================================================
// CEK KELAYAKAN BANTUAN (tanpa AI, tanpa NIK, dihitung di browser)
// ======================================================================
function initKelayakan() {
  const form = $("#kzForm"), out = $("#kzOut");
  $("#kzFields").innerHTML = PERTANYAAN.map((q, i) => `<fieldset class="kz-q"><legend><span class="kz-n">${i + 1}</span>${esc(q.label)}${q.tipe === "banyak" ? ' <small>(boleh pilih lebih dari satu)</small>' : ""}</legend>
    <div class="kz-opts">${q.pilihan.map(([v, l]) => `<label class="kz-opt"><input type="${q.tipe === "satu" ? "radio" : "checkbox"}" name="${q.id}" value="${v}"><span>${esc(l)}</span></label>`).join("")}</div></fieldset>`).join("");
  // pilihan eksklusif ("Tidak ada"/"Tidak ada masalah") membatalkan pilihan lain
  form.addEventListener("change", (e) => {
    const t = e.target;
    if (t.type !== "checkbox") return;
    const excl = { sekolah: "tidak", rumah: "baik" }[t.name];
    const all = $$(`input[name="${t.name}"]`, form);
    if (t.checked && t.value === excl) all.forEach((c) => { if (c !== t) c.checked = false; });
    else if (t.checked) all.forEach((c) => { if (c.value === excl) c.checked = false; });
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const j = {};
    for (const q of PERTANYAAN) {
      const vs = $$(`input[name="${q.id}"]:checked`, form).map((i) => i.value);
      j[q.id] = q.tipe === "satu" ? vs[0] : vs;
    }
    const kosong = PERTANYAAN.filter((q) => (q.tipe === "satu" ? !j[q.id] : !j[q.id].length));
    $$(".kz-q", form).forEach((f, i) => f.classList.toggle("missing", kosong.includes(PERTANYAAN[i])));
    if (kosong.length) { out.innerHTML = `<div class="alert err">Jawab dulu pertanyaan nomor ${kosong.map((q) => PERTANYAAN.indexOf(q) + 1).join(", ")}.</div>`; $(".kz-q.missing", form)?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" }); return; }
    const { program, dinasDim } = cekKelayakan(j, S.dir);
    const prov = $("#kzProv").value, dp = S.dir.provinsi.find((p) => p.kode === prov);
    const dinas = dinasDim.map((d) => {
      const jenis = S.dir.dinasMenurutDimensi[d];
      return `<div class="svc"><div><h4>${esc(DINAS_LABEL[jenis])}${dp ? " " + esc(dp.nama) : ""}</h4><p>Jamban/sanitasi dan air minum layak biasanya ditangani dinas daerah. Tanyakan program yang tersedia di tempatmu.</p></div>${dp ? linkBtn(dp[jenis] || dp.portal, safeUrl(dp[jenis]) ? "Buka situs dinas" : "Buka portal provinsi") : ""}</div>`;
    }).join("");
    out.innerHTML = program.length || dinas
      ? `<div class="alert ok">Dari jawabanmu, ada <b>${program.length} program</b> yang mungkin cocok.Ini penunjuk arah awal, bukan keputusan kelayakan.</div>`
        + program.map((p) => `<div class="svc kz-res"><div><h4>${esc(p.layanan)}</h4><p>${esc(p.alasan.join(" "))}</p>${p.dokumen.length ? `<p><b>Dokumen yang biasanya perlu disiapkan:</b> ${p.dokumen.map(esc).join(", ")}.</p>` : ""}<p class="muted">${esc(p.fungsi)}</p>${p.kontak ? `<p class="muted">${esc(p.kontak)}</p>` : ""}${/konfirmasi|menolak|tutup|maintenance/i.test(p.status || "") ? `<span class="tag warn">${esc(p.status)}</span>` : ""}</div>${linkBtn(p.link)}</div>`).join("")
        + dinas
        + `<div class="note">Dokumen di atas adalah yang <b>biasanya</b> diminta. Syarat resmi dan cara daftar selalu mengikuti situs program. Jangan beri NIK, foto KTP, atau uang ke pihak yang mengaku bisa "meloloskan" bantuan. Darurat? Hubungi <b>112</b>.</div>`
      : `<div class="alert info">Dari jawabanmu belum ada program yang otomatis cocok. Coba tab <b>Ceritakan kondisimu</b>, atau buka halaman Solusi untuk melihat semua program per bidang.</div>`;
    maskot.say(program.length ? `Ada ${program.length} program yang mungkin cocok. Cek syaratnya di situs resmi ya.` : "Belum ada yang otomatis cocok. Coba ceritakan kondisimu ke asisten.", program.length ? "jempol" : "mikir");
  });
}

// ======================================================================
// KOTAK PENCARIAN (combobox): saran bertag, filter, navigasi keyboard. Dipakai di Beranda dan palet Ctrl+K.
// ======================================================================
const SB_TAG = { prov: ["Provinsi", "tg-prov"], kabupaten: ["Kabupaten", "tg-kab"], kota: ["Kota", "tg-kota"] };
const SB_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const SB_FILTERS = {
  lv: { label: "Tingkat", opts: [["all", "Semua"], ["prov", "Provinsi"], ["kabupaten", "Kabupaten"], ["kota", "Kota"]] },
  pulau: { label: "Wilayah", opts: [["all", "Semua"], ...Object.keys(PULAU).map((p) => [p, p])] },
  cat: { label: "Prioritas", opts: [["all", "Semua"], ...CATS.map((c) => [c.key, c.label])] },
};
const SB = { f: { lv: "all", pulau: "all", cat: "all" } };
const sbItems = () => [
  ...S.rows.map((r) => ({ type: "prov", item: r, nama: r.nama, sub: `#${r.rank} dari 38 provinsi`, pulau: r.pulau, cat: r.cat, rank: r.rank })),
  ...S.kabRows.map((k) => ({ type: k.jenis === "kota" ? "kota" : "kabupaten", item: k, nama: k.nama, sub: `${S.byKode[k.prov].nama} · #${k.rankNas} dari 514`, pulau: S.byKode[k.prov].pulau, cat: k.cat, rank: k.rankNas / 13.5 })),
];
function sbFilter(list) {
  const f = SB.f;
  return list.filter((x) => (f.lv === "all" || x.type === f.lv) && (f.pulau === "all" || x.pulau === f.pulau) && (f.cat === "all" || x.cat.key === f.cat));
}
function sbSearch(q) {
  const norm = (t) => t.toLowerCase().replace(/^kabupaten /, "kab. ").replace(/\s+/g, " ").trim();
  const n = norm(q), bare = n.replace(/^(kab\.|kota|provinsi) /, "");
  const all = sbFilter(sbItems());
  if (!bare) return all.sort((a, b) => a.rank - b.rank).slice(0, 6); // kosong: yang paling perlu perhatian
  const score = (x) => {
    const nm = x.nama.toLowerCase(), b = nm.replace(/^(kab\.|kota) /, "");
    if (nm === n || b === bare) return 0;
    if (b.startsWith(bare)) return 1;
    if (b.split(/[\s-]/).some((w) => w.startsWith(bare))) return 2;
    if (b.includes(bare)) return 3;
    return 9;
  };
  return all.map((x) => ({ x, s: score(x) })).filter((o) => o.s < 9).sort((a, b) => a.s - b.s || (a.x.type === "prov" ? -1 : 0) || a.x.rank - b.x.rank).slice(0, 8).map((o) => o.x);
}
const sbCount = () => Object.values(SB.f).filter((v) => v !== "all").length;
function sbRenderAll() { $$("[data-sb]").forEach((el) => el._sb?.render()); }
function sbMount(root) {
  const kind = root.dataset.sb, uid = "sb-" + kind;
  root.innerHTML = `
    <div class="sb-bar">${SB_ICON}
      <input class="sb-input" type="text" role="combobox" aria-expanded="false" aria-controls="${uid}-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="${innerWidth < 520 ? "Cari provinsi atau kab/kota" : "Cari provinsi atau kab/kota, misalnya Kota Kupang"}" aria-label="Cari wilayah">
      <kbd class="sb-kbd" aria-hidden="true">${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
      <button type="button" class="sb-fbtn" aria-expanded="false" aria-controls="${uid}-filters"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5h18l-7 8v6l-4-2v-4Z"/></svg><span>Filter</span><b class="sb-count" hidden>0</b></button>
    </div>
    <div class="sb-pop" hidden>
      <div class="sb-sec" id="${uid}-cap">Saran</div>
      <ul class="sb-list" role="listbox" id="${uid}-list" aria-labelledby="${uid}-cap"></ul>
      <div class="sb-filters" id="${uid}-filters" hidden>
        <div class="sb-sec">Filter</div>
        ${Object.entries(SB_FILTERS).map(([k, f]) => `<div class="sb-frow"><span>${f.label}:</span><div class="sb-chips" role="group" aria-label="${f.label}">${f.opts.map(([v, l]) => `<button type="button" class="sb-chip" data-f="${k}" data-v="${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>`).join("")}
      </div>
      <div class="sb-tip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/></svg>Gunakan ↑↓ untuk memilih • Enter untuk membuka • Esc untuk menutup</div>
    </div>`;
  const input = $(".sb-input", root), pop = $(".sb-pop", root), list = $(".sb-list", root), fbtn = $(".sb-fbtn", root), fbox = $(".sb-filters", root), cap = $(".sb-sec", root);
  let results = [], active = 0;
  const open = (on) => { pop.hidden = !on; input.setAttribute("aria-expanded", on); root.classList.toggle("is-open", on); };
  const render = () => {
    const q = input.value.trim();
    results = sbSearch(q);
    active = Math.min(active, Math.max(0, results.length - 1));
    cap.textContent = q ? `Hasil untuk “${q}”` : "Paling perlu perhatian";
    list.innerHTML = results.length ? results.map((x, i) => {
      const [tl, tc] = SB_TAG[x.type];
      return `<li role="option" id="${uid}-o${i}" class="sb-opt" aria-selected="${i === active}" data-i="${i}">${SB_ICON}<span class="sb-name"><b>${esc(x.nama)}</b><small>${esc(x.sub)}</small></span><span class="cat cat-${x.cat.key}">${x.cat.label}</span><span class="sb-tag ${tc}">${tl}</span></li>`;
    }).join("") : `<li class="sb-empty">Tidak ada wilayah yang cocok${sbCount() ? " dengan filter ini" : ""}. Coba nama lain${sbCount() ? " atau hapus filter" : ""}.</li>`;
    input.setAttribute("aria-activedescendant", results.length ? `${uid}-o${active}` : "");
    $$(".sb-chip", root).forEach((c) => c.setAttribute("aria-pressed", SB.f[c.dataset.f] === c.dataset.v));
    const n = sbCount(), cnt = $(".sb-count", root);
    cnt.textContent = n; cnt.hidden = !n; fbtn.classList.toggle("on", n > 0);
  };
  const pick = (i) => {
    const x = results[i];
    if (!x) return;
    open(false); input.value = ""; input.blur();
    closePalette();
    openMatch({ type: x.type === "prov" ? "prov" : "kab", item: x.item });
  };
  const move = (d) => {
    if (!results.length) return;
    active = (active + d + results.length) % results.length;
    $$(".sb-opt", list).forEach((o, i) => o.setAttribute("aria-selected", i === active));
    input.setAttribute("aria-activedescendant", `${uid}-o${active}`);
    $(`#${uid}-o${active}`)?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("focus", () => { render(); open(true); });
  input.addEventListener("input", () => { active = 0; render(); open(true); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (pop.hidden) { render(); open(true); } else move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { if (kind === "palette") closePalette(); else { open(false); input.blur(); } }
  });
  list.addEventListener("pointermove", (e) => { const o = e.target.closest(".sb-opt"); if (o && +o.dataset.i !== active) { active = +o.dataset.i; $$(".sb-opt", list).forEach((x, i) => x.setAttribute("aria-selected", i === active)); } });
  list.addEventListener("click", (e) => { const o = e.target.closest(".sb-opt"); if (o) pick(+o.dataset.i); });
  fbtn.addEventListener("click", () => { const on = fbox.hidden; fbox.hidden = !on; fbtn.setAttribute("aria-expanded", on); render(); open(true); input.focus({ preventScroll: true }); });
  root.addEventListener("click", (e) => { const c = e.target.closest(".sb-chip"); if (!c) return; SB.f[c.dataset.f] = c.dataset.v; active = 0; sbRenderAll(); input.focus({ preventScroll: true }); });
  // klik di luar menutup (kecuali palet, yang ditutup lewat latar)
  document.addEventListener("pointerdown", (e) => { if (kind !== "palette" && !root.contains(e.target)) open(false); });
  root._sb = { render, open, input, reset: () => { input.value = ""; open(false); } };
}
function openPalette() {
  const m = $("#sbModal");
  if (!m.hidden) return;
  m.hidden = false;
  document.body.classList.add("sb-lock");
  const box = $("[data-sb=palette]");
  box._sb.render(); box._sb.open(true);
  requestAnimationFrame(() => box._sb.input.focus());
}
function closePalette() {
  const m = $("#sbModal");
  if (m.hidden) return;
  m.hidden = true;
  document.body.classList.remove("sb-lock");
  $("[data-sb=palette]")._sb.reset();
}
// Navbar: pil hijau yang meluncur mengikuti kursor, lalu kembali ke halaman aktif.
function initNavGlider() {
  const nav = $("#nav"), g = document.createElement("span");
  g.className = "nav-glider"; g.setAttribute("aria-hidden", "true");
  nav.prepend(g);
  const to = (b, hover) => {
    if (!b || !b.offsetParent || matchMedia("(max-width: 980px)").matches) { g.style.opacity = 0; return; }
    g.style.opacity = 1;
    g.style.transform = `translateX(${b.offsetLeft}px)`;
    g.style.width = b.offsetWidth + "px";
    g.classList.toggle("is-hover", !!hover && b.getAttribute("aria-current") !== "page");
  };
  const home = () => to($("#nav button[aria-current=page]") || null);
  nav.addEventListener("pointerover", (e) => { const b = e.target.closest("button"); if (b) to(b, true); });
  nav.addEventListener("pointerleave", home);
  nav.addEventListener("focusin", (e) => { const b = e.target.closest("button"); if (b) to(b, true); });
  nav.addEventListener("focusout", home);
  addEventListener("resize", home);
  new MutationObserver(home).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
  requestAnimationFrame(() => { g.classList.add("no-anim"); home(); requestAnimationFrame(() => g.classList.remove("no-anim")); });
  document.fonts?.ready.then(home);
}
function initSearch() {
  $$("[data-sb]").forEach(sbMount);
  $("#sbOpen").onclick = openPalette;
  $("#sbModal").addEventListener("click", (e) => { if (e.target.closest("[data-sb-close]")) closePalette(); });
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#sbModal").hidden ? openPalette() : closePalette(); }
    else if (e.key === "/" && !typing) { e.preventDefault(); openPalette(); }
    else if (e.key === "Escape" && !$("#sbModal").hidden) closePalette();
  });
}

// ======================================================================
// NAVIGASI
// ======================================================================
const VIEWS = ["beranda", "dashboard", "detail", "ranking", "simulasi", "solusi", "asisten", "lapor", "metodologi"];
const ALIAS = { kab: "ranking" };
let current = "dashboard";
function show(view, quiet = false) {
  if (ALIAS[view]) { if (view === "kab") S.rankMode = "kab"; view = ALIAS[view]; }
  if (!VIEWS.includes(view)) view = "beranda";
  current = view;
  $$(".view").forEach((v) => v.classList.toggle("is-active", v.id === "view-" + view));
  setTimeout(() => hsAll(true), 700);
  $$("#nav button").forEach((b) => (b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  $("#nav").classList.remove("open");
  $("#menuBtn").setAttribute("aria-expanded", "false");
  if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
  renderCurrent();
  if (view === "asisten") {
    setAiTab(S.aiTab || "cerita");
    if (S.touched) for (const id of ["#aiProv", "#kzProv"]) if (!$(id).value) $(id).value = S.sel;
  }
  if (view === "dashboard" && S.selKab && MAP.svg) {
    if (S.level !== "kab") setLevel("kab");
    else if (kabMode()) requestAnimationFrame(zoomFocus);
  }
  window.scrollTo({ top: 0 });
  maskot.onView(view, MASKOT_POSE[view], MASKOT_TOUR[view], quiet);
}
const MASKOT_POSE = { beranda: "sapa", dashboard: "sapa", detail: "yakin", simulasi: "mikir", ranking: "jempol", solusi: "peta", asisten: "laptop", lapor: "bendera", metodologi: "mikir" };

// ======================================================================
// BERANDA (landing page)
// ======================================================================
const B = { picks: null, lv: "prov", pulau: "Semua", lens: "indeks", kabar: 0, prov: null, kabD: null, kabLoading: false };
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
    return `<button type="button" class="kabar-item" data-kabar="${idx}" title="${esc(d)}"><span class="tag">Insight ${idx + 1} dari ${n}</span><b>${esc(t)}</b><small>Data BPS 2026</small></button>`;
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
  simulasi: [
    { sel: "#simCtl", pose: "mikir", text: "Ubah angka indikator di sini, misalnya naikkan sanitasi ke 83%, lalu lihat indeks barunya." },
    { sel: "#simRes", pose: "yakin", text: "Ini perbandingan sebelum dan sesudah. Ingat, ini hitungan indeks, bukan ramalan hasil program." },
    { sel: "#simSama", pose: "jempol", text: "Wilayah yang mirip tetapi lebih baik di bidang ini. Tanyakan ke dinasnya program apa yang dipakai." },
  ],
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
/** Cari wilayah dari teks. Mengembalikan daftar kecocokan; lebih dari satu berarti ambigu (mis. "Kupang"). */
function placeMatches(q) {
  const norm = (t) => t.toLowerCase().replace(/\s+/g, " ").trim().replace(/^kabupaten /, "kab. ");
  const [name, provPart = ""] = String(q).split(",").map(norm);
  if (!name) return [];
  const typed = /^(kab\.|kota) /.test(name), bare = (t) => t.replace(/^(kab\.|kota) /, "");
  const inProv = (k) => !provPart || S.byKode[k.prov].nama.toLowerCase() === provPart;
  const prov = (r) => ({ type: "prov", item: r, label: r.nama + " (provinsi)" });
  const kab = (k) => ({ type: "kab", item: k, label: `${k.nama}, ${S.byKode[k.prov].nama}` });
  const exact = [
    ...(provPart ? [] : S.rows.filter((r) => r.nama.toLowerCase() === name).map(prov)),
    ...S.kabRows.filter((k) => inProv(k) && (typed ? k.nama.toLowerCase() === name : bare(k.nama.toLowerCase()) === name)).map(kab),
  ];
  if (exact.length) return exact;
  const part = bare(name);
  return [
    ...(provPart ? [] : S.rows.filter((r) => r.nama.toLowerCase().includes(part)).map(prov)),
    ...S.kabRows.filter((k) => inProv(k) && k.nama.toLowerCase().includes(part)).map(kab),
  ].slice(0, 8);
}
function openMatch(m, point = true) {
  if (current !== "dashboard") show("dashboard", true);
  if (m.type === "kab") {
    if (S.level !== "kab") setLevel("kab");
    const go = () => (MAP.kabState === "ready" ? selectKab(m.item.id, true, point) : setTimeout(go, 150));
    go();
  } else select(m.item.kode, point);
}
function maskotFind(q) {
  const m = placeMatches(q);
  if (!m.length) return false;
  if (m.length > 1) {
    maskot.say(`Ada ${m.length} yang cocok: ${m.slice(0, 4).map((x) => x.label).join("; ")}. Tulis lebih lengkap ya, misalnya "${m[0].label}".`, "mikir", { stay: true });
    return true;
  }
  openMatch(m[0]);
  return true;
}
/** Dari tombol "Buka peta interaktif" di Beranda: mulai dari tampilan nasional, tanpa sisa pilihan sebelumnya. */
function bukaPetaBaru() {
  S.pulau = "Semua"; S.selKab = null; S.lensa = B.lens || "indeks";
  $("#fPulau").value = "Semua"; $("#fPulau2").value = "Semua";
  $$("[data-sb]").forEach((el) => el._sb?.reset());
  if (S.level !== "prov") setLevel("prov"); else resetZoom();
  renderLens();
}
function setAiTab(tab) {
  S.aiTab = tab;
  $$("#aiTabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.aitab === tab));
  $$("#view-asisten .ai-pane").forEach((p) => (p.hidden = p.dataset.pane !== tab));
}
function renderCurrent() {
  if (current === "beranda") renderBeranda();
  if (current === "dashboard") renderDashboard();
  if (current === "detail") renderDetail();
  if (current === "ranking") renderRanking();
  if (current === "solusi") renderSolusi();
  if (current === "simulasi") renderSimulasi();
  if (current === "metodologi") renderDoc();
  syncWeightsUI();
}
function fillSelects() {
  const pulau = ["Semua", ...Object.keys(PULAU)].map((k) => `<option value="${esc(k)}">${k === "Semua" ? "Semua wilayah" : esc(k)}</option>`).join("");
  $("#fPulau").innerHTML = pulau; $("#fPulau2").innerHTML = pulau;
  const provOpts = [...S.meta.provinsi].sort((a, b) => a.nama.localeCompare(b.nama)).map((p) => `<option value="${p.kode}">${esc(p.nama)}</option>`).join("");
  for (const id of ["#fSolProv", "#fDetProv"]) $(id).innerHTML = provOpts;
  $("#fRankProv").innerHTML = `<option value="ALL">Semua provinsi</option>` + provOpts;
  $("#aiProv").insertAdjacentHTML("beforeend", provOpts);
  $("#kzProv").insertAdjacentHTML("beforeend", provOpts);
  $("#fSimProv").innerHTML = provOpts;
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
    if (nav) { if (t.closest("[data-fresh]")) bukaPetaBaru(); show(nav.dataset.view); return; }
    const lens = t.closest("[data-lens]");
    if (lens) {
      if (lens.getAttribute("aria-disabled") === "true") { $("#levelNote").textContent = "Kesehatan: data hanya ada per provinsi."; return; }
      S.lensa = lens.dataset.lens; renderLens(); paintMap(); return;
    }
    const sb2 = t.closest("[data-src]");
    if (sb2) { sb2.closest("li")?.classList.toggle("show-src"); return; }
    const at = t.closest("[data-aitab]");
    if (at) { setAiTab(at.dataset.aitab); return; }
    const lv = t.closest("[data-level]");
    if (lv) { setLevel(lv.dataset.level); return; }
    const rk = t.closest("[data-rank]");
    if (rk) { S.rankMode = rk.dataset.rank; S.rankLimit = 25; renderRanking(); syncWeightsUI(); return; }
    const ins = t.closest("[data-ins]");
    if (ins) { S.insTab = ins.dataset.ins; renderInsights(); return; }
    const sol = t.closest("[data-sol]");
    if (sol) { S.solTab = sol.dataset.sol; renderSolusi(); return; }
    if (t.closest("[data-export]")) { exportExcel(t.closest("[data-export]")); return; }
    const doc = t.closest("[data-doc]");
    if (doc) { S.docTab = doc.dataset.doc; renderDoc(); return; }
    if (t.closest("[data-rankmore]")) { S.rankLimit = (S.rankLimit || 25) + 25; renderRanking(); return; }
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
      S.sel = pr.dataset.kode; S.selKab = null; S.solDim = null; S.touched = true;
      if (current === "ranking") show("detail"); else renderCurrent();
      return;
    }
    const kb = t.closest("[data-kab]");
    if (kb && !kb.closest("svg")) {
      const k = kabById(kb.dataset.kab);
      if (!k) return;
      if (current === "dashboard") return selectKab(k.id);
      S.sel = k.prov; S.selKab = k.id; S.solDim = null; S.touched = true;
      if (current === "ranking") show("detail"); else renderCurrent();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches?.("li[data-kode], li[data-kab], tr[data-kode], tr[data-kab]")) e.target.click();
    if (e.key === "Escape") toggleBobot(false);
  });
  $("#fPulau").onchange = (e) => setPulau(e.target.value);
  $("#fPulau2").onchange = (e) => setPulau(e.target.value);
  $("#fRankProv").onchange = (e) => { S.rankProv = e.target.value; S.rankLimit = 25; renderRanking(); };
  let qT;
  $("#rankSearch").oninput = (e) => { clearTimeout(qT); qT = setTimeout(() => { S.rankQuery = e.target.value; S.rankLimit = 25; renderRanking(); }, 120); };
  $("#solBody").addEventListener("change", (e) => {
    if (e.target.id !== "solKec") return;
    S.solKec = S.solKec || {};
    S.solKec[e.target.dataset.kab] = e.target.value;
    renderSolusi();
    $("#solKec")?.focus();
  });
  $("#fSolProv").onchange = (e) => { S.touched = true; S.sel = e.target.value; S.selKab = null; S.solDim = null; renderSolusi(); };
  $("#fDetProv").onchange = (e) => { S.touched = true; S.sel = e.target.value; S.selKab = null; S.solDim = null; renderDetail(); };
  $("#menuBtn").onclick = () => { const o = $("#nav").classList.toggle("open"); $("#menuBtn").setAttribute("aria-expanded", o); };
  // menu HP: tutup saat ketuk di luar, tekan Esc, atau mulai menggulir
  const closeMenu = () => { if (!$("#nav").classList.contains("open")) return; $("#nav").classList.remove("open"); $("#menuBtn").setAttribute("aria-expanded", "false"); };
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#nav, #menuBtn")) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  addEventListener("scroll", closeMenu, { passive: true });
  $("#openBobot").onclick = () => toggleBobot();
  $("#closeBobot").onclick = () => toggleBobot(false);
  let wRaf = 0;
  $("#weights").addEventListener("input", (e) => {
    const k = e.target.dataset.w;
    if (!k) return;
    setWeight(k, Number(e.target.value));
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
  for (const k of S.kab.kabkota) if (k.jenis === "kabupaten" && !k.nama.startsWith("Kab. ")) k.nama = "Kab. " + k.nama;
  recompute();
  S.sel = S.rows[0].kode;
  fillSelects(); bindUI(); renderLens(); renderWeights();
  initAsisten(); initLapor(); initSimulasi(); initKelayakan(); initSearch();
  // isi berubah (tab, filter): perbarui petunjuk geser
  new MutationObserver(() => { clearTimeout(hsAll.m); hsAll.m = setTimeout(() => hsAll(), 120); }).observe($("main"), { childList: true, subtree: true });
  initNavGlider();
  const onScroll = () => document.body.classList.toggle("scrolled", scrollY > 6);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  maskot.init({
    views: ["dashboard", "asisten"], // maskot hanya di Peta dan Asisten AI
    docks: { asisten: ".ai-page-bar" }, // di Asisten AI: berdiri di sisi kanan kartu judul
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
