# SIGAP

**Sistem Informasi Gambaran Prioritas Kesejahteraan Indonesia**

Dashboard interaktif untuk melihat wilayah mana di Indonesia yang paling perlu dibantu, kenapa, dan program apa yang bisa dipakai warganya. Mencakup **38 provinsi** dan **514 kabupaten/kota**, dinilai dari 5 dimensi: ekonomi, pendidikan, kesehatan, rumah, dan kerja.

Dibuat untuk **AI & Coding Dashboard Challenge 2026**.

## Fitur

| Halaman | Isi |
|---|---|
| Beranda | Ringkasan, kabar data, wilayah paling perlu perhatian, peta sekilas, pintasan bantuan |
| Peta | Peta interaktif provinsi & kab/kota, filter dimensi dan pulau, warna merah–hijau sesuai prioritas |
| Detail | Skor per bidang dan semua indikator, dibandingkan dengan angka nasional |
| Ranking | Peringkat provinsi/kab-kota yang bisa diurutkan, plus insight dan rekomendasi otomatis |
| Simulasi | "Bagaimana jika": ubah indikator satu wilayah, indeks dan peringkat dihitung ulang. Plus **wilayah serupa** (profil mirip, skor bidang lebih baik) |
| Solusi | Program bantuan resmi, cara daftar, dan kontak dinas sesuai bidang terlemah wilayah. Bila kab/kota dipilih, ada tab **Di [kab/kota]**: langkah lokal, pencarian puskesmas/kantor desa/PKBM per kecamatan (Google Maps), dan dinas kab/kota (direktori terverifikasi, uji coba Kab. Bogor) |
| Asisten AI | Dua tab. **Ceritakan kondisimu**: AI (Gemini melalui KoboiLLM, lewat server) memilih program dari direktori; bila AI mati, server memakai jalur cadangan berbasis kata kunci. **Cek kelayakan**: 6 pertanyaan tanpa NIK, dihitung di browser, hasilnya program + dokumen yang biasanya perlu |
| Lapor | Warga bisa melaporkan masalah di daerahnya (tersimpan di Supabase) |
| Tentang Data | Metodologi, sumber, lisensi, penggunaan AI, unduh Excel/CSV |

Bobot tiap dimensi bisa diatur sendiri, dan peringkat langsung dihitung ulang.

## Data

Seluruh angka disalin dari publikasi resmi **BPS** (Susenas Maret 2026). Tidak ada data sintetis. Rincian tabel sumber dan cara menghitung indeks ada di tab **Tentang Data** dan di `data/`.

- `data/indikator_provinsi.json` / `.csv`: indikator per provinsi
- `data/indikator_kabkota.json` / `.csv`: indikator per kab/kota
- `data/direktori_solusi.json`: daftar layanan & program resmi (link dicek manual)
- `data/direktori_kab.json`: dinas & layanan tingkat kab/kota (link dicek manual, uji coba)
- `data/kecamatan.json`: daftar kecamatan per kab/kota dari [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah) (MIT), sesuai Kepmendagri No 300.2.2-2430 Tahun 2025

Bidang kesehatan provinsi memakai Profil dan Statistik Kesehatan 2026 (jaminan kesehatan, imunisasi dasar lengkap rumus baru, ASI eksklusif) dan Indikator Perumahan dan Kesehatan Lingkungan 2026 (cuci tangan dengan sabun; sanitasi layak masuk bidang rumah). Kedua publikasi hanya per provinsi, jadi indeks kab/kota tetap 4 bidang.

File CSV memakai pemisah titik koma dan desimal koma, jadi langsung rapi saat dibuka di Excel berbahasa Indonesia.

## Menjalankan di komputer

Tidak perlu build. Dari folder ini:

```bash
python -m http.server 5173
```

Buka `http://localhost:5173`. Fitur Asisten AI dan Lapor butuh server (lihat di bawah); fitur lain jalan tanpa server.

Tes:

```bash
npm test
```

## Deploy (Vercel)

Langkah lengkap ada di [SETUP.md](SETUP.md). Ringkasnya, isi Environment Variables di Vercel sesuai `.env.example`:

- `KOBOILLM_API_KEY`: API key dari dashboard KoboiLLM
- `KOBOILLM_MODEL`: ID model Gemini yang tersedia untuk tim (default `google/gemini-2.5-flash`; sesuaikan dengan ID di Daftar Model)
- `SUPABASE_URL`: URL project Supabase
- `SUPABASE_SERVICE_ROLE_KEY`: service role key Supabase (server saja, jangan pernah kirim ke browser)

API key **hanya** disimpan di Vercel, tidak pernah ditulis di kode.

## Penggunaan AI

Daftar lengkap ada di tab **Tentang Data → Penggunaan AI**. Ringkasnya: AI dipakai untuk membantu menulis kode, fitur Asisten dan Lapor (Gemini melalui KoboiLLM), dan membuat gambar maskot. **AI tidak dipakai untuk membuat data.**

## Kredit foto

Semua foto dari Wikimedia Commons, dipakai sesuai lisensinya:

- Jatiluwih, Bali: Jorge Franganillo, CC BY 2.0
- Pulau Padar, NTT: Jakub Hałun, CC BY 4.0
- Danau Toba, Sumatera Utara: Jaya93, CC BY-SA 4.0
- Kampung Wae Rebo, NTT: Jakub Hałun, CC BY 4.0

Peta batas wilayah dan sumber lain tercantum di tab **Tentang Data → Sumber & lisensi**.
