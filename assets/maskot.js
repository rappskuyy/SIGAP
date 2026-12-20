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
let hideTimer = 0, typeTimer = 0, hovering = false, sleeping = false, away = false; // away = halaman ini tanpa maskot
// Maskot bisa dimatikan pengguna; pilihan disimpan di perangkat ini.
const OFF_KEY = "maskot-off";
let off = false, curView = "", docked = false;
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
  // saat menunjuk: balon jangan menutupi yang ditunjuk (mis. kab/kota dan labelnya di peta)
  let block = { right: false, left: false };
  if (mode === "anchor" && target?.isConnected) {
    const bh = bubble.offsetHeight || 70, by1 = pos.y + H() * 0.4, by0 = by1 - bh;
    const rs = [target.getBoundingClientRect(), ...extraAvoid()];
    const hit = (x0, x1) => rs.some((r) => x0 < r.right && x1 > r.left && by0 < r.bottom && by1 > r.top);
    block = { right: hit(pos.x + w + 6, pos.x + w + 6 + bw), left: hit(pos.x - 6 - bw, pos.x - 6) };
  }
  const okR = bw <= right && !block.right, okL = bw <= left && !block.left;
  if (!okR && okL) bubble.classList.add("left");
  else if (!okR && (bw > right || block.right)) {
    bubble.classList.add("mk-above");
    const tw = Math.min(bubble.offsetWidth || bw, innerWidth - 16);
    bubble.style.left = Math.round(Math.max(8 - pos.x, Math.min((w - tw) / 2, innerWidth - 8 - pos.x - tw))) + "px";
  }
  bubble.classList.toggle("mk-under", bubble.classList.contains("mk-above") && pos.y - (bubble.offsetHeight || 80) < topLimit());
  bubble.classList.toggle("low", !bubble.classList.contains("mk-above") && pos.y < topLimit() + 90);
}
let wantFlip = false, arriveAt = 0, pending = false, seq = 0;
function faceTarget() { btn.classList.toggle("face-left", wantFlip); }

const HOME_X = 16; // tempat diam bawaan: pojok kiri bawah, sejajar tepi kartu
// Jarak kaki maskot dari tepi bawah layar: tidak mepet, dan berdiri di atas footer kalau footer terlihat.
function homeGap(lvl = homeSc) {
  if (lvl >= 2) return 0; // mode mengintip memang menempel tepi bawah
  let g = innerWidth > 680 ? 18 : 12;
  const f = document.querySelector(".foot")?.getBoundingClientRect();
  if (f && f.height && f.top < innerHeight && f.bottom > 0) g = Math.max(g, innerHeight - f.top + 8);
  return Math.min(g, innerHeight * 0.2);
}
const homeY = (lvl) => innerHeight - H() - homeGap(lvl);

