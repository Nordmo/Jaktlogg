# Spec: Dele turer med familie og venner

## Mål

På hver tur velger du om den er privat eller delt med nettverket ditt, «Familie og venner». De i nettverket ser de delte turene dine i sin egen logg, og du ser deres. En delingskode gir én tur til en jeger utenfor nettverket. Turen er fortsatt din, og du kan stoppe delingen når du vil.

Bygger på `egne-turer.md` (PR 58). De to publiseres samlet, slik at turene ikke blir private for alle i mellomtiden.

## Ikke-mål

- Ingen åpne lenker, offentlige profiler eller søk etter brukere. En kode virker bare for en som er innlogget.
- Ingen kopi. Mottakeren får se turen, ikke eie den.
- Ingen deling med bare noen av personene i nettverket. Til det brukes delingskoden.
- Ingen kommentarer eller reaksjoner.
- Ingen skjuling av hjem, hytte eller funnsteder på en delt tur. Eieren får vite hva som deles før delingen.

## Akseptansekriterier

Tilgangen i AK1 til AK9 prøves mot ekte database, som i `egne-turer.md`.

1. **AK1 (valget på turen):** Eieren velger «Bare meg» eller «Familie og venner» på hver tur, både når turen legges inn og senere. Nye turer starter som «Bare meg», også turer fra klokka, fra fil og fra en sikkerhetskopi.
2. **AK2 (nettverket):** Nettverket er bare personer eieren har lagt til og som har godtatt. Man legger til en person ved å gi vedkommende en vennekode. Når den brukes, står begge i hverandres liste. Å ha konto i appen gir ingen tilgang til andres turer.
3. **AK3 (hvem ser en delt tur):** Alle i eierens nettverk ser turer som er satt til «Familie og venner», også turer som ble delt før personen ble med. Før man gir eller bruker en vennekode, sier appen at den andre får se alle turene man deler med nettverket.
4. **AK4 (turene som finnes i dag):** Når endringen tas i bruk, er alle eksisterende turer satt til «Familie og venner», og de som står på tilgangslista i dag, står i hverandres nettverk. De ser dermed fortsatt hverandres turer, men ikke pulsen. Nye kontoer starter uten nettverk.
5. **AK5 (delingskode for én tur):** Eieren kan lage en kode for en av sine egne turer, også en som er satt til «Bare meg». Koden virker for én person og i 7 dager, og eieren kan slette den før den er brukt. Den som bruker koden, får se bare den turen og kommer ikke med i nettverket.
6. **AK6 (gjetting):** Vennekoder og delingskoder er tilfeldige og har minst 50 bit. En kode som er brukt, utløpt, slettet eller feil, gir samme melding: «Koden virker ikke. Be om en ny.» Etter 10 feil på en time må brukeren vente. Kodene lagres ikke i klartekst i databasen.
7. **AK7 (hva som deles):** Mottakeren ser rute, tidspunkt, vær, deltakere, notater, observasjoner med nøyaktig sted, bilder og videoer. Det står i appen der eieren deler. Pulsen og den opprinnelige fila fra klokka kan ikke hentes av mottakeren, verken i appen eller direkte mot databasen.
8. **AK8 (bare se):** Mottakeren kan ikke endre, slette eller dele turen videre, og kan ikke legge til observasjoner. Det er sperret i databasen. Appen gir heller ikke mottakeren knapper for å laste ned turen eller lage video av den.
9. **AK9 (stoppe deling):** Settes en tur til «Bare meg», slettes den, fjernes en person fra nettverket eller stoppes tilgangen for en som brukte en kode, får de det gjelder verken turen, observasjonene, bildene eller videoene ved nye kall. Fjernes en person, stopper delingen begge veier.
10. **AK10 (seksjonen):** «Familie og venner» viser personene, turene som er delt med deg, og et felt for å bruke en kode. Turene som er delt med deg, står også i turlista, merket med navnet på eieren. Seksjonen virker på telefon og stor skjerm.
11. **AK11 (egen statistikk):** Turer andre eier, teller ikke i tallene over turlista, analysen, CSV-fila eller sikkerhetskopien. Mottakeren kan fjerne en tur fra loggen sin uten at noe skjer hos eieren.
12. **AK12 (navn):** Før man gir eller bruker en kode, velger man et visningsnavn. Bare personer i nettverket og de man deler en tur med, kan se det. E-postadressen vises aldri til andre.
13. **AK13 (hvem ser turen):** En tur som er satt til «Bare meg» og ikke er delt med kode, sier «Bare du har tilgang». Andre turer sier hvem som har tilgang.

## Berører

- [x] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`

## Manuelle steg

Stegene i `egne-turer.md` tas samtidig, i samme omgang.

1. Før merge: Kjør SQL-en for tilgang og deling samlet i SQL Editor. Til appen er publisert, vises ikke andres turer.
2. Etter merge: Logg inn med testbrukeren og se at de delte turene vises uten puls. Sett en tur til «Bare meg» og se at den forsvinner der.

## Åpne spørsmål

Ingen.

## Notater

- Pulsen ligger inne i sporfila i samme rad som turen (`trips.gpx`), og tilgangsregler i Postgres gjelder hele rader. Andre skal derfor aldri få leserett til `trips`. Delte turer hentes gjennom egne funksjoner som bare gir ut feltene i AK7, og sporet bygges på nytt av sted, høyde, tid og manuelle rundetrykk.
- Fillageret kan [gi ut en fil fra mellomlageret](https://supabase.com/docs/guides/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout) til innloggingen utløper, også etter at tilgangen er fjernet. Henting av delte filer må gå utenom mellomlageret for at AK9 skal holde.
- Det mottakeren allerede har sett, tatt skjermbilde av eller har lagret i nettleseren, kan ikke hentes tilbake. Delingsdialogen skal ikke love noe annet.
- Funksjonen som tar imot koden, må svare med en feil i stedet for å avbryte. Ellers rulles tellingen i AK6 tilbake.
- Oppdatering 5 (PR 58) sletter tabellen `lag`. Nettverket i AK4 må derfor lages av den lista før den slettes.
