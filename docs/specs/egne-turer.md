# Spec: Bare du ser turene dine

## Mål

Hver bruker ser og endrer bare sine egne turer, observasjoner, bilder og videoer. I dag kan alle med konto i tabellen `lag` lese alt, også ruter, puls og nøyaktige funnsteder. Dette er første av tre specer. `deling.md` og `konto.md` bygger på den.

## Ikke-mål

- Ingen deling. Den kommer i `deling.md`.
- Ingen registrering. Nye kontoer lages fortsatt for hånd i Supabase.
- Ingen kobling til klokka for andre enn Martin. Funksjonen `klokke` er allerede bundet til bruker-ID-en hans.
- Tidligere specer og testnavn som sier «laget» eller «lagkamerat», skrives ikke om når oppførselen er den samme.

## Akseptansekriterier

AK1 til AK6 prøves mot en ekte Postgres-database med Supabase sine roller og fillager, ikke mot falske svar. «Direkte mot databasen» betyr et kall med brukerens egen innlogging, utenom appen.

1. **AK1 (lese):** Gitt to brukere med hver sin tur, observasjon, bildefil og skjulte klokketur, når den ene henter alt direkte mot databasen og fillageret, så får brukeren bare sitt eget. Det gjelder også når den andres ID eller filsti er kjent.
2. **AK2 (skrive):** Ingen kan endre eller slette det en annen eier, legge en observasjon på en annens tur, gi en rad en annen eier eller laste opp til en annens mappe.
3. **AK3 (utlogget):** Uten innlogging får man verken lese eller skrive noe.
4. **AK4 (ingenting forsvinner):** Gitt en database slik den er i dag, når oppdateringen kjøres, så har eieren nøyaktig de samme turene, observasjonene og filene som før, og kan redigere og slette dem.
5. **AK5 (trygg oppdatering):** Oppdateringen skjer i sin helhet eller ikke i det hele tatt, og kan kjøres flere ganger. Finnes det en observasjon på en annens tur, eller en fil utenfor eierens mappe, stopper den uten å endre noe og sier hvor mange det gjelder. Tabellen `lag` og funksjonen `er_i_laget()` er borte etterpå. En ny database fra `supabase-oppsett.sql` får de samme tilgangsreglene som en oppdatert.
6. **AK6 (vakten):** Testene av tilgangen kjører på hver PR. Åpnes lesetilgangen til turer, observasjoner eller filer for alle innloggede, blir de røde.
7. **AK7 (teksten i appen):** En innlogget brukers tur sier «Bare du har tilgang». «Alle i jaktlaget», «Lagt inn av en annen», «jaktkameratene» og teksten om å legge observasjoner på andres turer finnes ikke i appen eller i README. Analysen sier «du» i stedet for «dere».
8. **AK8 (adressen til en tur):** Åpner en bruker adressen til en annens tur, vises turlista med samme melding som når turen ikke finnes.

Låste tester som må endres:

- `drakt.spec.js` AK9 krever ordrett dagens regler for observasjoner, der alle i `lag` leser alt. Kriteriet i `drakt.md` er endret i samme PR som denne specen.
- `oppflukt.spec.js` AK10 hvis den fortsatt låser en tekst om hvem som ser turen når PR 54 er merget. Da endres `oppflukt.md` i en egen spec-PR.

## Berører

- [x] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (også Edge-funksjoner)
- [x] Ny avhengighet (bare til testene, hvis en lokal Supabase trenger det)
- [ ] Nøkler eller `CONFIG`

## Manuelle steg

SQL-en strammer bare inn og virker med appen slik den er i dag. Derfor kan den kjøres før merge.

1. Før merge: Sjekk i Supabase under Authentication → Sign In / Providers at «Allow new users to sign up» er av. Når `lag` er borte, er det denne bryteren som avgjør hvem som får konto.
2. Før merge: Last ned en sikkerhetskopi fra kontomenyen i appen. Den har ikke med bilder og videoer.
3. Før merge: Kjør oppdateringsfila i SQL Editor. Stopper den med en melding, send meldingen til tråden.
4. Før merge: Logg inn med egen konto og se at alle turene er der. Logg inn med testbrukeren og se at ingen av turene dine vises.
5. Etter merge: Ingen.

Å angre krever ny SQL, ikke bare `git revert`. PR-en skal ha den klar.

## Åpne spørsmål

Ingen.

## Notater

- Appen henter filer med innlogging og ikke med signerte lenker, så fillageret sjekker tilgangen ved nye nedlastinger.
- Testdatabasen skal kunne brukes videre av `deling.md` og `konto.md`.
