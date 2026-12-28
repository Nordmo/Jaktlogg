-- Kjør denne i Supabase > SQL Editor hvis du allerede har kjørt supabase-oppsett.sql.
-- Trygg å kjøre flere ganger.
-- Drakten på rypene i et treff: 'hvit', 'brunspraglet' eller tom når den ikke er registrert.
alter table public.observations add column if not exists plumage text;
