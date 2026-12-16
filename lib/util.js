import { readFileSync } from "node:fs";

// Direktori layanan resmi yang sudah diverifikasi (lihat data/direktori_solusi.json).
const DIR = JSON.parse(readFileSync(new URL("../data/direktori_solusi.json", import.meta.url), "utf-8"));
export const NASIONAL = DIR.nasional;
export const PROVINSI = DIR.provinsi;
export const DINAS_DIMENSI = DIR.dinasMenurutDimensi; // ekonomi -> dinsos, dst.
export const DIMENSI = ["ekonomi", "pendidikan", "kesehatan", "rumah", "kerja"];
export const findProv = (kode) => PROVINSI.find((p) => p.kode === String(kode || "").toUpperCase());

// Pembatas permintaan sederhana per IP (per instance server; bukan jaminan penuh).
const hits = new Map();
export function rateLimited(req, max, windowMs = 60 * 60 * 1000) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

export function cleanText(v, max) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

// Vercel sudah mem-parse JSON ke req.body; fallback untuk server lain.
export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return {}; } }
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 20000) break; }
  try { return JSON.parse(raw || "{}"); } catch { return {}; }
}
