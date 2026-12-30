# Spec: Drakt på rypa

## Mål

Jegeren registrerer om rypene var hvite eller brunspraglete, og rypene som letter i kartet, får den drakten.

## Ikke-mål

- Turvideoen styres av en egen spec. Den leser det samme feltet og bruker den samme rypa.
- Drakten gjettes ikke ut fra dato, høyde eller art.
- Drakt gjelder hele treffet, ikke hver fugl.
- Analysen får ikke noe nytt filter eller diagram, og det kommer ingen ny kolonne i CSV-fila.
- Merkene i kartet endres ikke. Formen viser fortsatt arten (`docs/DESIGN.md`).
- Gamle treff fylles ikke ut automatisk.

## Akseptansekriterier

Feltet heter `plumage` og er `hvit`, `brunspraglet` eller `null`. `null` betyr at drakten ikke er registrert.

1. **AK1 (velge drakt):** Gitt at skjemaet for en observasjon er åpent, så står «Drakt» under «Flere detaljer» med valgene «Hvit» og «Brunspraglet», og ingen av dem er valgt i en ny observasjon. Når jegeren velger en av dem og lagrer, så har treffet den drakten, også etter at siden er lastet på nytt. Et nytt trykk på det valgte fjerner valget.
2. **AK2 (valgfritt):** Gitt et treff uten valgt drakt, når det lagres, så blir `plumage` `null`, og lagringen stoppes ikke. Er drakt det eneste som er valgt på et treff fra klokka, regnes treffet som utfylt.
3. **AK3 (rette drakten):** Gitt et lagret treff, når jegeren åpner det for redigering, så er den lagrede drakten valgt, og den kan endres. Drakten vises sammen med de andre opplysningene om treffet når den er registrert, og ikke ellers.
4. **AK4 (bare rype):** Drakt vises ikke for annet vilt eller andre punkter, og de lagres med `plumage` lik `null`.
5. **AK5 (rypa får drakten):** Gitt et treff med hvit drakt, når rypene letter, så er kropp og vinger helt hvite, og de ytre stjertfjærene er svarte. Bare øyet, nebbet, kammen og skyggene som gir form, har ellers en annen farge. Gitt brunspraglet drakt, så er kroppen brun med mørke og lyse spraglinger. Fjærene fra felte fugler har samme farger som drakten.
6. **AK6 (uten drakt):** Gitt et treff der drakten ikke er registrert eller har en ukjent verdi, når rypene letter, så ser de ut som brunspraglete.
7. **AK7 (innlogget):** Gitt en innlogget bruker, når et treff lagres, så sendes `plumage` til tabellen `observations`, og drakten er der når turen hentes igjen.
8. **AK8 (sikkerhetskopi):** Gitt en sikkerhetskopi med drakt, når den gjenopprettes, så har treffene den samme drakten. En eldre kopi uten feltet gjenopprettes som før, med `null`.
9. **AK9 (databasen):** `supabase-oppsett.sql` og `supabase-oppdatering-4.sql` legger til kolonnen `plumage` med `add column if not exists`, og oppdateringen endrer ingen policyer eller rettigheter for `observations`. Policyene for `observations` i `supabase-oppsett.sql` er de fra `egne-turer.md`: eieren leser, lager, endrer og sletter bare sitt eget.

## Berører

- [x] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [ ] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`
- [ ] Kamera, terreng eller rutetegning (se Fallgruver i CLAUDE.md)
- [ ] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md`, `docs/agent-loop.md`, malen

## Manuelle steg

1. Før merge av denne specen: Ingen.
2. Før merge av implementasjonen: Kjør `supabase-oppdatering-4.sql` i Supabase SQL Editor. Appen som ligger ute, virker som før med den nye kolonnen. Merges koden først, feiler analysen og lagring av rypetreff til SQL-en er kjørt.
3. Etter merge av implementasjonen: Ingen.

## Åpne spørsmål

## Notater

- Avgjort av Martin 25.12.2026: Jegeren velger drakten. Hvite ryper skal være helt hvite, og ellers skal de være brunspraglete. Det gjelder både i videoen og i appen.
- Avgjort av Martin 28.12.2026: De hvite rypene skal ha svart stjert, som ekte ryper i vinterdrakt.
- Kolonnen er `text` uten `check`, som `species` og `habitat`. En ukjent verdi i en sikkerhetskopi skal ikke kunne stoppe gjenopprettingen, så appen behandler den som ikke registrert (AK6).
- Kolonnen følger de samme RLS-reglene som resten av raden: alle i tabellen `lag` leser, og bare eieren endrer.
- Modellen av rypa lages i oppgaven om turvideo og brukes uendret i appen.
- Skjemaet er felles for telefon og stor skjerm. Drakten legges inn etter at det er på plass.
- Trolig endret: `OBS_FIELDS`, `OBS_LIST`, `isPending`, `freshObs`, skjemaet, visningen av et treff, `supabase-oppsett.sql`, `supabase-oppdatering-4.sql` og README.
