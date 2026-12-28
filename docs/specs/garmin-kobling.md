# Spec: Turer rett fra Garmin

## Mål

Boksen «Nye turer fra klokka» henter Martins turer rett fra Garmins Personal-API, uten å gå via intervals.icu. Appen ser ut og virker som i dag, og Lap-trykk blir fortsatt rypetreff. Når Garmin-nøkkelen er utløpt, sier appen det, slik at Martin vet hva som må gjøres.

## Ikke-mål

- Ingen kobling for andre brukere. Garmins Personal-API er bare for egne data. Andre trenger Garmins Starter-program og en egen spec.
- Ingen endring i boksen, turdialogen, «Ikke jakt», «Vis skjulte turer» eller hvordan FIT-filer leses.
- Ingen endring i databasen.
- Koden for intervals.icu fjernes ikke nå. Den er veien tilbake til Garmin-koblingen har virket en stund, og fjernes i en egen PR.
- Ingen lagring av Garmin-nøkkelen i databasen, i appen eller i repoet.
- Ingen henting av helsedata eller andre aktivitetstyper enn «Hike».

## Akseptansekriterier

Handler-AK-ene kjører i Node mot `handler.js` med falsk `fetch`, falsk `getUser` og falske nøkler. App-AK-ene bruker `startCloud` i `tests/helpers/oppstart.js`. Ingen test kaller den ekte Garmin-tjenesten.

«Garmin er koblet» betyr at både `GARMIN_API_KEY` og `GARMIN_OWNER_ID` er satt.

1. **AK1 (handler, liste):** Gitt at Garmin er koblet og eieren er innlogget, når listen hentes med `oldest`, så bytter handleren nøkkelen mot et tilgangstoken og henter aktivitetslisten fra Garmin. Svaret har bare aktiviteter av typen Hike, hver med bare `id` (tekst), `start_date` (UTC, med `Z`) og `distance`. En tur med `beginTimestamp` 1793430509000 får `start_date` lik `2026-10-31T07:08:29.000Z`. Verken nøkkelen eller tokenet står i svaret, og intervals.icu kalles ikke.
2. **AK2 (handler, sesong):** Gitt flere enn 100 aktiviteter i sesongen, når listen hentes, så er alle Hike-turer med lokal dato lik eller etter `oldest` med. Turer før `oldest` er ikke med, og handleren henter ikke flere sider når en side når forbi `oldest`.
3. **AK3 (handler, fil):** Gitt en aktivitets-ID, når fila hentes, så svarer handleren med FIT-bytes. Det gjelder både når Garmin sender en zip med FIT-fila i og når Garmin sender FIT-fila direkte. En ID med annet enn sifre gir 400 uten kall til Garmin. En zip uten FIT-fil gir 502.
4. **AK4 (handler, tilgang):** Gitt at Garmin er koblet:
    - Uten gyldig innlogging svarer handleren 401.
    - En innlogget bruker med en annen bruker-ID enn `GARMIN_OWNER_ID` får 403, også når e-posten er lik `INTERVALS_OWNER_EMAIL`.
    - Eierens ID i en header, i en URL-parameter eller i body gir ingen tilgang.
    - I alle disse tilfellene kalles verken Garmin eller intervals.icu.
5. **AK5 (handler, feil):** Gitt at Garmin avviser nøkkelen (401 eller 403) når den byttes mot et token, så svarer handleren 502 med `kode: 'garmin_nokkel'`. Andre feil fra Garmin gir 502 uten `kode`. Ingen av svarene inneholder nøkkelen, tokenet eller teksten Garmin svarte med.
6. **AK6 (app):** Gitt at funksjonen svarer 502 med `kode: 'garmin_nokkel'`, når jaktloggen vises, så står det «Garmin-nøkkelen er utløpt eller slettet. Lag en ny og legg den inn i Supabase.» der boksen ellers står. Loggen virker som før, uten toast og `pageerror`. Et 502-svar uten `kode` gir «Fikk ikke kontakt med klokka», som i dag.
7. **AK7 (handler, veien tilbake):** Gitt at verken `GARMIN_API_KEY` eller `GARMIN_OWNER_ID` er satt, så hentes listen og fila fra intervals.icu (virker som før). Er bare én av dem satt, svarer handleren 500 uten å kalle noen av tjenestene.
8. **AK8 (app):** Gitt en egen tur som er lagt inn via intervals.icu, og den samme turen fra Garmin med en annen ID, så vises ikke turen som ny (virker som før).

