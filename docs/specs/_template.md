# Spec: <navn på funksjonen>

<!--
Kopier denne fila til docs/specs/<funksjon>.md (små bokstaver, bindestrek).
Tråden fyller den ut sammen med Martin, i en spec-PR som bare endrer docs/specs/.
Specen er godkjent når Martin har merget spec-PR-en. Slett kommentarene når specen er ferdig.
-->

## Mål

<!-- Hva skal brukeren kunne gjøre etterpå som ikke går i dag? 1–3 setninger, sett fra brukerens side. -->

## Ikke-mål

<!-- Hva denne endringen bevisst IKKE skal gjøre. Review avviser kode som gjør mer enn specen ber om. -->

- 

## Akseptansekriterier

<!--
Nummererte, testbare påstander på formen "Gitt X, når Y, så Z".
Hvert kriterium får minst én test i tests/acceptance/<funksjon>.spec.js
med kriteriets nummer først i testnavnet, f.eks. test('AK1: ...').
Testene legges til i låse-commiten «Lås akseptansetester: <funksjon>» før all kode, og skal feile der.
Et kriterium som beskriver noe som allerede virker og skal fortsette å virke, merkes «(virker som før)».
Det skal bestå også i låse-commiten.
-->

1. **AK1:** Gitt <utgangspunkt>, når <handling>, så <synlig resultat>.
2. **AK2:** Gitt …, når …, så ….

## Berører

<!--
Kryss av det som gjelder. CI-jobben pr-sjekk sammenligner implementasjons-PR-en med denne lista.
Treffer diffen et punkt som ikke er krysset av, blir jobben rød ("ikke varslet i specen").
Avkryssede treff står som varsler, og Martin godkjenner dem ved å merge.
Slettede, skippede eller svekkede tester og endringer i låste filer er alltid rødt og har ingen avkrysning.
-->

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [ ] Innlogging eller tilgang (også Edge-funksjoner)
- [ ] Ny avhengighet (CDN-bibliotek eller npm-pakke)
- [ ] Nøkler eller `CONFIG`
- [ ] Kamera, terreng eller rutetegning (se Fallgruver i CLAUDE.md)
- [ ] Reglene agenten dømmes etter: `.github/`, `.claude/`, `scripts/`, config-filer, `package.json`, `CLAUDE.md`

## Manuelle steg

<!--
Det Martin må gjøre selv, i rekkefølge rundt merge. Merge publiserer appen, så SQL som appen trenger
kjøres FØR merge. Skriv "Ingen" hvis det ikke finnes noen.
-->

1. Før merge: 
2. Etter merge: 

## Åpne spørsmål

<!-- Det tråden ikke kan avgjøre selv. Må være tomt før spec-PR-en er klar til merge. -->

- 

## Notater

<!-- Valgfritt: skisse, lenker, hvilke seksjoner i index.html som trolig endres. -->
