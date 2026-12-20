// Cek kelayakan bantuan: aturan sederhana di browser. Tanpa NIK, tanpa server, jawaban tidak dikirim ke mana pun.
// Program HANYA dari direktori resmi (data/direktori_solusi.json). Ini penunjuk arah awal, BUKAN keputusan kelayakan resmi.

// Dokumen yang BIASANYA diminta. Syarat resmi selalu mengikuti situs program.
export const DOKUMEN = {
  "cek-bansos": ["KTP (NIK)", "Kartu Keluarga (KK)"],
  "kemensos-171": ["KTP (NIK)", "Kartu Keluarga (KK)"],
  pip: ["NISN siswa", "Kartu Keluarga (KK)", "NIK siswa atau orang tua"],
  "kip-kuliah": ["NIK dan KK", "NISN", "Bukti diterima di perguruan tinggi", "Bukti kondisi ekonomi keluarga"],
  "kip-kuliah-kemenag": ["NIK dan KK", "NISN", "Bukti diterima di kampus keagamaan", "Bukti kondisi ekonomi keluarga"],
  "bpjs-kesehatan": ["KTP (NIK)", "Kartu Keluarga (KK)", "Nomor HP aktif"],
  ckg: ["KTP atau KK", "Kode tiket SATUSEHAT Mobile (kalau daftar online)"],
  "bedah-rumah-pkp": ["KTP dan KK", "Bukti kepemilikan rumah atau tanah", "Foto kondisi rumah"],
  karirhub: ["KTP", "Ijazah terakhir", "CV sederhana"],
  skillhub: ["KTP", "Ijazah terakhir", "Nomor HP atau email aktif"],
  siapkerja: ["KTP", "Ijazah terakhir", "Email atau nomor HP aktif"],
  maganghub: ["KTP", "Ijazah atau surat keterangan lulus", "CV sederhana"],
};

export const PERTANYAAN = [
  { id: "kegiatan", label: "Apa kegiatan utamamu sekarang?", tipe: "satu", pilihan: [
    ["formal", "Bekerja tetap, ada gaji"], ["serabutan", "Kerja serabutan atau usaha kecil"], ["cari", "Sedang mencari kerja"],
    ["sekolah", "Sekolah atau kuliah"], ["rt", "Mengurus rumah tangga"], ["lansia", "Lansia atau tidak bisa bekerja"] ] },
  { id: "uang", label: "Bagaimana penghasilan keluargamu?", tipe: "satu", pilihan: [
    ["kurang", "Sering tidak cukup untuk kebutuhan dasar"], ["pas", "Pas-pasan"], ["cukup", "Cukup"] ] },
  { id: "sekolah", label: "Ada anggota keluarga yang sekolah atau mau lanjut?", tipe: "banyak", pilihan: [
    ["sd_sma", "Anak SD sampai SMA/SMK"], ["kuliah", "Mau kuliah"], ["tidak", "Tidak ada"] ] },
  { id: "sehat", label: "Bagaimana jaminan kesehatan keluargamu?", tipe: "satu", pilihan: [
    ["aktif", "Punya BPJS atau asuransi aktif"], ["tunggak", "Punya, tetapi menunggak"], ["tidak", "Tidak punya"] ] },
  { id: "rumah", label: "Bagaimana kondisi rumahmu?", tipe: "banyak", pilihan: [
    ["rusak", "Atap atau dinding rusak"], ["jamban", "Belum punya jamban layak"], ["air", "Sulit mendapat air minum layak"], ["baik", "Tidak ada masalah"] ] },
  { id: "bansos", label: "Apakah keluargamu sudah menerima bansos?", tipe: "satu", pilihan: [
    ["sudah", "Sudah"], ["belum", "Belum atau tidak tahu"] ] },
];

const has = (j, k, v) => (Array.isArray(j[k]) ? j[k].includes(v) : j[k] === v);

/**
 * jawaban: { kegiatan: "cari", uang: "kurang", sekolah: ["kuliah"], sehat: "tidak", rumah: ["rusak"], bansos: "belum" }
 * direktori: isi data/direktori_solusi.json. Mengembalikan daftar { id, layanan, link, kontak, status, fungsi, alasan[], dokumen[] }.
 */
export function cekKelayakan(j, direktori) {
  const butuh = j.uang === "kurang" || j.uang === "pas";
  const hasil = new Map();
  const tambah = (id, alasan) => {
    const s = direktori.nasional.find((x) => x.id === id);
    if (!s) return;
    const e = hasil.get(id) || { id, layanan: s.layanan, link: s.link || null, kontak: s.kontak || null, status: s.status, fungsi: s.fungsi, dimensi: s.dimensi, alasan: [], dokumen: DOKUMEN[id] || [] };
    e.alasan.push(alasan); hasil.set(id, e);
  };
  if (j.uang === "kurang" && j.bansos !== "sudah") { tambah("cek-bansos", "Penghasilan sering tidak cukup dan keluargamu belum menerima bansos."); tambah("kemensos-171", "Kamu bisa mengusulkan diri jika belum terdata."); }
  else if (j.uang === "pas" && j.bansos === "belum") tambah("cek-bansos", "Penghasilan pas-pasan. Cek dulu apakah keluargamu sudah terdata.");
  if (has(j, "sekolah", "sd_sma") && butuh) tambah("pip", "Ada anak sekolah dan penghasilan keluarga terbatas.");
  if (has(j, "sekolah", "kuliah") && butuh) { tambah("kip-kuliah", "Ada yang mau kuliah dan penghasilan keluarga terbatas."); tambah("kip-kuliah-kemenag", "Untuk kampus keagamaan negeri di bawah Kemenag."); }
  if (j.sehat === "tidak") tambah("bpjs-kesehatan", "Keluargamu belum punya jaminan kesehatan.");
  if (j.sehat === "tunggak") tambah("bpjs-kesehatan", "Kepesertaan menunggak. Cek status dan opsi keringanan atau PBI.");
  if (j.sehat !== "aktif" || butuh) tambah("ckg", "Pemeriksaan kesehatan gratis di puskesmas, berlaku untuk semua warga.");
  if (has(j, "rumah", "rusak")) tambah("bedah-rumah-pkp", "Atap atau dinding rumah rusak.");
  if (j.kegiatan === "cari" || j.kegiatan === "serabutan") {
    tambah("siapkerja", j.kegiatan === "cari" ? "Kamu sedang mencari kerja." : "Kerja serabutan: akun resmi memudahkan akses layanan Kemnaker.");
    tambah("karirhub", "Cari lowongan kerja resmi.");
    tambah("skillhub", "Pelatihan dan sertifikasi untuk menaikkan peluang kerja formal.");
  }
  if (j.kegiatan === "sekolah" || (j.kegiatan === "cari" && has(j, "sekolah", "tidak"))) tambah("maganghub", "Kalau lulusan baru, program magang bisa jadi langkah pertama.");
  const urut = ["ekonomi", "pendidikan", "kesehatan", "rumah", "kerja"];
  const dinasDim = [];
  if (has(j, "rumah", "jamban") || has(j, "rumah", "air")) dinasDim.push("rumah");
  return { program: [...hasil.values()].sort((a, b) => urut.indexOf(a.dimensi) - urut.indexOf(b.dimensi)), dinasDim };
}