// ---------- hindari menutupi teks ----------
// Sebelum diam atau menunjuk, maskot "meraba" titik-titik di bawah badannya. Titik yang jatuh di atas teks,
// tombol, kolom isian, gambar kecil, atau peta dihitung sebagai tabrakan. Posisi dengan tabrakan paling sedikit dipilih.
const IDLE_SC = () => parseFloat(getComputedStyle(root).getPropertyValue("--mk-idle")) || 0.72;
const MINI_SC = 0.5, PEEK = 0.55, TUCK = 0.8;
function contentAt(x, y) {
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return 0;
  for (const e of document.elementsFromPoint(x, y)) {
    if (root.contains(e)) continue;
    if (e.closest("svg")) return 1;
    if (e.matches("input, select, textarea, button, video, canvas")) return 1;
    if (e.tagName === "IMG") { const r = e.getBoundingClientRect(); return r.width * r.height < innerWidth * innerHeight * 0.25 ? 1 : 0; } // foto latar tidak dihitung
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) if (x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2) return 1;
    }
    return 0; // elemen teratas tanpa teks di titik ini (latar kartu, celah)
  }
  return 0;
}
/** Jumlah tabrakan bila maskot (lebar w, tinggi h, posisi x,y sebelum skala) tampil dengan skala sc. */
function overlap(x, y, w, h, sc = 1, avoid = [], drop = 0) {
  const vw = w * sc, vh = h * sc, left = x + (w - vw) / 2, top = y + h - vh + vh * drop; // skala dari tengah bawah; drop = bagian yang turun ke bawah layar
  let n = 0;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) {
    const px = left + vw * (0.18 + 0.64 * (i / 4)), py = top + vh * (0.08 + 0.88 * (j / 5)); // badan, bukan sudut kosong gambar
    if (py > innerHeight) continue; // bagian di bawah tepi layar tidak menutupi apa pun
    n += contentAt(px, py);
    for (const r of avoid) if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) n += 3;
  }
  return n;
}
let homeSc = 0;
function pickHome() {
  const w = W(), h = H(), sc = IDLE_SC();
  const xs = [HOME_X - w * (1 - sc) / 2, innerWidth - w * (1 + sc) / 2 - HOME_X]; // tepi gambar (setelah diperkecil) 16px dari tepi layar // hanya dua pojok bawah: rapi, tidak berpindah-pindah ke tengah
  let best = null;
  // 1) ukuran normal, 2) kecil, 3) kecil dan "mengintip" dari tepi bawah (hanya kepala terlihat)
  // 4) "bersembunyi": hanya ujung kepala yang terlihat di pojok, untuk layar HP yang penuh isi
  for (const [lvl, s2, drop] of [[0, sc, 0], [1, MINI_SC, 0], [2, MINI_SC, PEEK], [3, MINI_SC, TUCK]]) {
    for (const x of xs) {
      const hits = overlap(x, homeY(lvl), w, h, s2, [], drop);
      // biaya = luas yang menutupi isi (titik kena x luas tiap titik); seri: pilih kiri dan ukuran lebih besar
      const foot = s2 * s2 * (1 - drop); // luas yang terlihat; kalau semua tempat kena, pilih jejak terkecil
      const cost = (hits / 30) * s2 * s2 + foot * 0.05 + (x - HOME_X) / innerWidth * 0.02;
      if (!best || cost < best.cost) best = { x, cost, hits, lvl };
    }
    if (best.hits === 0) break;
  }
  homeSc = best.lvl;
  root.classList.toggle("mini", homeSc === 1);
  root.classList.toggle("peek", homeSc === 2);
  root.classList.toggle("tuck", homeSc === 3);
  return best.x;
}
// Isi di bawah maskot berubah saat scroll, ganti halaman, atau ukuran layar berubah: cari tempat diam lagi.
let rehomeT = 0;
function rehomeSoon(ms = 260) {
  clearTimeout(rehomeT);
  rehomeT = setTimeout(() => {
    if (off || away || mode !== "home" || bubble.classList.contains("show")) return;
    if (hovering || moveAnim) return rehomeSoon(400); // tunggu sampai berhenti jalan / kursor pergi
    if (docked || dockSpot()) { goHome(true, true); return; }
    // pindah hanya kalau tempat sekarang memang menutupi sesuatu
    const w = W(), h = H(), y = homeY();
    const sc = homeSc === 0 ? IDLE_SC() : MINI_SC, drop = [0, 0, PEEK, TUCK][homeSc];
    if (overlap(homeX, y, w, h, sc, [], drop) === 0) return;
    const was = homeX, wasLvl = homeSc, nx = pickHome();
    if (Math.abs(nx - was) > 4 || wasLvl !== homeSc) { homeX = nx; goHome(true, false); }
  }, ms);
}
// Tempat "parkir" khusus per halaman (cfg.docks), mis. di sisi kanan kartu judul Asisten AI:
// maskot berdiri di dalam kartu, di ruang yang kosong. Dipakai hanya bila kartunya terlihat dan tidak ada teks di sana.
function dockSpot() {
  const sel = cfg.docks?.[curView], el = sel && document.querySelector(sel);
  if (!el || !visible(el)) return null;
  const r = el.getBoundingClientRect(), w = W(), h = H(), sc = IDLE_SC();
  if (r.height < h * sc + 8 || r.width < 560) return null;
  const x = r.right - w * (0.5 + sc / 2) - 14, y = r.bottom - h - 2; // kaki di tepi bawah kartu, sisi kanan
  if (y + h * (1 - sc) < topLimit() || y + h > innerHeight) return null;
  return overlap(x, y, w, h, sc) === 0 ? { x, y } : null;
}
function goHome(walk = true, rehome = true) {
  mode = "home"; target = null; clearFocus();
  root.classList.add("idle");
  const d = dockSpot();
  docked = !!d;
  if (d) {
    homeSc = 0; root.classList.remove("mini", "peek", "tuck");
    homeX = d.x; wantFlip = false;
    place(d.x, d.y, { walk });
    if (!walking()) faceTarget();
    return;
  }
  if (rehome) homeX = pickHome();
  wantFlip = homeX + W() / 2 > innerWidth / 2; // menghadap ke tengah layar
  place(homeX, homeY(), { walk });
  if (!walking()) faceTarget();
}

function visible(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}
function clearFocus() { document.querySelectorAll(".mk-focus").forEach((e) => e.classList.remove("mk-focus")); }

