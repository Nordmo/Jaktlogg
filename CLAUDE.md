# CLAUDE.md

Oppflukt: privat jaktlogg i 3D (GPX/TCX-spor, rypeobservasjoner, vær, dronevideo). Repoet og adressen heter fortsatt Jaktlogg, og lagringen bruker fortsatt `hoydespor` i nøkler og sikkerhetskopier. Det skal ikke endres, for da mister brukerne turene sine. Svar, UI-tekst og commit-meldinger på norsk.

## Kjøre

`python3 -m http.server 8000` og åpne http://localhost:8000. Ingen byggesteg. Krever internett (biblioteker fra CDN, kart, terreng, vær).

CI (`.github/workflows/check.yml`) er fasiten. Den kjører det samme som `npm run check` (prosjektregler, ESLint, gitleaks, npm audit, Playwright) og `node scripts/pr-sjekk.js`. Testene er delt på seks maskiner (`scripts/testdel.js`), og jobben `check` er grønn bare når alle delene er det. Kjør `npm run lint`, `pr-sjekk` og testene endringen berører før du pusher (`npx playwright test -g "<navn>"`). Hele suiten trenger du ikke kjøre lokalt i tillegg.

Merge til `main` publiserer appen når sjekkene er grønne. De påkrevde sjekkene på `main` er den egentlige porten: hva som er risikabelt, avgjøres der av faste regler og ikke av skjønn i øyeblikket. Ntfy-emnet ligger i secret `NTFY_TOPIC`, aldri i en fil som committes. Skript skal virke både på macOS (bash 3.2) og i GitHub Actions, så ingen GNU-kommandoer som `timeout`.

## Slik jobber vi

Arbeidet gjøres i tråder i Claude-prosjektet Jaktlogg, med egen branch og PR per oppgave. Tråden velger spor selv.

| Spor | Når | Krav |
| --- | --- | --- |
| Direkte | Tekst, utseende, dokumentasjon og feil der testene fortsatt beskriver riktig oppførsel | Ingen |
| Lett spec | Ny eller endret oppførsel uten treff på lista under | 2 til 4 akseptansekriterier (AK) i PR-beskrivelsen, og en test i `tests/e2e/` som feiler før og består etter |
| Full spec | Ett treff på lista under | Spec i `docs/specs/<funksjon>.md` og låste tester i `tests/acceptance/<funksjon>.spec.js` |

Full spec kreves når:

- endringen rører SQL, RLS, innlogging, secrets eller Edge-funksjoner
- andres data kan bli synlige, eller egne data kan forsvinne
- en låst test eller et akseptansekriterium må endres
- manuelle steg må gjøres i bestemt rekkefølge rundt merge, eller `git revert` er ikke nok til å angre
- funksjonen er så stor at «ferdig» ikke kan sies i to-tre setninger

Viser det seg underveis at en oppgave treffer lista, si fra til Martin og bytt til full spec før du skriver mer kode.

Full spec går i denne rekkefølgen, slik at verken kriterier eller tester kan tilpasses koden:

1. **Spec-PR** fra `docs/specs/_template.md`, som bare endrer `docs/specs/`. Den merges når Martin har sagt ja til kriteriene, og PR-beskrivelsen lenker til svaret. Senere endringer i kriteriene går samme vei.
2. **Låse-commit.** Implementasjons-PR-en starter med commiten «Lås akseptansetester: <funksjon>», som bare har testfila. Minst én test per AK, med nummeret først i navnet (`test('AK1: ...')`). Testene skal feile da, unntatt AK merket «(virker som før)». Kjør lint før du låser.
3. **Implementasjon.** Start rett etter låsen. Martin godkjenner kriteriene, ikke testene (hans valg, 28.12.2026). PR-beskrivelsen viser hvilke tester som dekker hvilke AK, og reviewen sjekker at testene måler dem. Testfila røres ikke etter låsen. Er en test feil, spør Martin, for den raskeste veien til grønt er ellers å svekke testen. Etter et ja skrives låse-commiten om, koden legges oppå, og reviewen tas på nytt. Mangler det bare dekning, legges en ny test i `tests/e2e/` i stedet, uten å spørre.

**Uavhengig review** i en egen tråd, med `docs/review.md` som instruks, kreves på implementasjonen av all full spec, fordi den er den eneste kontrollen av testene, og alltid når endringen rører tilgang, database, nøkler, avhengigheter, en låst test som allerede ligger på `main`, `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md` eller spec-malen. `pr-sjekk` melder fra om dette, men lista gjelder uansett hva den skriver, fordi en PR kan endre `pr-sjekk` selv. Grunnen til lista er at repoet er offentlig, og at feil der lekker data, ikke kan angres eller svekker vaktene selv. Høye og middels funn rettes før merge.

**Merge.** Tråden merger selv når CI er grønn og påkrevd review er godkjent (Martins stående tillatelse, 28.12.2026). Martin spørres alltid om kriteriene i en spec, endringer i tester som er låst, nye biblioteker eller tjenester i appen, og steg han må gjøre i Supabase. SQL som appen trenger, kjøres før merge.

