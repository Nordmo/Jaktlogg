-- Kjør denne i Supabase > SQL Editor hvis du allerede har kjørt supabase-oppsett.sql.
-- Trygg å kjøre flere ganger. Alt skjer samlet: stopper den med en melding, er ingenting endret.
-- Hver bruker ser og endrer bare sine egne turer, observasjoner og filer (docs/specs/egne-turer.md), og kan velge å dele dem
-- (docs/specs/deling.md). Kjør supabase-oppdatering-6.sql rett etterpå. Den deler turene som finnes i dag.
-- Angres med supabase-angre-5.sql.
begin;
-- Er noen midt i en lagring, venter oppdateringen i inntil 10 sekunder per lås og stopper ellers uten å endre noe.
set local lock_timeout = '10s';

-- Tilgangslista, funksjonen og reglene slik de var, flyttes til skjemaet angre_5. Det er ikke åpnet for appen eller Data API-et,
-- så medlemslista blir i databasen uten at noen andre enn eieren av prosjektet kan lese den.
do $$
declare sti text := current_setting('search_path');
begin
  if to_regclass('public.lag') is null then return; end if;
  if to_regnamespace('angre_5') is not null then
    raise exception 'Ingenting er endret. Tabellen lag finnes både i public og i angre_5, så den eldste lista ville gått tapt.';
  end if;
  create schema angre_5;
  revoke all on schema angre_5 from public, anon, authenticated;
  -- Tom søkesti gir fulle navn i reglene, så de kan lages igjen ordrett.
  perform set_config('search_path', '', true);
  create table angre_5.regler as select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_catalog.pg_policies
    where schemaname = 'public' and tablename in ('trips', 'observations', 'import_skip') or schemaname = 'storage' and tablename = 'objects';
  perform set_config('search_path', sti, true);
  alter table public.lag set schema angre_5;
  alter function public.er_i_laget() set schema angre_5;
end $$;

alter table public.trips enable row level security;
alter table public.observations enable row level security;
alter table public.import_skip enable row level security;

drop policy if exists "laget leser turer" on public.trips;
drop policy if exists "laget lager turer" on public.trips;
drop policy if exists "eier leser turer" on public.trips;
drop policy if exists "eier lager turer" on public.trips;
drop policy if exists "eier endrer tur" on public.trips;
drop policy if exists "eier sletter tur" on public.trips;
create policy "eier leser turer" on public.trips for select to authenticated using (owner = auth.uid());
create policy "eier lager turer" on public.trips for insert to authenticated with check (owner = auth.uid());
create policy "eier endrer tur" on public.trips for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "eier sletter tur" on public.trips for delete to authenticated using (owner = auth.uid());

-- En observasjon må ligge på en av eierens egne turer.
drop policy if exists "laget leser obs" on public.observations;
drop policy if exists "laget lager obs" on public.observations;
drop policy if exists "eier leser obs" on public.observations;
drop policy if exists "eier lager obs" on public.observations;
drop policy if exists "eier endrer obs" on public.observations;
drop policy if exists "eier sletter obs" on public.observations;
create policy "eier leser obs" on public.observations for select to authenticated using (owner = auth.uid());
create policy "eier lager obs" on public.observations for insert to authenticated
  with check (owner = auth.uid() and exists (select 1 from public.trips t where t.id = trip_id and t.owner = auth.uid()));
create policy "eier endrer obs" on public.observations for update to authenticated using (owner = auth.uid())
  with check (owner = auth.uid() and exists (select 1 from public.trips t where t.id = trip_id and t.owner = auth.uid()));
create policy "eier sletter obs" on public.observations for delete to authenticated using (owner = auth.uid());

-- Filene ligger under <bruker-ID>/ i bøtta media. Er bøtta offentlig, gjelder ikke reglene under for nedlasting.
update storage.buckets set public = false where id = 'media';
drop policy if exists "laget leser media" on storage.objects;
drop policy if exists "laget laster opp media" on storage.objects;
drop policy if exists "eier leser media" on storage.objects;
drop policy if exists "eier laster opp media" on storage.objects;
drop policy if exists "eier endrer media" on storage.objects;
drop policy if exists "eier sletter media" on storage.objects;
create policy "eier leser media" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "eier laster opp media" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "eier endrer media" on storage.objects for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "eier sletter media" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "eier leser skjulte" on public.import_skip;
drop policy if exists "eier skjuler" on public.import_skip;
drop policy if exists "eier henter tilbake" on public.import_skip;
create policy "eier leser skjulte" on public.import_skip for select to authenticated using (owner = auth.uid());
create policy "eier skjuler" on public.import_skip for insert to authenticated with check (owner = auth.uid());
create policy "eier henter tilbake" on public.import_skip for delete to authenticated using (owner = auth.uid());

