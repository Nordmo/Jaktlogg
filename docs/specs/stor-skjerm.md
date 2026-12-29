# Spec: Stor skjerm

## Mål

På PC og nettbrett ser du turlista, treffene og kartet samtidig, også mens du fyller ut et rypetreff. Du kan søke i turene, dele og bokmerke adressen til en tur, og se i analysen hvor sikkert et mønster er. Designet er det Martin godkjente i [forhåndsvisningen](https://claude.ai/artifact/9o2JvkPajWyEQnEdC9vo1D) 25.12.2026, med reglene i `docs/DESIGN.md`.

## Ikke-mål

- Telefonoppsettet (under 820 px bredt eller under 500 px høyt). Det står i `docs/specs/mobil.md`.
- Turvideo og presentasjon (`exportModal` og seksjonen «video export»), utover farger og skrift. De bygges i en egen oppgave.
- Ingen egen endring i databaseskjemaet, innloggingen eller hva som lagres om et rypetreff. Feltet for drakt på rypa har en egen spec, `docs/specs/drakt.md`.
- Ingen endring i hvordan tid og treff telles i analysen, eller i innholdet i CSV-fila.
- Ingen oppgradering av MapLibre.

## Akseptansekriterier

Endret 29.12.2026 med `docs/specs/oppflukt.md`: ordet «treff» om en hendelse er byttet med «observasjon», og AK2, AK3, AK5, AK7 til AK11 og AK14 er justert.

Testene ligger i `tests/acceptance/stor-skjerm.spec.js` og kjører med mus i 1440×900 når ikke annet står.

1. **AK1 (oppsett):** I 1440×900, 1024×768 og 820×600 står panelet til venstre og kartet til høyre, i turlista og i en åpnet tur. Siden kan ikke rulles sidelengs, og ingen synlige knapper overlapper hverandre. I 1440×900 er kartet minst 1050×680 px med åpen tur.
2. **AK2 (søk og sortering):** Et felt øverst søker i navn, område, føre, notat og miljø og art på treffene, og lista og sporene i kartet følger søket. Lista kan sorteres etter nyeste, flest observasjoner, observasjoner per time og lengst. Gir søket ingen turer, står det i lista sammen med en knapp som viser alle turene igjen.
3. **AK3 (turradene):** Hver rad viser navn, dato, antall observasjoner, felt og kilometer. Turer med lagret høydeprofil viser den med observasjonene tegnet inn. Profilen lagres sammen med det forenklede sporet når en tur legges inn, og når eieren åpner en eldre tur. Turer uten profil vises uten feil.
4. **AK4 (adresse):** En åpnet tur har egen adresse (`#tur=<id>`). Tilbake og frem i nettleseren bytter mellom turlista og turen, og siden åpner turen direkte når den lastes på nytt. Finnes ikke turen, eller har brukeren ikke tilgang, vises turlista med en melding.
5. **AK5 (turen):** Panelet viser navn, dato, observasjoner, ryper sett, felt og observasjoner per time øverst, og alle observasjonene i tidsrekkefølge. Klikk på en observasjon velger den i lista, på tidslinja og i kartet. «Nyere» og «Eldre» går til neste og forrige tur. Alt som finnes om en tur i dag (vær, forhold, deltakere, notater, rediger og slett), kan fortsatt nås fra panelet.
6. **AK6 (tidslinja):** Én tidslinje erstatter spolelinja og de tre grafene. Den viser høydeprofilen med treffene, og valget Høyde, Fart eller Puls bestemmer kurven oppå. Klikk og drag flytter markøren i kartet, og piltastene gjør det samme. En turs manglende puls eller fart gjør valget utilgjengelig.
7. **AK7 (kartet):** I en åpnet tur kan kameraet vise hele turen eller følge sporet. Kart eller flyfoto og 2D eller 3D velges i kartet. Resten av valgene for kart og lys kan fortsatt nås. Drone, Fra siden og Bane rundt finnes bare i presentasjon og video, som åpnes fra «Mer» i panelet. Kildehenvisningen til kartet er synlig og ikke dekket av noe.
8. **AK8 (observasjon):** «Ny observasjon» åpner det felles skjemaet i panelet uten å dekke kartet, og observasjonen plasseres der markøren står. Så lenge skjemaet er åpent, flytter klikk på ruten eller tidslinja stedet. En ny observasjon får klokkeslettet fra det stedet. En observasjon som er lagret eller kommer fra klokka, beholder klokkeslettet sitt. «Lagre» lagrer de samme feltene som i dag, og «Avbryt» og Escape endrer ingenting. Er noe endret, spør appen før det forkastes.
9. **AK9 (observasjoner fra klokka):** Mangler en tur detaljer på flere observasjoner, står antallet i panelet med én knapp for å fylle dem ut. «Lagre og neste» åpner den neste observasjonen. Fem observasjoner med art, skudd og miljø fylles ut med høyst 21 klikk fra den knappen.
10. **AK10 (analysen):** Du velger én faktor om gangen, og svaret står som overskrift. Hver rad viser observasjoner per time, antall observasjoner («30 obs.») og tid. En strek viser 90 % usikkerhet. Appen sier bare at det er forskjell når hele streken for den beste raden ligger over snittet og raden har minst tre observasjoner, ellers sier den at det ikke er noen tydelig forskjell. Under 15 minutter gir ikke tall. Er det under 50 observasjoner i utvalget, står det at forskjellene kan være tilfeldige.
11. **AK11 (fra analysen til kartet):** Klikk på en rad viser observasjonene bak tallet, og «Vis i kartet» viser de samme observasjonene i kartet og turlista, med en knapp som fjerner utvalget. CSV-fila har samme innhold som før.
12. **AK12 (designet):** I turlista, en åpnet tur, skjemaet, analysen, dialogene og innloggingen brukes bare Barlow i vekt 400 og 700, og størrelsene 14, 16, 20 og 28 px. Kildehenvisningen i kartet, videodialogen og presentasjonen er unntatt. Artene har formene i `docs/DESIGN.md`.
13. **AK13 (lyst og mørkt):** Utseendet følger enheten og skifter uten at siden lastes på nytt. All tekst i visningene i AK12 har minst 4,5:1 i kontrast mot flaten i begge.
14. **AK14 (tastatur):** Alt i AK2 til AK11 kan nås med tastatur, og det som har fokus, er synlig markert. «/» går til søket, mellomrom spiller av, N gir ny observasjon, og Escape går ett steg tilbake.
15. **AK15 (ytelse):** Under avspilling i 2D bruker panelet og tidslinja i snitt under 2 ms per bilde på turen med flest punkter av eksempelturene. Turlista vises før kartflisene er hentet.
16. **AK16 (virker som før):** Innlogging, filimport, turer fra klokka, sikkerhetskopi, eksempelturene og sletting av egne turer virker som før, og turer som tilhører andre, kan ikke redigeres.

17. **AK17 (ryper som letter):** Ryper som letter og fjær (AK23), og farten som går ned ved et treff (AK28), virker på stor skjerm slik de er beskrevet i `docs/specs/mobil.md`. Rypa ser lik ut på telefon, stor skjerm og i turvideoen. At den følger drakten jegeren har valgt, står i `docs/specs/drakt.md`.

Ingen JavaScript-feil (`pageerror`) i noen av testene.

## Berører

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (bare utseendet på innloggingsskjermen, og adressen til en tur; tilgangen styres fortsatt av RLS)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`
- [x] Kamera, terreng eller rutetegning (farger på ruten og halen, formen på merkene, og plassen kameraet må ta hensyn til)
- [ ] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md`, `docs/agent-loop.md`, malen

## Manuelle steg

1. Før merge: Ingen for spec-PR-en. Før implementasjons-PR-en merges, åpner Martin en lang tur i nettleseren på egen maskin, spiller av i 3D med `?fps` og kontrollerer at det ikke går tregere enn før.
2. Etter merge: Ingen.

## Åpne spørsmål

## Notater

- Specen for telefon og nye mål for tellelinja og knappene med mus ligger i PR 30. Den må være merget før testene her låses.
- Rypetreffskjemaet og analysen er felles kode for telefon og stor skjerm. Det samme gjelder rypene som letter og farten ved treff. De legges inn av den implementasjons-PR-en som blir ferdig først. Feltet for drakt krever en ny kolonne og kommer i en egen PR etter at skjemaet er på plass. Til da tegnes rypa brunspraglet. Modellen av rypa kommer fra oppgaven om turvideo. Her lages ikke noe eget. På telefon flyttes et treff med siktet i kartet, så stedet må kunne settes utenfra.
- Høydeprofilen i turlista lagres som et tredje tall i hvert punkt i `track_simple`, som allerede er `jsonb`. Da trengs ingen SQL, og eldre turer virker som før.
