# Spec: Varsel når Supabase-pingen uteblir

## Mål

Martin får push på telefonen (ntfy) når det har gått mer enn 48 timer uten en vellykket Supabase-ping. I dag varsles han bare når pingen kjører og feiler. Starter den ikke i det hele tatt, slik den første planlagte kjøringen 9. desember 2026 ikke gjorde, merker ingen noe før Supabase setter prosjektet på pause etter en uke.

**Endret 15. desember 2026.** Supabase varslet samme dag at prosjektet ville bli satt på pause for lite aktivitet, selv om pingen hadde lyktes hver dag fra 10. til 14. desember (ett kall til `rpc/ping` per dag). Supabase skriver at «noen få forespørsler til databasen hver dag» vanligvis er nok, så ett kall i døgnet er for lite. Pingen går derfor nå åtte ganger i døgnet med tre kall hver gang (AK6 til AK8).

## Ikke-mål

- Ingen ekstern overvåkingstjeneste, ny konto eller ny secret. Varselet bruker samme secret `NTFY_TOPIC` som de andre varslene.
- Ingen endring i databasen. Pingen kaller fortsatt bare `rpc/ping`, så Martin trenger ikke kjøre SQL.
- Ingen endring i appen (`index.html`), databasen eller `check.yml`.
- Vakten fanger ikke at hele GitHub Actions er nede eller at Actions er slått av for repoet. Da går heller ingen andre varsler.

## Akseptansekriterier

Testene ligger i `tests/acceptance/supabase-ping-vakt.spec.js`. Logikken ligger i `scripts/ping-vakt.js`, som leser svaret fra `GET /repos/{repo}/actions/workflows/supabase-ping.yml/runs?status=success&per_page=1` på stdin. Testene kjører skriptet med laget JSON og et fast «nå» (miljøvariabelen `NAA`, ISO-tid), og leser workflow-filene som tekst.

1. **AK1:** Gitt at siste vellykkede kjøring av pingen (uansett hendelse: tidsplan, manuell eller PR) startet for mindre enn 48 timer siden, når vakten kjører, så avslutter skriptet med kode 0 og skriver når siste vellykkede ping var og hvor mange timer siden det er.
2. **AK2:** Gitt at siste vellykkede kjøring startet for mer enn 48 timer siden, eller at det ikke finnes noen vellykket kjøring, når vakten kjører, så avslutter skriptet med kode 1 og en melding som sier hvor lenge siden det er (eller at ingen finnes).
3. **AK3:** Gitt at stdin ikke er gyldig JSON eller mangler `workflow_runs`, så avslutter skriptet med kode 1. En vakt som ikke får sjekket, varsler i stedet for å tie.
4. **AK4:** `.github/workflows/supabase-ping-vakt.yml` finnes og
    - har en tidsplan (`schedule`) som ligger minst 6 timer fra den daglige pingen (`17 5 * * *`, den første tidsplanen i `supabase-ping.yml`), og ikke på hel time,
    - kan startes manuelt (`workflow_dispatch`),
    - sender det GitHub API-et svarer gjennom `node scripts/ping-vakt.js`,
    - har en ntfy-jobb som kjører når vakten feiler, uansett om den ble startet av tidsplanen eller manuelt, og som leser emnet fra `secrets.NTFY_TOPIC` og lenker til ping-workflowen,
    - har ikke flere tillatelser enn `contents: read` og `actions: write`.
5. **AK5:** Vakten slår på tidsplanen både for seg selv og for `supabase-ping.yml` (`.../enable`) hver gang den kjører fra tidsplanen. `supabase-ping.yml` slår på vakten på samme måte. Én av dem som fortsatt kjører, holder da begge i gang mot GitHubs 60-dagersgrense.
6. **AK6:** `supabase-ping.yml` har tidsplanene `17 5 * * *` (den daglige, først) og `17 2,8,11,14,17,20,23 * * *`, til sammen åtte kjøringer i døgnet, hver tredje time.
7. **AK7:** Gitt at Supabase svarer `1` på `rpc/ping`, når steget «Ping Supabase» kjører, så kaller det `rpc/ping` minst tre ganger og avslutter med kode 0. Gitt at Supabase ikke svarer `1`, så avslutter steget med kode 1 etter forsøkene. Testen kjører steget fra workflow-fila med en falsk `curl` og `sleep`.
8. **AK8:** Varseljobben i `supabase-ping.yml` kjører bare når den daglige kjøringen (`17 5 * * *`) feiler, ikke de sju andre. Martin får da høyst ett push i døgnet fra pingen når Supabase er nede.