Specene fra oktober 2026 nevner `/ship`, auto-merge og eskalering. Det er historikk, ikke instrukser.

## Arkitektur

- Alt er `index.html`: CSS, markup og ett stort `<script>` uten moduler, delt i seksjoner merket `/* ---------- navn ---------- */`. Koden er tett med énlinjers funksjoner; følg den stilen.
- To lagringslag med samme grensesnitt: `Local` (IndexedDB) og `Cloud` (Supabase-tabellene `trips`, `observations` og bucket `media`). Den globale `store` peker på ett av dem. Uten innlogging kjører appen lokalt med eksempeltur.
- `TRIP_FIELDS`/`OBS_FIELDS` (lagring) og `TRIP_LIST`/`OBS_LIST` (lister) må stemme med databaseskjemaet.
- `CONFIG` øverst har Supabase-URL og publishable-nøkkel, som er ment å være offentlig (repoet er offentlig). Aldri secret- eller service_role-nøkler.
- MapLibre-kart med 3D-terreng; en `requestAnimationFrame`-loop (`tick`) driver avspilling og kamera.

## Fallgruver (ikke "rydd" disse bort)

- `map._elevationFreeze=false` før `jumpTo` og på `moveend` omgår en feil i MapLibre 4. Uten den sikter kameraet mot feil høyde og havner inne i fjellet.
- Gått rute tegnes i to deler: GeoJSON-kilden `route-done` (lang, oppdateres hvert `RP.S`-punkt) og halen `route-tail` fra `RP.shown` til markøren, som er et custom layer (WebGL) og tegnes i hvert bilde. Ikke bytt til line-gradient/line-progress (feil på svingete turer), og ikke slå dem sammen (henger etter markøren).
- Ikke flytt halen tilbake til en GeoJSON-kilde. I 3D står hver `setData` i kø bak terrengflisene i workerne, i Safari i flere sekunder (målt i `docs/specs/rute-hale-webgl.md`). Ikke legg halen som et lerret over kartet heller: da synes den gjennom fjellrygger.
- `route-tail` bruker interne deler av MapLibre 4.7.1 (`modelViewProjectionMatrix`, `map.terrain._fboDepthTexture`, terrengnettet) og må ligge rett før `obs-circle`, etter alle draperte lag. Hvorfor, og hvordan dybden pakkes ut, står i kommentarene ved `TAIL` i `index.html`. Les dem før du endrer halen. Når MapLibre oppgraderes, må halen testes på nytt i Safari med `node scripts/safari-maling.mjs <spor.gpx>` (AK1 til AK5 i `docs/specs/rute-hale-webgl.md`), i tillegg til kamera og terreng.
- Nedtoningen av merker bak fjell (`updateMarkerOpacity`) og draing med finger bruker også interne deler av MapLibre 4.7.1: `Marker._updateOpacity`, `terrain.depthAtPoint`, `terrain.getFramebuffer('depth')` og `map.handlers._handlersById.mapEvent`. MapLibres egne varianter leser fra grafikkbrikken for hvert merke i hvert bilde og for hver fingerbevegelse, og da lagger appen på telefon. Når MapLibre oppgraderes, må `tests/e2e/ytelse.spec.js` bestå, og 3D må prøves på en telefon.
- Gi aldri `.poi-mk` eller andre markører `position` i CSS. Det overstyrer MapLibres plassering.
- Nye tabeller trenger egne `grant`-linjer og RLS-policyer, fordi "Automatically expose new tables" er av i Supabase.
- Bruk plassholderen `din@epost.no` i SQL-filene, aldri ekte e-postadresser. Repoet er offentlig, og `scripts/repo-rules.js` stopper andre adresser.
- Bare manuelle runder i TCX (`TriggerMethod` Manual) blir rypeobservasjoner; automatiske ignoreres.
- Låste versjoner: MapLibre 4.7.1 (unpkg), supabase-js 2.117.2 (jsdelivr). Ikke oppgrader uten å teste kamera og terreng.
- Finnes en `CNAME`-fil (eget domene), skal den ikke slettes.

## Database

- `supabase-oppsett.sql` gir alltid siste skjema og tåler å kjøres flere ganger. Endringer for eksisterende databaser legges også i en ny `supabase-oppdatering-N.sql`, og README oppdateres.
- RLS: hver bruker leser og endrer bare sitt eget. `tests/acceptance/egne-turer.spec.js` kjører SQL-filene mot en ekte Postgres (PGlite). Mediefiler ligger under `<user_id>/...`.
- Andre får aldri leserett til `trips` eller `observations`, fordi pulsen ligger i `trips.gpx`. Delte turer leses med funksjonene `delte_turer`, `delt_tur` og `delte_observasjoner`, som bare gir ut feltene i `docs/specs/deling.md`. `delt` står med vilje ikke i `TRIP_FIELDS`, ellers ville en sikkerhetskopi eller en vanlig lagring delt turen på nytt.
- Brukeren kjører SQL selv i Supabase SQL Editor.

## Tekst og design

Reglene for skrift, farger, oppsett og tekst står i `docs/DESIGN.md`. Les den før du endrer noe brukeren ser.
