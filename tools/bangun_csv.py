"""Buat file CSV yang langsung rapi saat dibuka di Excel berbahasa Indonesia.

Excel Indonesia memakai titik koma (;) sebagai pemisah kolom dan koma (,) sebagai desimal.
CSV standar (koma + titik desimal) akan menumpuk semua isi di kolom A. Jadi di sini:
- pemisah kolom ;   - desimal ,   - tanpa pemisah ribuan
- UTF-8 dengan BOM supaya huruf seperti "–" tampil benar
- judul kolom dalam bahasa biasa beserta satuannya
- sel kosong = data tidak ditampilkan BPS

Untuk olah data pakai program (Python, R), gunakan data/indikator_*.json.

Jalankan dari folder web:  python tools/bangun_csv.py
"""
import csv
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"

KAB_EXTRA = {
    "jumlah_miskin_ribu": ("Jumlah penduduk miskin", "ribu jiwa"),
    "p2": ("Indeks keparahan kemiskinan (P2)", ""),
    "garis_kemiskinan": ("Garis kemiskinan", "Rp/kapita/bulan"),
    "miskin_kurang_sd": ("Penduduk miskin 15+ tidak tamat SD", "%"),
    "miskin_sd_smp": ("Penduduk miskin 15+ tamat SD/SMP", "%"),
    "aps712_miskin": ("APS 7–12 tahun penduduk miskin", "%"),
    "miskin_tidak_bekerja": ("Penduduk miskin 15+ tidak bekerja", "%"),
    "miskin_informal": ("Penduduk miskin 15+ bekerja informal", "%"),
    "makanan_miskin": ("Porsi pengeluaran untuk makanan, penduduk miskin", "%"),
    "makanan_semua": ("Porsi pengeluaran untuk makanan, seluruh penduduk", "%"),
}


def judul(label, satuan):
    return f"{label} ({satuan})" if satuan else label


def angka(v):
    """12.34 -> '12,34'; 742464.0 -> '742464'; None -> ''."""
    if v is None or v == "":
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).replace(".", ",")


def tulis(nama, header, rows):
    path = DATA / nama
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";", quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
        w.writerow(header)
        w.writerows(rows)
    print(f"{nama}: {len(rows)} baris, {len(header)} kolom")


def provinsi():
    d = json.loads((DATA / "indikator_provinsi.json").read_text(encoding="utf-8"))
    kolom = d["indikator"] + d["konteks"]
    header = ["Kode", "Provinsi"] + [judul(i["label"], i.get("satuan")) for i in kolom]
    rows = [[p["kode"], p["nama"]] + [angka(p.get(i["key"])) for i in kolom] for p in d["provinsi"]]
    nas = d["nasional"]
    rows.append(["IDN", "Indonesia (nasional)"] + [angka(nas.get(i["key"])) for i in kolom])
    tulis("indikator_provinsi.csv", header, rows)


def kabkota():
    d = json.loads((DATA / "indikator_kabkota.json").read_text(encoding="utf-8"))
    prov = {p["kode"]: p["nama"] for p in json.loads((DATA / "indikator_provinsi.json").read_text(encoding="utf-8"))["provinsi"]}
    ind = {i["key"]: i for i in d["indikator"]}
    keys = [k for k in d["kabkota"][0] if k not in ("prov", "no", "nama", "jenis")]
    for k in keys:
        if k not in ind and k not in KAB_EXTRA:
            raise SystemExit(f"Kolom tanpa label: {k}")
    lab = lambda k: judul(ind[k]["label"], ind[k].get("satuan")) if k in ind else judul(*KAB_EXTRA[k])
    header = ["Kode provinsi", "Provinsi", "No", "Kabupaten/Kota", "Jenis"] + [lab(k) for k in keys]
    rows = [[k["prov"], prov[k["prov"]], k["no"], k["nama"], k["jenis"].capitalize()] + [angka(k.get(c)) for c in keys]
            for k in d["kabkota"]]
    tulis("indikator_kabkota.csv", header, rows)


if __name__ == "__main__":
    provinsi()
    kabkota()
