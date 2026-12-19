# Ordovia Next: wat de software moet doen

Dit is het werkdocument voor het hele product. Het bouwt voort op [FOUNDATION.md](FOUNDATION.md) (de gekozen basis) en beschrijft per onderdeel wat de software moet kunnen, hoe we weten dat het klaar is, en wat er al staat.

Status per eis: **✓** gebouwd · **◐** deels · **○** nog open. De status is de stand van 19 december 2026.

---

## 1. Doel en gebruikers

**Doel.** Een universeel platform waarmee een bedrijf soepeler en overzichtelijker werkt. Eén basis voor processen (BPM), kwaliteit en afspraken (QMS) en bedrijfsgegevens (ERP), zonder dat je programmeert.

**Voor wie.** Medewerkers van het mkb die geen techniek kennen, zoals Gretha van inkoop. Zij werken vaak op een telefoon of tablet, tussen andere dingen door.

**Drie soorten gebruikers.**

| Wie | Wat ze doen | Wat ze nodig hebben |
|---|---|---|
| Medewerker | Taken afhandelen, een proces starten, gegevens opzoeken | Eén duidelijke plek voor "mijn werk", korte formulieren, werkt op de telefoon |
| Key-user | Processen en registers bouwen voor de eigen afdeling | Een tekening om te slepen, geen formules nodig, kan niets kapotmaken |
| Technisch beheerder | Koppelen, importeren, formules schrijven | API, webhooks, import en export, formules overal |

De eerste twee moeten het zonder uitleg kunnen. De derde krijgt extra's, maar dwingt ze nooit op aan de rest.

## 2. Principes (gelden voor elke eis)

1. **Processen meten, nooit mensen.** Geen ranglijsten, geen scores per persoon, geen verborgen volgen.
2. **Transparant.** Alles wat de software over iemand vastlegt, kan die persoon zien en downloaden.
3. **Eén keer invoeren.** Een gegeven dat al bekend is, wordt voorgevuld en nooit opnieuw gevraagd. De volgende stap krijgt het in het afgesproken formaat.
4. **Het formulier is de stap.** Gegevens komen alleen binnen door werk te doen. Geen losse beheerformulieren of handmatige rapporten.
5. **Geen chat.** Voorkom vragen door goede velden en controles. Een correctie loopt via een pijl in het proces.
6. **Alles binnen Cloudflare.** Geen externe diensten voor opslag, login of berichten buiten dat platform.
7. **Eenvoudig boven veel.** Een sterke kern van proces, logica, formulier en gegevens. Geen reeks extra functies.

## 3. Begrippen

| Woord | Betekenis |
|---|---|
| Afdeling | Een plek in de bedrijfsboom. Ook functies en groepen zijn een soort afdeling. Eén afdeling mag meerdere bovenliggende hebben. |
| Register | Een lijst van dezelfde soort dingen met vaste velden (Machines, Leveranciers). |
| Item | Eén regel in een register (machine K2). |
| Proces | Een tekening van blokken en pijlen die beschrijft hoe iets gaat. |
| Zaak | Een proces dat nu loopt, voor één geval (de inspectie van K2 van vandaag). |
| Taak | Een stap in een zaak die op een persoon of rol wacht. |
| Blok | Eén stap in de tekening. |
| Pijl | De verbinding tussen blokken. Draagt de voorwaarde. |
| Rol | Een bundel rechten (goedkeuren, starten, bouwen). |
| Bedrijfskaart | Het overzicht van alles wat het bedrijf beschrijft, in drie lagen. |

Drie lagen: **Bouwstenen** (staan vast), **Ontwerp** (bouwt de key-user), **Uitvoering** (ontstaat vanzelf).

## 4. Eisen per onderdeel

### 4.1 Bedrijfsstructuur (wie we zijn)

