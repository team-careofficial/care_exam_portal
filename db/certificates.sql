-- One row: the key for the encrypted files in /certs, and which certificates students can download.
create table if not exists certificate_settings (
  id int primary key default 1 check (id = 1),
  key text not null,
  course boolean not null default false,
  olympiad boolean not null default false
);
alter table certificate_settings enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on certificate_settings from anon, authenticated;
  end if;
end $$;
