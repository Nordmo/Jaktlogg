# Spec: Oppflukt

## Mål

Appen heter Oppflukt og har logoen Vingen overalt der navnet vises. Å registrere en observasjon, finne fram i turene og lese analysen skal være lettere på telefon og stor skjerm, med samme data, samme beregninger og samme lagring som før. Bestilt av Martin 29.12.2026 med `Oppflukt.md`.

## Ikke-mål

- Ingen endring i lagrede feltnavn, lagringsnøkler (`hoydespor`), sikkerhetskopienes format, databasen, tilgangen eller statistikken.
- Ingen ny konto- eller passordfunksjon. Innloggingen lover ikke noe appen ikke kan.
- Ingen endring i rypemodellen, turfilmens kamera eller terrenget.
- Repoet og adressen heter fortsatt Jaktlogg.

## Akseptansekriterier

1. **AK1 (navnet):** Innloggingen, toppen av appen og begge videoene viser Vingen og «Oppflukt». Fanen i nettleseren sier hvor du er, for eksempel «Turer – Oppflukt» og «Storryggen – Oppflukt». «Høydespor» og «Jaktlogg» står ikke noe sted brukeren ser.
2. **AK2 (ikonene):** Fane-, hjemskjerm- og appikonene er de vedlagte filene, og de og manifestet publiseres sammen med appen. Manifestet har `display: browser`, slik at en app på hjemskjermen ikke får sin egen, tomme lagring på iPhone.
3. **AK3 (dataene):** Turer lagret før navnebyttet er der etterpå, og sikkerhetskopier med `app: 'hoydespor'` kan gjenopprettes. (virker som før)
4. **AK4 (språket):** En hendelse heter «observasjon» overalt, med riktig entall og flertall. «Treff» brukes bare om skudd.
5. **AK5 (registrere):** «7+» krever et nøyaktig antall. Uten tall lagres ingenting, og en melding sier hvorfor. Antall, skudd, art og miljø står først. Drakt, klokkeslett, bilde og notat ligger under «Flere detaljer», som er lukket til du åpner den eller den har innhold.
6. **AK6 (turlista):** Øverst står ryper sett, felt og distanse for turene i lista. Turene kan sorteres og søkes i, også på telefon. En tom liste har knappene «Importer tur» og «Prøv med eksempelturer».
7. **AK7 (turen):** På stor skjerm er «Ny observasjon» hovedknappen, og «Annet punkt», «Presenter» og «Lag video» ligger under «Mer», som virker med tastatur. På telefon står tallene først, så observasjonene, så opplysningene om turen. Registreringsknappen over kartet finnes bare i en åpnet tur.
8. **AK8 (analysen):** Diagrammene er gruppert i Terreng, Vær, Tid og Jakt. På telefon velges de fra én knapp, og «Filtre (n)» sier hvor mange filtre som er på, med en knapp som nullstiller. Diagrammet har akse med enhet, snittet som tall, en forklaring og en tabell med de samme tallene. Beregningene er uendret.
9. **AK9 (kartet):** I oversiktskartet samles observasjoner som ligger tett, i en gruppe med antall. Et klikk zoomer inn til den deler seg. Ligger flere på samme sted, velger du i en liste.
10. **AK10 (innlogging og lagring):** E-post, passord, «Logg inn», «Glemt passord?», «Opprett konto» og «Bruk uten innlogging» står i den rekkefølgen. «Opprett konto» sier at registreringen ikke er åpen ennå. Lokal bruk sier at turene bare lagres i denne nettleseren. En tur sier hvor den er lagret, og appen påstår ikke noe om hvem som kan se den før databasen håndhever det (`docs/specs/egne-turer.md`). Ordet «jaktlaget» finnes ikke i appen.
11. **AK11 (dialoger):** Mens en dialog er åpen, kan resten av appen ikke nås med tastatur eller skjermleser. Når den lukkes, går fokus tilbake dit det var.
12. **AK12 (begge temaene):** Fra 320 til 1440 px bredde kan ingen side rulles sidelengs, i lyst og mørkt. Rødt brukes ikke på valg som bare er en innstilling. Kontrasten er dekket av `stor-skjerm.md` AK13 og `mobil.md` AK27.
13. **AK13 (glemt passord):** Brukeren skriver e-posten sin, får en lenke, velger nytt passord og er innlogget. Svaret er det samme enten adressen har konto eller ikke. En brukt eller utløpt lenke gir en forklaring. (Samme krav som AK3 og AK4 i `docs/specs/konto.md`.)

Andre låste tester som endres, står i de reviderte kriteriene i `stor-skjerm.md`, `mobil.md`, `drakt.md`, `fit-filer.md`, `turer-fra-klokka.md`, `turfilm.md`, `rute-hale-webgl.md` og `trygg-lagring.md`. Endringene følger nye tekster og nye steder for knapper. Ingen sjekk er fjernet.

## Berører

- [ ] Databaseskjema, ny tabell eller RLS-policy (krever `supabase-oppdatering-N.sql` og README)
- [x] Innlogging eller tilgang (teksten og rekkefølgen på innloggingssiden, og «Glemt passord?»; ingen tilgangsregler endres)
- [x] Ny avhengighet (ingen nye biblioteker, bare lenker til egne ikoner og manifest)
- [x] Nøkler eller `CONFIG` (linjer ved siden av oppsettet endres, ingen nøkler)

## Manuelle steg

1. Før merge: Ingen.
2. Når som helst: Martin setter adressen til appen under Authentication, URL Configuration i Supabase. Til det er gjort, kan lenken i e-posten føre til feil side.
3. Etter merge: Martin ser over appen på iPhone.

## Åpne spørsmål

Ingen.

## Notater

Martin ba 29.12.2026 om at «Opprett konto» og «Glemt passord?» skal være med, og om at hver bruker bare skal se sine egne turer. «Bare du har tilgang» innføres når tilgangsreglene er på plass. Supabase sin innebygde e-post når bare medlemmer av Supabase-prosjektet.