## Berører

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [ ] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [x] Nøkler eller `CONFIG`
- [ ] Kamera, terreng eller rutetegning (se Fallgruver i CLAUDE.md)
- [x] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`

## Manuelle steg

1. Før merge: ingen. `NTFY_TOPIC` finnes allerede som secret.
2. Etter merge: Start «Vakt for Supabase-ping» én gang med «Run workflow» under Actions og se at den blir grønn uten varsel.

Endringen 15. desember 2026 (AK6 til AK8) har ingen manuelle steg. Tråden starter pingen for hånd etter merge og ser at den blir grønn.

## Åpne spørsmål

## Notater

**Tidspunkter.** Pingen går 05:17 UTC. Vakten foreslås 17:47 UTC, tolv timer etter. Uteblir én ping, er siste vellykkede ping 36,5 timer gammel når vakten kjører, og ingen varsel går. Én tapt dag er ufarlig, siden Supabase pauser først etter rundt sju dager. Uteblir to på rad, er den 60,5 timer gammel, og varselet går samme kveld, rundt 18:47 norsk tid. Varselet gjentas hver kveld til en ping lykkes.

**Hvorfor alle hendelser teller.** En manuell kjøring eller en PR-kjøring pinger Supabase like mye som en planlagt, så prosjektet holdes våkent uansett. Ulempen er at en manuell kjøring kan skyve varselet om en død tidsplan inntil 48 timer. Det er akseptabelt, siden en manuell kjøring også holder Supabase våkent.

**Svakhet.** Vakten er selv en tidsplan i GitHub Actions. Den fanger at pingen ikke starter, men ikke at begge tidsplanene uteblir samtidig i to døgn. To uavhengige tidsplaner på ulike tidspunkter som begge uteblir så lenge, er lite sannsynlig. En ekstern dødmannsbryter (f.eks. healthchecks.io) ble vurdert og valgt bort 9. desember 2026, fordi den krever ny konto og ny secret.

**Hvorfor åtte ganger i døgnet (15. desember 2026).** Supabase oppgir ikke nøyaktig hva som teller som aktivitet, bare at noen få forespørsler til databasen hver dag vanligvis er nok. Andre som pinget én gang i døgnet, fikk samme varsel. Åtte kjøringer med tre kall gir rundt 24 forespørsler i døgnet. Hyppigere kjøringer gjør også GitHubs forsinkelser (opptil rundt 13 timer målt i desember) mindre farlige. Kjøringene er gratis i et offentlig repo.

**Hvis varselet kommer igjen.** Neste steg er at pingen leser en ekte tabell i stedet for `select 1`. Det krever en SQL-endring som Martin må kjøre, og en vurdering av hva anonyme kall da får se. Det er bevisst holdt utenfor denne endringen.

**Utkast til workflow** (endelig form avgjøres i implementasjons-PR-en):

```yaml
on:
  schedule:
    - cron: '47 17 * * *'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  vakt:
    permissions: { contents: read, actions: write }
    steps:
      - uses: actions/checkout@<samme sha som i supabase-ping.yml>
      - run: gh api "repos/$REPO/actions/workflows/supabase-ping.yml/runs?status=success&per_page=1" | node scripts/ping-vakt.js
      - if: always() && github.event_name == 'schedule'
        run: |   # slå på begge tidsplanene
          gh api -X PUT ".../supabase-ping-vakt.yml/enable"; gh api -X PUT ".../supabase-ping.yml/enable"
  varsel:
    needs: vakt
    if: failure()
```