| # | Eis | Status |
|---|---|---|
| S1 | Het bedrijf is één boom van afdelingen, functies en groepen, met meerdere bovenliggende per eenheid | ✓ |
| S2 | Personen horen bij één of meer afdelingen; een afdeling heeft een leidinggevende | ✓ |
| S3 | Persoon is een echt register met eigen velden (functie, telefoon, vaardigheden) naast naam, e-mail en rollen | ○ |
| S4 | Rol is een register met rechten: bouwen, goedkeuren, starten | ◐ |
| S5 | Een taak kan aan een persoon, een rol, een functie, een groep of een afdeling worden toegewezen, of aan een persoon uit een veld | ◐ (persoon, rol, leidinggevende, veld) |
| S6 | Lussen in de boom worden geweigerd; een afdeling met onderdelen of in gebruik kan niet worden verwijderd | ✓ |

### 4.2 Registers en gegevens

| # | Eis | Status |
|---|---|---|
| R1 | Een key-user maakt een register met eigen velden zonder techniek | ✓ |
| R2 | Alle items staan in één universele opslag; geen aparte tabel per register | ✓ |
| R3 | Veldtypes: tekst, lange tekst, getal, bedrag, percentage, datum, tijd, ja/nee, keuze, meerkeuze, e-mail, telefoon, link, bestand, afbeelding, scan, persoon, verwijzing, berekening, tabelregels, kopje | ◐ |
| R4 | Een veld verwijst naar één item (✓) of naar meerdere items (○) | ◐ |
| R5 | Bij elk item staan de relaties in beide richtingen: waar wijst het naartoe, wie wijst ernaar | ✓ |
| R6 | Elke wijziging van een item komt met datum, wie, en oud en nieuw in de historie | ✓ |
| R7 | Een register is verbonden aan een afdeling en toont welke processen het gebruiken | ✓ |
| R8 | Rechten per register via rollen: lezen, toevoegen, aanpassen. Leeg betekent de gewone regel | ✓ |
| R9 | Velden controleren zelf het formaat (e-mail, telefoon, verplicht, bereik) zodat de ontvanger het goed krijgt | ◐ |
| R10 | Zoeken, sorteren en filteren in elke lijst; kolommen kiezen | ◐ |
| R11 | Items importeren uit en exporteren naar een bestand (CSV of Excel) | ○ |
| R12 | Items archiveren in plaats van verwijderen als ze in gebruik zijn | ◐ |
| R13 | Scannen van een code of label om een item te openen | ✓ |

### 4.3 Processen (het blokschema)

| # | Eis | Status |
|---|---|---|
| P1 | Een proces wordt getekend op een canvas: blokken slepen, pijlen trekken door van de stip naar een ander blok | ✓ |
| P2 | Een blok openen toont zijn invoervelden en instellingen in een paneel (op de telefoon onderin) | ✓ |
| P3 | De logica zit op de pijl: voorwaarden met een eerste-die-klopt-wint-regel en een "anders"-pijl | ✓ |
| P4 | Een voorwaarde bouw je met keuzelijsten (veld, vergelijking, waarde); de formule is optioneel | ✓ |
| P5 | Blok **Start**: handmatig (✓), volgens planning (○), bij een gebeurtenis (○), vanuit een ander proces (○), met eigen invoervelden (✓) | ◐ |
| P6 | Blok **Formulier**: invoervelden, plus weergave van een item of een lijst uit een register, ook als keuzelijst | ◐ |
| P7 | Blok **Goedkeuring**: goedkeuren of afwijzen, met de uitkomst als variabele | ✓ |
| P8 | Blok **Actie**: waarde zetten en berekenen (✓); item opzoeken, aanmaken, wijzigen (✓); verwijderen, koppelen, ontkoppelen (○); webhook aanroepen (○) | ◐ |
| P9 | Blok **Herhaal**: voor elk item in een lijst een eigen binnenschema | ○ |
| P10 | Blok **Subproces**: een ander proces aanroepen met invoer en uitvoer | ○ |
| P11 | Blok **Wacht**: tot een datum, een termijn of een gebeurtenis, ook dagen of maanden | ○ |
| P12 | Blok **Einde** met een uitkomst | ✓ |
| P13 | Variabelen met een type gelden voor de hele zaak; elke waarde mag een formule zijn. Een overzicht toont ze en waar ze vandaan komen | ✓ |
| P14 | Een proces wordt gecontroleerd voor het gepubliceerd wordt: onbereikbare blokken, ontbrekende velden, lussen zonder uitweg, blokken zonder vervolg | ◐ |
| P15 | Versies: een gepubliceerde versie is onveranderlijk; een zaak blijft de versie volgen waarmee hij begon; een wijzigingsnotitie hoort bij elke versie | ✓ |
| P16 | Ongedaan maken en opnieuw in de tekening | ○ |
| P17 | Een proces proefdraaien met testgegevens voor het gepubliceerd wordt, met zichtbaar welk pad het nam | ○ |
| P18 | Sjablonen: een proces kopiëren of van een voorbeeld beginnen | ◐ |
| P19 | Een proces ziet er voor de medewerker uit als een leesbare beschrijving (handboek), automatisch uit de tekening | ✓ |

