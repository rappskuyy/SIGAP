create table if not exists public.laporan_warga (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  provinsi text not null,
  nama_provinsi text not null,
  kabkota text not null default '',
  dimensi text not null,
  urgensi text not null,
  ringkasan text not null,
  cerita_anonim text not null,
  ada_data_pribadi boolean not null default false,
  darurat boolean not null default false,
  moderasi text not null default 'menunggu'
    check (moderasi in ('menunggu', 'disetujui', 'ditolak')),
  sumber text not null default 'warga'
    check (sumber in ('warga', 'contoh'))
);

create index if not exists laporan_warga_moderasi_created_at_idx
  on public.laporan_warga (moderasi, created_at desc);
create index if not exists laporan_warga_provinsi_dimensi_idx
  on public.laporan_warga (provinsi, dimensi)
  where moderasi <> 'ditolak';

alter table public.laporan_warga enable row level security;
revoke all on public.laporan_warga from anon, authenticated;
grant all on public.laporan_warga to service_role;
grant usage, select on sequence public.laporan_warga_id_seq to service_role;

create or replace function public.get_laporan_summary()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'total',
      (select count(*) from public.laporan_warga where moderasi <> 'ditolak'),
    'total_data_contoh',
      (select count(*) from public.laporan_warga
       where moderasi <> 'ditolak' and sumber = 'contoh'),
    'per_provinsi',
      coalesce((
        select jsonb_object_agg(p.provinsi, p.dimensia)
        from (
          select c.provinsi, jsonb_object_agg(c.dimensi, c.jumlah) as dimensia
          from (
            select provinsi, dimensi, count(*) as jumlah
            from public.laporan_warga
            where moderasi <> 'ditolak'
            group by provinsi, dimensi
          ) c
          group by c.provinsi
        ) p
      ), '{}'::jsonb),
    'laporan_disetujui',
      coalesce((
        select jsonb_agg(to_jsonb(a))
        from (
          select created_at as waktu, provinsi, nama_provinsi, kabkota,
                 dimensi, urgensi, ringkasan, sumber
          from public.laporan_warga
          where moderasi = 'disetujui'
          order by created_at desc
          limit 30
        ) a
      ), '[]'::jsonb),
    'catatan', 'Laporan warga belum diverifikasi dan bukan data resmi.'
  );
$$;

revoke all on function public.get_laporan_summary() from public, anon, authenticated;
grant execute on function public.get_laporan_summary() to service_role;
