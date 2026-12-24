create table if not exists scans (
  id bigint generated always as identity primary key,
  pack_hash text not null, device_id text not null,
  lat double precision, lng double precision,
  created_at timestamptz not null default now()
);
create index if not exists scans_pack on scans (pack_hash);
alter table scans enable row level security; -- only the server's secret key can read or write
