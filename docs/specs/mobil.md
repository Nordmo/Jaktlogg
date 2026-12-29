# Spec: Jaktlogg på mobil

Status: godkjent
Godkjent av: Martin, 28.10.2026 (rettingene i akseptansetesten, fordelingen på mobilprosjektene og delingen av vinduene: Martin, 28.10.2026; AK12, AK4 i to tester, testene for mus og zoom bare i Chromium og skuffen i AK4: Martin, 29.10.2026; AK18–AK21 og sjekkliste 13–17 etter testing på iPhone, og forslag B for topplinja (AK22): Martin, 29.10.2026)

Endret 25.12.2026 etter forhåndsvisningen av nytt mobildesign (https://claude.ai/artifact/Nxe6H1MMwKR5cDRbFruWX9). Skuffen, veiviseren i steg og fanene i skuffen går ut, og AK23 til AK28 er nye. Endringen er godkjent når Martin merger PR-en. Der eldre notater nedenfor sier noe annet, gjelder kriteriene.

## Mål

Jaktloggen kan brukes med tommelen på telefon, stående og liggende. Turene synes når appen åpnes, og en tur kan åpnes og spilles av med kartet i nesten hele skjermen. Et rypetreff registreres på én skjerm, med knappen eller med langt trykk i kartet, og kan flyttes til der fuglen satt. En GPX-, TCX- eller FIT-fil kan lastes opp fra telefonen. Knappene er store nok til fingeren, siden kan ikke scrolles sidelengs, zoom er ikke sperret, og kartet tegnes med høyst dobbel pikseltetthet.

## Ikke-mål

- Ingen ny funksjonalitet, utover måleverktøyet bak `?fps` (AK4), flytting av rypetreff (AK24), ryper som letter (AK23) og roligere avspilling ved treff (AK28).
- Ikke Friends & family.
- Ingen endring i databasen eller i innloggingen. Innloggingsskjermen får bare nytt oppsett på telefon.
- Ingen oppgradering av MapLibre.
- Videoeksporten testes ikke på mobil. «Lag video» flyttes på smal skjerm (AK13), men `runExport` og `drawFrame` endres ikke.
- `preserveDrawingBuffer` endres ikke (se Notater).
- Ingen automatisk overgang til 2D på svake telefoner. 2D-knappen er løsningen, og den skal være lett å nå.
- PC-visningen styres ikke av denne specen. Utseendet der følger `docs/DESIGN.md`.
- Ingen endring i hva som lagres om et rypetreff. Drakten har sin egen spec (`docs/specs/drakt.md`).
- Pikseltettheten senkes ikke under 2× (AK3). Det avgjøres etter en måling på Martins iPhone uten strømsparing.

## Akseptansekriterier

**Telefonoppsettet** gjelder når vinduet er under 820 px bredt eller under 500 px høyt. **Arket** er panelet nederst i en åpnet tur, og til venstre når telefonen ligger. **Kartvalgene** er panelet som åpnes med knappen «Kart» i en åpnet tur.

AK1–AK3, AK5–AK15 og AK18–AK28 testes i Playwright i `tests/acceptance/mobil.spec.js`, i to nye prosjekter i `playwright.config.js`: `mobil-chromium` og `mobil-webkit`, med `isMobile`, `hasTouch` og `deviceScaleFactor: 3`. Testene kjører i 2D som resten (`startLocal`, `startCloud`). Det vanlige prosjektet hopper over `mobil.spec.js`, og mobilprosjektene kjører bare den. `workers: 2` står som før. AK3, AK4, AK8, AK11–AK14, «Oppsett», testen med mus (AK6, AK7 og AK12 på PC) og AK7 om zoom kjører bare i `mobil-chromium` (`grepInvert` i `mobil-webkit`), fordi de ikke tester noe som er forskjellig mellom nettleserne. Vinduene er 390×844 og 360×800 stående, og 844×390 og 800×360 liggende. De er delt mellom nettleserne: 390×844 og 844×390 kjører i `mobil-webkit`, og 360×800 og 800×360 i `mobil-chromium`. Testene som bare kjører i `mobil-chromium`, og AK15, kjører der i alle sine vinduer. AK5 går gjennom vinduene til sin nettleser. Hver AK kjører fortsatt stående og liggende i minst én nettleser der den gjorde det før delingen. Flytene kjøres i 390×844 og 360×800. AK4 testes i Playwright der det går, men selve målingen gjør Martin på telefonen (AK16). AK16 og AK17 gjøres av Martin før merge.

«Trykkflate» måles slik: for hvert synlig element som kan trykkes på, sjekkes `document.elementFromPoint` i hjørnene og midten av en boks på 44×44 px sentrert på elementet. Alle ni punktene skal treffe elementet selv eller noe inni det. Da teller usynlige kanter med, og to knapper som står for tett, feiler.

1. **AK1 (stående):** I 390×844 og 360×800 fyller turlista skjermen når jaktloggen åpnes, og første tur ligger innenfor vinduet. Nederst står Turer, Kart og Analyse, og trykk på hver av dem viser riktig side. Trykk på en tur åpner den med kartet og arket. Avspillingsknappen er synlig, kan trykkes uten `force`, og `state.playing` blir `true`. Håndtaket øverst på arket åpner og lukker detaljene med trykk, og arket kan også dras. Tilbakeknappen fører til turlista.
2. **AK2 (liggende):** I 844×390 og 800×360 gjelder det samme som i AK1, bortsett fra at arket står til venstre og alltid viser detaljene. Kartet er minst halve vinduets bredde og hele høyden. I begge retninger er høydeprofilen også spolelinja: trykk og drag i den flytter markøren.
3. **AK3 (pikseltetthet):** Når kartet vises, er `map.getPixelRatio()` høyst 2: 2 med `deviceScaleFactor` 3, 2 med 2, og 1 med 1. Kartlerretet er `clientWidth × getPixelRatio()` piksler bredt. `runExport` har samme sha256 som i dag, og `drawFrame` har den verdien den fikk da navnet og logoen i videoen ble Oppflukt (29.12.2026). Eksporten setter selv 1 eller 2 og setter grensen tilbake etterpå.
4. **AK4 (teller for bilder per sekund):** Uten `?fps` i adressen finnes ingen teller (`#fps` finnes ikke i DOM-en) og ingen lytter på kartets `render`. Med `?fps` står en liten teller øverst til venstre i kartet med antall bilder kartet har tegnet det siste sekundet og pikseltettheten, for eksempel «58 bilder/s · 2×». Med `?fps&pr=3` brukes 3 i stedet for grensen, så Martin kan sammenligne. Telleren dekker ingen knapper og tar ikke imot trykk (`pointer-events: none`). I Playwright viser den over 0 under avspilling, og 0 når turen står stille (kartet tegner ikke da, se målingen fra PR #8).
5. **AK5 (ingen sidescrolling, ingenting utenfor):** I alle fire vinduene, i jaktloggen, på innloggingsskjermen og i en åpnet tur, med arket åpent og lukket, er `document.documentElement.scrollWidth` høyst `innerWidth`. Ingen synlige knapper i toppraden og tidslinja overlapper hverandre, og alle ligger innenfor vinduet. (På `main`: 373–390 px bredt i 360×800, «Rypetreff» ligger oppå «Jaktlogg».)
6. **AK6 (trykkflater):** På berøringsskjerm (`pointer: coarse`) har alle synlige knapper, lenker, felt, nedtrekkslister, brytere, valg (`.chips`), menyen nederst, spolelinja (`#scrub`), høydeforsterkningen (`#exag`), kartets zoom- og kompassknapper og observasjonsmerkene (`.poi-mk`) en trykkflate på minst 44×44 px. Det sjekkes i jaktloggen, i en åpnet tur, i arket, i kartvalgene, i rypetreffskjemaet, i turdialogen, i observasjonsdialogen og på innloggingsskjermen. Kravet om at alle ni punktene treffer elementet selv, gjelder ikke observasjonsmerkene seg imellom, fordi rypetreff ofte ligger tett. For `.poi-mk` sjekkes trykkflaten på et merke som ligger alene, og overlapp mot knapper og andre elementer sjekkes som før. Merkene flyttes ikke for å bestå testen. Et trykk i kartet 18 px fra midten av et observasjonspunkt åpner det, og 18 px fra ruten flytter markøren dit (i dag ±6 px). Med mus (1280×720, uten `hasTouch`) er `.btn` (målt på «Mer» i panelet) 34 px høy og `.play` 38 px, og kartet bruker ±6 px som i dag.
7. **AK7 (tekst og zoom):** På berøringsskjerm er all synlig tekst minst 12 px, og `input`, `select` og `textarea` minst 16 px (ellers zoomer iPhone inn når man trykker i et felt), i de samme visningene som AK6. Med mus er knappene minst 34 px, avspillingsknappen minst 38 px og teksten i `.ro` minst 14 px. Viewport-taggen har ikke `maximum-scale`, `minimum-scale` eller `user-scalable`, og `touch-action` på `html` og `body` er `auto` eller `manipulation`.
8. **AK8 (logge inn):** Med falske svar fra Supabase (`page.route`, som `startCloud`) fyller testen inn e-post og passord med trykk og trykker «Logg inn». Turlista vises, og første tur ligger innenfor vinduet.
9. **AK9 (observasjon på én skjerm):** I en åpnet tur åpner «Observasjon» et skjema der antall fugler, skudd, art og miljø står samlet, med kartet synlig over. Treffet plasseres der markøren på ruten står. Et treff med flere fugler, skudd, art og miljø lagres med høyst seks trykk, fra og med «Observasjon» til og med «Lagre». «Lagre» ligger innenfor vinduet hele tiden. Er ingenting valgt, lagres ikke treffet, og en melding sier hvorfor. «Flere detaljer» viser drakt, klokkeslett, bilde eller video, notat og «Ta med i video», og «Hunden tok stand» vises når turen har hund. Treffet står i arket etterpå, med de samme feltene lagret som i dag. Drakt teller ikke med i de seks trykkene. Mangler flere treff fra klokka detaljer, åpner «Lagre og neste» det neste.
10. **AK10 (langt trykk):** I Chromium (CDP `Input.dispatchTouchEvent`) åpner en finger holdt i ro på kartet i 800 ms rypetreffskjemaet på det stedet nøyaktig én gang, også om nettleseren sender `contextmenu` under trykket (Android gjør det). Holdt i 300 ms, eller flyttet under trykket, åpner den ikke. I begge nettleserne har kartet `user-select: none` og `-webkit-touch-callout: none`, så iPhone ikke viser kopier-meny eller markerer tekst.
11. **AK11 (arket og kartvalgene):** Arket viser detaljene om turen, rypetreffene og knappene «Rediger turen», «Annet punkt», «Presenter» og «Lag video». Trykk på et rypetreff viser det i kartet og i arket. Kartvalgene har kamera, 3D og 2D, bakgrunnskart, lys, høydeforsterkning, lagene og fargen på ruten. I begge kan testen scrolle til det siste elementet, og det ligger innenfor vinduet.
12. **AK12 (laste opp fil):** I turlista trykker testen «Ny tur». Filvelgeren åpnes (`filechooser`), og testen gir den en GPX-fil. Turdialogen vises med «Lagre tur» innenfor vinduet, og etter lagring står turen i lista. På berøringsskjerm har `#gpxInput` ingen `accept`, så iPhone ikke gjør .fit-, .tcx- og .gpx-filer grå i Filer-appen. Med mus er `accept` som i dag. En fil som ikke er GPX, TCX eller FIT gir en feilmelding, ikke en JavaScript-feil.
13. **AK13 (Presenter og video):** I telefonoppsettet står «Presenter» og «Lag video» i arket, ikke over kartet, og trykk åpner presentasjonen og eksportdialogen.
14. **AK14 (iPhone-feller i CSS):** `index.html` bruker ikke `100vh` uten `dvh` (dialogene og innloggingen får ikke knappene under adresselinja). Tidslinja (`.tl`) og dialogenes bunn har `env(safe-area-inset-bottom)`, så knappene ikke havner under hjemlinja.
15. **AK15 (tapt WebGL-kontekst):** I Chromium mister kartet konteksten (`WEBGL_lose_context.loseContext()`) og får den tilbake (`restoreContext()`), slik iPhone kan gjøre når appen har vært i bakgrunnen. Etterpå tegnes kartet og ruten, `route-tail` tegner uten WebGL-feil (`gl.getError()` er `NO_ERROR`), og avspillingen virker. Ingen `pageerror`.

Ingen JavaScript-feil (`pageerror`) i noen av testene.

16. **AK16 (bilder per sekund, Martins telefon):** Martin åpner en tur med `?fps` og med `?fps&pr=3`, spiller av 40 s i 3D med følgekamera, og skriver ned tallene i Notater. Med grensen (2×) er bildefrekvensen minst 95 % av den med 3×.
17. **AK17 (manuell sjekkliste):** Martin går gjennom sjekklista i Notater på egen iPhone, og alle punktene er i orden.
18. **AK18 (tekst overlapper ikke):** Ingen synlige tekster i arket, over kartet eller i dialogene (turdialogen, rypetreffskjemaet og observasjonsdialogen) overlapper hverandre, i alle fire vinduene. Det måles med `getBoundingClientRect` på hver tekstlinje, klippet av elementer med `overflow`. (Etter testing på iPhone: klokkeslett og km under spolelinja lå oppå hverandre.)
19. **AK19 (Analyse):** Når filtrene er åpnet med «Filtre», har den første valgknappen i radene Sesong, Art og Hund samme venstre kant (høyst 1 px forskjell). Har analysen et rutenett med tall, har en tom rute samme farge som rutene med tall.
20. **AK20 (Analyse):** Trykk på «Analyse» viser analysen i hele skjermen over menyen. Turlista er skjult.
21. **AK21 (plassere på kartet):** Når et treff flyttes eller et annet punkt plasseres, står et sikte i ro midt i den synlige delen av kartet, og brukeren drar kartet under det. Instruksjonen er tekst uten ramme, «Bruk stedet» og «Avbryt» er tydelige knapper, ingen tekst går over mer enn to linjer (360×800 og 390×844), og panelet dekker ingen andre knapper.
22. **AK22 (over kartet):** I telefonoppsettet ligger bare tilbakeknappen med navnet på turen, «Kart» og «Observasjon» over kartet, alle med tekst. «Observasjon» står nederst til høyre, rett over arket. Med arket lukket er minst 65 % av vinduet kart i 390×844. «Annet punkt» i arket starter plasseringen (AK21).
23. **AK23 (ryper som letter):** Når avspillingen passerer et rypetreff, og når et nytt eller ufullstendig treff lagres, letter ryper fra stedet i kartet: én per fugl, høyst ti. Er fugler felt, faller det fjær i stedet for at de letter. Rypa er hvit eller brunspraglet etter `docs/specs/drakt.md`. Animasjonen tegnes på et eget lite lerret over kartet, og alt er borte fra siden innen fire sekunder. Med «Reduser bevegelse» på telefonen vises ingenting. Et treff uten detaljer gir ingen animasjon.
24. **AK24 (flytte et rypetreff):** Fra et valgt rypetreff og fra skjemaet starter «Flytt» plasseringen (AK21). «Bruk stedet» lagrer det nye stedet, og treffet står der også etter at turen er åpnet på nytt. «Avbryt» endrer ingenting. Tidspunktet for treffet endres ikke. Andre felter endres heller ikke.
25. **AK25 (Analyse på telefon):** Analysen viser ett diagram om gangen. Én knapp viser hvilket («Terreng / Høyde») og åpner lista der et annet velges, og svaret står som overskrift. Tekst og tall i diagrammet er minst 14 px. Er det under 50 observasjoner i utvalget, står det at forskjellene kan være tilfeldige. Filtrene for sesong, art og hund åpnes med «Filtre» og virker som før.
26. **AK26 (designet):** I alle visningene i AK6 brukes bare Barlow i vekt 400 og 700, og høyst fire skriftstørrelser: 14, 16, 20 og 28 px. Kildehenvisningen i kartet, videoeksporten og presentasjonen er unntatt. Lirype er en mørk sirkel, fjellrype en hvit rombe og usikker en grå firkant, med antall fugler i, både i kartet og i arket. Et treff som mangler detaljer, er rødt med spørsmålstegn.
27. **AK27 (lyst og mørkt):** Utseendet følger telefonens innstilling. Tekst har minst 4,5:1 i kontrast mot flaten den står på, i begge.
28. **AK28 (roligere før et treff):** Avspillingen bremser mykt det siste sekundet før et rypetreff, er nede i 30 % av farten ved treffet og er tilbake i full fart et halvt sekund etter, regnet i vanlig avspillingstid. Farten avhenger bare av stedet på ruten og valgt avspillingstid, og langt fra treff følger den valgt avspillingstid. Dette erstatter dagens nedbremsing i avspillingen (`state.pace`), som henter inn tiden ved å gå fortere ellers på ruten. En tur med sju treff tar dermed rundt ni sekunder lenger enn valgt avspillingstid. Videoeksporten endres ikke (AK3).

## Berører

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [ ] Innlogging eller tilgang
- [x] Ny avhengighet (CDN-bibliotek eller npm-pakke: skriftlinja henter Barlow i vanlig og fet)
- [ ] Nøkler eller `CONFIG`
- [x] Kamera, terreng eller rutetegning (merkene, ruten og kameraet i telefonoppsettet, `pixelRatio` i `initMap`, trykkflaten i `onMapClick`, `route-tail` etter tapt kontekst)
- [x] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md` (to nye prosjekter i `playwright.config.js`)

## Manuelle steg

1. Før merge: Ingen for spec-PR-en. Før implementasjons-PR-en merges, går Martin gjennom sjekklista i Notater på egen iPhone (AK17).
2. Etter merge: Ingen.

## Åpne spørsmål

## Notater

### Avgjort av Martin 25.12.2026

- Designet i forhåndsvisningen skal bygges, med animasjon ved rypetreff («som en fugl som letter eller fjær»). Turen skal også slakke av rett før treffet. Skuffen fra 28.10.2026 går dermed ut på telefon.
- Tester skrives først og leses av Martin. Én frisk gjennomgang til slutt, og få runder underveis.
- Designreglene ligger i `docs/DESIGN.md`, som kommer med det felles grunnlaget for telefon og PC.

### Avgjort av Martin (28.10.2026)

- Skuffen beholdes. På telefon er den åpen i jaktloggen og lukkes når en tur åpnes.
- Under 500 px høyde skjules høydeprofilen.
- 44 px og 12/16 px tekst gjelder bare på berøringsskjerm (`pointer: coarse`). PC-en er uendret.
- Svak telefon er ikke-mål.
- pixelRatio er alltid høyst 2 når kartet vises. Effekten måles med `?fps` (AK16). Grensen er 95 %, ikke «minst like mange», fordi tallene varierer litt mellom kjøringer.
- Under 560 px flyttes «Presenter» og «Lag video» til Tur-fanen.
- Mobiltestene får egne Playwright-prosjekter og kjører i 2D.
- Ytelse kan ikke måles i CI, der 3D-terrenget tegnes uten skjermkort (ca. 400 ms per bilde, PR #8). Spørsmålet om ekte telefon løses med `?fps` og sjekklista.
- Videoeksporten: MapLibre 4.7.1 kan endre pikseltettheten underveis (`setPixelRatio` setter verdien og kaller `resize`). `runExport` setter allerede 1 eller 2 og setter tilbake det kartet hadde. Grensen begrenser derfor ikke videoen, og ingenting i eksporten endres.
- Tidsbruk: mål hvor lang tid hele suiten (`npm run check`) tar lokalt og i CI, før og etter de to nye prosjektene, og skriv tallene i PR-beskrivelsen. Repoet skal bli privat, og da teller Actions-minuttene (2 000 per måned). Øker CI-tiden med mer enn 5 minutter, foreslås hvilke AK som kan nøyes med ett av mobilprosjektene, og Martin spørres før noe endres.
- Kildehenvisningen i kartet er lukket fra start på berøringsskjerm (i-knappen åpner den). Esri, OpenTopoMap og Kartverket kan kreve at den er synlig. Det sjekkes i lisensavklaringen før betaling.
- AK16 og AK17 kan ikke kjøres i CI. Eskaleringssjekken gir exit 1 fordi «Berører» har to avkrysninger. `/ship` åpner PR-en uten auto-merge, og Martin merger selv etter sjekklista.

### Rettinger i akseptansetesten (godkjent av Martin 28.10.2026)

Etter låsingen viste det seg at `tests/acceptance/mobil.spec.js` hadde fire feil som bare kunne rettes i testen (eskalert i PR #16). Kravene er uendret.

1. `start()` brukte `page.goto`, som `testoppstart` AK7 forbyr. Den bruker nå `visLogin`, og `?fps` settes med `history.replaceState` i et init-skript før appen leser adressen.
2. AK6 telte observasjonsmerker utenfor kartet som synlige (målt x ≈ 3 400–77 000 px etter zoom). Merker med midtpunkt utenfor `#stage` hoppes over.
3. `kartpunkt()` krevde 40 px til alle merker og fant ingen punkter på ruten på en telefon (9 merker på ca. 180 px dekket alle 108 punktene). Nå må de ni punktene i en boks på 44×44 px rundt punktet treffe kartlerretet.
4. AK6/AK7 trykket to ganger på samme punkt med 0,4 s mellomrom, og MapLibre tolket det som dobbelttrykk (zoom i stedet for `click`, også på `main`). Testen venter 600 ms før det andre trykket.

AK3, AK4, AK8, AK11–AK14 og «Oppsett» kjører bare i `mobil-chromium`, fordi CI-tiden ellers ville økt med mer enn 5 minutter.

Martin godkjente også `location` og `history` i `/* global */`-kommentaren i testfila (28.10.2026).

### Tid for suiten (28.10.2026)

Med begge nettleserne i alle vinduer tok jobben `check` i CI 13,5 min (mot 6,3–9,3 min, snitt ca. 8 min, i de åtte siste kjøringene uten mobiltestene). Den første kjøringen på PR #16 ble stoppet av tidsgrensen på 15 min. Martin bestemte derfor 28.10.2026 at vinduene deles mellom nettleserne (se innledningen til akseptansekriteriene). Endringen i den låste testen er godkjent bare for denne delingen (AK5). Tidsgrensen for jobben er hevet til 20 min som sikkerhetsmargin, ikke som løsning. Målet er under 11 min i CI.

| | Lokalt (`npm run check`) | CI, jobben `check` |
|---|---|---|
| Før mobiltestene | ca. 3,6 min | 6,3–9,3 min, snitt ca. 8 min |
| Begge nettleserne i alle vinduer | 6,8 min | 13,5 min |
| Vinduene delt | 5,6 min | 12,2 min (med én ustabil test), 11,9 min (uten) |

Målet på 11 min er ikke nådd. Delingen sparte ca. 70 s i CI (`npm run check` 765 → 693 s, mot 517 s på `main`). I den første kjøringen med delte vinduer hang AK12 (390×844, `mobil-chromium`) til tidsgrensen på 180 s og besto ved omkjøringen. Årsaken er et kappløp i testen: etter «Lagre tur» kaller appen `loadLog` og så `openTrip`, mens testen sjekker `state.view` før `openTrip` er ferdig. Den andre kjøringen hadde ingen omkjøring og tok likevel 11,9 min, så det er mobiltestene selv som koster, ca. 3,5 min i CI. Forslagene står i PR #16 og endres ikke uten Martins ja.

Martin godkjente 29.10.2026 disse endringene, og endringen i den låste testen gjelder bare dem:

1. AK12 venter til turen faktisk er åpnet etter «Lagre tur» (`state.view`, `state.trip.name` og at lastingen er borte) før testen går tilbake til jaktloggen.
2. AK4 er delt i to tester: én med `?fps` og avspilling, og én som bare sjekker at `?fps&pr=3` gir 3×.
3. Testen med mus og AK7 om zoom kjører bare i `mobil-chromium`.
4. AK4 med `?fps` venter til skuffen er lukket (`skuffSynlig` er `false`) før den sjekker telleren i turvisningen, slik AK1 gjør. Uten det feilet den i 4 av 8 kjøringer, fordi fanene lå over telleren mens skuffen gled ut (godkjent av Martin 29.10.2026, bare denne linjen).

Med alle fire endringene besto `mobil.spec.js` fem ganger i begge mobilprosjektene (`--repeat-each 5`: 155 bestått, 5 hoppet over (AK15 i WebKit), 0 feilet).

Målet på 11 min er tatt bort. Flere tester skal ikke slås sammen for å spare tid.

| | Lokalt (`npm run check`) | CI, jobben `check` |
|---|---|---|
| Etter endringene 29.10.2026 | 10,4 min (625 s, rett etter 15 min med gjentatte kjøringer, så Mac-en var trolig belastet) | 14,5 min (`npm run check` 831 s, ingen omkjøringer) |

I den lokale kjøringen på 625 s tok AK1 og AK2 35–71 s hver, mot 6–13 s ellers. Det kom ikke igjen i to nye kjøringer (mobilprosjektene 160 s), og årsaken er ikke funnet. CI tok 14,5 min, mot 11,9 min dagen før med flere tester. CI viser bare sammendraget (`166 passed (13.8m)`), ikke tid per test, så det er ikke kjent om det er de samme testene.

### Egen oppgave, ikke i denne PR-en

Innholdet i «Ny observasjon» (Annet punkt): typene Drone, Utsikt, Pause, Topp og Start passer ikke i en jaktapp. Det tas i en egen spec.

Diagrammene i Analyse: tallene og etikettene er for små på telefon, fordi diagrammene skaleres ned. Det tas i en egen spec (avgjort av Martin 29.10.2026).

### Etter testing på iPhone (29.10.2026)

Martin fant feil på telefonen som testene ikke fanget: tekstene under spolelinja overlappet, kildeknappen (i) gjentok ikonet etter at den ble 44 px, valgradene i Analyse startet på ulike steder og den tomme ruta hadde en annen farge, skuffen lå over Analyse, rypetreff-banneret var et oransje felt der instruksjonen så ut som en knapp og teksten brøt over mange linjer, og ikonknappene i topplinja var uforståelige uten tekst. AK18–AK21 og punkt 13–17 i sjekklista er lagt til, godkjent av Martin 29.10.2026. Martin valgte forslag B for topplinja 29.10.2026: bare «Rypetreff» med tekst i topplinja, og «Annet punkt» øverst i Tur-fanen (AK22). I AK6/AK7 og AK18 trykker testen derfor på «Annet punkt» i Tur-fanen i stedet for i topplinja, godkjent av Martin samme dag. Kravene i testene er uendret.

### `preserveDrawingBuffer`

`preserveDrawingBuffer: true` trengs for videoeksporten: `drawFrame` kopierer kartlerretet etter `mapIdle`, utenfor bildet MapLibre tegner. Uten den ville kopien være tom. Testene for halen leser også lerretet.

På telefon koster den trolig noe. Telefoner har grafikkbrikker som tegner skjermen i ruter, og de kan vanligvis kaste bildet etter at det er vist. Med `preserveDrawingBuffer` må bildet tas vare på og kopieres, og det gir mer minnetrafikk for hvert bilde, mer jo flere piksler. Grensen på 2× minsker kostnaden. Det er ikke målt, og det endres ikke her. Skal det måles, må det kunne slås av bak `?fps` i en egen spec.

### Målt på `main` 28.10.2026

Playwright 1.63, `isMobile`, `hasTouch`, `deviceScaleFactor: 3`, lokal modus, eksempelturene. Likt i Chromium og WebKit der ikke annet står.

| Vindu | Jaktloggen | Åpnet tur |
|---|---|---|
| 390×844 | Turlista ligger i skuffen utenfor skjermen | Skuffen blir liggende og dekker avspillingsknappen |
| 360×800 | Som over. Dokumentet er 373 px (WebKit) / 372 px (Chromium). Kontoknappen ligger utenfor (WebKit) | Dokumentet er 390 px. «Rypetreff» ligger oppå «Jaktlogg» |
| 844×390 | Turlista utenfor skjermen | Tidslinja er 228 px, kartet 108 px |
| 800×360 | Som over | Kartet er 78 px |
| 800×500 | Som over | Kartet er 218 px. Skuffen dekker avspillingsknappen når den står åpen |

- Funnet i utkastet («800×500 fant ikke avspillingsknappen») skyldtes skuffen, ikke bredden.
- Under 44 px: 21 elementer i jaktloggen og 30 i turvisningen (vanlig knapp 34 px, avspilling 38 px, faner, brytere 34×20, spolelinja 30 px høy).
- Tekst under 12 px: 13 elementer i jaktloggen og 25–35 i turvisningen (etiketter på 10–11 px). Skjemafeltene er 14 px.
- `map.getPixelRatio()` er 3. Viewport-taggen sperrer ikke zoom.
- Trykk i kartet leter bare ±6 px rundt fingeren (`onMapClick`).
- Ingen JavaScript-feil.

### Slik åpner Martin branchen på telefonen før merge

GitHub Pages publiserer bare fra `main`, så branchen kjøres fra Mac-en:

1. `git switch <branch>` og `python3 -m http.server 8000 --bind 0.0.0.0` i repoet. Svar ja hvis macOS spør om innkommende tilkoblinger.
2. Finn Mac-ens adresse med `ipconfig getifaddr en0`.
3. Åpne `http://<adressen>:8000/?fps` i Safari på iPhonen, på samme wifi.

Innlogging virker derfra (passordinnlogging går rett mot Supabase). Rypetreff og turer du lager mens du er innlogget, havner i den ekte loggen min. Testbrukeren ser dem også, til individuelle brukere er ferdig. Bruk «Bruk uten innlogging» til punkt 4–6, eller slett det etterpå.

### Sjekkliste på iPhonen før merge (AK16 og AK17)

1. Logg inn. Feltene zoomer ikke inn når du trykker i dem.
2. Turene synes med en gang. Åpne en tur.
3. Spill av 40 s i 3D med følgekamera og les av telleren. Gjør det samme med `?fps&pr=3`. Skriv begge tallene i Notater (AK16).
4. Hold fingeren på kartet. Rypetreffskjemaet åpnes, uten kopier-meny, tekstmarkering eller forstørrelsesglass.
5. Registrer et rypetreff helt ut, med et bilde tatt med kameraet. Knappene nederst synes hele tiden, også når adresselinja er stor.
6. Trykk «Ny tur». I Filer-appen kan du velge en .gpx-, en .tcx- og en .fit-fil (ingen er grå).
7. Bytt mellom Turer, Kart og Analyse, og dra arket opp og ned i en tur.
8. Snu telefonen. Kartet synes, og ingenting ligger under kameraøya eller hjemlinja.
9. Klyp for å zoome i turlista. Siden zoomer.
10. Trykk 2D og 3D nede til høyre.
11. Gå til hjemskjermen, åpne et par andre apper og vent et minutt. Gå tilbake til Safari. Kartet, ruten og avspillingen virker.
12. Åpne en tur med mange rypetreff tett sammen, trykk «Rypetreff», og registrer et nytt treff mellom de gamle. Merkene er nå 44 px og kan dekke ruten. Går det ikke, er det en feil, og PR-en merges ikke.
13. Kildeknappen (i) nede til høyre i kartet viser ett ikon, sentrert, og trykk åpner kildehenvisningen.
14. Analyse: du kan lese diagrammene, og valgknappene i filteret starter på samme linje.
15. Flytt et rypetreff. Det står på det nye stedet når du åpner turen på nytt.
16. Spill av forbi et rypetreff. Rypene letter, og kartet hakker ikke mer enn ellers.
17. Bytt telefonen mellom lyst og mørkt utseende. Alt er lesbart.

### Endringer (trolig)

- `index.html`, CSS: `@media (pointer: coarse)` for trykkflater og tekst, `@media (max-height: 499px)` for profilen, toppraden under 560 px, `user-select` og `-webkit-touch-callout` på kartet, `dvh` og `env(safe-area-inset-bottom)`, telleren.
- `index.html`, script: `pixelRatio: Math.min(2, devicePixelRatio)` i `initMap` (eller `pr` fra adressen), skuffen i `setView`/`openTrip`, trykkflaten i `onMapClick`, ett åpningspunkt for langt trykk, `accept` på berøringsskjerm, «Presenter» og «Lag video» i Tur-fanen, telleren bak `?fps`, `route-tail` som lager GL-ressursene på nytt etter tapt kontekst.
- `playwright.config.js`: prosjektene `chromium` (som i dag, uten `mobil.spec.js`), `mobil-chromium` og `mobil-webkit`. `workers: 2` står.
- `tests/acceptance/mobil.spec.js`: AK1–AK15.
