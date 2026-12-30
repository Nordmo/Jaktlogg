# Design

Produktet heter **Oppflukt**, og logoen er **Vingen**. Begge ble endelig bestemt av Martin 29.12.2026, og logoen skal ikke tegnes om.

Gjelder telefon og stor skjerm. Reglene er Martins, og designet ble godkjent 25.12.2026 etter forhåndsvisningene av [stor skjerm](https://claude.ai/artifact/9o2JvkPajWyEQnEdC9vo1D) og [telefon](https://claude.ai/artifact/Nxe6H1MMwKR5cDRbFruWX9).

## Logo

Symbolet er `#vingen` i `index.html` (`<svg class="vinge"><use href="#vingen"/></svg>`), og navnet står ved siden av i Barlow Bold. Symbolet er 1,2 ganger så høyt som skriften, og avstanden er 8 px. Fargen er alltid tekstfargen, aldri rødt. I film og kartvideo tegner `tegnLogo()` det samme. Ikonene for nettleser og hjemskjerm ligger i `ikoner/`.

## Skrift

Barlow i Regular (400) og Bold (700). Størrelsene er 14, 16, 20 og 28 px (`--liten`, `--brod`, `--tittel`, `--stor`), skrevet i `rem` så de følger tekststørrelsen i nettleseren. Tall som sammenlignes, har `font-variant-numeric:tabular-nums`.

## Farger

Utseendet følger enheten (`prefers-color-scheme`). Bruk variablene, ikke fargekoder, så begge utseendene stemmer.

| Variabel | Lyst | Mørkt | Brukes til |
| --- | --- | --- | --- |
| `--flate` | `#ffffff` | `#1b201e` | Bakgrunn i paneler, dialoger og på kartknapper |
| `--tone` | `#e6eae6` | `#2b3530` | Knapper, felt, valgt rad og områder som skal skilles fra flaten |
| `--tekst` | `#1b201e` | `#ffffff` | All tekst, og fyllet i hovedknappen og i valgte fliser |
| `--dempet` | `#515b56` | `#c1cbc5` | Bare datoer, enheter og opplysninger under et tall eller et navn |
| `--linje` | `#cdd4ce` | `#44514a` | Bare mellom turene i lista og mellom rader i tabeller |
| `--rod` | `#b92512` | `#ff8a75` | Svar i observasjonsskjemaet, det som mangler, feil, siden du er på i menyen på telefon, og funnet i analysen |
| `--rute` | `#d8301a` | `#d8301a` | Ruten i kartet, med hvit kant så den synes på både kart og flyfoto |

Rødt er eneste aksentfarge. Hovedknappen er fylt med tekstfargen, så rødt ikke mister betydningen. Valg som ikke er data (kartlag, kamera, filtre, format), har lys flate i en `.seg` eller mørkt fyll som flis, aldri rødt.

## Observasjoner

Artene skilles med form, slik at de også kan skilles uten farge.

- Lirype er en mørk sirkel med hvit kant.
- Fjellrype er en hvit rombe med mørk kant.
- Usikker art er en grå firkant (`#8b938e`).
- En observasjon som mangler detaljer, er en hvit firkant med rød kant på stor skjerm, og en rød firkant med spørsmålstegn på telefon.
- Når kartet er zoomet ut, samles observasjoner som ligger tett, i en hvit lapp med antallet («4 obs.»).

## Oppsett

- Hjørnene er 8 px. Grupper skilles med luft eller tone. Linjer brukes bare mellom like rader.
- Avstandene er 4, 8, 12, 16, 24 og 32 px.
- Ingen dempet brødtekst, etiketter over overskrifter eller pilleformer. Tekst som gjentar elementet ved siden av, tas ut.
- Telefonoppsettet gjelder når vinduet er under 820 px bredt eller under 500 px høyt.
- Knapper er minst 44 px på berøringsskjerm, og 52 px i observasjonsskjemaet på telefon. Med mus er de minst 34 px.
- Tekst har minst 4,5:1 i kontrast mot flaten.
- Animasjoner bruker bare `transform` og `opacity`, og vises ikke når «Reduser bevegelse» er på.

## Tekst

- En **observasjon** er én hendelse der det ble sett fugl, uansett hvor mange. **Ryper sett** er antall fugler, **felt** er antall felt, og **treff** brukes bare om skudd (Traff, Bom, Skjøt ikke). Bruk `obsTekst(n)` for antall, så entall og flertall blir riktig.
- Høyde skrives «429 moh.» og opplysninger på rad skilles med « · ».
- Før du legger til et element: kan det fjernes uten at brukeren mister noe? Da fjernes det. Det gjelder også taglines, undertekster og hjelpetekst som gjentar det elementet allerede sier.
- Skriv hele, naturlige setninger, aldri fragmenter som «Raskt. Enkelt. Trygt.»

## Ytelse

Innlogging og turliste skal ikke vente på kartflisene. Mål med Lighthouse på mobil før og etter større endringer. Målet er LCP på høyst 2,5 s, INP under 200 ms og CLS under 0,1.
