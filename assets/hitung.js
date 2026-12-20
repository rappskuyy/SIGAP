// Perhitungan indeks SIGAP yang murni (tanpa DOM), dipakai dashboard dan diuji di Node (test/hitung.test.js).

/** Normalisasi min-maks ke 0-100; 100 = paling tertinggal. */
export function normalizer(items, ind) {
  const vals = items.map((p) => p[ind.key]).filter((v) => v != null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return (v) => {
    if (v == null) return null;
    const t = hi === lo ? 0 : (v - lo) / (hi - lo);
    return 100 * (ind.arah === "naik_buruk" ? t : 1 - t);
  };
}

/** Skor dimensi (rata-rata indikator), indeks (rata-rata tertimbang), dan dimensi terlemah tiap wilayah. */
export function scoreAll(items, indikator, dims, weights) {
  const norm = Object.fromEntries(indikator.map((i) => [i.key, normalizer(items, i)]));
  return items.map((p) => {
    const dim = {};
    for (const d of dims) {
      const xs = indikator.filter((i) => i.dimensi === d.key).map((i) => norm[i.key](p[i.key])).filter((v) => v != null);
      dim[d.key] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    }
    const used = dims.filter((d) => dim[d.key] != null);
    const tw = used.reduce((a, d) => a + weights[d.key], 0) || 1;
    const indeks = used.reduce((a, d) => a + dim[d.key] * weights[d.key], 0) / tw;
    const lemah = used.reduce((a, d) => (dim[d.key] > dim[a.key] ? d : a), used[0]).key;
    return { ...p, dim, indeks, lemah };
  });
}

/** Indeks kategori 0-3 (0 = sangat tinggi). Provinsi per peringkat, kab/kota per kuartil. */
export const catIndex = (rank, n, isKab) => (isKab ? Math.min(3, Math.floor(((rank - 1) / n) * 4)) : rank <= 10 ? 0 : rank <= 19 ? 1 : rank <= 29 ? 2 : 3);

/**
 * Simulasi "bagaimana jika": ganti nilai indikator satu wilayah, lalu hitung ulang SELURUH wilayah
 * dengan rumus yang sama (jadi efek ke min-maks ikut terhitung). Wilayah lain dianggap tetap.
 * target = indeks wilayah di `items`; override = { kunciIndikator: nilaiBaru }.
 */
export function simulate({ items, indikator, dims, weights, target, override = {}, isKab }) {
  const list = items.map((p, i) => (i === target ? { ...p, ...override } : p));
  const scored = scoreAll(list, indikator, dims, weights).map((r, i) => ({ r, i })).sort((a, b) => b.r.indeks - a.r.indeks);
  const pos = scored.findIndex((x) => x.i === target);
  const me = scored[pos].r;
  let rankProv = null;
  if (isKab) rankProv = scored.filter((x) => x.r.prov === me.prov).findIndex((x) => x.i === target) + 1;
  const rank = pos + 1;
  return { indeks: me.indeks, dim: me.dim, lemah: me.lemah, rank, rankProv, n: items.length, cat: catIndex(rank, items.length, isKab) };
}

/**
 * Wilayah serupa: profil di bidang LAIN (selain dimKey) mirip, tetapi skor dimKey lebih baik minimal `minGap` poin.
 * Jarak = akar rata-rata kuadrat selisih skor indikator (0-100) di bidang lain. Makin kecil makin mirip.
 */
export function similar({ items, indikator, dims, weights, target, dimKey, minGap = 5, limit = 5 }) {
  const norm = Object.fromEntries(indikator.map((i) => [i.key, normalizer(items, i)]));
  const scored = scoreAll(items, indikator, dims, weights);
  const T = scored[target];
  if (T.dim[dimKey] == null) return [];
  const use = indikator.filter((i) => i.dimensi !== dimKey);
  const out = [];
  scored.forEach((c, j) => {
    if (j === target || c.dim[dimKey] == null) return;
    const gap = T.dim[dimKey] - c.dim[dimKey];
    if (gap < minGap) return;
    let s = 0, n = 0;
    for (const i of use) {
      const a = norm[i.key](items[target][i.key]), b = norm[i.key](items[j][i.key]);
      if (a == null || b == null) continue;
      s += (a - b) ** 2; n++;
    }
    if (n < 2) return;
    out.push({ index: j, item: c, jarak: Math.sqrt(s / n), gap });
  });
  return out.sort((a, b) => a.jarak - b.jarak).slice(0, limit);
}
