-- Kjør denne i Supabase > SQL Editor rett etter supabase-oppdatering-5.sql.
-- Deler turene som finnes i dag med «Familie og venner», og legger de som sto på tilgangslista, i hverandres nettverk
-- (docs/specs/deling.md, AK4). Virker bare én gang: kjøres den på nytt, endrer den ingenting, så private turer forblir private.
begin;
do $$
begin
  if exists (select 1 from pg_attribute where attrelid = 'public.trips'::regclass and attname = 'delt' and col_description(attrelid, attnum) is not null) then
    raise notice 'Ingenting er endret. Turene er delt fra før.';
    return;
  end if;
  if to_regclass('angre_5.lag') is null then
    raise exception 'Ingenting er endret. Kjør supabase-oppdatering-5.sql først.';
  end if;
  update public.trips set delt = true;
  with foer as (select u.id from auth.users u where exists (select 1 from angre_5.lag l where lower(l.email) = lower(u.email)))
  insert into public.nettverk (a, b) select x.id, y.id from foer x join foer y on x.id < y.id on conflict do nothing;
  -- Merket som gjør at det bare skjer én gang, også om nummer 5 angres og kjøres på nytt.
  comment on column public.trips.delt is 'Turene fra før ble delt av supabase-oppdatering-6.sql';
end $$;
commit;