-- Deling (docs/specs/deling.md). Eieren velger på hver tur om den er privat eller delt med nettverket, «Familie og venner».
-- Andre får aldri leserett til trips eller observations, fordi pulsen ligger i sporet. De leser gjennom funksjonene under,
-- som bare gir ut feltene som deles. Tabellene her har ingen policyer og ingen rettigheter, så bare funksjonene når dem.
alter table public.trips add column if not exists delt boolean not null default false;

create table if not exists public.profiler (
  bruker uuid primary key references auth.users(id) on delete cascade,
  navn text not null check (char_length(navn) between 1 and 40)
);
create table if not exists public.nettverk (
  a uuid not null references auth.users(id) on delete cascade,
  b uuid not null references auth.users(id) on delete cascade,
  primary key (a, b), check (a < b)
);
create index if not exists nettverk_b_idx on public.nettverk(b);
create table if not exists public.tur_tilgang (
  trip_id uuid not null references public.trips(id) on delete cascade,
  bruker uuid not null references auth.users(id) on delete cascade,
  primary key (trip_id, bruker)
);
create index if not exists tur_tilgang_bruker_idx on public.tur_tilgang(bruker);
create table if not exists public.skjulte_turer (
  bruker uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  primary key (bruker, trip_id)
);
-- trip_id er tom for en vennekode. Bare hashen lagres, så koden kan ikke leses ut av databasen.
create table if not exists public.koder (
  id uuid primary key default gen_random_uuid(),
  hash bytea not null unique,
  eier uuid not null references auth.users(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete cascade,
  utloper timestamptz not null default now() + interval '7 days'
);
create table if not exists public.kode_feil (
  bruker uuid not null references auth.users(id) on delete cascade,
  tid timestamptz not null default now()
);
create index if not exists kode_feil_idx on public.kode_feil(bruker, tid);
create index if not exists observations_media_idx on public.observations(media_path) where media_path is not null;

alter table public.profiler enable row level security;
alter table public.nettverk enable row level security;
alter table public.tur_tilgang enable row level security;
alter table public.skjulte_turer enable row level security;
alter table public.koder enable row level security;
alter table public.kode_feil enable row level security;
revoke all on public.profiler, public.nettverk, public.tur_tilgang, public.skjulte_turer, public.koder, public.kode_feil from anon, authenticated;

-- Turene andre deler med den innloggede brukeren. Alle funksjonene under bruker denne, så regelen for tilgang står ett sted.
create or replace function public.turer_delt_med_meg() returns table (id uuid, skjult boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, exists (select 1 from public.skjulte_turer s where s.trip_id = t.id and s.bruker = auth.uid())
  from public.trips t
  where t.owner <> auth.uid() and (
    (t.delt and exists (select 1 from public.nettverk n where n.a = least(t.owner, auth.uid()) and n.b = greatest(t.owner, auth.uid())))
    or exists (select 1 from public.tur_tilgang g where g.trip_id = t.id and g.bruker = auth.uid()));
$$;

-- Bygger sporet på nytt av bare sted, høyde og tid. Puls og alt annet i fila fra klokka blir igjen hos eieren.
create or replace function public.spor_uten_puls(fil text) returns text
language sql immutable set search_path = '' as $$
  with merke as (
    select case when fil ~ '<(\w+:)?Trackpoint[\s>]' then 'Trackpoint' when fil ~ '<(\w+:)?trkpt\s' then 'trkpt' else 'rtept' end as navn
  ), deler as (
    select d.nr, split_part(regexp_replace(d.tekst, '</(\w+:)?' || m.navn || '\s*>', E'\x01'), E'\x01', 1) as p, m.navn
    from merke m, regexp_split_to_table(fil, '<(\w+:)?' || m.navn || '(?=[\s>])') with ordinality as d(tekst, nr) where d.nr > 1
  ), punkt as (
    select nr,
      case navn when 'Trackpoint' then substring(p from 'LatitudeDegrees>\s*(-?[0-9.]+(?:[eE][-+]?[0-9]+)?)') else substring(p from '^[^>]*\slat\s*=\s*["'']\s*(-?[0-9.]+(?:[eE][-+]?[0-9]+)?)') end as lat,
      case navn when 'Trackpoint' then substring(p from 'LongitudeDegrees>\s*(-?[0-9.]+(?:[eE][-+]?[0-9]+)?)') else substring(p from '^[^>]*\slon\s*=\s*["'']\s*(-?[0-9.]+(?:[eE][-+]?[0-9]+)?)') end as lon,
      substring(p from '<(?:\w+:)?(?:ele|AltitudeMeters)>\s*(-?[0-9.]+(?:[eE][-+]?[0-9]+)?)') as ele,
      substring(p from '<(?:\w+:)?[tT]ime>\s*([0-9T:.Z+-]+)') as tid
    from deler
  )
  select '<gpx><trk><trkseg>' || coalesce(string_agg(format('<trkpt lat="%s" lon="%s">%s%s</trkpt>', lat, lon,
    '<ele>' || ele || '</ele>', '<time>' || tid || '</time>'), '' order by nr), '') || '</trkseg></trk></gpx>'
  from punkt where lat is not null and lon is not null;
$$;

create or replace function public.delte_turer() returns table (
  id uuid, owner uuid, eier_navn text, name text, area text, started_at timestamptz, distance_m double precision, gain_m double precision,
  duration_s double precision, participants text, with_dog boolean, dogs text, bag integer, notes text, conditions jsonb, weather_summary jsonb, track_simple jsonb)
language sql stable security definer set search_path = '' as $$
  select t.id, t.owner, coalesce(p.navn, 'Uten navn'), t.name, t.area, t.started_at, t.distance_m, t.gain_m,
    t.duration_s, t.participants, t.with_dog, t.dogs, t.bag, t.notes, t.conditions, t.weather_summary, t.track_simple
  from public.turer_delt_med_meg() d join public.trips t on t.id = d.id left join public.profiler p on p.bruker = t.owner
  where not d.skjult;
$$;

create or replace function public.delt_tur(tur uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(d) || jsonb_build_object('weather', t.weather, 'gpx', public.spor_uten_puls(t.gpx))
  from public.delte_turer() d join public.trips t on t.id = d.id where d.id = tur;
$$;

-- tur er tom når observasjonene for alle delte turer skal hentes.
create or replace function public.delte_observasjoner(tur uuid default null) returns table (
  id uuid, trip_id uuid, owner uuid, kind text, name text, species text, count integer, dog_point boolean, shot integer, note text, habitat text,
  outcome text, plumage text, ele real, slope real, aspect real, wx jsonb, lat double precision, lon double precision, d double precision,
  seen_at timestamptz, media_path text, media_type text, include_in_video boolean, clip_start real, clip_len real)
language sql stable security definer set search_path = '' as $$
  select o.id, o.trip_id, o.owner, o.kind, o.name, o.species, o.count, o.dog_point, o.shot, o.note, o.habitat,
    o.outcome, o.plumage, o.ele, o.slope, o.aspect, o.wx, o.lat, o.lon, o.d,
    o.seen_at, o.media_path, o.media_type, o.include_in_video, o.clip_start, o.clip_len
  from public.turer_delt_med_meg() d join public.trips t on t.id = d.id join public.observations o on o.trip_id = t.id and o.owner = t.owner
  where not d.skjult and (tur is null or t.id = tur);
$$;

-- Fila må ligge i mappen til eieren av turen. Ellers kunne noen pekt på en annens fil fra sin egen tur og delt den.
create or replace function public.kan_se_fil(fil text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.observations o join public.trips t on t.id = o.trip_id and t.owner = o.owner
    join public.turer_delt_med_meg() d on d.id = t.id
    where o.media_path = fil and split_part(fil, '/', 1) = t.owner::text and not d.skjult);
$$;
drop policy if exists "delt tur leser media" on storage.objects;
-- Bare nedlasting med egen innlogging. Lesetilgang er ellers nok til å lage en signert lenke, og den virker uten innlogging også etter
-- at delingen er stoppet. Fillageret setter storage.operation i hvert kall. Den er tom bare når noen spør databasen utenom fillageret.
create policy "delt tur leser media" on storage.objects for select to authenticated using (bucket_id = 'media'
  and coalesce(current_setting('storage.operation', true), '') in ('', 'storage.object.get_authenticated', 'object.get_authenticated') and public.kan_se_fil(name));

-- Navn, nettverk og koder
create or replace function public.sett_navn(nytt text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiler (bruker, navn) values (auth.uid(), btrim(nytt)) on conflict (bruker) do update set navn = excluded.navn;
end $$;

-- Alt seksjonen «Familie og venner» og linja om hvem som ser en tur trenger. En kode vises bare når den lages.
create or replace function public.familie_og_venner() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'navn', (select navn from public.profiler where bruker = auth.uid()),
    'personer', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'navn', coalesce(p.navn, 'Uten navn')) order by p.navn, x.id)
      from (select case when a = auth.uid() then b else a end as id from public.nettverk where auth.uid() in (a, b)) x left join public.profiler p on p.bruker = x.id), '[]'),
    'tilganger', coalesce((select jsonb_agg(jsonb_build_object('tur', g.trip_id, 'id', g.bruker, 'navn', coalesce(p.navn, 'Uten navn')) order by p.navn, g.bruker)
      from public.tur_tilgang g join public.trips t on t.id = g.trip_id left join public.profiler p on p.bruker = g.bruker where t.owner = auth.uid()), '[]'),
    'koder', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'tur', k.trip_id, 'utloper', k.utloper) order by k.utloper)
      from public.koder k where k.eier = auth.uid() and k.utloper > now()), '[]'));
