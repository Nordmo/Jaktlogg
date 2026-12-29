# Spec: Dele turer med familie og venner

## Mål

Du kan gi en annen jeger en delingskode, og turen dukker opp i loggen til den som bruker koden. De du deler med ofte, kan ligge under «Familie og venner», slik at du deler uten kode. Turen er fortsatt din, og du kan stoppe delingen når du vil.

Bygger på `egne-turer.md`, som må være ute først.

## Ikke-mål

- Ingen åpne lenker, offentlige profiler eller søk etter brukere. En delingskode virker bare for en som er innlogget.
- Ingen kopi. Mottakeren får se turen, ikke eie den.
- Ingen automatisk deling av nye turer, og ingen grupper der alle ser alt.
- Ingen kommentarer eller reaksjoner.
- Ingen skjuling av hjem, hytte eller funnsteder på en delt tur. Eieren får vite hva som deles før delingen.

## Akseptansekriterier

Tilgangen i AK1 til AK8 prøves mot ekte database og fillager, som i `egne-turer.md`.

1. **AK1 (lage kode):** Eieren kan lage en delingskode for en av sine egne turer og kopiere den. Koden virker for én person og i 7 dager. Eieren kan slette en ubrukt kode, og da virker den ikke.
2. **AK2 (bruke kode):** Når en innlogget jeger skriver inn koden, vises turen i jegerens turliste, merket med navnet på den som delte. En kode som er brukt, utløpt, slettet eller feil, gir samme melding: «Koden virker ikke. Be om en ny.»
3. **AK3 (gjetting):** Koden er tilfeldig og har minst 50 bit. Etter 10 feil på en time må brukeren vente. Koden lagres ikke i klartekst i databasen.
4. **AK4 (hva som deles):** Mottakeren ser rute, tidspunkt, vær, deltakere, notater, observasjoner med nøyaktig sted, bilder og videoer. Det står i delingsdialogen før eieren deler.
5. **AK5 (puls deles aldri):** Pulsen og den opprinnelige fila fra klokka kan ikke hentes av mottakeren, verken i appen eller direkte mot databasen.
6. **AK6 (bare se):** Mottakeren kan ikke endre, slette eller dele turen videre, og kan ikke legge til observasjoner. Det er sperret i databasen. Appen gir heller ikke mottakeren knapper for å laste ned turen eller lage video av den.
7. **AK7 (stoppe deling):** Eieren ser hvem som har tilgang til hver tur, og kan stoppe delingen med én person. Fra da av får mottakeren verken turen, observasjonene, bildene eller videoene ved nye kall. Sletter eieren turen, forsvinner den hos alle.
8. **AK8 (familie og venner):** Man legger til en person med en vennekode, som har samme regler som delingskoden. Når den er brukt, står begge i hverandres liste, og ingen turer er delt. Eieren kan så dele en tur med en eller flere fra lista uten kode. Fjernes en person, stopper all deling mellom de to, begge veier.
9. **AK9 (seksjonen):** «Familie og venner» viser personene, turene som er delt med deg, turene du deler og et felt for å bruke en kode. Den virker på telefon og stor skjerm.
10. **AK10 (egen statistikk):** Delte turer teller ikke i tallene over turlista, analysen, CSV-fila eller sikkerhetskopien til mottakeren. Mottakeren kan fjerne en delt tur fra loggen sin uten at noe skjer hos eieren.
11. **AK11 (navn):** Før første deling eller bruk av en kode velger brukeren et visningsnavn. Bare personer man deler med, har fått delt noe fra eller har i lista, kan se det. E-postadressen vises aldri til andre.
12. **AK12 (hvem ser turen):** En tur som ikke er delt, sier «Bare du har tilgang». En delt tur sier hvem som har tilgang.

## Berører

- [x] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`

## Manuelle steg

1. Før merge: Kjør oppdateringsfila i SQL Editor. Den legger bare til nye tabeller og funksjoner, så appen virker som før til merge.
2. Etter merge: Del en tur med testbrukeren, se at den vises uten puls, stopp delingen og se at den er borte.

## Åpne spørsmål

Ingen.

## Notater

- Pulsen ligger inne i sporfila i samme rad som turen (`trips.gpx`), og tilgangsregler i Postgres gjelder hele rader. Andre skal derfor aldri få leserett til `trips`. Delte turer hentes gjennom egne funksjoner som bare gir ut feltene i AK4, og sporet bygges på nytt av sted, høyde, tid og manuelle rundetrykk.
- Fillageret kan [gi ut en fil fra mellomlageret](https://supabase.com/docs/guides/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout) til innloggingen utløper, også etter at tilgangen er fjernet. Henting av delte filer må gå utenom mellomlageret for at AK7 skal holde.
- Det mottakeren allerede har sett, tatt skjermbilde av eller har lagret i nettleseren, kan ikke hentes tilbake. Delingsdialogen skal ikke love noe annet.
- Funksjonen som tar imot koden, må svare med en feil i stedet for å avbryte. Ellers rulles tellingen i AK3 tilbake.
