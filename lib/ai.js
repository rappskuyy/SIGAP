// Pemanggil KoboiLLM OpenAI-compatible yang dipakai semua endpoint AI.
// API key hanya dibaca dari environment server, tidak pernah dikirim ke browser.

export const MODEL = process.env.KOBOILLM_MODEL || "google/gemini-2.5-flash";
const ENDPOINT = "https://api.koboillm.com/v1/chat/completions";
const TIMEOUT_MS = 25000;

export class AIError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

const FORMATS = [
  (schema) => ({ type: "json_schema", json_schema: { name: "response", strict: true, schema } }),
  () => ({ type: "json_object" }),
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
    throw new AIError("Tidak bisa terhubung ke layanan AI.", 502);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Minta model Gemini melalui KoboiLLM menjawab sebagai JSON.
 * Mengembalikan objek hasil parse. Melempar AIError kalau gagal.
 */
export async function askJSON({ system, user, schema, maxTokens = 2000 }, fetchImpl = fetch) {
  if (!process.env.KOBOILLM_API_KEY) throw new AIError("Konfigurasi server AI belum benar (KOBOILLM_API_KEY kosong).", 500);
  let res, data;
  for (let i = 0; i < FORMATS.length; i++) {
    const format = FORMATS[i](schema);
    res = await post({
      model: MODEL,
      messages: [
        { role: "system", content: `${system}\n\nKembalikan hanya JSON valid yang sesuai skema berikut:\n${JSON.stringify(schema)}` },
        { role: "user", content: user },
      ],
      temperature: 0.2,
      max_tokens: maxTokens,
      response_format: format,
    }, fetchImpl);
    data = await res.json().catch(() => null);
    const unsupportedSchema = res.status === 400 &&
      /json_schema|response_format|structured output|not supported|unsupported/i.test(data?.error?.message || "");
    if (!(unsupportedSchema && i < FORMATS.length - 1)) break;
  }

  if (res.status === 429) throw new AIError("Layanan AI sedang sibuk atau kuota habis, coba lagi sebentar lagi.", 503);
  if (res.status === 401 || res.status === 403) throw new AIError("Konfigurasi server AI belum benar (API key KoboiLLM).", 500);
  if (res.status === 400 || res.status === 404) throw new AIError("Permintaan ke AI tidak valid (cek ID model Gemini di KoboiLLM).", 500);
  if (!res.ok || !data) throw new AIError("Layanan AI sedang bermasalah.", 502);

  const choice = data.choices?.[0];
  if (!choice) throw new AIError("AI tidak memberi jawaban.", 502);
  if (choice.finish_reason === "content_filter" || choice.message?.refusal) {
    throw new AIError("AI tidak bisa memproses permintaan ini.", 422);
  }
  if (choice.finish_reason === "length") throw new AIError("Jawaban AI terpotong, coba persingkat pertanyaan.", 502);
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
    throw new AIError("Format jawaban AI tidak terbaca.", 502);
  }
}