### 4.4 Uitvoering (zaken en taken)

| # | Eis | Status |
|---|---|---|
| U1 | "Mijn werk" toont één lijst met alles wat op mij wacht, met de belangrijkste eerst | ✓ |
| U2 | Een taak openen toont precies de velden van die stap, voorgevuld met wat al bekend is | ◐ |
| U3 | Een zaak onthoudt zijn gegevens, koppelingen en historie, en de versie van het proces | ✓ |
| U4 | Zaken kunnen lang wachten en overleven een herstart | ✓ |
| U5 | Een termijn per stap; een taak die langer duurt dan gepland wordt vriendelijk gemarkeerd ("wacht", niet "te laat") | ◐ |
| U6 | Escalatie helpt werk verder: een herinnering, daarna een leidinggevende of een vervanger | ○ |
| U7 | Een taak terugzetten naar een eerdere stap loopt via een getekende "correctie"-pijl, vastgelegd en per stap meetbaar | ◐ |
| U8 | Stilstaande zaken (geen geschikte pijl, ontbrekend item) worden zichtbaar gemaakt met een duidelijke reden en een manier om door te gaan | ◐ |
| U9 | Een zaak overdragen of een taak vervangen bij afwezigheid, zonder reden te hoeven geven | ○ |
| U10 | Een zaak starten vanuit een item ("start inspectie voor deze machine") | ○ |

### 4.5 Rechten

| # | Eis | Status |
|---|---|---|
| A1 | De key-user wijst toe wie in welke afdeling mag bouwen | ◐ (beheerder kan, builders zelf nog niet) |
| A2 | Bouwrechten gelden voor de afdeling en alles daaronder | ✓ |
| A3 | Gebruiksrechten per register via rollen; items hebben geen eigen rechten | ✓ |
| A4 | Wie een proces mag starten, per proces in te stellen met rollen | ✓ |
| A5 | Wat een gebruiker niet mag zien, staat nergens: niet in lijsten, niet in zoekresultaten, niet in de bedrijfskaart | ◐ |

### 4.6 Inzicht en logboek

| # | Eis | Status |
|---|---|---|
| L1 | Elke wijziging komt in een logboek met een ketting-hash, zodat achteraf aantoonbaar is dat niets is aangepast | ✓ |
| L2 | De bedrijfskaart toont wie we zijn, wat we doen en wat we hebben, met de bouwstenen erachter | ✓ |
| L3 | Procesinzicht per stap: doorlooptijd, waar het wacht, welke stappen vaak gecorrigeerd worden. Nooit per persoon | ◐ |
| L4 | "Wat Ordovia over mij weet" met download | ✓ |
| L5 | Een eenvoudig overzicht voor kwaliteitsbeheer: versies, wijzigingen, wie wat goedkeurde | ◐ |

### 4.7 Technische gebruiker en koppelingen

| # | Eis | Status |
|---|---|---|
| T1 | Formules in elke waarde, met een vaste lijst functies per groep (tekst, getal, datum, logica) | ✓ |
| T2 | Een open API om items en zaken te lezen, aan te maken en te wijzigen, met sleutels per afdeling | ○ |
| T3 | Webhooks: een blok kan een adres aanroepen; een gebeurtenis kan een proces starten | ○ |
| T4 | Import en export van registers en processen | ○ |
| T5 | Sjablonen delen tussen bedrijven | ○ later |
| T6 | Een eigen code-blok | ○ later |

