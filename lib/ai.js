// Pemanggil KoboiLLM OpenAI-compatible yang dipakai semua endpoint AI.
// API key hanya dibaca dari environment server, tidak pernah dikirim ke browser.

export const MODEL = process.env.KOBOILLM_MODEL || "google/gemini-2.5-flash";
const ENDPOINT = "https://api.koboillm.com/v1/chat/completions";
const MODELS_URL = "https://api.koboillm.com/v1/models";

// ID model berbeda antar tim KoboiLLM. Kalau ID yang dikonfigurasi ditolak, cari ID Gemini yang
// benar-benar tersedia untuk API key ini lewat /v1/models, lalu pakai itu (disimpan selama instance hidup).
let modelAktif = null;
export async function daftarModel(fetchImpl = fetch) {
  const r = await fetchImpl(MODELS_URL, { headers: { Authorization: `Bearer ${process.env.KOBOILLM_API_KEY || ""}` } });
  if (!r.ok) return [];
  const j = await r.json().catch(() => null);
  return (j?.data || []).map((m) => String(m.id || "")).filter(Boolean);
}
export function pilihGemini(ids, mau = MODEL) {
  // 1) nama model yang diminta tanpa awalan penyedia (google/gemini-2.5-flash -> gemini-2.5-flash)
  const base = String(mau).split("/").pop();
  for (const c of [base, `gemini/${base}`, `vertex_ai/${base}`]) if (ids.includes(c)) return c;
  // 2) Gemini flash teks yang stabil dan paling baru
  const g = ids.filter((id) => /gemini/i.test(id));
  const skor = (id) => (/flash/i.test(id) ? 0 : 10) + (/lite|image|tts|embed|audio|live|preview/i.test(id) ? 5 : 0) - (parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [])[1]) || 0);
  return g.sort((a, b) => skor(a) - skor(b))[0] || null;
}
export const modelDipakai = () => modelAktif || MODEL;
const TIMEOUT_MS = 25000;

export class AIError extends Error {
  // message = teks ramah untuk warga. detail = catatan teknis untuk log server (tidak dikirim ke browser).
  constructor(message, status = 502, detail = "") { super(message); this.status = status; this.detail = detail; }
}
const RAMAH = "Asisten AI sedang tidak tersedia.";

// Tidak semua model/gateway mendukung structured output. Coba dari yang paling ketat;
// bila ditolak (400/422), turun ke json_object, lalu tanpa response_format (skema tetap ada di prompt).
const FORMATS = [
  (schema) => ({ type: "json_schema", json_schema: { name: "response", strict: true, schema } }),
  () => ({ type: "json_object" }),
  () => undefined,
];

async function post(body, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.KOBOILLM_API_KEY || ""}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    throw new AIError(RAMAH, 502, "tidak bisa terhubung ke KoboiLLM");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Minta model Gemini melalui KoboiLLM menjawab sebagai JSON.
 * Mengembalikan objek hasil parse. Melempar AIError kalau gagal.
 */
export async function askJSON({ system, user, schema, maxTokens = 2000 }, fetchImpl = fetch) {
  if (!process.env.KOBOILLM_API_KEY) throw new AIError(RAMAH, 503, "KOBOILLM_API_KEY kosong di environment server");
  let res, data;
  for (let i = 0; i < FORMATS.length; i++) {
    const format = FORMATS[i](schema);
    const body = {
      model: modelDipakai(),
      messages: [
        { role: "system", content: `${system}\n\nKembalikan hanya JSON valid yang sesuai skema berikut:\n${JSON.stringify(schema)}` },
        { role: "user", content: user },
      ],
      temperature: 0.2,
      max_tokens: maxTokens,
    };
    if (format) body.response_format = format;
    res = await post(body, fetchImpl);
    data = await res.json().catch(() => null);
    if ((res.status === 400 || res.status === 404) && /model/i.test(String(data?.error?.message || "")) && !modelAktif) {
      const alt = pilihGemini(await daftarModel(fetchImpl).catch(() => []), body.model);
      if (alt && alt !== body.model) {
        console.error(`[ai] model ${body.model} ditolak; memakai ${alt}. Isi KOBOILLM_MODEL=${alt} di Vercel.`);
        modelAktif = alt; i--; continue; // ulangi format yang sama dengan model yang benar
      }
    }
    if (!((res.status === 400 || res.status === 422) && i < FORMATS.length - 1)) break;
  }
  const why = String(data?.error?.message || data?.message || data?.detail || "").replace(/\s+/g, " ").replace(/[A-Za-z0-9_\-]{24,}/g, "[disamarkan]").slice(0, 240); // jangan bocorkan potongan key

  if (res.status === 429) throw new AIError("Layanan AI sedang sibuk. Coba lagi sebentar lagi.", 503, `KoboiLLM 429 (kuota/sibuk) ${why}`);
  if (res.status === 401 || res.status === 403) throw new AIError(RAMAH, 503, `KoboiLLM menolak API key (${res.status}) ${why}`);
  if (res.status === 400 || res.status === 404) throw new AIError(RAMAH, 503, `KoboiLLM ${res.status}: cek ID model di KOBOILLM_MODEL (sekarang ${modelDipakai()}) ${why}`);
  if (!res.ok || !data) throw new AIError(RAMAH, 502, `KoboiLLM status ${res.status} ${why}`);

  const choice = data.choices?.[0];
  if (!choice) throw new AIError(RAMAH, 502, "respons tanpa choices");
  if (choice.finish_reason === "content_filter" || choice.message?.refusal) {
    throw new AIError("AI tidak bisa memproses ceritamu. Coba tulis dengan kata lain.", 422, "content_filter/refusal");
  }
  if (choice.finish_reason === "length") throw new AIError("Jawaban AI terpotong. Coba persingkat ceritamu.", 502, "finish_reason=length");
  const content = choice.message?.content;
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.filter((part) => typeof part.text === "string").map((part) => part.text).join("")
      : "";
  try {
    const result = JSON.parse(text);
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Bukan objek JSON");
    return result;
  } catch {
    throw new AIError(RAMAH, 502, "JSON dari AI tidak terbaca");
  }
}
