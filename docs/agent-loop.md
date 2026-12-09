# Hvorfor vaktene finnes

Selve arbeidsflyten står i `CLAUDE.md` under «Slik jobber vi». Denne fila forklarer hvorfor reglene der finnes, slik at ingen rydder dem bort fordi de ser tungvinte ut.

Jaktlogg hadde fra oktober til desember 2026 en agent-loop der én Claude Code-økt i terminalen gikk fra spec til merge alene, med `/ship`, Stop-vakt, lokale hooks, reviewer-subagent, auto-merge og varsling. I desember 2026 ble den erstattet av tråder i et Claude-prosjekt, der en koordinator fordeler arbeidet og Martin merger selv. Orkestreringen ble fjernet. Vaktene ble flyttet til CI, fordi problemene de løser ikke forsvinner med en koordinator: koordinatoren er samme type modell som skriver koden.

## Seks grunner, og hva som løser dem i dag

1. **Billige sjekker først.** Lint, tester og hemmelighetssøk er raske og gratis, og skal være grønne før noen bruker tid på review. I dag: `npm run check` lokalt og i CI, og CI er fasiten.
2. **Frisk kontekst ser det den som skrev koden har vent seg til.** Modellen sjekker eget arbeid godt, men innenfor sine egne antakelser. I dag: uavhengig review i en egen tråd med `docs/review.md` som instruks, påkrevd der en feil lekker data, ikke kan angres eller svekker vaktene (tilgang, database, nøkler, avhengigheter, låste tester og reglene selv), og valgfri ellers. En obligatorisk ekstra agent på hver endring koster mer enn den finner.
3. **Uten spec har ingen noe å sjekke mot.** Tester skrevet av samme agent beviser bare at koden er enig med seg selv. I dag: akseptansekriterier i en spec som Martin godkjenner ved å merge spec-PR-en, før koden skrives.
4. **Grenser avgjøres av faste regler, resten av skjønn.** Hva som er risikabelt, skal ikke avhenge av agentens vurdering i øyeblikket, men hvordan oppgaven løses, skal den avgjøre selv. I dag: sjekklista for full spec i `CLAUDE.md`, og `pr-sjekk` i CI, som gjør PR-en rød når diffen treffer tilgang, database eller nøkler uten spec, eller treffer noe specen ikke krysset av for.
5. **Den raskeste veien til grønt er å svekke testen.** I dag: akseptansetestene låses i en egen commit før koden, `pr-sjekk` stopper endringer etter låsen, og skippede, slettede eller svekkede tester er alltid rødt.
6. **Merge er ikke slutten.** Uten overvåking vet ingen at noe gikk galt før en bruker sier fra. I dag: `deploy` publiserer bare etter grønne sjekker, og jobben `varsel` sender push når `main` er rød eller publiseringen feiler. Feilovervåking i nettleseren (for eksempel Sentry) står i produktplanen.

## Det som ble fjernet, og hvorfor

- **`/ship`, auto-merge og varsling fra økten:** tråden svarer Martin selv, og Martin merger, fordi merge publiserer appen.
- **Stop-vakten:** CI er fasiten. Lokalt kjørte den hele suiten etter hvert svar, også etter merge.
- **Låsen som lokal hook (`protect-paths.js`):** den spurte Martin i terminalen, noe ingen kan svare på i en sky-tråd. Låsen håndheves nå av `pr-sjekk`.
- **Merge-vakten (`guard-merge.js`):** den stoppet ikke merge via `gh api`. Den ekte porten er regelen på `main` om påkrevde sjekker.
- **Tre review-runder med JSON-dom:** ingen port leser dommen maskinelt lenger. Én runde, og funnene rettes i implementasjonstråden.
- **Obligatorisk review på hver full spec (desember 2026):** en full spec kan skyldes størrelse alene, som mobilversjonen. Review kreves nå etter hva endringen rører, ikke hvilket spor den går på. Se «Slik jobber vi» i `CLAUDE.md`.
