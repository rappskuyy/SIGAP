// Maskot komodo berbaju batik: pemandu yang berjalan ke bagian halaman yang sedang dijelaskan,
// menunjuk provinsi di peta, dan punya menu fungsi (tur, cari wilayah, prioritas, bantuan, lapor).
// Gambar: assets/maskot/*.webp (dipotong dari lembar karakter buatan tim, latar transparan).
// Tanpa library. Gerak lewat CSS transition; dimatikan kalau pengguna memilih "kurangi gerakan".

// Lebar/tinggi tiap pose (semua tinggi 300 px) + titik tangan (0..1) dan arah tunjuknya.
const POSE = {
  sapa: { r: 273 / 300, hand: [0.04, 0.42], dir: -1 },
  peta: { r: 236 / 300, hand: [0.96, 0.33], dir: 1 },
  jempol: { r: 216 / 300, hand: [0.86, 0.3], dir: 1 },
  mikir: { r: 205 / 300, hand: [0.8, 0.35], dir: 1 },
  yakin: { r: 218 / 300, hand: [0.82, 0.4], dir: 1 },
  laptop: { r: 430 / 300, hand: [0.75, 0.45], dir: 1 },
  bendera: { r: 220 / 300, hand: [0.9, 0.3], dir: 1 },
  sorak: { r: 210 / 300, hand: [0.85, 0.25], dir: 1 },
};
const src = (p) => `assets/maskot/${p}.webp`;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const root = $("#maskot");
const btn = root.querySelector(".maskot-btn");
let img = root.querySelector("img");
const bubble = root.querySelector(".maskot-bubble");
const typed = bubble.querySelector(".maskot-typed");
const live = bubble.querySelector(".maskot-live");
const extra = bubble.querySelector(".maskot-extra");
const closeBtn = bubble.querySelector(".maskot-x");

let pose = "sapa", mode = "hidden", target = null, pos = { x: 12, y: innerHeight }, homeX = 12;
let hideTimer = 0, typeTimer = 0, hovering = false, sleeping = false;
// Maskot bisa dimatikan pengguna; pilihan disimpan di perangkat ini.
const OFF_KEY = "maskot-off";
let off = false;
try { off = localStorage.getItem(OFF_KEY) === "1"; } catch {}
let cfg = { actions: [], places: [], find: () => null };
let tourSteps = [], tourIdx = 0, viewSteps = [];
const loaded = new Set(["sapa"]);

// ---------- ukuran & posisi ----------
const H = () => img.offsetHeight || 150;
const W = (p = pose) => H() * POSE[p].r;
const topLimit = () => (document.querySelector(".top")?.getBoundingClientRect().bottom ?? 60) + 4;