$$;

-- Tegnene 0, 1, I og O er utelatt, for de er lette å forveksle. 12 tegn av 32 gir 60 tilfeldige bit.
create or replace function public.lag_kode(tur uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); ny text := ''; i integer;
begin
  if not exists (select 1 from public.profiler where bruker = auth.uid()) then raise exception 'Velg et navn først.'; end if;
  if tur is not null and not exists (select 1 from public.trips t where t.id = tur and t.owner = auth.uid()) then raise exception 'Fant ikke turen.'; end if;
  foreach i in array array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14] loop
    ny := ny || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(r, i) & 31) + 1, 1);
  end loop;
  delete from public.koder where utloper <= now();
  insert into public.koder (hash, eier, trip_id) values (sha256(convert_to(ny, 'UTF8')), auth.uid(), tur);
  return substr(ny, 1, 4) || '-' || substr(ny, 5, 4) || '-' || substr(ny, 9, 4);
end $$;

create or replace function public.slett_kode(kode uuid) returns void
language sql security definer set search_path = '' as $$ delete from public.koder where id = kode and eier = auth.uid(); $$;

-- Svarer med feil i stedet for å avbryte, ellers ble tellingen av forsøk rullet tilbake. Låsen gjør at samtidige forsøk også telles.
create or replace function public.bruk_kode(kode text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare meg uuid := auth.uid(); h bytea := sha256(convert_to(regexp_replace(upper(kode), '[^A-Z0-9]', '', 'g'), 'UTF8')); k record;
begin
  if not exists (select 1 from public.profiler where bruker = meg) then return jsonb_build_object('feil', 'navn'); end if;
  perform pg_advisory_xact_lock(hashtextextended(meg::text, 0));
  delete from public.kode_feil where bruker = meg and tid < now() - interval '1 hour';
  if (select count(*) from public.kode_feil where bruker = meg) >= 10 then return jsonb_build_object('feil', 'vent'); end if;
  if exists (select 1 from public.koder where hash = h and eier = meg) then return jsonb_build_object('feil', 'egen'); end if;
  delete from public.koder where hash = h and utloper > now() returning eier, trip_id into k;
  if not found then
    insert into public.kode_feil (bruker) values (meg);
    return jsonb_build_object('feil', 'ugyldig');
  end if;
  if k.trip_id is null then
    insert into public.nettverk (a, b) values (least(meg, k.eier), greatest(meg, k.eier)) on conflict do nothing;
  else
    insert into public.tur_tilgang (trip_id, bruker) values (k.trip_id, meg) on conflict do nothing;
    delete from public.skjulte_turer where trip_id = k.trip_id and bruker = meg;
  end if;
  return jsonb_build_object('tur', k.trip_id, 'navn', (select navn from public.profiler where bruker = k.eier));
end $$;

-- Stopper all deling mellom de to, begge veier. Alle ubrukte koder slettes, ellers kunne personen hatt en liggende og fått tilgang igjen.
create or replace function public.fjern_person(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.nettverk where a = least(person, auth.uid()) and b = greatest(person, auth.uid());
  delete from public.koder where eier = auth.uid();
  delete from public.tur_tilgang g using public.trips t where t.id = g.trip_id
    and ((t.owner = auth.uid() and g.bruker = person) or (t.owner = person and g.bruker = auth.uid()));
end $$;

create or replace function public.stopp_tilgang(tur uuid, person uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.tur_tilgang g using public.trips t where t.id = g.trip_id and t.owner = auth.uid() and g.trip_id = tur and g.bruker = person;
$$;

-- Mottakeren fjerner turen fra sin egen logg. Eieren merker ingenting.
create or replace function public.skjul_tur(tur uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.skjulte_turer (bruker, trip_id) select auth.uid(), d.id from public.turer_delt_med_meg() d where d.id = tur on conflict do nothing;
$$;

revoke all on function public.turer_delt_med_meg(), public.spor_uten_puls(text), public.delte_turer(), public.delt_tur(uuid), public.delte_observasjoner(uuid),
  public.kan_se_fil(text), public.sett_navn(text), public.familie_og_venner(), public.lag_kode(uuid), public.slett_kode(uuid), public.bruk_kode(text),
  public.fjern_person(uuid), public.stopp_tilgang(uuid, uuid), public.skjul_tur(uuid) from public, anon, authenticated;
grant execute on function public.delte_turer(), public.delt_tur(uuid), public.delte_observasjoner(uuid), public.kan_se_fil(text), public.sett_navn(text),
  public.familie_og_venner(), public.lag_kode(uuid), public.slett_kode(uuid), public.bruk_kode(text), public.fjern_person(uuid),
  public.stopp_tilgang(uuid, uuid), public.skjul_tur(uuid) to authenticated;

-- Kontroll før noe blir stående. Den kjøres sist fordi reglene over låser de fire tabellene til oppdateringen er ferdig,
-- så ingen kan lagre noe mellom kontrollen og endringen.
do $$
declare fremmede integer; filer integer; avvik text; sti text := current_setting('search_path');
begin
  -- Nøyaktig disse reglene, på nøyaktig disse tabellene. En ukjent regel kan gi andre tilgang.
  with forventet (tabell, regel) as (values
    ('public.trips', 'eier leser turer'), ('public.trips', 'eier lager turer'), ('public.trips', 'eier endrer tur'), ('public.trips', 'eier sletter tur'),
    ('public.observations', 'eier leser obs'), ('public.observations', 'eier lager obs'), ('public.observations', 'eier endrer obs'), ('public.observations', 'eier sletter obs'),
    ('storage.objects', 'eier leser media'), ('storage.objects', 'eier laster opp media'), ('storage.objects', 'eier endrer media'), ('storage.objects', 'eier sletter media'), ('storage.objects', 'delt tur leser media'),
    ('public.import_skip', 'eier leser skjulte'), ('public.import_skip', 'eier skjuler'), ('public.import_skip', 'eier henter tilbake')
  ), faktisk (tabell, regel) as (select schemaname || '.' || tablename, policyname::text from pg_policies
    where schemaname = 'public' and tablename in ('trips', 'observations', 'import_skip') or schemaname = 'storage' and tablename = 'objects')
  select string_agg(format('«%s» på %s', regel, split_part(tabell, '.', 2)), ', ') into avvik
    from ((select * from faktisk except select * from forventet) union all (select * from forventet except select * from faktisk)) a;
  if avvik is not null then
    raise exception 'Ingenting er endret. Databasen har ukjente eller manglende tilgangsregler: %.', avvik;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) then
    raise exception 'Ingenting er endret. Tilgangsreglene for filer (RLS på storage.objects) er slått av i Supabase.';
  end if;

  -- Rader og filer som eieren ville mistet av syne. En fil hører til brukeren i mappenavnet. owner_id er den som lastet opp, og er
  -- tom for filer lagt inn fra Dashboard. Er den satt til en annen enn mappen sier, er det uklart hvem som eier fila.
  -- to_jsonb gjør at kontrollen også virker der kolonnen ikke finnes.
  select count(*) into fremmede from public.observations o join public.trips t on t.id = o.trip_id where o.owner <> t.owner;
  select count(*) into filer from (
    select s.name from storage.objects s
      where s.bucket_id = 'media' and (not exists (select 1 from auth.users u where u.id::text = (storage.foldername(s.name))[1])
        or to_jsonb(s) ->> 'owner_id' <> (storage.foldername(s.name))[1])
    union
    select o.media_path from public.observations o
      where o.media_path is not null and split_part(o.media_path, '/', 1) <> o.owner::text
  ) f;
  if fremmede > 0 or filer > 0 then
    raise exception 'Ingenting er endret. % observasjoner ligger på en annens tur, og % filer ligger utenfor eierens mappe eller er lastet opp av en annen.', fremmede, filer;
  end if;

  -- Reglene slik de ble. supabase-angre-5.sql angrer bare når de fortsatt er slik.
  if to_regclass('angre_5.lag') is not null then
    perform set_config('search_path', '', true);
    drop table if exists angre_5.regler_etter;
    create table angre_5.regler_etter as select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_catalog.pg_policies
      where schemaname = 'public' and tablename in ('trips', 'observations', 'import_skip') or schemaname = 'storage' and tablename = 'objects';
    perform set_config('search_path', sti, true);
  end if;
end $$;

commit;
