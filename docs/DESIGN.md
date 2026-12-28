# Design

Gjelder telefon og stor skjerm. Reglene er Martins, og designet ble godkjent 25.12.2026 etter forhåndsvisningene av [stor skjerm](https://claude.ai/artifact/9o2JvkPajWyEQnEdC9vo1D) og [telefon](https://claude.ai/artifact/Nxe6H1MMwKR5cDRbFruWX9).

## Skrift

Barlow i Regular (400) og Bold (700). Størrelsene er 14, 16, 20 og 28 px. Tall som sammenlignes, har `font-variant-numeric:tabular-nums`.

## Farger

Utseendet følger enheten (`prefers-color-scheme`). Bruk variablene, ikke fargekoder, så begge utseendene stemmer.

| Variabel | Lyst | Mørkt | Brukes til |
| --- | --- | --- | --- |
| `--flate` | `#ffffff` | `#191e1c` | Bakgrunn i paneler, dialoger og på kartknapper |
| `--tone` | `#e6eae6` | `#2d3531` | Knapper, felt, valgt rad og områder som skal skilles fra flaten |
| `--tekst` | `#1b201e` | `#eef1ee` | All tekst, og fyllet i hovedknappen |
| `--rod` | `#b92512` | `#ff8a75` | Valg i skjemaer, det som mangler, og funnet i analysen |
| `--rute` | `#d8301a` | `#d8301a` | Ruten i kartet, med hvit kant så den synes på både kart og flyfoto |

Rødt er eneste aksentfarge. Hovedknappen er fylt med tekstfargen, så rødt ikke mister betydningen.

## Rypetreff

Artene skilles med form, slik at de også kan skilles uten farge.

- Lirype er en mørk sirkel med hvit kant.
- Fjellrype er en hvit rombe med mørk kant.
- Usikker art er en grå firkant (`#8b938e`).
- Et treff som mangler detaljer, er en hvit firkant med rød kant på stor skjerm, og en rød firkant med spørsmålstegn på telefon.

## Oppsett

- Hjørnene er 8 px. Grupper skilles med luft eller tone, ikke med linjer.
- Ingen dempet sekundærtekst, etiketter over overskrifter eller pilleformer. Tekst som gjentar elementet ved siden av, tas ut.
- Telefonoppsettet gjelder når vinduet er under 820 px bredt eller under 500 px høyt.
- Knapper er minst 44 px på berøringsskjerm. Med mus er de minst 34 px.
- Tekst har minst 4,5:1 i kontrast mot flaten.
- Animasjoner bruker bare `transform` og `opacity`, og vises ikke når «Reduser bevegelse» er på.

## Tekst

- Før du legger til et element: kan det fjernes uten at brukeren mister noe? Da fjernes det. Det gjelder også taglines, undertekster og hjelpetekst som gjentar det elementet allerede sier.
- Skriv hele, naturlige setninger, aldri fragmenter som «Raskt. Enkelt. Trygt.»

## Ytelse

Innlogging og turliste skal ikke vente på kartflisene. Mål med Lighthouse på mobil før og etter større endringer. Målet er LCP på høyst 2,5 s, INP under 200 ms og CLS under 0,1.
