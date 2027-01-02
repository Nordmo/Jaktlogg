-- Kjør denne i Supabase > SQL Editor hvis du allerede har kjørt supabase-oppsett.sql.
-- Trygg å kjøre flere ganger. Alt skjer samlet: stopper den med en melding, er ingenting endret.
-- Hver bruker ser og endrer bare sine egne turer, observasjoner og filer (docs/specs/egne-turer.md).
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

-- Kontroll før noe blir stående. Den kjøres sist fordi reglene over låser de fire tabellene til oppdateringen er ferdig,
-- så ingen kan lagre noe mellom kontrollen og endringen.
do $$
declare fremmede integer; filer integer; avvik text; sti text := current_setting('search_path');
begin
  -- Nøyaktig disse reglene, på nøyaktig disse tabellene. En ukjent regel kan gi andre tilgang.
  with forventet (tabell, regel) as (values
    ('public.trips', 'eier leser turer'), ('public.trips', 'eier lager turer'), ('public.trips', 'eier endrer tur'), ('public.trips', 'eier sletter tur'),
    ('public.observations', 'eier leser obs'), ('public.observations', 'eier lager obs'), ('public.observations', 'eier endrer obs'), ('public.observations', 'eier sletter obs'),
    ('storage.objects', 'eier leser media'), ('storage.objects', 'eier laster opp media'), ('storage.objects', 'eier endrer media'), ('storage.objects', 'eier sletter media'),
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
