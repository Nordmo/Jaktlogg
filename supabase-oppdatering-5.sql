-- Kjør denne i Supabase > SQL Editor hvis du allerede har kjørt supabase-oppsett.sql.
-- Trygg å kjøre flere ganger. Alt skjer samlet: stopper den med en melding, er ingenting endret.
-- Hver bruker ser og endrer bare sine egne turer, observasjoner og filer (docs/specs/egne-turer.md).
begin;

-- Rader og filer som eieren ville mistet av syne, stopper oppdateringen. Det gjør også regler vi ikke kjenner, for de kan gi andre tilgang.
do $$
declare fremmede integer; filer integer; ukjente text;
begin
  select string_agg(format('«%s» på %s', policyname, tablename), ', ') into ukjente from pg_policies
    where (schemaname = 'public' and tablename in ('trips', 'observations', 'import_skip') or schemaname = 'storage' and tablename = 'objects')
      and policyname not in (
        'laget leser turer', 'laget lager turer', 'laget leser obs', 'laget lager obs', 'laget leser media', 'laget laster opp media',
        'eier leser turer', 'eier lager turer', 'eier endrer tur', 'eier sletter tur',
        'eier leser obs', 'eier lager obs', 'eier endrer obs', 'eier sletter obs',
        'eier leser media', 'eier laster opp media', 'eier endrer media', 'eier sletter media',
        'eier leser skjulte', 'eier skjuler', 'eier henter tilbake');
  if ukjente is not null then
    raise exception 'Ingenting er endret. Databasen har ukjente tilgangsregler: %.', ukjente;
  end if;
  select count(*) into fremmede from public.observations o join public.trips t on t.id = o.trip_id where o.owner <> t.owner;
  select count(*) into filer from (
    select s.name from storage.objects s
      where s.bucket_id = 'media' and not exists (select 1 from auth.users u where u.id::text = (storage.foldername(s.name))[1])
    union
    select o.media_path from public.observations o
      where o.media_path is not null and split_part(o.media_path, '/', 1) <> o.owner::text
  ) f;
  if fremmede > 0 or filer > 0 then
    raise exception 'Ingenting er endret. % observasjoner ligger på en annens tur, og % filer ligger utenfor eierens mappe.', fremmede, filer;
  end if;
end $$;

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

drop policy if exists "eier skjuler" on public.import_skip;
create policy "eier skjuler" on public.import_skip for insert to authenticated with check (owner = auth.uid());

-- Tilgangslista er ikke lenger i bruk. Hvem som får konto, styres i Authentication.
drop function if exists public.er_i_laget();
drop table if exists public.lag;

commit;