## Berører

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [x] Nøkler eller `CONFIG`
- [ ] Kamera, terreng eller rutetegning (se Fallgruver i CLAUDE.md)
- [ ] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md`, `docs/agent-loop.md`, malen

## Manuelle steg

Appen tåler at funksjonen er gammel, og funksjonen bruker intervals.icu til Garmin-secretene er satt. Derfor kan stegene tas etter merge.

1. Før merge: Ingen.
2. Etter merge: Publiser funksjonen med `npx supabase functions deploy klokke --project-ref <ref>`, uten `--no-verify-jwt`. Sjekk i Dashboard at «Verify JWT» står på.
3. Åpne appen innlogget og sjekk at den virker som før (fortsatt via intervals.icu).
4. Lag en ny nøkkel i Garmin Connect med ett års varighet. Garmin tillater bare én nøkkel om gangen, så testnøkkelen må slettes først.
5. Finn din egen bruker-ID i Supabase under Authentication → Users.
6. Sett `GARMIN_API_KEY` og `GARMIN_OWNER_ID` samtidig under Edge Functions → Secrets.
7. Åpne appen på nytt. Sjekk at ingen turer som allerede er lagt inn, dukker opp som nye, og at neste jakttur kommer inn med rypetreff.
8. Virker det ikke, slett begge Garmin-secretene. Da brukes intervals.icu igjen.
9. Når Garmin-koblingen har virket på en ny tur, slettes `INTERVALS_API_KEY` i Supabase og nøkkelen hos intervals.icu.

## Åpne spørsmål

## Notater

**Bekreftet mot Martins Garmin-konto 2026-12-28:**
- Token: `POST https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token` med `Authorization: ApiKey <nøkkel>`. Tokenet brukes som `Bearer`.
- Liste: `GET /activitylist-service/activities/search/activities?start=0&limit=100`. Feltene `activityId`, `activityType`, `startTimeLocal`, `startTimeGMT`, `beginTimestamp` og `distance` finnes. Typen for Hike er `hiking`.
- Tid: `beginTimestamp` er starten i millisekunder (UTC) og brukes til `start_date`. `startTimeGMT` er samme tidspunkt som tekst uten tidssone, så den må ikke leses som lokal tid. `startTimeLocal` er norsk tid og brukes bare til å sammenligne datoen med `oldest`.
- Fil: `GET /download-service/files/activity/{id}`.
- Manuelle Lap følger med. For de fem nyeste Hike-turene er antallet manuelle Lap det samme i Garmin-fila og i sporet som er lagret i Jaktlogg.
- Ingen turer var skjult med «Ikke jakt», så ingenting i `import_skip` må flyttes til nye ID-er.

**Funksjonen** (`supabase/functions/klokke/`):
- Navnet `klokke` og svarformatet til appen beholdes. De låste testene i `turer-fra-klokka.spec.js` skal bestå uten endring, også når `getUser` bare gir e-post og Garmin ikke er koblet.
- Kall til Garmin går bare til `personal.connectapi.garmin.com`, med `redirect: 'error'`, så nøkkelen ikke følger med til en annen adresse.
- Tokenet hentes på nytt ved hvert kall og lagres ikke. Garmin oppgir ikke hvor mange kall API-et tåler, og appen gjør ett kall per åpning og ett per tur som legges inn.
- Zip pakkes ut med innholdslisten bakerst i fila og `DecompressionStream('deflate-raw')`, uten nytt bibliotek.
- Nøkkelen gir tilgang til mer enn turer. Handleren skal derfor ikke kunne brukes til å hente andre adresser hos Garmin enn de tre over.

**Vilkår:** Garmins Personal-API er for egne data og ikke for kommersiell bruk eller flere brukere. Koblingen må derfor vurderes på nytt før Jaktlogg tar betalt.

README oppdateres i samme PR: avsnittet «Turer fra klokka» beskriver Garmin, og at nøkkelen må fornyes minst én gang i året.