/** Berjalan ke samping elemen dan menunjuknya dengan tangan pose saat ini. */
// Wilayah di peta bisa lebih besar dari kotak peta (terpotong). Pakai bagian yang terlihat saja,
// dan maskot tetap berdiri di dalam kotak peta, tidak melorot ke bawah peta.
const mapBox = (el) => (el.closest?.(".map-wrap") || el.ownerSVGElement?.closest?.(".map-wrap") || null)?.getBoundingClientRect() || null;
function clipRect(r, b) {
  if (!b) return r;
  const left = Math.max(r.left, b.left), right = Math.min(r.right, b.right), top = Math.max(r.top, b.top), bottom = Math.min(r.bottom, b.bottom);
  return right > left && bottom > top ? { left, right, top, bottom, width: right - left, height: bottom - top } : r;
}
function anchor(el, walk = true) {
  const box = mapBox(el), w = W(), h = H(), P = POSE[pose];
  const r = clipRect(el.getBoundingClientRect(), box);
  const cy = r.top + Math.min(r.height / 2, 46);
  // sisi pilihan: tangan menunjuk ke arah elemen
  const fitsLeft = r.left - w * 0.9 > 4, fitsRight = r.right + w * 0.9 < innerWidth - 4;
  const at = (side) => {
    const flip = (side === "left" && P.dir === -1) || (side === "right" && P.dir === 1);
    const hx = flip ? 1 - P.hand[0] : P.hand[0];
    let x = side === "left" ? r.left + 6 - hx * w : r.right - 6 - hx * w;
    let y = cy - P.hand[1] * h;
    // elemen selebar layar (mis. di HP): berdiri di pojok bawahnya
    if (!fitsLeft && !fitsRight) { x = side === "left" ? r.left + 4 : r.right - w - 4; y = Math.min(r.bottom, innerHeight) - h * 0.85; }
    if (box) { // tetap di dalam kotak peta
      x = Math.max(box.left - w * 0.15, Math.min(box.right - w * 0.85, x));
      y = Math.max(box.top - h * 0.3, Math.min(box.bottom - h, y));
    }
    x = Math.max(4, Math.min(innerWidth - w - 4, x));
    y = Math.max(topLimit() - h * 0.25, Math.min(innerHeight - h - 2, y));
    return { x, y, flip };
  };
  // sisi yang tidak menutupi elemen yang ditunjuk dan teks di sekitarnya
  const avoid = [r, ...extraAvoid()];
  const pref = P.dir === 1 ? (fitsLeft || !fitsRight ? "left" : "right") : (fitsRight || !fitsLeft ? "right" : "left");
  const other = pref === "left" ? "right" : "left";
  const a = at(pref), b = at(other);
  const pick = overlap(b.x, b.y, w, h, 1, avoid) + 1 < overlap(a.x, a.y, w, h, 1, avoid) ? b : a;
  wantFlip = pick.flip;
  place(pick.x, pick.y, { walk });
}

// label kab/kota terpilih di peta juga tidak boleh tertutup
const extraAvoid = () => [...document.querySelectorAll(".kab-pin")].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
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
  if (off || away) return;
  raf = requestAnimationFrame(() => {
    if (mode === "anchor" && target && visible(target)) anchor(target, false);
    else if (mode === "home") {
      goHome(false, false);
      rehomeSoon();
    }
  });
};
// Saat halaman digulir maskot hilang total; muncul lagi setelah guliran berhenti.
let scrollT = 0;
addEventListener("scroll", (e) => {
  if (off || away || (e.target instanceof Node && root.contains(e.target))) return;
  root.classList.add("scroll-hide");
  clearTimeout(scrollT);
  scrollT = setTimeout(() => {
    follow();
    requestAnimationFrame(() => root.classList.remove("scroll-hide"));
  }, 240);
}, { passive: true, capture: true });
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
  if (off || away) return;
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
  curView = view;
  viewSteps = steps || [];
  tourSteps = [];
  seq++;
  clearTimeout(hideTimer);
  bubble.classList.remove("show");
  // Maskot hanya tampil di halaman yang didaftarkan (cfg.views); di halaman lain disembunyikan.
  const wasAway = away;
  away = Array.isArray(cfg.views) && !cfg.views.includes(view);
  root.classList.toggle("away", away);
  if (away) { clearFocus(); target = null; mode = "home"; return; }
  if (off) return;
  if (wasAway) { setPose("sapa"); goHome(false); rehomeSoon(450); return; }
  if (quiet) { seen.add(view); return; }
  // Diam di pojok: tidak ganti pose, tidak melompat. Tur hanya kalau dipilih dari menu maskot.
  if (mode !== "anchor" || !visible(target)) { setPose("sapa"); goHome(false); rehomeSoon(450); } // tunggu halaman baru selesai digambar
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
  // isi halaman berubah (filter, tab, hasil pencarian): cek lagi apakah maskot menutupi sesuatu
  const main = document.querySelector("main");
  if (main && "MutationObserver" in window) new MutationObserver(() => rehomeSoon(500)).observe(main, { childList: true, subtree: true, characterData: true });
  setTimeout(() => rehomeSoon(0), 1200); // setelah foto dan data pertama termuat
  emit();
  setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback : setTimeout)(() => Object.keys(POSE).forEach(load)), 2500);
}
export { pointAt };
/** Dipanggil setelah peta selesai zoom/geser: posisi yang ditunjuk ikut berpindah. */
export function refresh() {
  if (off || away || mode !== "anchor" || !target) return;
  if (visible(target)) anchor(target, true); else goHome();
}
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
