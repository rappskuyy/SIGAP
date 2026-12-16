"""Ubah GeoJSON jadi path SVG siap pakai supaya browser tidak perlu memproses GeoJSON.
Jalankan dari folder web:  python tools/bangun_peta.py
Hasil: data/peta_provinsi.json (38 provinsi) dan data/peta_kabkota.json (514 kab/kota).
Proyeksi: equirectangular, lebar 1000 unit, sama untuk kedua file."""
import json, math, re, unicodedata

W, PAD, TOL_PROV = 1000, 6, 0.2  # toleransi penyederhanaan dalam unit layar


def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).lower()
    s = re.sub(r"[^a-z]", "", s)
    return s.replace("daerahistimewa", "di").replace("kepulauan", "kep")


def polys(g):
    return [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]


def dp(pts, tol):
    if len(pts) < 5:
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy) or 1e-12
        best, bi = 0, -1
        for i in range(a + 1, b):
            d = abs(dy * (pts[i][0] - x1) - dx * (pts[i][1] - y1)) / L
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True; stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def dp_ring(pts, tol):
    """Cincin tertutup (awal = akhir): potong di titik terjauh dari awal, sederhanakan tiap separuh."""
    if len(pts) < 5:
        return pts
    x0, y0 = pts[0]
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - x0) ** 2 + (pts[i][1] - y0) ** 2)
    return dp(pts[: far + 1], tol)[:-1] + dp(pts[far:], tol)


def area(r):
    return sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r))) / 2


def num(v):
    s = f"{v:.1f}".rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s.replace("0.", ".", 1) if s.startswith("0.") else s.replace("-0.", "-.", 1)


def path(rings):
    """Path SVG ringkas dengan koordinat relatif (l dx dy) dibulatkan 0,1 unit."""
    out = []
    for r in rings:
        q = [(round(x * 10), round(y * 10)) for x, y in r]
        d = [f"M{num(q[0][0] / 10)} {num(q[0][1] / 10)}l"]
        px, py = q[0]
        parts = []
        for x, y in q[1:]:
            if (x, y) == (px, py):
                continue
            parts.append(f"{num((x - px) / 10)} {num((y - py) / 10)}")
            px, py = x, y
        if len(parts) < 2:  # pulau terlalu kecil setelah dibulatkan: tidak terlihat, dan "l" kosong tidak valid
            continue
        d.append(" ".join(parts).replace(" -", "-"))
        out.append("".join(d) + "z")
    if not out and rings:  # kota sangat kecil: gambar kotak kecil di tengahnya supaya tetap terlihat & bisa diklik
        xs = [x for x, _ in rings[0]]; ys = [y for _, y in rings[0]]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        out.append(f"M{num(round((cx - 0.4) * 10) / 10)} {num(round((cy - 0.4) * 10) / 10)}l.8 0 0 .8-.8 0z")
    return "".join(out)


prov_geo = json.load(open("data/indonesia-38-provinces.geojson", encoding="utf-8"))
kab_geo = json.load(open("data/indonesia-514-kabkota.geojson", encoding="utf-8"))
meta = json.load(open("data/indikator_provinsi.json", encoding="utf-8"))
by_name = {norm(p["nama"]): p["kode"] for p in meta["provinsi"]}

x0 = y0 = 1e9; x1 = y1 = -1e9
for f in prov_geo["features"]:
    for poly in polys(f["geometry"]):
        for x, y in poly[0]:
            x0, x1, y0, y1 = min(x0, x), max(x1, x), min(y0, y), max(y1, y)
s = (W - PAD * 2) / (x1 - x0)
H = round((y1 - y0) * s + PAD * 2)
P = lambda c: (PAD + (c[0] - x0) * s, PAD + (y1 - c[1]) * s)


def project(geom, tol, min_area):
    rings = []
    for poly in polys(geom):
        r = dp_ring([P(c) for c in poly[0]], tol)
        if len(r) >= 4 and abs(area(r)) >= min_area:
            rings.append(r)
    if not rings:  # pulau kecil: tetap tampil minimal satu bentuk
        big = max(polys(geom), key=lambda p: len(p[0]))
        rings = [[P(c) for c in big[0]]]
    return rings


prov = []
for f in prov_geo["features"]:
    nm = f["properties"].get("PROVINSI", "")
    kode = by_name.get(norm(nm)) or ("DIY" if "yogya" in nm.lower() else None)
    assert kode, nm
    rings = project(f["geometry"], TOL_PROV, 0.08)
    big = max(rings, key=lambda r: abs(area(r)))
    a = area(big); cx = cy = 0
    for i in range(len(big)):
        c = big[i - 1][0] * big[i][1] - big[i][0] * big[i - 1][1]
        cx += (big[i - 1][0] + big[i][0]) * c; cy += (big[i - 1][1] + big[i][1]) * c
    prov.append({"kode": kode, "c": [round(cx / (6 * a), 1), round(cy / (6 * a), 1)], "d": path(rings)})
assert len({p["kode"] for p in prov}) == 38

kab = []
for f in kab_geo["features"]:
    pr = f["properties"]
    assert pr["id"], pr
    kab.append({"id": pr["id"], "d": path(project(f["geometry"], 0.25, 0.05))})
assert len(kab) == 514

note = {"proyeksi": "equirectangular", "W": W, "H": H}
json.dump({**note, "sumber": "Batas provinsi: denyherianto, Indonesia GeoJSON & TopoJSON Maps (38 Provinces), CC BY 4.0. Diubah: diproyeksikan ke path SVG dan disederhanakan.",
           "prov": prov}, open("data/peta_provinsi.json", "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
json.dump({**note, "sumber": "Batas kab/kota: cahyadsn/wilayah_boundaries (MIT), Kepmendagri No 300.2.2-2430 Tahun 2025. Diubah: diproyeksikan ke path SVG dan disederhanakan.",
           "kab": kab}, open("data/peta_kabkota.json", "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
import os
for f in ("data/peta_provinsi.json", "data/peta_kabkota.json"):
    print(f, os.path.getsize(f))
