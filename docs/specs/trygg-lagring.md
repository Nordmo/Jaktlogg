# Spec: Trygg lagring når nettet svikter

## Mål

En tur, en gjenoppretting eller et bildebytte som blir avbrutt, skal kunne fullføres uten at noe mangler, dobles eller forsvinner. I dag kan rypetreff bli borte uten beskjed, samme tur bli lagret to ganger, og et bilde bli slettet før det nye er på plass.

## Ikke-mål

- Ingen lagring uten nett og ingen kø som laster opp senere. Brukeren prøver igjen selv.
- Ingen endring i databaseskjema, tilgangsregler eller Edge-funksjoner.
- Turer som allerede er skadet og har noen, men ikke alle, observasjonene, repareres ikke. Appen kan ikke skille et treff som gikk tapt fra et som ble slettet med vilje.
- «Last opp til databasen» (lokale turer til skyen) endres ikke. Turen blir liggende lokalt når opplastingen feiler, så ingen data går tapt.
- Rekkefølgen når en observasjon eller en hel tur slettes, endres ikke.
- Ingen endring i veiviseren for rypetreff eller i utseendet ellers.

## Akseptansekriterier

Endret 29.12.2026 med `docs/specs/oppflukt.md`: testene leser navnet på turen øverst i panelet (`#turTopp`), der det nå står. Kriteriene er uendret.

Testene kjører innlogget mot en falsk Supabase, som i `turer-fra-klokka.spec.js`. «Nettet svikter» betyr at det nevnte kallet avbrytes. «Observasjonene fra fila» er manuelle rundetrykk og veipunkter.

**Ny tur**

1. **AK1:** Gitt en ny tur fra klokka med to manuelle rundetrykk, når nettet svikter mens observasjonene lagres, så står turdialogen åpen med beskjeden «Turen er lagret, men observasjonene mangler. Trykk «Lagre tur» for å prøve igjen.» Når brukeren trykker «Lagre tur» igjen og nettet virker, så finnes turen én gang med begge rypetreffene én gang hver, og turen åpnes.
2. **AK2:** Gitt en ny tur fra en opplastet fil med rundetrykk eller veipunkter, når nettet svikter mens observasjonene lagres, og brukeren endrer navnet og trykker «Lagre tur» igjen, så finnes én tur med det nye navnet og alle observasjonene fra fila én gang hver.
3. **AK3:** Gitt at databasen lagret turen, men svaret aldri kom fram, når brukeren trykker «Lagre tur» igjen, så finnes turen én gang med alle observasjonene. Dette gjelder både en tur fra klokka og en opplastet fil, og brukeren får ikke meldingen «Turen er allerede lagt inn.»
4. **AK4:** Gitt at samme klokketur allerede er lagret som en annen tur, for eksempel fra en annen fane, når brukeren trykker «Lagre tur», så vises «Turen er allerede lagt inn.», og ingen ny tur lagres. (virker som før)
5. **AK5:** Gitt at siden ble lukket etter at turen var lagret, men før observasjonene var det, når eieren åpner turen, så vises «Observasjonene fra fila ble ikke lagret.» med knappene «Legg inn» og «Ikke legg inn». Beskjeden synes over kartet også på 390×844, uten at skuffen åpnes. «Legg inn» lagrer alle observasjonene fra fila én gang hver.
6. **AK6:** Beskjeden i AK5 vises ikke når turen har minst én observasjon, når fila ikke har rundetrykk eller veipunkter, når turen eies av en annen, eller når brukeren har valgt «Ikke legg inn» for turen i samme nettleser. Valget huskes også når siden lastes på nytt, både når turen da åpnes igjen (`stor-skjerm.md`, AK4) og når den åpnes fra turlista. Hver test viser først at beskjeden kommer på en tur der den skal vises.

**Gjenoppretting fra sikkerhetskopi**

