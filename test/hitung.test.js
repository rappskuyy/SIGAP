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
