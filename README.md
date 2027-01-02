# Oppflukt

Privat jaktlogg i 3D: GPX-spor fra Garmin eller Strava, rypeobservasjoner, vær fra Open-Meteo og dronevideoer. Selve nettsiden er bare én fil (`index.html`) og kan ligge åpent. Turene, observasjonene og mediene ligger i din egen Supabase-database bak innlogging.

## 1. Opprett databasen (ca. 10 minutter)

1. Lag en gratis konto på [supabase.com](https://supabase.com) og trykk **New project**. Velg region Stockholm (eu-north-1), som er nærmest.
2. Åpne **SQL Editor**, lim inn hele `supabase-oppsett.sql`, og trykk **Run**.
3. Gå til **Authentication → Sign In / Providers → Email** og slå av **Allow new users to sign up**. Da kan ingen andre lage seg konto.
4. Gå til **Authentication → URL Configuration** og sett **Site URL** til adressen der appen ligger, med skråstrek til slutt. Legg den samme adressen i **Redirect URLs**. Ellers virker ikke lenken fra «Glemt passord?».
5. Gå til **Authentication → Users → Add user → Create new user**. Skriv e-post og passord og huk av **Auto Confirm User**.
6. Trykk **Connect** øverst på prosjektsiden og kopier **Project URL** (`https://xxxx.supabase.co`) og **publishable key** (`sb_publishable_...`). Begge finnes også under **Project Settings → API Keys**. Bruk ikke secret-nøkkelen (`sb_secret_...`) eller den gamle service_role-nøkkelen; de omgår alle tilgangsreglene.

## 2. Legg ut nettsiden

Den enkleste veien er GitHub Pages:

1. Lag et nytt repo på GitHub og last opp `index.html` (README og SQL-fila kan også ligge der).
2. Åpne `index.html` og fyll inn de to verdiene øverst i skriptet:
   ```js
   const CONFIG={ supabaseUrl:'https://xxxx.supabase.co', supabaseAnonKey:'sb_publishable_...' };
   ```
   Da slipper brukerne å lime dem inn selv. Publishable-nøkkelen er laget for å ligge i nettsider; dataene beskyttes av innloggingen og tilgangsreglene i SQL-fila.
3. Gå til **Settings → Pages** og velg **Source: GitHub Actions**. Workflowen `.github/workflows/check.yml` publiserer `index.html`, `manifest.webmanifest` og `ikoner/` etter hver push til `main`, men bare når alle sjekkene er grønne. Etter et par minutter ligger siden på `https://<brukernavn>.github.io/<repo>/`.

Vil du ikke fylle inn CONFIG, kan du i stedet trykke på kontoknappen øverst til høyre i appen og velge **Koble til database**. Da huskes tilkoblingen i den nettleseren.

## 3. Flere brukere

Opprett brukeren under **Authentication → Users → Add user** med et midlertidig passord, som kan byttes i appen. Hver bruker endrer bare sine egne turer, observasjoner, bilder og videoer, og ser andres bare når de er delt.

Nye turer er private. Under **Om turen → Del turen** velger eieren «Bare meg» eller «Familie og venner», eller lager en delingskode som gir én person bare den turen. Personer legges til under **kontoknappen → Familie og venner**: den ene lager en vennekode, og den andre skriver den inn. Pulsen og fila fra klokka deles aldri.

## Bruk

- **Ny tur**: velg fila fra Garmin Connect (aktivitet → tannhjul → Eksporter til TCX eller GPX) eller Strava (aktivitet → ... → Eksporter GPX). Været for selve turen og de 24 timene før hentes automatisk.
- **Rundeknappen på klokka blir observasjoner**: trykk Lap hver gang du finner rype, og eksporter turen som **TCX** fra Garmin Connect. Hvert manuelt rundetrykk blir en observasjon på riktig sted og tidspunkt, merket «Fyll ut». Automatiske runder (for eksempel hver kilometer) blir ignorert. GPX-eksporten fra Garmin tar ikke med runder eller lagrede posisjoner.
- **Ny observasjon**: trykk på knappen for å legge observasjonen der du er på tidslinjen, eller trykk lenge (høyreklikk på PC) i kartet der rypene satt. Skjemaet spør om antall fugler, skudd, art og hvor de satt, og **Flere detaljer** viser drakt og resten. På telefon flytter **Flytt** observasjonen til et annet sted. Høyde, helning, eksposisjon og vær lagres automatisk med observasjonen.
- **Annet punkt**: bilder, dronevideoer, annet vilt og notater.
- **Lag video**: en ferdig turfilm med lyd, laget på enheten din. Stedet er skjult med mindre du slår det av. Kartvideo er den gamle videoen fra kartet.
- **Turer** viser alle turer og observasjoner på ett kart, med sesongfilter og varmekart. Du kan søke i turene og sortere dem. Hver tur har sin egen adresse, og bare de som har tilgang til turen, kan åpne den.
- **Nye turer fra klokka** (bare for den som har koblet til Garmin, se under): boksen over turlisten viser turer av typen «Hike» fra denne sesongen som ikke er lagt inn ennå. **Legg inn** åpner turdialogen med fila fra klokka, med rundetrykkene som observasjoner. **Ikke jakt** skjuler turen, og **Vis skjulte turer** lar deg hente den tilbake.
- **Analyse** viser observasjoner per time etter høyde, helning, eksposisjon, vind, temperatur og tid på døgnet, korrigert for hvor lenge du faktisk gikk i hver kategori. Den viser også art etter høyde, miljø, hund mot uten hund og treffprosent. **Last ned data (CSV)** gir alle observasjonene som regneark.

## Oppdatering av en eksisterende database

Har du allerede kjørt `supabase-oppsett.sql`, kjør oppdateringene i SQL Editor i rekkefølge: `supabase-oppdatering-1.sql` (rypeobservasjoner, hund og analyse), `supabase-oppdatering-2.sql` (ping for å holde prosjektet våkent), `supabase-oppdatering-3.sql` (turer fra klokka), `supabase-oppdatering-4.sql` (drakten på rypene), `supabase-oppdatering-5.sql` (hver bruker ser bare sitt eget, og kan dele) og `supabase-oppdatering-6.sql` (deler turene som finnes fra før, med de som sto på tilgangslista). Kjør 6 rett etter 5. Alle er trygge å kjøre flere ganger, men 1 til 4 skal ikke kjøres på nytt etter nummer 5.

Nummer 5 tar vare på den gamle tilgangslista i et lukket skjema, `angre_5`. `supabase-angre-5.sql` setter tilgangen tilbake til slik den var. Oppdateringer av tilgangen angres i motsatt rekkefølge, den siste først. Er reglene endret etter nummer 5, stopper angringen uten å endre noe. Når alt virker, kan lista slettes for godt med `drop schema if exists angre_5 cascade;`, og etter det kan nummer 5 ikke angres.

## Turer fra klokka (Garmin)

Klokka synkroniserer til Garmin Connect, og funksjonen `klokke` i Supabase henter turene derfra med Garmins Personal-API, slik at de dukker opp i jaktloggen. Bare eieren av nøkkelen ser boksen. Personal-API-et er bare for egne data og ikke for kommersiell bruk.

1. Kjør `supabase-oppdatering-3.sql` i SQL Editor (står allerede i `supabase-oppsett.sql` for nye databaser).
2. Publiser funksjonen: `npx supabase functions deploy klokke --project-ref <ref>`. Bruk aldri `--no-verify-jwt`. Sjekk i Dashboard at **Verify JWT** står på for `klokke`.
3. Lag en nøkkel under [Personal API Key](https://connect.garmin.com/app/settings/personalApiToken) i Garmin Connect, med ett års varighet. Garmin tillater bare én nøkkel om gangen, og den vises bare én gang. Behandle den som et passord.
4. Finn bruker-ID-en din i Supabase under **Authentication → Users**.
5. Sett to secrets samtidig i Supabase under **Edge Functions → Secrets**: `GARMIN_API_KEY` (nøkkelen) og `GARMIN_OWNER_ID` (bruker-ID-en). Nøkkelen skal aldri ligge i repoet.
6. Åpne appen innlogget. Nye turer fra sesongen (fra 1. august) vises over turlisten.

**Nøkkelen må fornyes minst én gang i året.** Når den er utløpt, står det «Garmin-nøkkelen er utløpt eller slettet» over turlisten. Lag en ny, og bytt verdien i `GARMIN_API_KEY`.

Er ingen av Garmin-secretene satt, henter funksjonen fra [intervals.icu](https://intervals.icu) i stedet, med `INTERVALS_API_KEY` (fra **Settings → Developer Settings** der) og `INTERVALS_OWNER_EMAIL` (e-posten du logger inn i jaktloggen med).

Bruker appen et eget domene (`CNAME`), må domenet legges til i listen øverst i `supabase/functions/klokke/handler.js`.

## Lagring over flere år

Dataene slettes ikke av Supabase så lenge prosjektet finnes. To ting er likevel verdt å vite:

- **Dvale mellom sesongene.** Gratisprosjekter settes på pause etter en uke uten aktivitet. Uten pingen under ville prosjektet sovet fra vinteren til neste høst. Supabase sender e-post før det skjer, og prosjektet kan vekkes med ett klikk (Resume project) i inntil ett år. Ingen data går tapt ved pause.
- **Holdes våkent automatisk.** GitHub Actions (`.github/workflows/supabase-ping.yml`) kaller funksjonen `ping` tre ganger hver tredje time med publishable-nøkkelen fra `CONFIG`, fordi ett kall i døgnet var for lite for Supabase. Funksjonen følger med i SQL-fila (eller `supabase-oppdatering-2.sql`) og gir ingen tilgang til data. Feiler kjøringen 05:17 UTC, kommer det et ntfy-varsel. Kjøringene vises under **Actions → Hold Supabase våkent**, og kan startes for hånd der.
- **Sikkerhetskopi.** Gratisnivået har ingen automatisk sikkerhetskopi du kan hente ut. Trykk på kontoknappen og **Last ned sikkerhetskopi** etter hver sesong. Fila inneholder alle turer, spor, vær og observasjoner, men ikke bilder og videoer, så ta vare på originalene. **Gjenopprett fra sikkerhetskopi** legger turene inn igjen, også i et nytt prosjekt.

Plassbehov: en jakttur fra Garmin er typisk 0,5 til 3 MB som GPX, og databasen komprimerer tekst automatisk. Med 15 til 20 turer i året holder 500 MB i mange tiår. Det som fyller opp er bilder og dronevideoer (1 GB totalt på gratisnivået).

## Begrensninger å vite om

- Gratisnivået i Supabase tar 500 MB database, 1 GB filer og 5 GB nedlasting per måned, og maks 50 MB per fil. Dronevideoer bør kortes ned eller komprimeres før opplasting. GPX-filer tar lite plass, så hundrevis av turer går fint.
- Gratisprosjekter settes på pause etter en uke uten aktivitet. De vekkes med ett klikk i Supabase, og ingen data går tapt.
- Værdataene er modellverdier for stedet (MET Nordic 1 km for nyere turer, ERA5 for eldre), ikke målinger. Fyll inn føre og sikt selv.