// Gerak digerakkan requestAnimationFrame: lintasan ease-in-out + lengkung kecil + langkah kaki,
// jadi perpindahan tetap mulus walau tujuan berubah di tengah jalan.
// Gerak memakai Web Animations API: lintasan dihitung sekali (ease-in-out + lengkung + langkah kecil),
// lalu dijalankan browser di compositor. Mulus, dan tetap sampai tujuan walau halaman sedang sibuk.
let cur = { x: 12, y: innerHeight + 40 }, moveAnim = null;
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const tf = (x, y) => `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
const apply = () => (root.style.transform = tf(cur.x, cur.y));
const walking = () => root.classList.contains("walking");
/** Posisi yang sedang tampil (termasuk di tengah animasi). */
function shownXY() {
  const t = getComputedStyle(root).transform;
  if (t && t !== "none") { const m = new DOMMatrixReadOnly(t); return { x: m.m41, y: m.m42 }; }
  return { ...cur };
}
function place(x, y, { walk = true } = {}) {
  const w = W(), h = H();
  x = Math.max(4, Math.min(innerWidth - w - 4, x));
  y = Math.max(topLimit() - h * 0.25, Math.min(innerHeight - h - 2, y)); // selalu utuh, tidak terpotong tepi bawah
  pos = { x, y };
  fitBubble();
  if (!walk && walking()) { cur = { x, y }; apply(); return; } // sedang jalan: tujuan akhir ikut bergeser
  const from = shownXY();
  moveAnim?.cancel();
  moveAnim = null;
  cur = { x, y };
  apply();
  const dist = Math.hypot(x - from.x, y - from.y);
  if (!walk || reduce || dist < 2 || !root.animate) { arriveAt = 0; root.classList.remove("walking"); return; }
  const dur = Math.min(1300, Math.max(420, 280 + dist * 0.9));
  const hops = Math.max(1, Math.round(dist / 130)), arc = Math.min(36, dist * 0.06), n = Math.max(10, Math.min(36, Math.round(dur / 35)));
  const frames = [];
  for (let i = 0; i <= n; i++) {
    const p = i / n, e = easeIO(p);
    const lift = Math.sin(p * Math.PI) * arc + Math.abs(Math.sin(p * Math.PI * hops)) * 6 * (1 - p);
    frames.push({ transform: tf(from.x + (x - from.x) * e, from.y + (y - from.y) * e - lift) });
  }
  const a = (moveAnim = root.animate(frames, { duration: dur, easing: "linear" }));
  arriveAt = performance.now() + dur;
  if (dist > 40) { btn.classList.toggle("face-left", x < from.x - 1); root.classList.add("walking"); }
  // "sampai" = animasinya benar-benar selesai, bukan tebakan waktu
  a.finished.then(() => { if (moveAnim === a) { moveAnim = null; root.classList.remove("walking"); faceTarget(); } }, () => {});
}
/** Taruh balon di sisi yang muat: kanan, kiri, atau di atas kepala (layar sempit). */
function fitBubble() {
  const w = W(), bw = Math.min(bubble.offsetWidth || 260, innerWidth - 16);
  const right = innerWidth - (pos.x + w + 6) - 8, left = pos.x - 6 - 8;
  bubble.classList.remove("left", "mk-above", "mk-under");
  bubble.style.left = "";
  if (bw > right && bw <= left) bubble.classList.add("left");
  else if (bw > right) {
    bubble.classList.add("mk-above");
    const tw = Math.min(bubble.offsetWidth || bw, innerWidth - 16);
    bubble.style.left = Math.round(Math.max(8 - pos.x, Math.min((w - tw) / 2, innerWidth - 8 - pos.x - tw))) + "px";
  }
  bubble.classList.toggle("mk-under", bubble.classList.contains("mk-above") && pos.y - (bubble.offsetHeight || 80) < topLimit());
  bubble.classList.toggle("low", !bubble.classList.contains("mk-above") && pos.y < topLimit() + 90);
}
let wantFlip = false, arriveAt = 0, pending = false, seq = 0;
function faceTarget() { btn.classList.toggle("face-left", wantFlip); }

const HOME_X = 8; // tempat diam: pojok kiri bawah
const pickHome = () => HOME_X;
function goHome(walk = true, rehome = true) {
  mode = "home"; target = null; clearFocus();
  root.classList.add("idle");
  if (rehome) homeX = pickHome();
  wantFlip = homeX + W() / 2 > innerWidth / 2; // menghadap ke tengah layar
  place(homeX, innerHeight - H() - 2, { walk });
  if (!walking()) faceTarget();
}

function visible(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}
function clearFocus() { document.querySelectorAll(".mk-focus").forEach((e) => e.classList.remove("mk-focus")); }

/** Berjalan ke samping elemen dan menunjuknya dengan tangan pose saat ini. */
function anchor(el, walk = true) {
  const r = el.getBoundingClientRect(), w = W(), h = H(), P = POSE[pose];
  const cy = r.top + Math.min(r.height / 2, 46);
  // sisi pilihan: tangan menunjuk ke arah elemen
  const fitsLeft = r.left - w * 0.9 > 4, fitsRight = r.right + w * 0.9 < innerWidth - 4;
  let side = P.dir === 1 ? (fitsLeft || !fitsRight ? "left" : "right") : (fitsRight || !fitsLeft ? "right" : "left");
  const flip = (side === "left" && P.dir === -1) || (side === "right" && P.dir === 1);
  const hx = flip ? 1 - P.hand[0] : P.hand[0];
  let x = side === "left" ? r.left + 6 - hx * w : r.right - 6 - hx * w;
  let y = cy - P.hand[1] * h;
  // elemen selebar layar (mis. di HP): berdiri di pojok bawahnya
  if (!fitsLeft && !fitsRight) { x = side === "left" ? r.left + 4 : r.right - w - 4; y = Math.min(r.bottom, innerHeight) - h * 0.85; }
  wantFlip = flip;
  place(x, y, { walk });
}

function pointAt(el, { scroll = true } = {}) {
  if (!visible(el)) return goHome();
  mode = "anchor"; target = el; clearFocus();
  if (!(el instanceof SVGElement)) el.classList.add("mk-focus");
  const r = el.getBoundingClientRect();
  const off = r.bottom < topLimit() || r.top > innerHeight - 60;
  if (off && scroll) {
    el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    pending = true;
    setTimeout(() => { pending = false; if (target === el) anchor(el); }, reduce ? 0 : 420);
  } else anchor(el);
}

// ikuti elemen saat halaman di-scroll / ukuran layar berubah
let raf = 0;
const follow = () => {
  cancelAnimationFrame(raf);
  if (off) return;
  raf = requestAnimationFrame(() => {
    if (mode === "anchor" && target && visible(target)) anchor(target, false);
    else if (mode === "home") {
      goHome(false, false);
    }
  });
};
addEventListener("scroll", follow, { passive: true, capture: true });
addEventListener("resize", follow);

// ---------- pose ----------
function load(p) {
  if (loaded.has(p)) return Promise.resolve();
  return new Promise((done) => {
    const im = new Image();
    const finish = () => { loaded.add(p); done(); };
    im.onload = im.onerror = finish;
    setTimeout(finish, 700); // jangan pernah menunggu selamanya
    im.src = src(p);
  });
}
function replay(cls) { img.classList.remove("hop"); void img.offsetWidth; img.classList.add(cls); }
let poseToken = 0;
/** Ganti pose: satu gambar saja, memudar singkat lalu muncul lagi (tidak pernah dua gambar bertumpuk). */
function setPose(p) {
  if (!POSE[p]) return;
  if (p === pose) return;
  pose = p; // ukuran pose baru langsung dipakai untuk menghitung posisi
  const my = ++poseToken;
  img.classList.add("mk-fade");
  Promise.all([load(p), new Promise((r) => setTimeout(r, reduce ? 0 : 130))]).then(() => {
    if (my !== poseToken) return;
    img.src = src(p);
    img.width = Math.round(300 * POSE[p].r);
    img.classList.remove("mk-fade");
  });
}

// ---------- balon ----------
function type(text) {
  clearInterval(typeTimer);
  live.textContent = text;
  if (reduce) { typed.textContent = text; return; }
  let i = 0;
  typed.textContent = "";
  typeTimer = setInterval(() => { i = Math.min(text.length, i + 2); typed.textContent = text.slice(0, i); if (i >= text.length) clearInterval(typeTimer); }, 16);
}
function scheduleHide(ms) {
  clearTimeout(hideTimer);
  if (!ms) return;
  hideTimer = setTimeout(function tick() {
    if (hovering || bubble.contains(document.activeElement)) { hideTimer = setTimeout(tick, 1200); return; }
    close();
  }, ms);
}
function open(text, { p, el, stay = false, html = "" } = {}) {
  if (off) return;
  sleeping = false; root.classList.remove("sleep", "idle");
  const my = ++seq;
  clearTimeout(hideTimer); clearInterval(typeTimer);
  bubble.classList.remove("show");
  const speak = () => {
    if (my !== seq) return;
    if (pending || moveAnim?.playState === "running") return setTimeout(speak, 60); // tunggu sampai tiba
    extra.innerHTML = html;
    typed.textContent = text; // ukur dengan teks penuh dulu
    fitBubble();
    bubble.classList.add("show");
    type(text);
    scheduleHide(stay ? 0 : Math.min(12000, 5000 + text.length * 45));
  };
  const go = () => {
    if (my !== seq) return;
    if (el) pointAt(el); else if (mode !== "anchor") { mode = "free"; place(pos.x, innerHeight - H() - 2); }
    speak();
  };
  if (p && p !== pose) setPose(p);
  go();
}
export function close() {
  seq++;
  clearTimeout(hideTimer); clearInterval(typeTimer);
  bubble.classList.remove("show");
  tourSteps = [];
  goHome();
}

/** Bicara; el = elemen yang ditunjuk (opsional). */
export function say(text, p, { el, stay = false } = {}) { open(text, { p, el, stay }); }

// ---------- tur ----------
function tourStep() {
  const s = tourSteps[tourIdx];
  if (!s) return close();
  const last = tourIdx === tourSteps.length - 1;
  open(s.text, {
    p: s.pose, el: $(s.sel), stay: true,
    html: `<div class="mk-nav"><span>${tourIdx + 1}/${tourSteps.length}</span>${tourIdx ? `<button type="button" class="mk-chip" data-mk="prev">‹ Kembali</button>` : ""}<button type="button" class="mk-chip pri" data-mk="${last ? "done" : "next"}">${last ? "Selesai ✓" : "Lanjut ›"}</button></div>`,
  });
}
export function tour(steps, start = 0) {
  if (off) return;
  tourSteps = steps.filter((s) => visible($(s.sel)));
  tourIdx = start;
  if (!tourSteps.length) return say("Di halaman ini belum ada yang bisa aku tunjukkan.", "mikir");
  tourStep();
}

// ---------- menu fungsi ----------
function menu() {
  const chips = cfg.actions.map((a, i) => `<button type="button" class="mk-chip" data-act="${i}">${esc(a.label)}</button>`).join("");
  open("Mau aku bantu apa?", {
    p: "sapa", stay: true,
    html: `<div class="mk-chips"><button type="button" class="mk-chip pri" data-mk="tour">Tur halaman ini</button><button type="button" class="mk-chip" data-mk="find">Cari wilayahku</button>${chips}<button type="button" class="mk-chip ghost" data-mk="off">Matikan maskot</button></div>`,
  });
}
function finder() {
  open("Ketik nama provinsi atau kab/kota, nanti aku tunjukkan di peta.", {
    p: "peta", stay: true,
    html: `<form class="mk-find"><input class="input" list="mkPlaces" placeholder="Contoh: Kabupaten Sumba Timur" aria-label="Nama wilayah" required><button class="mk-chip pri" type="submit">Cari</button></form>`,
  });
  setTimeout(() => extra.querySelector("input")?.focus({ preventScroll: true }), 60);
}

bubble.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mk],[data-act]");
  if (!b) return;
  if (b.dataset.act) { const a = cfg.actions[+b.dataset.act]; bubble.classList.remove("show"); a.run(); return; }
  const k = b.dataset.mk;
  if (k === "next") { tourIdx++; tourStep(); }
  else if (k === "prev") { tourIdx--; tourStep(); }
  else if (k === "done") { close(); }
  else if (k === "tour") tour(viewSteps);
  else if (k === "find") finder();
  else if (k === "off") setEnabled(false);
});
bubble.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = e.target.querySelector("input").value.trim();
  if (q && !cfg.find(q)) say(`"${q}" belum ketemu. Coba tulis nama lengkapnya, misalnya "Kota Kupang".`, "mikir", { stay: true });
});

btn.addEventListener("click", () => {
  if (sleeping) { sleeping = false; root.classList.remove("sleep"); }
  if (bubble.classList.contains("show")) { close(); return; }
  replay("hop");
  menu();
});
closeBtn.addEventListener("click", close);
for (const el of [btn, bubble]) {
  el.addEventListener("pointerenter", () => { hovering = true; if (mode === "home") root.classList.remove("idle"); });
  el.addEventListener("pointerleave", () => { hovering = false; if (mode === "home" && !bubble.classList.contains("show")) root.classList.add("idle"); });
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && bubble.classList.contains("show")) close(); });

// ---------- API untuk app.js ----------
const seen = new Set();
/** Dipanggil tiap pindah halaman. */
export function onView(view, p, steps, quiet = false) {
  viewSteps = steps || [];
  tourSteps = [];
  seq++;
  clearTimeout(hideTimer);
  bubble.classList.remove("show");
  if (off) return;
  if (quiet) { seen.add(view); return; }
  // Diam di pojok: tidak ganti pose, tidak melompat. Tur hanya kalau dipilih dari menu maskot.
  if (mode !== "anchor" || !visible(target)) { setPose("sapa"); goHome(false); }
}
export function init(c) {
  cfg = { ...cfg, ...c };
  const dl = document.createElement("datalist");
  dl.id = "mkPlaces";
  dl.innerHTML = cfg.places.map((n) => `<option value="${esc(n)}"></option>`).join("");
  document.body.append(dl);
  homeX = 12;
  cur = { x: homeX, y: innerHeight + 40 };
  pos = { ...cur };
  apply();
  root.dataset.state = off ? "off" : "on";
  if (!off) goHome(); // langsung muncul di pojok kiri bawah; tidak jalan-jalan sendiri
  emit();
  setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback : setTimeout)(() => Object.keys(POSE).forEach(load)), 2500);
}
export { pointAt };
function emit() { dispatchEvent(new CustomEvent("maskot:state", { detail: { on: !off } })); }
export const isEnabled = () => !off;
/** Nyalakan / matikan maskot. Pilihan diingat di perangkat ini. */
export function setEnabled(on) {
  off = !on;
  try { off ? localStorage.setItem(OFF_KEY, "1") : localStorage.removeItem(OFF_KEY); } catch {}
  if (off) {
    seq++; clearTimeout(hideTimer); clearTimeout(typeTimer); tourSteps = []; clearFocus();
    bubble.classList.remove("show");
    moveAnim?.cancel();
    root.dataset.state = "off";
  } else {
    root.dataset.state = "on";
    mode = "home"; setPose("sapa");
    cur = { x: HOME_X, y: innerHeight + 40 }; pos = { ...cur }; apply();
    goHome();
  }
  emit();
}
