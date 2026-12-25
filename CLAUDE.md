# CLAUDE.md

Høydespor jaktlogg: privat jaktlogg i 3D (GPX/TCX-spor, rypetreff, vær, dronevideo). Svar, UI-tekst og commit-meldinger på norsk.

## Kjøre

`python3 -m http.server 8000` og åpne http://localhost:8000. Ingen byggesteg. Krever internett (biblioteker fra CDN, kart, terreng, vær).

`npm run check` kjører alle sjekker i `scripts/check.sh` (prosjektregler, ESLint, gitleaks, npm audit, Playwright) og stopper ved første feil. CI (`.github/workflows/check.yml`) kjører samme kommando og er fasiten. Enkeltvis: `npm run lint`, `npx playwright test -g "<navn>"`. Gitleaks må installeres lokalt (`brew install gitleaks`). Skript skal virke både på macOS (bash 3.2) og i GitHub Actions, så ingen GNU-kommandoer som `timeout`.

På hver PR kjører CI også `node scripts/pr-sjekk.js` (jobben `pr-sjekk`), med reglene i `scripts/diff-regler.js`. Kjør den lokalt før du åpner PR, så ser du bruddene før CI blir rød. Den eneste hooken i `.claude/settings.json` er `lint-file.sh`, som linter hver fil etter Edit og Write.

`deploy`-jobben i `check.yml` publiserer appen fra `main` bare når sjekkene er grønne. Merge publiserer altså appen. Jobben `varsel` sender push til Martin via ntfy når `main` er rød eller publiseringen feiler. Emnet ligger i secret `NTFY_TOPIC`, aldri i en fil som committes.

## Slik jobber vi

Arbeidet gjøres i tråder i Claude-prosjektet Jaktlogg. Hver oppgave får egen branch og PR. **Bare Martin merger**, eller en tråd etter Martins uttrykkelige ja, fordi merge publiserer appen. Hvorfor reglene under finnes, står i `docs/agent-loop.md`. Tråden foreslår spor i første melding ut fra sjekklista under, og Martin kan overstyre.

| Spor | Når | Akseptansekriterier | PR-er |
| --- | --- | --- | --- |
| Direkte | Tekst, CSS, dokumentasjon, små feil der eksisterende tester fortsatt beskriver riktig oppførsel | Ingen | Én |
| Lett spec | Ny eller endret oppførsel uten treff på sjekklista | 2 til 4 AK øverst i PR-beskrivelsen, og minst én test i `tests/e2e/` som feiler før og består etter | Én |
| Full spec | Ett ja på sjekklista | Spec i `docs/specs/<funksjon>.md`, låste tester i `tests/acceptance/<funksjon>.spec.js` | To: spec-PR, så implementasjons-PR |

Sjekkliste for full spec. Ett ja betyr full spec.

- Endringen rører SQL, RLS, innlogging, secrets eller Edge-funksjoner.
- Andres data kan bli synlige, eller egne data kan forsvinne.
- En låst test eller et akseptansekriterium må endres.
- Manuelle steg må gjøres i bestemt rekkefølge rundt merge.
- `git revert` er ikke nok til å angre endringen.
- Hva «ferdig» betyr, kan ikke sies i to-tre setninger.

Får du en oppgave på direkte sporet eller lett spec, og den viser seg å treffe sjekklista, skal du stoppe og si fra før du endrer noe. Sporet avgjør om Martin godkjenner kriteriene før koden skrives, og det kan ikke gjøres i etterkant.

Full spec går slik. Rekkefølgen er poenget: kriteriene godkjennes før testene skrives, og testene låses før koden skrives, slik at verken tester eller kriterier kan tilpasses koden.

1. **Spec-PR.** Tråden skriver specen fra `docs/specs/_template.md` sammen med Martin, i en PR som bare endrer `docs/specs/`. PR-en er klar når «Åpne spørsmål» er tomt og «Manuelle steg» står i riktig rekkefølge. Kode hører ikke hjemme her, fordi merge av spec-PR-en er Martins godkjenning av kriteriene alene.
2. **Godkjenning.** Martin merger spec-PR-en. En spec på `main` er godkjent. Specen endres bare gjennom en ny spec-PR, ellers kan kriteriene flyttes til der koden havnet.
3. **Låse-commit.** Implementasjons-PR-en starter med én commit, «Lås akseptansetester: <funksjon>», som bare legger til `tests/acceptance/<funksjon>.spec.js`: minst én Playwright-test per AK, med nummeret først i navnet (`test('AK1: ...')`). Testene skal feile på den commiten, unntatt AK merket «(virker som før)». En test som består før koden finnes, tester ikke kriteriet og skrives om før låsing. `pr-sjekk` håndhever låsen, og den viser at testene kom før koden og ikke er endret etter låsen.
4. **Martins ja til testene.** Tråden pusher låse-commiten, poster hvilke tester som dekker hvilke AK, og venter på Martins ja før den skriver kode. Etter låsen kan tråden ikke rette testene, så dette er siste sjanse til å fange en test som ikke måler det kriteriet sier.
5. **Implementasjon.** Testfila røres ikke etter låse-commiten. Er en test feil, er det en sak for Martin, ikke noe tråden retter, fordi den raskeste veien til grønt ellers er å svekke testen.
6. **Review** etter reglene under.
7. **PR klar.** Beskrivelsen følger `.github/pull_request_template.md`. Martin merger.

