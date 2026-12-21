// Uji logika endpoint TANPA memanggil AI atau Supabase sungguhan.
// Jalankan: npm test
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://contoh.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "kunci-supabase-uji";
const { createHandler: asisten } = await import("../api/asisten.js");
const { createHandler: lapor } = await import("../api/lapor.js");

let ipCounter = 0;
function call(handler, { method = "POST", body } = {}) {
  return new Promise((resolve) => {
    const req = { method, body, headers: { "x-forwarded-for": `10.0.0.${++ipCounter}` } };
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; },
      end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
    handler(req, res);
  });
}

test("asisten: menolak pesan terlalu pendek", async () => {
  const r = await call(asisten(async () => { throw new Error("tidak boleh dipanggil"); }), { body: { pesan: "hai" } });
  assert.equal(r.status, 400);
});

test("asisten: AI gagal -> tetap ada rekomendasi dari direktori (mode cadangan), tanpa nama variabel internal", async () => {
  const { AIError } = await import("../lib/ai.js");
  const r = await call(asisten(async () => { throw new AIError("Asisten AI sedang tidak tersedia.", 503, "KOBOILLM_API_KEY kosong"); }),
    { body: { pesan: "Saya lulusan SMK, sudah 6 bulan menganggur, ingin ikut pelatihan kerja gratis.", provinsi: "NTT" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, "cadangan");
  assert.equal(r.json.relevan, true);
  assert.ok(r.json.rekomendasi.length >= 1);
  assert.ok(r.json.rekomendasi.every((x) => x.link === null || x.link.startsWith("https://")));
  assert.equal(JSON.stringify(r.json).includes("KOBOILLM"), false);
});

test("asisten cadangan: pesan tanpa kata kunci -> tidak relevan", async () => {
  const { cadangan } = await import("../lib/cadangan.js");
  assert.equal(cadangan("halo apa kabar semuanya hari ini").relevan, false);
  assert.deepEqual(cadangan("atap rumah bocor dan tidak ada jamban").dimensi, ["rumah"]);
});

test("asisten: link diambil dari direktori, id palsu dari AI dibuang", async () => {
  let prompt;
  const fakeAI = async (p) => {
    prompt = p;
    return { relevan: true, dimensi: ["kerja"], ringkasan: "Lulusan SMK butuh kerja",
      rekomendasi: [
        { id: "karirhub", alasan: "a", langkah: "b" },
        { id: "situs-palsu", alasan: "x", langkah: "y" },
        { id: "karirhub", alasan: "dobel", langkah: "dobel" },
        { id: "skillhub", alasan: "c", langkah: "d" },
      ],
      sarankan_dinas: ["kerja"], pesan_tambahan: "" };
  };
  const r = await call(asisten(fakeAI), { body: { pesan: "Saya lulusan SMK di NTB dan belum kerja", provinsi: "ntb" } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.rekomendasi.map((x) => x.id), ["karirhub", "skillhub"]);
  assert.equal(r.json.rekomendasi[0].link, "https://karirhub.kemnaker.go.id");
  assert.equal(r.json.dinas[0].link, "https://disnakertrans.ntbprov.go.id");
  assert.equal(r.json.provinsi.nama, "Nusa Tenggara Barat");
  assert.match(prompt.user, /<cerita>/);
  assert.equal(prompt.schema.properties.rekomendasi.items.properties.id.enum.includes("karirhub"), true);
});

test("asisten: dinas tidak ada -> pakai portal pemprov", async () => {
  const fakeAI = async () => ({ relevan: true, dimensi: ["rumah"], ringkasan: "", rekomendasi: [], sarankan_dinas: ["rumah"], pesan_tambahan: "" });
  const r = await call(asisten(fakeAI), { body: { pesan: "Rumah kami bocor dan tidak layak huni", provinsi: "NTT" } });
  assert.equal(r.json.dinas[0].link, "https://nttprov.go.id");
  assert.equal(r.json.dinas[0].cadangan, true);
});

test("lapor: lolos saringan -> anonim dan langsung disetujui otomatis", async () => {
  const fakeAI = async () => ({ valid: true, sesuai: true, dimensi: "pendidikan", urgensi: "tinggi", ringkasan: "Atap sekolah rusak",
    cerita_anonim: "Atap SD di desa kami ambruk. Hubungi [disamarkan].", ada_data_pribadi: true, darurat: false });
  let request;
  const fakeFetch = async (url, opt) => { request = { url, opt }; return { ok: true, status: 201 }; };
  const r = await call(lapor(fakeAI, fakeFetch), { body: { provinsi: "PPG", kabkota: "Jayawijaya",
    cerita: "Atap SD di desa kami ambruk. Hubungi Budi 08123456789." } });
  assert.equal(r.status, 200);
  assert.equal(request.url, "https://contoh.supabase.co/rest/v1/laporan_warga");
  assert.equal(request.opt.headers.apikey, "kunci-supabase-uji");
  const sent = JSON.parse(request.opt.body);
  assert.equal(sent.moderasi, "disetujui");
  assert.equal(r.json.tampil, true);
  assert.equal(sent.sumber, "warga");
  assert.equal(sent.cerita_anonim.includes("08123456789"), false);
  assert.equal(JSON.stringify(sent).includes("08123456789"), false);
  assert.match(r.json.teks_untuk_lapor, /Jayawijaya, Papua Pegunungan/);
  assert.match(r.json.pesan, /BELUM otomatis diteruskan/);
});

test("lapor: GET membaca ringkasan agregat dari RPC Supabase", async () => {
  const summary = { total: 4, total_data_contoh: 1, per_provinsi: { NTB: { kerja: 2 } }, laporan_disetujui: [] };
  let request;
  const handler = lapor(async () => ({}), async (url, opt) => {
    request = { url, opt };
    return { ok: true, json: async () => summary };
  });
  const r = await call(handler, { method: "GET" });
  assert.equal(r.status, 200);
  assert.equal(request.url, "https://contoh.supabase.co/rest/v1/rpc/get_laporan_summary");
  assert.equal(request.opt.method, "POST");
  assert.deepEqual(r.json, summary);
});

test("lapor: tidak sesuai tema ditolak dan tidak disimpan", async () => {
  let called = false;
  const r = await call(lapor(async () => ({ valid: true, sesuai: false, dimensi: "lainnya", urgensi: "rendah", ringkasan: "Keluhan toko", cerita_anonim: "Toko itu pelayanannya jelek sekali menurut saya", ada_data_pribadi: false, darurat: false }),
    async () => { called = true; }), { body: { provinsi: "DKI", cerita: "Toko itu pelayanannya jelek sekali menurut saya" } });
  assert.equal(r.status, 422);
  assert.equal(called, false);
});

test("lapor: sisa nomor HP lolos dari AI -> disimpan menunggu, tidak tampil", async () => {
  let sent;
  const r = await call(lapor(async () => ({ valid: true, sesuai: true, dimensi: "kerja", urgensi: "sedang", ringkasan: "Pabrik tutup",
    cerita_anonim: "Pabrik tutup, hubungi 0812 3456 7890", ada_data_pribadi: true, darurat: false }),
    async (url, opt) => { sent = JSON.parse(opt.body); return { ok: true }; }),
    { body: { provinsi: "DKI", cerita: "Pabrik tutup, hubungi 0812 3456 7890" } });
  assert.equal(r.status, 200);
  assert.equal(sent.moderasi, "menunggu");
  assert.equal(r.json.tampil, false);
});

test("lapor: spam ditolak dan tidak disimpan", async () => {
  let called = false;
  const r = await call(lapor(async () => ({ valid: false, dimensi: "lainnya", urgensi: "rendah", ringkasan: "", cerita_anonim: "", ada_data_pribadi: false, darurat: false }),
    async () => { called = true; }), { body: { provinsi: "DKI", cerita: "Promo pinjaman cepat cair klik link ini sekarang" } });
  assert.equal(r.status, 422);
  assert.equal(called, false);
});

test("lapor: AI gagal -> laporan tidak disimpan", async () => {
  const { AIError } = await import("../lib/ai.js");
  let called = false;
  const r = await call(lapor(async () => { throw new AIError("sibuk", 503); }, async () => { called = true; }),
    { body: { provinsi: "DKI", cerita: "Banyak warga kehilangan pekerjaan sejak pabrik tutup" } });
  assert.equal(r.status, 503);
  assert.equal(called, false);
});

test("lapor: provinsi wajib", async () => {
  const r = await call(lapor(async () => ({})), { body: { cerita: "Cerita cukup panjang untuk lolos validasi" } });
  assert.equal(r.status, 400);
});

test("rate limit asisten: permintaan ke-16 dari IP yang sama ditolak", async () => {
  const h = asisten(async () => ({ relevan: true, dimensi: [], ringkasan: "", rekomendasi: [], sarankan_dinas: [], pesan_tambahan: "" }));
  let last;
  for (let i = 0; i < 16; i++) {
    last = await new Promise((resolve) => h({ method: "POST", body: { pesan: "pesan yang cukup panjang" }, headers: { "x-forwarded-for": "9.9.9.9" } },
      { statusCode: 0, setHeader() {}, end(s) { resolve(this.statusCode); } }));
  }
  assert.equal(last, 429);
});

// ---------- lib/ai.js (KoboiLLM) dengan fetch palsu, tanpa internet ----------
const { askJSON, AIError: GErr } = await import("../lib/ai.js");
const jsonRes = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const askArgs = { system: "sys", user: "halo", schema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] } };

test("KoboiLLM: API key dan model dikirim melalui chat completions, JSON di-parse", async () => {
  process.env.KOBOILLM_API_KEY = "kunci-uji";
  let req;
  const out = await askJSON(askArgs, async (url, opt) => { req = { url, opt }; return jsonRes(200, { choices: [{ finish_reason: "stop", message: { content: '{"a":"ok"}' } }] }); });
  assert.deepEqual(out, { a: "ok" });
  assert.equal(req.url, "https://api.koboillm.com/v1/chat/completions");
  assert.equal(req.opt.headers.Authorization, "Bearer kunci-uji");
  const body = JSON.parse(req.opt.body);
  assert.equal(body.model, "google/gemini-2.5-flash");
  assert.equal(body.messages[0].role, "system");
  assert.equal(body.response_format.type, "json_schema");
});

test("KoboiLLM: format json schema tidak didukung -> coba JSON object", async () => {
  process.env.KOBOILLM_API_KEY = "kunci-uji";
  const bodies = [];
  const out = await askJSON(askArgs, async (url, opt) => {
    bodies.push(JSON.parse(opt.body));
    return bodies.length === 1
      ? jsonRes(400, { error: { message: "json_schema response_format not supported" } })
      : jsonRes(200, { choices: [{ finish_reason: "stop", message: { content: '{"a":"b"}' } }] });
  });
  assert.deepEqual(out, { a: "b" });
  assert.equal(bodies[1].response_format.type, "json_object");
});

test("KoboiLLM: kuota habis (429) -> AIError 503, tanpa key -> 500", async () => {
  process.env.KOBOILLM_API_KEY = "kunci-uji";
  await assert.rejects(askJSON(askArgs, async () => jsonRes(429, { error: { message: "quota" } })), (e) => e instanceof GErr && e.status === 503);
  delete process.env.KOBOILLM_API_KEY;
  await assert.rejects(askJSON(askArgs, async () => { throw new Error("tidak boleh dipanggil"); }), (e) => e.status === 503 && !/KOBOILLM/.test(e.message));
});

test("KoboiLLM: JSON yang tidak valid ditolak", async () => {
  process.env.KOBOILLM_API_KEY = "kunci-uji";
  await assert.rejects(askJSON(askArgs, async () => jsonRes(200, { choices: [{ finish_reason: "stop", message: { content: "bukan JSON" } }] })), (e) => e instanceof GErr && e.status === 502);
});

test("KoboiLLM: jawaban yang ditolak oleh filter konten tidak diproses", async () => {
  process.env.KOBOILLM_API_KEY = "kunci-uji";
  await assert.rejects(askJSON(askArgs, async () => jsonRes(200, {
    choices: [{ finish_reason: "content_filter", message: { content: null } }],
  })), (e) => e instanceof GErr && e.status === 422);
});

test("ai: ID model ditolak -> cari Gemini di /v1/models lalu ulangi", async () => {
  process.env.KOBOILLM_API_KEY = process.env.KOBOILLM_API_KEY || "uji";
  const { askJSON } = await import("../lib/ai.js");
  const dipakai = [];
  const fake = async (url, opt) => {
    if (url.endsWith("/v1/models")) return new Response(JSON.stringify({ data: [{ id: "gpt-4o" }, { id: "gemini/gemini-2.5-flash" }] }), { status: 200 });
    const body = JSON.parse(opt.body);
    dipakai.push(body.model);
    if (body.model !== "gemini/gemini-2.5-flash") return new Response(JSON.stringify({ error: { message: "Invalid model name passed in model=" + body.model } }), { status: 400 });
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "{\"ok\":true}" } }] }), { status: 200 });
  };
  const out = await askJSON({ system: "s", user: "u", schema: { type: "object", properties: { ok: { type: "boolean" } } } }, fake);
  assert.equal(out.ok, true);
  assert.equal(dipakai.at(-1), "gemini/gemini-2.5-flash");
});
