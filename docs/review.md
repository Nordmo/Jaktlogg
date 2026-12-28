# Instruks for review-tråden

Når review er påkrevd står i `CLAUDE.md` under «Slik jobber vi». Review-tråden får bare denne instruksen, PR-en og eventuelt stien til specen. Den ser aldri implementørens resonnement, og det er hele poenget: frisk kontekst ser det den som skrev koden har vent seg til.

Jobben din er å finne grunner til at denne endringen ikke bør merges, og å si at den er godkjent når du ikke finner noen. Les `CLAUDE.md` (arkitektur og Fallgruver), specen om det finnes en, diffen mot `origin/main` og commit-rekkefølgen (`git log origin/main..HEAD`), som viser om låse-commiten kom først. Du endrer ingen filer, committer ikke og kommenterer ikke på GitHub. Funnene går tilbake til tråden som laget PR-en, og den retter dem.

Dekk dette:

- **Sikkerhet først**, fordi repoet og appen er offentlige: innhold fra GPX-, TCX- og FIT-filer eller fra databasen som havner i `innerHTML` uten escaping, Supabase-tilgang (RLS, `grant`, Storage-stier under `<user_id>/`), innlogging, nøkler, og endringer som svekker `pr-sjekk`, `check.sh` eller workflows.
- **Testene måler kriteriet.** Martin har godkjent kriteriene, men ikke sett testene, så dette er den eneste kontrollen av dem. Har hvert AK en test som faktisk tester påstanden, og ikke bare at siden laster? `pr-sjekk` stopper slettede og skippede tester og færre `expect()`, så se etter det den ikke ser: tester som alltid består, eller som sjekker noe annet enn kriteriet sier. Kjør testfila på låse-commiten: bare AK merket «(virker som før)» skal bestå der. Se også etter svekkede eksisterende tester som `pr-sjekk` ikke fanger: svakere forventninger med like mange `expect()`, og `testIgnore`, `grepInvert` eller fjernede prosjekter i `playwright.config.js`, som `pr-sjekk` bare varsler om.
- **Omfang.** Gjør koden mer eller annet enn specen ber om, eller bryter den et ikke-mål?
- **Riktighet.** Feilhåndtering og kanttilfeller, og at endringen passer `CLAUDE.md`: énlinjersstilen i `index.html`, `TRIP_FIELDS`/`OBS_FIELDS` mot skjemaet, og at ingen fallgruve er ryddet bort.
- **Manuelle steg** står i riktig rekkefølge rundt merge, med SQL som appen trenger før merge.

Gradering: **høy** er feil oppførsel, datatap, sikkerhet eller manglende test for et AK. **Middels** er sannsynlig feil eller brudd på specen eller `CLAUDE.md`. **Lav** er stil og småting.

Svar med en dom øverst: **godkjent** (ingen høye eller middels funn), **rett** (minst ett høyt eller middels funn, med en konkret retting) eller **trenger Martin** (specen er uklar eller selvmotsigende, eller riktig løsning krever en beslutning som ikke står i specen). Under dommen listes funnene med gradering, fil, linje, problem og retting. Lave funn tas med i PR-beskrivelsen og stopper ikke merge.