Uavhengig review i en egen tråd, med `docs/review.md` som instruks, er påkrevd på alle spor når minst én av disse gjelder, og valgfri ellers:

- `pr-sjekk` melder treff på tilgang, database, nøkler, ny avhengighet, endret låst test eller reglene agenten dømmes etter (`.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md`, `docs/agent-loop.md`, `docs/specs/_template.md`). Linja «Review påkrevd» i oppsummeringen sier hvilke.
- Specen svarer ja på et punkt i sjekklista for full spec, unntatt det siste. En spec som bare skyldes størrelse, trenger ikke review.

Grunnen er at repoet er offentlig, og at feil i disse områdene enten lekker data, ikke kan angres eller svekker vaktene selv. Der er frisk kontekst verdt kostnaden. Høye og middels funn rettes, og lave funn står i PR-beskrivelsen.

Specene i `docs/specs/` fra oktober 2026 ble levert med den gamle agent-loopen. Linjene `Status` og `Godkjent av` og notatene om `/ship`, auto-merge og eskalering der er historikk, ikke instrukser.

Minimum på alle spor: egen branch, grønn `npm run check`, grønn CI (også `pr-sjekk`) og en PR-beskrivelse etter malen.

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
- `route-tail` bruker interne deler av MapLibre 4.7.1, som `map._elevationFreeze`:
  - Matrisen er `modelViewProjectionMatrix` (tredje argument til `render`), med x og y i verdenspiksler og z i meter. `customLayerMatrix` mangler forskyvningen for terrenghøyden i kartets senter og gir feil høyde.
  - Laget må ligge rett før `obs-circle`, etter alle draperte lag (`line`, `fill`, `raster`, `hillshade`, `background`). Ligger det midt blant dem, tegnes terrenget to ganger per bilde (målt 29,5 → 27,5 bilder/s i Safari).
  - Skjulingen bak terreng gjøres i fragmentshaderen mot `map.terrain._fboDepthTexture`, ikke med vanlig dybdetest. Teksturen har NDC-z pakket i RGBA av `pack()` i MapLibres `terrainDepth`-shader. Pakk ut med `dot(farge, (1/256³, 1/256², 1/256, 1))`, ikke som `depthAtPoint` (gir 255/256 av verdien, ca. 12 % for kort avstand). Avstand fra kameraet er `projectionMatrix[14]/(ndc+projectionMatrix[10])`, samme enhet som `gl_Position.w`.
  - Høyden regnes ut som terrengnettet: flisen som tegnes (`terrain.sourceCache.getRenderableTiles()`), `terrain.meshSize` ruter, trekanter langs diagonalen, og `terrain.getElevation`.
  - Den bruker også `map.transform.worldSize`, `map.transform.zoom` og `map.terrain.getElevationForLngLatZoom`.
  - Når MapLibre oppgraderes, må halen testes på nytt i Safari med `node scripts/safari-maling.mjs <spor.gpx>` (AK1–AK5 i specen), i tillegg til kamera og terreng.
- Nedtoningen av merker bak fjell (`updateMarkerOpacity`) og draing med finger bruker også interne deler av MapLibre 4.7.1: `Marker._updateOpacity`, `terrain.depthAtPoint`, `terrain.getFramebuffer('depth')` og `map.handlers._handlersById.mapEvent`. MapLibres egne varianter leser fra grafikkbrikken for hvert merke i hvert bilde og for hver fingerbevegelse, og da lagger appen på telefon. Når MapLibre oppgraderes, må `tests/e2e/ytelse.spec.js` bestå, og 3D må prøves på en telefon.
- Gi aldri `.poi-mk` eller andre markører `position` i CSS. Det overstyrer MapLibres plassering.
- Nye tabeller trenger egne `grant`-linjer og RLS-policyer, fordi "Automatically expose new tables" er av i Supabase.
- Bruk plassholderen `din@epost.no` i SQL-filene, aldri ekte e-postadresser. Repoet er offentlig, og `scripts/repo-rules.js` stopper andre adresser.
- Bare manuelle runder i TCX (`TriggerMethod` Manual) blir rypetreff; automatiske ignoreres.
- Låste versjoner: MapLibre 4.7.1 (unpkg), supabase-js 2.117.2 (jsdelivr). Ikke oppgrader uten å teste kamera og terreng.
- Finnes en `CNAME`-fil (eget domene), skal den ikke slettes.

## Database

- `supabase-oppsett.sql` gir alltid siste skjema og tåler å kjøres flere ganger. Endringer for eksisterende databaser legges også i en ny `supabase-oppdatering-N.sql`, og README oppdateres.
- RLS: alle i tabellen `lag` leser alt, bare eier endrer og sletter. Mediefiler ligger under `<user_id>/...`.
- Brukeren kjører SQL selv i Supabase SQL Editor.

## Tekst og UI-elementer

- Ingen eyebrow-etiketter over overskrifter med mindre de bærer informasjon brukeren trenger.
- Ingen dekorativ tekst: ingen taglines, undertekster eller hjelpetekst som gjentar det overskriften eller elementet allerede sier.
- Før du legger til et element: kan det fjernes uten at brukeren mister noe? Da fjernes det.
- Skriv hele, naturlige setninger. Aldri staccato-fragmenter som "Raskt. Enkelt. Trygt."
