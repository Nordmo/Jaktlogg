# Spec: Opprette, gjenopprette og slette konto

## Mål

En ny jeger kan opprette konto selv når Martin åpner for det, få nytt passord uten hjelp, ta med seg dataene sine og slette kontoen.

Bygger på `egne-turer.md`. Bygges etter `deling.md`, fordi registreringen uansett ikke skal åpnes med en gang.

## Ikke-mål

- Registreringen åpnes ikke av denne specen. Lista under «Før registreringen åpnes» må være ferdig først.
- Ingen innlogging med Google, Apple eller Vipps.
- Ingen betaling.
- Ingen kobling til klokka for andre brukere. De legger inn turene som fil.

## Akseptansekriterier

1. **AK1 (stengt):** Når registreringen er stengt i Supabase, sier «Opprett konto» at den ikke er åpen, uten å vise et skjema. Når den åpnes der, vises skjemaet uten at appen må endres.
2. **AK2 (opprette):** Med e-post og passord får den nye brukeren en e-post med en lenke, og kontoen virker først når lenken er brukt. Den nye loggen er tom.
3. **AK3 (glemt passord):** Brukeren skriver e-posten sin, får en lenke, velger nytt passord og er innlogget. En utløpt eller brukt lenke gir en forklaring og mulighet til å be om en ny.
4. **AK4 (røper ingenting):** Både «Opprett konto» og «Glemt passord?» gir samme melding enten e-postadressen har konto eller ikke.
5. **AK5 (puls er et valg):** En ny konto lagrer ikke puls. Pulsen tas ut av fila før turen lagres, og appen virker ellers som før. Brukeren kan slå på «Lagre puls» etter å ha fått vite hva den brukes til. Slås den av igjen, kan brukeren samtidig slette pulsen fra turene som er lagret. Kontoer fra før denne endringen beholder pulsen til eieren velger noe annet.
6. **AK6 (ta med dataene):** Brukeren kan laste ned alle egne turer, spor, observasjoner, bilder og videoer.
7. **AK7 (slette konto):** Brukeren kan slette kontoen etter å ha skrevet passordet på nytt. Da slettes turer, observasjoner, filer, delinger, koder, navn og selve innloggingen, og turene forsvinner hos dem de var delt med. Stopper slettingen underveis, kan den startes på nytt. Ingen kan slette en annens konto. Prøves mot ekte database og fillager.
8. **AK8 (virker som før):** Eksisterende brukere logger inn og bytter passord som i dag, og lokal bruk uten konto virker.

## Berører

- [x] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`

## Manuelle steg

1. Før merge: Kjør oppdateringsfila i SQL Editor.
2. Før merge: Legg inn adressen til appen under Authentication → URL Configuration, så lenkene i e-postene går til riktig sted.
3. Etter merge: Prøv «Glemt passord?» med egen konto.

### Før registreringen åpnes

Dette er ikke en del av implementasjonen, men må være på plass før «Allow new users to sign up» slås på.

1. En egen e-posttjeneste. Supabase sin innebygde [sender bare til medlemmer av prosjektet og høyst to e-poster i timen](https://supabase.com/docs/guides/auth/auth-smtp), så verken registrering eller glemt passord virker for andre uten.
2. Personvernerklæring og databehandleravtale med Supabase. Martin blir ansvarlig for dataene til andre brukere.
3. Sikkerhetskopi av databasen, som gratisnivået ikke har.
4. Sperre mot roboter og en grense for hvor mye hver bruker kan lagre. Dette får en egen spec, fordi robotsperren er en ny tjeneste i appen.

## Åpne spørsmål

Ingen.

## Notater

- PR 54 legger inn knappene «Opprett konto» og «Glemt passord?». Det som allerede virker derfra, beholdes, og kriteriene her gjelder resultatet.
- AK4 gjelder også for den som kaller Supabase direkte. Reviewen av PR 54 fant at «Glemt passord?» da kan svare 400 eller 429 bare når adressen har en konto. Det må løses eller avklares med Martin før registreringen åpnes.
- Filene må slettes gjennom fillageret før brukeren slettes. Å slette radene i databasen fjerner ikke selve filene.
