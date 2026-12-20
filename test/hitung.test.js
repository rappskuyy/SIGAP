// Uji perhitungan murni (assets/hitung.js) dan aturan cek kelayakan (assets/kelayakan.js) dengan data BPS asli di data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scoreAll, simulate, similar, normalizer } from "../assets/hitung.js";
import { cekKelayakan, DOKUMEN } from "../assets/kelayakan.js";

const load = (f) => JSON.parse(readFileSync(new URL("../data/" + f, import.meta.url), "utf-8"));
const kab = load("indikator_kabkota.json"), dir = load("direktori_solusi.json");
const DIMS = ["ekonomi", "pendidikan", "rumah", "kerja"].map((key) => ({ key }));
const W = Object.fromEntries(DIMS.map((d) => [d.key, 20]));
const base = { items: kab.kabkota, indikator: kab.indikator, dims: DIMS, weights: W, isKab: true };
const idx = (nama) => kab.kabkota.findIndex((k) => k.nama === nama);

test("normalizer: arah dibalik untuk indikator turun_buruk, 100 = paling tertinggal", () => {
  const items = [{ a: 1 }, { a: 5 }, { a: 9 }];
  assert.equal(normalizer(items, { key: "a", arah: "naik_buruk" })(9), 100);
  assert.equal(normalizer(items, { key: "a", arah: "turun_buruk" })(1), 100);
  assert.equal(normalizer(items, { key: "a", arah: "naik_buruk" })(null), null);
});

test("Ciamis: indeks 35,4 dan peringkat 172 dari 514 (sama dengan dokumen rancangan)", () => {
  const r = simulate({ ...base, target: idx("Ciamis") });
  assert.equal(r.indeks.toFixed(1), "35.4");
  assert.equal(r.rank, 172);
  assert.equal(r.lemah, "kerja");
});

test("simulasi tanpa perubahan = kondisi sekarang; sanitasi naik membuat indeks turun dan peringkat menjauh", () => {
  const t = idx("Ciamis");
  const a = simulate({ ...base, target: t }), b = simulate({ ...base, target: t, override: {} });
  assert.deepEqual(a, b);
  const c = simulate({ ...base, target: t, override: { sanitasi_miskin: 83 } });
  assert.ok(c.indeks < a.indeks);
  assert.ok(c.rank > a.rank);
  assert.ok(c.dim.rumah < a.dim.rumah);
  assert.equal(c.dim.kerja, a.dim.kerja);
});

test("simulasi tidak mengubah data asli", () => {
  const t = idx("Ciamis"), before = kab.kabkota[t].sanitasi_miskin;
  simulate({ ...base, target: t, override: { sanitasi_miskin: 99 } });
  assert.equal(kab.kabkota[t].sanitasi_miskin, before);
});

test("wilayah serupa: skor bidang lebih baik >= 5 poin, bukan dirinya sendiri, urut dari yang paling mirip", () => {
  const t = idx("Ciamis");
  const me = scoreAll(kab.kabkota, kab.indikator, DIMS, W)[t];
  const res = similar({ ...base, target: t, dimKey: "kerja" });
  assert.ok(res.length > 0 && res.length <= 5);
  for (const r of res) { assert.notEqual(r.index, t); assert.ok(me.dim.kerja - r.item.dim.kerja >= 5); }
  assert.deepEqual(res.map((r) => r.jarak), [...res.map((r) => r.jarak)].sort((a, b) => a - b));
});

test("cek kelayakan: hanya program dari direktori, dokumen tersedia, bansos tidak ditawarkan jika sudah menerima", () => {
  const j = { kegiatan: "cari", uang: "kurang", sekolah: ["sd_sma", "kuliah"], sehat: "tidak", rumah: ["rusak", "jamban"], bansos: "belum" };
  const { program, dinasDim } = cekKelayakan(j, dir);
  const ids = program.map((p) => p.id), valid = dir.nasional.map((s) => s.id);
  assert.ok(ids.every((id) => valid.includes(id)));
  for (const id of ["cek-bansos", "pip", "kip-kuliah", "bpjs-kesehatan", "bedah-rumah-pkp", "siapkerja", "karirhub"]) assert.ok(ids.includes(id), id);
  assert.deepEqual(dinasDim, ["rumah"]);
  assert.ok(program.every((p) => p.alasan.length > 0));
  assert.ok(ids.every((id) => (DOKUMEN[id] || []).length > 0));
  const sudah = cekKelayakan({ ...j, bansos: "sudah" }, dir).program.map((p) => p.id);
  assert.equal(sudah.includes("cek-bansos"), false);
});

test("cek kelayakan: penghasilan cukup dan semua baik -> tidak ada program", () => {
  const r = cekKelayakan({ kegiatan: "formal", uang: "cukup", sekolah: ["tidak"], sehat: "aktif", rumah: ["baik"], bansos: "belum" }, dir);
  assert.deepEqual(r.program, []);
  assert.deepEqual(r.dinasDim, []);
});

test("data kesehatan 2026: 38 provinsi lengkap, angka cocok dengan tabel BPS", () => {
  const m = load("indikator_provinsi.json");
  const keys = m.indikator.map((i) => i.key);
  for (const k of ["imunisasi", "asi_eksklusif", "cuci_tangan", "sanitasi"]) {
    assert.ok(keys.includes(k), k);
    assert.ok(m.provinsi.every((p) => typeof p[k] === "number"), k);
  }
  const by = Object.fromEntries(m.provinsi.map((p) => [p.nama, p]));
  assert.equal(by["Aceh"].imunisasi, 23.22);          // Profil dan Statistik Kesehatan 2026, Tabel 3.29 (rumus baru)
  assert.equal(by["Banten"].imunisasi, 45.98);
  assert.equal(by["Nusa Tenggara Barat"].asi_eksklusif, 76.87); // Tabel 3.41
  assert.equal(by["Papua Pegunungan"].cuci_tangan, 7.8);     // Indikator Perumahan dan Kesehatan Lingkungan 2026, Tabel 5.15
  assert.equal(by["Banten"].sanitasi, 91.07);           // Tabel 5.11
  assert.equal(m.nasional.imunisasi, 58.4);
});

test("kecamatan: 514 kab/kota punya daftar, Kab. Bogor 40 kecamatan", () => {
  const k = load("kecamatan.json").kecamatan;
  assert.equal(Object.keys(k).length, 514);
  assert.ok(Object.values(k).every((v) => v.length > 0));
  assert.equal(k["JBR-1"].length, 40);
  assert.ok(k["JBR-1"].includes("Cibinong"));
});

test("direktori kab: semua link https dan kab/kota-nya ada", () => {
  const d = load("direktori_kab.json"), ids = new Set(kab.kabkota.map((x) => `${x.prov}-${x.no}`));
  for (const [id, e] of Object.entries(d.kab)) {
    assert.ok(ids.has(id), id);
    for (const f of ["portal", "dinkes", "dinsos", "naker", "disdik", "perkim"]) if (e[f]) assert.match(e[f], /^https:\/\/[^\s"'<>]+\.go\.id\/?$/);
    for (const l of e.layanan || []) assert.match(l.link, /^https:\/\//);
  }
});
