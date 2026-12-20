// Jalur cadangan Asisten Solusi Warga: dipakai saat AI mati, kena batas kuota, atau salah konfigurasi.
// Tanpa AI: kata kunci sederhana memilih dimensi, lalu layanan diambil langsung dari direktori resmi.
import { NASIONAL } from "./util.js";

const KATA = {
  kerja: ["kerja", "pekerjaan", "nganggur", "menganggur", "phk", "lowongan", "loker", "pelatihan", "magang", "usaha", "gaji", "buruh", "lulusan smk"],
  pendidikan: ["sekolah", "biaya sekolah", "putus sekolah", "kuliah", "beasiswa", "spp", "anak saya mau masuk", "siswa", "pip", "kip", "pendidikan"],
  kesehatan: ["sakit", "berobat", "bpjs", "jkn", "puskesmas", "rumah sakit", "imunisasi", "stunting", "gizi", "obat", "kesehatan", "hamil"],
  rumah: ["rumah", "atap", "bocor", "dinding", "jamban", "toilet", "sanitasi", "air bersih", "air minum", "tidak layak huni", "reyot"],
  ekonomi: ["miskin", "bansos", "pkh", "bpnt", "sembako", "tidak mampu", "kekurangan", "uang", "bantuan", "kemiskinan", "lapar"],
};

export function cadangan(pesan) {
  const t = String(pesan || "").toLowerCase();
  const skor = Object.entries(KATA)
    .map(([dim, kata]) => ({ dim, n: kata.filter((k) => t.includes(k)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  if (!skor.length) return { relevan: false, dimensi: [], ringkasan: "", rekomendasi: [], sarankan_dinas: [] };
  const rekomendasi = [];
  for (const { dim } of skor) {
    for (const s of NASIONAL.filter((x) => x.dimensi === dim && x.link).slice(0, dim === skor[0].dim ? 2 : 1)) {
      rekomendasi.push({ id: s.id, alasan: `Layanan resmi untuk bidang ${dim}.`, langkah: s.fungsi });
    }
  }
  return { relevan: true, dimensi: skor.map((x) => x.dim), ringkasan: `Kebutuhan yang terbaca: ${skor.map((x) => x.dim).join(", ")}.`, rekomendasi: rekomendasi.slice(0, 3), sarankan_dinas: skor.map((x) => x.dim) };
}