### 4.8 Gebruiksgemak

| # | Eis | Status |
|---|---|---|
| G1 | Het menu heeft vijf plekken: Mijn werk, Processen, Registers, Organisatie, Bedrijfskaart | ✓ |
| G2 | Vlak en leeg: lijsten en tabellen zonder kaarten; instellingen van een item in een paneel dat je wegklikt | ◐ |
| G3 | De afdelingsboom is een filter in een lijst, geen vast menu | ✓ |
| G4 | Alles werkt op een telefoon: tikdoelen groot genoeg, juiste toetsenbord (cijfers, datum, e-mail), verzendknop altijd bereikbaar | ◐ |
| G5 | Nederlands en Engels, in gewone woorden; geen programmeertaal in de schermen | ✓ |
| G6 | Duidelijke lege toestanden en foutmeldingen die zeggen wat je nu kunt doen | ◐ |
| G7 | Een eerste keer starten leidt je door één echt voorbeeld (de proefversie) | ✓ |
| G8 | Licht en donker uiterlijk; een stevig, betrouwbaar uiterlijk, geen speelse stijl | ✓ |

## 5. Niet-functionele eisen

- **Betrouwbaarheid.** Een zaak gaat nooit verloren. Een mislukte stap laat de zaak vastlopen met een leesbare reden, niet verdwijnen.
- **Gescheiden bedrijven.** Elk bedrijf heeft zijn eigen opslag. Geen gegevens delen over bedrijven heen.
- **Snelheid.** Een scherm opent in minder dan een seconde bij normaal gebruik; lijsten tot enkele duizenden items blijven vlot.
- **Privacy.** Persoonsgegevens alleen waar nodig; inzien en downloaden door de persoon zelf; verwijdering op verzoek.
- **Toegankelijkheid.** Bediening met toetsenbord, voldoende contrast, schermlezers krijgen namen van knoppen.
- **Testbaar.** Elke bouwstap is los te testen: de data, de engine en het canvas los van elkaar.
- **Uitbreidbaar zonder breken.** Nieuwe bloktypes en veldtypes komen bij zonder bestaande processen te wijzigen. Wijzigingen aan de opslag zijn alleen toevoegend.

## 6. Bewust niet

- Chat, berichten of discussies in de software.
- Rangschikken, scoren of volgen van personen, toetsaanslagen, activiteit of afwezigheid.
- Een losse formulierbouwer naast het proces.
- Een hele reeks extra modules (agenda, CRM, boekhouding) voordat de kern sterk is. Wat een bedrijf nodig heeft, bouwt het als register en proces.
- Diensten buiten Cloudflare.

## 7. Bouwvolgorde

1. **Data** (grotendeels klaar): afdelingsboom, rechten, registers en relaties. Open: S3, R4 (meerdere items), S5, A1.
2. **Engine** (deels): blokken uitvoeren. Open: Herhaal, Subproces, Wacht en planning, acties voor verwijderen en koppelen, de start-varianten.
3. **Canvas** (grotendeels klaar): tekenen en blokken openen. Open: ongedaan maken, proefdraaien, betere automatische indeling.
4. **Uitbreiden:** API, webhooks, import en export, sjablonen.
5. **Afwerken:** vlak en leeg overal, telefoon doorlopen, lege toestanden en meldingen, toegankelijkheid.

Elke stap wordt apart getest en pas daarna op de live omgeving gezet.

## 8. Open vragen voor jou

1. **Start door planning of gebeurtenis** (P5): een proces dat elke maandag begint of bij een nieuw item. Hoort dit in de eerste versie?
2. **Persoon als register** (S3): mag de key-user eigen velden aan personen toevoegen, of houden we dat voor de beheerder?
3. **Wie ziet de bedrijfskaart** (A5): iedereen, of alleen wie bouwt?
4. **Import en export** (R11, T4): is CSV genoeg, of moet Excel ook?
5. **Prijs en pakketten:** wil je er al rekening mee houden dat sommige onderdelen (API, webhooks) later bij een duurder pakket horen?
6. **Taal:** blijft de interface tweetalig, of alleen Nederlands voor de eerste klanten?
