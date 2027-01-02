-- Angrer supabase-oppdatering-5.sql. Kjør den i Supabase > SQL Editor bare hvis tilgangen skal tilbake til slik den var:
-- alle på tilgangslista kan lese alle turer, observasjoner og filer igjen. Turer og filer som er lagt inn etterpå, blir med.
-- Alt skjer samlet. Medlemslista, funksjonen og reglene hentes fra skjemaet angre_5, der oppdateringen la dem.
-- Er en regel lagt til, endret eller fjernet etter oppdateringen, stopper den uten å endre noe. Nyere oppdateringer av tilgangen må
-- derfor angres først, den siste først.
-- Delingen stopper, men nettverket, navnene og valget på hver tur blir liggende uten at noen når dem. Kjøres oppdatering 5 på nytt, virker de igjen.
-- Bøtta media blir stående som privat, også om den var offentlig før. Appen henter filer med innlogging og merker ingen forskjell.
begin;
-- Inntil 10 sekunder per lås.
set local lock_timeout = '10s';
do $$
declare r record; t text; avvik text; sti text := current_setting('search_path');
begin
  if to_regclass('angre_5.lag') is null or to_regclass('angre_5.regler') is null or to_regclass('angre_5.regler_etter') is null then
    raise exception 'Ingenting er endret. Fant ikke den gamle tilgangen i angre_5.';
  end if;
  -- Å lage en regel låser tabellen til angringen er ferdig, så reglene ikke kan endres etter kontrollen. LOCK TABLE brukes ikke,
  -- fordi storage.objects eies av Supabase. Regelen slipper ingen inn og er borte igjen før noen andre kan se den.
  foreach t in array array['public.trips', 'public.observations', 'storage.objects', 'public.import_skip'] loop
    execute format('create policy angre_5_laas on %s for select to authenticated using (false)', t);
    execute format('drop policy angre_5_laas on %s', t);
  end loop;

  -- Kontroll: hele innholdet i reglene, ikke bare navnene.
  perform set_config('search_path', '', true);
  with naa as (select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_catalog.pg_policies
    where schemaname = 'public' and tablename in ('trips', 'observations', 'import_skip') or schemaname = 'storage' and tablename = 'objects')
  select string_agg(distinct format('«%s» på %s', policyname, tablename), ', ') into avvik
    from ((select * from naa except select * from angre_5.regler_etter) union all (select * from angre_5.regler_etter except select * from naa)) a;
  perform set_config('search_path', sti, true);
  if avvik is not null then
    raise exception 'Ingenting er endret. Tilgangsreglene er endret etter oppdatering 5: %. Angre den endringen først.', avvik;
  end if;

  for r in select * from angre_5.regler_etter loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  drop function public.turer_delt_med_meg(), public.spor_uten_puls(text), public.delte_turer(), public.delt_tur(uuid), public.delte_observasjoner(uuid), public.kan_se_fil(text),
    public.sett_navn(text), public.familie_og_venner(), public.lag_kode(uuid), public.slett_kode(uuid), public.bruk_kode(text), public.fjern_person(uuid), public.stopp_tilgang(uuid, uuid), public.skjul_tur(uuid);
  alter table angre_5.lag set schema public;
  alter function angre_5.er_i_laget() set schema public;
  for r in select * from angre_5.regler loop
    execute format('create policy %I on %I.%I as %s for %s to %s', r.policyname, r.schemaname, r.tablename, r.permissive, r.cmd, (select string_agg(quote_ident(x), ', ') from unnest(r.roles) x))
      || coalesce(' using (' || r.qual || ')', '') || coalesce(' with check (' || r.with_check || ')', '');
  end loop;
  drop table angre_5.regler, angre_5.regler_etter;
  drop schema angre_5;
end $$;
commit;
