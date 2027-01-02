-- Angrer supabase-oppdatering-5.sql. Kjør den i Supabase > SQL Editor bare hvis tilgangen skal tilbake til slik den var:
-- alle på tilgangslista kan lese alle turer, observasjoner og filer igjen. Turer og filer som er lagt inn etterpå, blir med.
-- Alt skjer samlet. Medlemslista, funksjonen og reglene hentes fra skjemaet angre_5, der oppdateringen la dem.
-- Bøtta media blir stående som privat, også om den var offentlig før. Appen henter filer med innlogging og merker ingen forskjell.
begin;
set local lock_timeout = '10s';
do $$
declare r record;
begin
  if to_regclass('angre_5.lag') is null or to_regclass('angre_5.regler') is null then
    raise exception 'Ingenting er endret. Fant ikke den gamle tilgangen i angre_5.';
  end if;
  for r in select * from pg_policies where schemaname = 'public' and tablename in ('trips', 'observations', 'import_skip') or schemaname = 'storage' and tablename = 'objects' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  alter table angre_5.lag set schema public;
  alter function angre_5.er_i_laget() set schema public;
  for r in select * from angre_5.regler loop
    execute format('create policy %I on %I.%I as %s for %s to %s', r.policyname, r.schemaname, r.tablename, r.permissive, r.cmd, (select string_agg(quote_ident(x), ', ') from unnest(r.roles) x))
      || coalesce(' using (' || r.qual || ')', '') || coalesce(' with check (' || r.with_check || ')', '');
  end loop;
  drop table angre_5.regler;
  drop schema angre_5;
end $$;
commit;
