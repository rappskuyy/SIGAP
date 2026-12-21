# Setup: Asisten Solusi Warga + Lapor Warga

Folder ini berisi website dashboard (HTML/CSS/JS tanpa framework) plus **server kecil** untuk dua fitur AI. Keduanya menggunakan model Gemini melalui API OpenAI-compatible **KoboiLLM**.

```
web/
  api/asisten.js      → POST /api/asisten  (Asisten Solusi Warga)
  api/lapor.js        → POST /api/lapor    (kirim laporan)  |  GET /api/lapor (ringkasan laporan)
  lib/ai.js           → pemanggil KoboiLLM (API key hanya di server, tanpa library)
  lib/util.js         → direktori, batas permintaan, validasi
  data/direktori_solusi.json → daftar layanan resmi yang sudah dicek (10 Des 2026)
  supabase/schema.sql  → tabel laporan, kebijakan akses, dan RPC ringkasan
  test/api.test.js    → uji logika tanpa memanggil AI (npm test)
```

## Kenapa butuh server?
API key KoboiLLM **tidak boleh** ada di kode website: siapa pun bisa membukanya lalu memakai kuota. Jadi website memanggil `/api/...` di server Vercel, dan server yang memanggil model Gemini melalui KoboiLLM.

---

## Langkah 1. API key KoboiLLM
1. Masuk ke [dashboard.koboillm.com](https://dashboard.koboillm.com/login), lalu pilih tim.
2. Buka **API Key** → **Buat API key**. Pilih semua model tim (atau pastikan Gemini tersedia), buat key, lalu simpan key lengkap yang hanya ditampilkan sekali.
3. Buka [Daftar Model](https://koboillm.com/cek-model/) dan salin ID model Gemini yang tersedia untuk tim. Model ID bisa berbeda antar tim.
4. Pantau kuota dan biaya dari menu **Log** di dashboard KoboiLLM.

**Model:** bawaan kode `google/gemini-2.5-flash`. Jika ID tersebut tidak tersedia untuk tim, isi `KOBOILLM_MODEL` dengan ID Gemini persis dari Daftar Model.

## Langkah 2. Siapkan Supabase
1. Buat project di [supabase.com](https://supabase.com/) atau pilih project yang sudah ada.
2. Buka **SQL Editor**, tempel seluruh isi `supabase/schema.sql`, lalu jalankan. Skrip membuat tabel `laporan_warga`, mengaktifkan Row Level Security tanpa akses publik, dan membuat fungsi RPC untuk ringkasan laporan.
3. Dari **Project Settings > API**, salin **Project URL** dan **service_role key**. Service role key adalah rahasia server: jangan masukkan ke frontend, jangan commit ke Git, dan jangan bagikan.
4. Moderasi berjalan otomatis: laporan yang lolos saringan AI (bukan spam dan sesuai tema kesejahteraan) langsung disimpan `disetujui` dan tampil. Laporan yang masih memuat nomor HP, NIK, atau email disimpan `menunggu` dan tidak tampil. Di **Table Editor > laporan_warga**, admin tetap bisa mengubah kolom `moderasi` ke `ditolak` untuk menyembunyikan laporan.

Jika memasukkan data demo, set kolom `sumber` menjadi `contoh` agar website menandainya sebagai data contoh.

## Langkah 3. Deploy ke Vercel (gratis)
1. Upload folder `web/` ke repository GitHub (file `.env` dan `node_modules/` sudah diabaikan oleh `.gitignore`).
2. Di vercel.com: **Add New > Project**, pilih repository tadi.
3. **Settings > Environment Variables**, isi:
   | Nama | Isi |
   |---|---|
   | `KOBOILLM_API_KEY` | API key dari langkah 1 |
   | `KOBOILLM_MODEL` | ID Gemini dari Daftar Model KoboiLLM (opsional; default `google/gemini-2.5-flash`) |
   | `SUPABASE_URL` | Project URL dari langkah 2 |
   | `SUPABASE_SERVICE_ROLE_KEY` | service role key dari langkah 2 (rahasia server) |
4. Deploy. Website dan API ada di satu domain. Tidak perlu build: Vercel langsung menyajikan `index.html` dan menjalankan `api/*.js`.

## Langkah 4. Coba
Ganti `NAMA-PROJECT` dengan alamat Vercel lo:
```powershell
Invoke-RestMethod -Method Post -Uri https://NAMA-PROJECT.vercel.app/api/asisten -ContentType "application/json" -Body '{"pesan":"Saya lulusan SMK di NTB, sudah 6 bulan belum dapat kerja","provinsi":"NTB"}'
```
```powershell
Invoke-RestMethod -Uri https://NAMA-PROJECT.vercel.app/api/lapor
```

## Langkah 5. Moderasi laporan (wajib sebelum tampil)
Buka tabel `laporan_warga` di Supabase Table Editor:
- `menunggu` (bawaan): ikut dihitung di dashboard, teksnya tidak ditampilkan.
- `disetujui`: ringkasannya boleh tampil di website.
- `ditolak`: tidak dihitung dan tidak ditampilkan.

Kalau memasukkan laporan contoh untuk demo, isi kolom `sumber` dengan `contoh`. Website akan menandainya sebagai data contoh.

---

## Cara website memanggil server (untuk tim front-end)

**Asisten Solusi Warga**
```js
const r = await fetch("/api/asisten", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ pesan: teksWarga, provinsi: "NTB" }) });
const data = await r.json(); // kalau !r.ok, tampilkan data.error
// data.rekomendasi: [{ layanan, link, kontak, status, alasan, langkah }]
// data.dinas: [{ dimensi, jenis, link, cadangan }]  (cadangan=true berarti link portal pemprov)
// data.pesan_tambahan, data.catatan (tampilkan: "Jawaban dibuat AI dan bisa keliru")
```

**Kirim laporan**
```js
const r = await fetch("/api/lapor", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ provinsi: "PPG", kabkota: "Jayawijaya", cerita }) });
const data = await r.json();
// data.pesan, data.darurat_info, data.teks_untuk_lapor (pasang tombol "Salin teks"), data.link_lapor
```

**Peta Suara Warga**
```js
const data = await (await fetch("/api/lapor")).json();
// data.per_provinsi: { "NTB": { "kerja": 3, "pendidikan": 1 }, ... }
// data.laporan_disetujui: [{ nama_provinsi, kabkota, dimensi, urgensi, ringkasan, sumber }]
// data.total_data_contoh: tampilkan label kalau > 0
```

Semua teks dari server harus ditampilkan sebagai **teks** (`textContent`), bukan HTML, karena berasal dari warga dan AI.

---

## Keamanan dan aturan lomba yang sudah ditangani
- AI hanya memilih **id** layanan; link dan nomor diambil dari direktori di server. AI tidak bisa mengarang link.
- Cerita warga dianggap data, bukan perintah (perlindungan dari prompt injection).
- Data pribadi (nama, NIK, HP, alamat) disamarkan AI **sebelum** disimpan. Kalau AI gagal, laporan tidak disimpan sama sekali.
- Batas: 15 pertanyaan asisten dan 5 laporan per IP per jam (per instance server, bukan jaminan penuh; batas kuota KoboiLLM tetap pengaman utama).
- Spam, iklan, dan konten SARA ditolak.

## Isi untuk AI Assistance Disclosure (Lampiran 2)
| Tools AI | Tujuan | Bagian karya |
|---|---|---|
| Claude (Anthropic) via Claude Code | Brainstorming ide, menulis dan debugging kode, mencari dan mengecek link layanan pemerintah | Kode dashboard, direktori solusi |
| KoboiLLM (model Gemini sesuai ID yang dikonfigurasi) | Fitur Asisten Solusi Warga dan pengolahan laporan warga (kategori, urgensi, anonimisasi) | Halaman Asisten AI dan Lapor Warga |