7. **AK7:** Gitt en sikkerhetskopi med én tur og fem observasjoner, når nettet svikter mens observasjonene lagres, og brukeren gjenoppretter samme fil på nytt, så finnes turen én gang med alle fem observasjonene én gang hver. Meldingen etter det andre forsøket sier at fem observasjoner ble gjenopprettet.
8. **AK8:** Gitt at en tur i kopien allerede finnes med minst én observasjon, når kopien gjenopprettes, så endres verken turen eller observasjonene. (virker som før)

**Bytte av bilde eller video**

9. **AK9:** Gitt en observasjon med bilde, når opplastingen av et nytt bilde feiler, så er det gamle bildet ikke slettet, observasjonen peker fortsatt på det, og dialogen viser feilen.
10. **AK10:** Gitt en observasjon med bilde, når det nye bildet er lastet opp, men observasjonen ikke blir lagret, så er ingen av de to bildene slettet, og dialogen viser feilen.
11. **AK11:** Gitt en observasjon med bilde, når byttet lykkes, så peker observasjonen på det nye bildet, og det gamle slettes først etter at observasjonen er lagret.
12. **AK12:** Gitt en observasjon med bilde, når brukeren velger en fil over 50 MB og trykker «Lagre», så sendes ingen kall til Storage, og dialogen viser at fila er for stor.

## Berører

- [x] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [ ] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`
- [ ] Kamera, terreng eller rutetegning (se Fallgruver i CLAUDE.md)
- [ ] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`, `docs/review.md`, `docs/agent-loop.md`, malen

Databasepunktet er krysset av fordi `pr-sjekk` slår ut på alle endrede kall til Supabase. Skjemaet, tilgangsreglene og SQL-filene endres ikke.

## Manuelle steg

1. Før merge: ingen.
2. Etter merge: legg inn neste tur som vanlig, og se at alle rundetrykkene er med.

## Åpne spørsmål

## Notater

**Hvorfor full spec.** Feil her kan gjøre at egne data forsvinner. Implementasjonen trenger derfor også uavhengig review.

**Slik er feilen i dag.** De fire feilene er framprovosert mot `main` (3ff5c9d) 25. desember 2026. `saveTripModal` lagrer turen først og deretter én observasjon om gangen, og lager nye ID-er ved hvert forsøk. `importBackup` hopper over alle turer som finnes. `Cloud.saveObs` sletter den gamle fila før den sjekker størrelsen og laster opp den nye.

**Foreslått løsning.**

- Turen og observasjonene får ID én gang, når fila leses, og beholder dem ved nye forsøk.
- Alle observasjonene til en tur sendes i ett kall. Databasen lagrer da alle eller ingen, så en avbrutt tur har alltid null observasjoner. Det gjør AK5 og AK7 mulige uten å gjette på hva som mangler.
- Ved svaret `23505` hentes turen med samme ID. Finnes den og er brukerens egen, fortsetter lagringen. Ellers gjelder AK4.
- Med supabase-js må samlekallet bruke `defaultToNull: false`. Ellers blir felter som mangler i en eldre sikkerhetskopi, sendt som null, og felter med `not null` avviser hele kallet.
- `Local` får samme samlefunksjon, i én IndexedDB-transaksjon.
- Et nytt bilde som er lastet opp uten at observasjonen ble lagret, blir liggende i Storage. Det slettes ikke, fordi et tapt svar kan bety at observasjonen faktisk peker på det.

**Vurdert og valgt bort.** En databasefunksjon som lagrer tur og observasjoner i samme transaksjon, ville også fjernet mellomtilstanden i AK5. Den krever SQL før merge og endring i den låste `turer-fra-klokka.spec.js`, og gevinsten er liten når observasjonene uansett lagres samlet.

**Kjent begrensning.** Har brukeren slettet alle observasjonene på en tur med vilje, vises beskjeden i AK5 til brukeren velger «Ikke legg inn». En gjenoppretting legger dem også tilbake.

**Samtidig arbeid.** UI-overhalingen endrer samme `index.html`. Implementasjonen bør holdes til `saveTripModal`, `importBackup`, `openTrip`, `Local` og `Cloud`, og avtales med UI-trådene før koden skrives.
