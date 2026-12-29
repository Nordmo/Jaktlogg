# Spec: Turfilm

## Mål

Jegeren kan gjøre enhver tur om til en ferdig film med lyd og dele den rett fra appen, uten å velge kamera, tempo eller scener selv. Filmen røper ikke jaktstedet med mindre jegeren velger det.

Utseendet er det Martin har sett i [forhåndsvisningen](https://claude.ai/artifact/JYwF5QuKwppzCNHRkKGAxo): fjellet står i et skyhav, sola følger klokka på turen, ruta gløder, og rypene letter mens farten går ned.

## Ikke-mål

- Dagens video fra kartet fjernes ikke. Den heter «Kartvideo» i dialogen, og `runExport` og `drawFrame` endres ikke.
- Ingen server. Filmen lages i nettleseren og sendes ikke noe sted av appen.
- Ingen musikk, ingen lyd fra egne videoklipp og ingen egne tekster i filmen.
- Ingen redigering av scener, kamera eller tempo.
- Feltet for drakt lages ikke her. Det står i `docs/specs/drakt.md`.
- Deling med Friends & family er en egen oppgave.

## Akseptansekriterier

**Høydepunkt** er et sted i filmen med egen scene: rypetreff eller toppen av turen. **Skjult sted** er valget «Skjul stedet».

### Dialogen

1. **AK1 (valgene):** Gitt en åpen tur, når jegeren trykker «Lag video», så er «Turfilm» valgt, og dialogen har bare disse valgene: format (stående 1080×1920, kvadrat 1080×1080 og liggende 1920×1080, med stående valgt), «Skjul stedet» og «Ta med bilder og klipp». «Kartvideo» viser valgene som finnes i dag.
2. **AK2 (skjult er standard):** Gitt at dialogen åpnes, så er «Skjul stedet» på, også når det ble slått av forrige gang. Så lenge det er på, er «Ta med bilder og klipp» av til jegeren selv slår det på, og dialogen sier at bilder kan vise hvor det er.
3. **AK3 (kartvideoen, virker som før):** Gitt «Kartvideo», så kan kameraene Drone, Fra siden og Bane rundt velges, og videoen lages som i dag.

### Filmen

4. **AK4 (enhver tur):** Gitt en tur med null, ett eller tolv rypetreff, så får den en film på 15 til 35 sekunder uten bilder og klipp. Det gjelder også en flat tur, en tur på under to kilometer, et spor uten klokkeslett og et spor uten høyder. Ingen av dem gir JavaScript-feil.
5. **AK5 (høydepunktene):** Gitt en tur, så har filmen høyst fem høydepunkter. Treff som ligger tett, slås sammen, og antall fugler legges sammen. En tur uten treff har toppen av turen som høydepunkt. Sluttbildet viser kilometer, høydemeter og antall ryper for hele turen, også ryper som ikke fikk egen scene.
6. **AK6 (roligere før treffet):** Gitt et rypetreff som er høydepunkt, så er farten langs ruta ved treffet under en tidel av det høyeste den var siden forrige høydepunkt, og den synker gjennom det siste halve sekundet før treffet.
7. **AK7 (rypene):** Gitt et treff som er høydepunkt, så letter én rype per fugl, høyst ti. Er drakten hvit, er de hvite med svarte ytre stjertfjær. Er den brunspraglet eller ikke registrert, er de brunspraglete. Slås treff med ulik drakt sammen, beholder hver fugl drakten fra sitt eget treff.
8. **AK8 (fri sikt):** Gitt turene i testen, så er kameraet over bakken i hele filmen, og punktet på ruta er ikke skjult bak terreng ved noe høydepunkt.
9. **AK9 (lik hver gang):** Gitt samme tur og samme valg, når samme tidspunkt i filmen tegnes to ganger, så er bildene like.
10. **AK10 (bilder og klipp):** Gitt at «Ta med bilder og klipp» er på, så vises hvert bilde og klipp der `include_in_video` ikke er `false`, der det ble tatt langs ruta. Klippene bruker start og lengde fra observasjonen. Hele filmen er høyst 60 sekunder. Er det for mye, kortes alle like mye, ned til to sekunder hver. Får de fortsatt ikke plass, utelates de siste, og dialogen sier hvor mange.

### Skjult sted

11. **AK11 (hva filmen viser):** Gitt skjult sted, så viser filmen ikke navnet på turen eller området, dagen i måneden, høyde over havet eller koordinater. Den viser måned og år, klokkeslett, kilometer, høydemeter og høyden over startpunktet.
12. **AK12 (terrenget):** Gitt skjult sted, så er terreng og rute speilvendt og strukket i høyden, sola står i en annen himmelretning enn på turen, og terreng mer enn 2,3 km fra ruta ligger under skyene. Rypetreffene ligger fortsatt på ruta.
13. **AK13 (fila):** Gitt skjult sted, så inneholder verken filnavnet, metadataene i fila eller teksten som følger med delingen, navn, område, dato eller koordinater. Uten skjult sted er det heller ingen koordinater i dem.
14. **AK14 (åpent sted):** Gitt at «Skjul stedet» er av, så viser filmen navnet på turen, datoen og høyde over havet, og terrenget er ikke speilvendt.

### Lage og dele

15. **AK15 (fila som lages):** Gitt en nettleser som kan kode H.264, så blir filmen en MP4 med 30 bilder i sekundet i det valgte formatet. Kan nettleseren kode AAC, har den lyd som varer like lenge som bildet. Kan den ikke det, lages filmen uten lyd, og dialogen sier det.
16. **AK16 (underveis):** Gitt at en film lages, så viser dialogen hvor langt den er kommet og omtrent hvor lenge det er igjen. «Avbryt» stopper innen to sekunder. Etterpå kan en ny film lages, og kartet er som før.
17. **AK17 (dele):** Gitt en ferdig film, når nettleseren kan dele filer (`navigator.canShare`), så åpner «Del» delingsmenyen med filmen. «Last ned» finnes alltid.
18. **AK18 (når det ikke går):** Gitt at WebGL2 eller `VideoEncoder` mangler, så kan «Turfilm» ikke velges, dialogen sier hvorfor, og «Kartvideo» er valgt. Får ikke filmen hentet terrenget, stopper den med en melding og uten en halv fil.
19. **AK19 (ingenting sendes ut):** Gitt at en film lages, så henter siden bare terrengfliser fra kilden appen allerede bruker, og egne bilder og klipp fra lagringen. Ingen forespørsel sender data fra turen.
20. **AK20 (kilden):** Sluttbildet har «Terreng: Mapzen, © Kartverket».
21. **AK21 (iPhone, Martin måler):** En stående film av en vanlig tur blir ferdig på Martins iPhone på under tre minutter, uten at siden lastes på nytt, og lyden høres riktig ut.

AK1 til AK20 testes i `tests/acceptance/turfilm.spec.js`. AK21 er manuell.

## Berører

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [ ] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`
- [x] Kamera, terreng eller rutetegning (filmen har eget kamera og eget terreng, og kartet i appen endres ikke)
- [ ] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md`, `docs/agent-loop.md`, malen

## Manuelle steg

1. Før merge: Ingen.
2. Etter merge: Martin lager en stående film på iPhone uten strømsparing, noterer tiden og hører på lyden (AK21). Blir det ikke godt nok, kan `git revert` ta filmen ut igjen, fordi den ikke lagrer noe.

## Åpne spørsmål

Ingen.

## Notater

**Hvorfor full spec:** En delt film kan vise andre hvor jegeren jakter, og en film som er delt, kan ikke kalles tilbake. Implementasjonen trenger derfor uavhengig review.

**Hva skjult sted ikke stopper:** En lokalkjent kan kjenne igjen formen på fjellet. En som leter systematisk med høydedata og lengden på turen, kan også finne det. Dialogen skal derfor ikke love at stedet er umulig å finne.

**Endret 29.12.2026 med `docs/specs/oppflukt.md`:** «Lag video» ligger under «Mer» i panelet på stor skjerm, og `drawFrame` tegner navnet og logoen til Oppflukt. sha256 av `drawFrame` er derfor ny i de tre testene som låser den. `runExport` er uendret.

**Låste tester:** `mobil.spec.js` og `rute-hale-webgl.spec.js` låser sha256 av `runExport` og `drawFrame`. Filmen får egen kode ved siden av, så ingen låst test endres. `#exportBtn`, `#exportModal` og `#expClose` beholdes.

**Drakt:** Filmen leser `plumage` på treffet (`hvit`, `brunspraglet` eller `null`). Mangler kolonnen, tegnes rypene brunspraglete. Filmen kan derfor merges før eller etter `drakt.md`. Rypemodellen `Rype` er felles for film og app og legges inn av den PR-en som kommer først.

**Plassering:** Bare `index.html` publiseres. Koden legges derfor der, i egne seksjoner for rypa, filmen og lyden. Kildene ligger i prosjektfilene under `turvideo/`: `rype.js`, `film.js` og `lyd.js`. Bilder og klipp i filmen, koding med lyd og deling finnes ikke i forhåndsvisningen og må lages.

**Testene:** Høydeflisene svares fra testen med laget terreng. CI har ikke skjermkort, så testene tegner enkeltbilder i liten størrelse og lager bare én kort fil. Regissøren (`Regi`) gir høydepunkter, fart, varighet og kamera uten å tegne, og AK4 til AK8 måles på den. `film.tegn(t)` tegner ett tidspunkt.

**Ikke målt:** Hvor lang tid filmen tar på en iPhone. Regnet på prosessor i skyen, uten skjermkort, tar den mange minutter, og det sier lite om en telefon.
