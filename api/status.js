// GET /api/status
// Cek kesehatan fitur server tanpa membuka rahasia: env mana yang terbaca (ya/tidak), ID model,
// hasil satu panggilan AI kecil, dan koneksi Supabase. Hasil disimpan 60 detik supaya tidak boros kuota.
import { askJSON, AIError, MODEL, modelDipakai, daftarModel } from "../lib/ai.js";
import { send } from "../lib/util.js";

let cache = null, cacheAt = 0;

async function cekAI() {
  if (!process.env.KOBOILLM_API_KEY) return { ok: false, detail: "KOBOILLM_API_KEY tidak terbaca di server (cek nama variabel dan redeploy setelah mengisi env)" };
  try {
    const t0 = Date.now();
    const out = await askJSON({
      system: "Jawab singkat.",
      user: "Balas dengan JSON {\"ok\": true}.",
      schema: { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } },
      maxTokens: 400,
    });
    return { ok: out?.ok === true, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, detail: e instanceof AIError ? e.detail || e.message : String(e?.message || e).slice(0, 200) };
  }
}

async function cekSupabase() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { ok: false, detail: "SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY tidak terbaca" };
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/get_laporan_summary`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
    });
    return r.ok ? { ok: true } : { ok: false, detail: `Supabase ${r.status} ${(await r.text()).slice(0, 200)}` };
  } catch (e) {
    return { ok: false, detail: "tidak bisa terhubung ke Supabase" };
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "Gunakan GET." });
  if (!cache || Date.now() - cacheAt > 60000) {
    const [ai, supabase, models] = await Promise.all([cekAI(), cekSupabase(), process.env.KOBOILLM_API_KEY ? daftarModel().catch(() => []) : []]);
    cache = {
      versi: (process.env.VERCEL_GIT_COMMIT_SHA || "lokal").slice(0, 7),
      env: {
        KOBOILLM_API_KEY: Boolean(process.env.KOBOILLM_API_KEY),
        KOBOILLM_MODEL: process.env.KOBOILLM_MODEL || null,
        SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
        SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      },
      model_env: MODEL,
      model_dipakai: modelDipakai(),
      model_gemini_tersedia: models.filter((id) => /gemini/i.test(id)),
      ai,
      supabase,
    };
    cacheAt = Date.now();
  }
  send(res, 200, cache);
}
