# Ordovia Next: wat de software moet doen (de basis)

Eerst alleen de basis. Alles wat hier niet staat, wacht (zie onderaan). Status per eis: **✓** gebouwd · **◐** deels · **○** open. Stand 19 december 2026.

## De kern in één zin

Je bouwt een **procedure** als blokschema, elk blok kan een **webformulier** zijn dat je zelf opmaakt, **actieblokken** passen automatisch gegevens in een **register** aan, en bestanden staan in een **mappenstructuur** die formulieren en procedures kunnen gebruiken.

Voor wie: medewerkers van het mkb zonder techniek (Gretha van inkoop), vaak op een telefoon. Een key-user bouwt, de rest gebruikt.

Principes die altijd gelden: processen meten, nooit mensen. Eén keer invoeren. Het formulier is de stap, geen losse beheerformulieren. Geen chat. Alles binnen Cloudflare. Eenvoudig boven veel.

## Besluiten (19 december 2026)

- **Open source waar het kan.** We bouwen geen losse wielen opnieuw; elke bibliotheek moet een permissieve licentie hebben (MIT, BSD, Apache) en moet in de browser draaien.
- **Formulieren bouw je met slepen,** zoals in Google Sites: je voegt een element toe aan een pagina en schuift het op zijn plaats.
- **Sjablonen:** formulieren kunnen sjabloon zijn, en later maken we automatisch documenten uit de ingevulde gegevens.
- **Eén database.** De key-user bepaalt wie ziet en bewerkt, per afdeling of functie. Afdeling en functie zijn eigenschappen van de medewerker.
- **Een start van een procedure is een run.** Elke procedure heeft zo een tabel met een rij per run, met een zoekbalk boven elke kolom. Het woord "zaak" wordt "run".
- **Voorbeelden zijn echt:** meerdere stappen, logica en formulieren die de juiste informatie in het juiste formaat op de juiste plek brengen. Geen "taak, einde".

## 1. Procedures bouwen (blokschema)

| # | Eis | Status |
|---|---|---|
| P1 | Een procedure teken je als blokken en pijlen op een canvas: blokken slepen, pijlen trekken | ✓ |
| P2 | Het blokschema legt drie dingen vast: de **volgorde**, de **logica** (op de pijl) en **bij wie het terechtkomt** (in het blok) | ✓ |
| P3 | Logica op de pijl: voorwaarden die je met keuzelijsten bouwt, de eerste die klopt wint, een "anders"-pijl als standaard | ✓ |
| P4 | Bij wie: een persoon, een rol, de leidinggevende, de starter of een persoon uit een eerder veld | ✓ |
| P5 | Klikken op een blok toont zijn instellingen; bij een formulierblok opent daar de formuliereditor op het hele scherm | ✓ |
| P6 | Een procedure controleert zichzelf voor publicatie (blok zonder vervolg, ontbrekend veld, onbekende variabele) | ✓ |
| P7 | Gepubliceerde versies zijn onveranderlijk; een lopende zaak blijft zijn eigen versie volgen | ✓ |
| P8 | Een procedure uitvoeren: starten, taken in "mijn werk", afhandelen, doorsturen volgens de pijlen, afronden | ✓ |
| P12 | Elke procedure heeft een tabel van runs: een rij per run, een kolom per belangrijke variabele, met een zoekbalk boven elke kolom en sorteren | ◐ (lijst van zaken per proces, nog zonder filter per kolom) |
| P9 | Variabelen: alles wat een formulier invult is een variabele die later in pijlen, formulieren en acties bruikbaar is; een overzicht toont ze | ✓ |
| P10 | Een procedure proefdraaien met testgegevens, met zichtbaar welk pad het nam | ○ |
| P11 | Ongedaan maken in de tekening | ○ |

## 2. Blokken

| # | Blok | Wat het doet | Status |
|---|---|---|---|
| B1 | Start | Begin met een formulier dat de starter invult | ✓ |
| B2 | Formulier (taak) | Iemand vult een webformulier in | ✓ |
| B3 | Goedkeuring | Formulier met goedkeuren of afwijzen; de uitkomst is een variabele | ✓ |
| B4 | Actie: register | Een item opzoeken, aanmaken of wijzigen, automatisch | ✓ |
| B5 | Actie: rekenen | Een variabele zetten met een formule | ✓ |
| B6 | Actie: register, aanvullend | Een item verwijderen, een veld op meerdere items zetten | ○ |
| B7 | Einde | Met een uitkomst | ✓ |

Herhalen, subprocessen, wachten en een planning komen later.

## 3. Webformulieren (de formuliereditor)

Het formulier is het blok: er is geen aparte formulierbouwer. De editor lijkt op een eenvoudige WYSIWYG-pagina: je ziet het formulier zoals de invuller het ziet.

| # | Eis | Status |
|---|---|---|
| F1 | Je bouwt het formulier visueel met slepen: elementen uit een lijst op het formulier laten vallen, verplaatsen, een voorbeeld zien. Het voelt als Google Sites | ◐ (slepen, tikken om toe te voegen, verplaatsen en bewerken in het formulier zelf werken; rijen en kolommen alleen via halve breedte) |
| F12 | Een formulier is als sjabloon te bewaren en opnieuw te gebruiken | ○ |
| F13 | Uit de ingevulde gegevens een document maken (Word of pdf) volgens een sjabloon, automatisch als actie in een procedure | ○ later |
| F2 | Invoer: tekst, lange tekst, getal, bedrag, datum, e-mail, telefoon, keuzelijst, keuzerondjes, vinkjes, ja/nee, persoon, register, scan, berekening; later bestand, afbeelding, tijd, handtekening | ◐ (bestand, afbeelding, tijd en handtekening ontbreken) |
| F3 | Opmaak: kopjes, uitleg, kolommen naast elkaar | ◐ (kopje, uitlegblok, halve breedte; scheidingslijn ontbreekt) |
| F4 | Zichtbaarheid: een element toont alleen als een voorwaarde klopt | ✓ |
| F5 | Invulbaarheid: een element is alleen te bewerken als een voorwaarde klopt, anders alleen lezen | ◐ (in het formulier werkt het; de server dwingt het nog niet af) |
| F6 | Verplicht, formaat- en bereikcontrole met een eigen foutmelding, zodat de ontvanger het goed krijgt | ✓ (nu ook e-mail, telefoon, bedrag) |
| F7 | De uitkomsten van de procedure zijn variabelen in het formulier: je toont ze als tekst of gebruikt ze in een voorwaarde en in een berekening | ◐ (berekening ✓, tonen in de tekst ○) |
| F8 | Gegevens uit het register inladen: een item tonen, een keuzelijst uit een register, een lijst met items | ◐ (keuze uit register ✓, item tonen en lijst ○) |
| F9 | Bestanden uit de bestandsmap inladen of tonen (een handleiding, een foto) | ○ |
| F10 | Voorinvullen met wat al bekend is, zodat niets twee keer wordt gevraagd | ◐ |
| F11 | Werkt op de telefoon: juiste toetsenbord, grote tikdoelen, verzendknop altijd bereikbaar | ◐ |

## 4. Bestanden en mappen

| # | Eis | Status |
|---|---|---|
| M1 | Een mappenstructuur waarin je mappen maakt, bestanden uploadt, hernoemt, verplaatst en verwijdert | ○ |
| M2 | Bestanden zijn te gebruiken: in een formulier tonen, als bijlage aan een zaak of een item hangen, in een actie gebruiken | ○ |
| M3 | Bestanden die een invuller uploadt, komen automatisch in de zaak en zijn te vinden in de map | ◐ (upload bestaat niet als veldtype) |
| M4 | Zoeken op naam; een voorbeeld voor afbeeldingen en pdf | ○ |
| M5 | Eén gedeelde mappenstructuur voor het bedrijf; rechten per map voor lezen en bewerken, per afdeling, functie of persoon | ○ |

## 5. Eigen registers (datastructuren)

Een register is een lijst waarin je zelf de structuur bepaalt: begrippen (een woordenboek), machines, leveranciers, "wat je maar wilt".

| # | Eis | Status |
|---|---|---|
| R1 | Een register maken met een naam en eigen velden, zonder techniek | ✓ |
| R2 | Dezelfde veldtypes als het formulier (dus ook bestand, e-mail, enzovoort) | ◐ |
| R3 | Een veld kan naar een item in een ander register verwijzen; je ziet de verwijzing van beide kanten | ✓ |
| R4 | Een veld kan naar meerdere items verwijzen | ○ |
| R5 | Items toevoegen, bewerken, zoeken, sorteren; elke wijziging in de historie met wie en wanneer | ✓ |
| R6 | Een register aan een afdeling hangen en per rol lezen, toevoegen of aanpassen toestaan | ✓ |
| R7 | Voorbeeldregisters meeleveren (woordenboek, machines, leveranciers) die je kunt aanpassen | ○ |
| R10 | Voorbeeldprocedures meeleveren met meerdere stappen, logica en formulieren, die laten zien hoe informatie in het juiste formaat bij de juiste afdeling komt | ◐ (Machine-inspectie) |
| R8 | Items als tabel in een formulier tonen of bewerken | ○ |
| R9 | Importeren en exporteren (CSV) | ○ |

## 5b. Metadata en versiebeheer (geleerd van ManualMaster)

De documentatie van ManualMaster laat zien hoe een kwaliteitssysteem hiermee omgaat. We nemen het idee over, niet de zwaarte.

**Wat ManualMaster doet en wij overnemen**
- Het scheidt wat bij het **ontwerp** hoort (map, eigenaar: geldt voor alle versies) van wat bij de **versie** hoort (code, titel, status: geldt voor één versie). Een wijziging op ontwerpniveau werkt op alle versies, een wijziging op versieniveau alleen op die ene.
- Elke versie heeft een **status** in een levenscyclus: nieuw, controle, goedkeuring, activeren, actief, herziening, historisch, vervallen. Elke overgang komt met wie en wanneer in een logboek.
- Het houdt bij welke versie de **nieuwste** is en welke de **actieve**. Die zijn niet altijd dezelfde: je kunt aan een nieuwe versie werken terwijl de oude nog loopt.
- Een **herzieningsdatum** met een herinnering, een geplande **ingangsdatum**, en het markeren om te laten **vervallen**.
- Een **reden van wijziging** bij elke versie, en terugzetten naar een eerdere versie.
- Organisatie-eenheden zijn **persoon, functie, groep en afdeling** in één boom met meerdere bovenliggende. Dat is precies wat wij hebben gekozen.
- Webformulieren leggen vast: opgeslagen, aangemaakt, doorgestuurd, afgerond, verzonden. De werkstroom kent start, invullen en stop, en een regel kiest de uitvoerder (persoon, functie, groep, afdeling, werkstroom of een berekening) met vergelijkingen als gelijk aan, groter, kleiner, ongelijk en bevat. Dat komt overeen met ons blokschema.
- Veldtypes die wij nog niet hebben: **autonummer**, **handtekening**, **kiezer van persoon, functie, groep of afdeling**, **schuifregelaar**, **schakelaar**, **waardering**, **uitlegblok met opmaak**, **pagina-einde**, **tijdklok**, **meerkeuze uit een register**.
- Een **bewaartermijn** per formulier voor de gegevens van ingevulde formulieren.
- **Meldingen** met een instelbare frequentie per persoon (dagelijks, wekelijks, maandelijks, nooit).
- Een **logboek** met vaste soorten gebeurtenissen (inloggen, aanmaken, wijzigen, verwijderen, importeren, rol gewijzigd, API aangeroepen).
- Een waarschuwing dat de interne database kan veranderen. Dat leert ons: bied een **stabiele API en export** aan en laat klanten daar op bouwen, niet op de database.

**Wat we bewust anders doen**
- Geen meer dan honderd losse rechten. Een rol bundelt ongeveer tien rechten (bouwen, goedkeuren, starten, beheren, enzovoort).
- Geen logboek van wie wat opent of leest. ManualMaster legt dat vast. Dat past niet bij onze afspraak dat we processen meten en geen mensen volgen. Alleen handelingen die iets veranderen komen in het logboek.
- Gelezen-en-begrepen per persoon is voor kwaliteitssystemen (ISO) gebruikelijk, maar het is persoonlijke registratie. Alleen als aanvink-bevestiging die de persoon zelf zet, per procedure aan te zetten, en zichtbaar voor die persoon zelf.

| # | Eis | Status |
|---|---|---|
| V1 | Elk ontwerp (procedure, register, formulier, map) heeft metadata: **document-id** (blijft altijd hetzelfde), **code** (vrij vak, bijvoorbeeld INK-012), naam, omschrijving, eigenaar (functie of persoon), afdeling, labels, herzieningsdatum | ◐ (naam, omschrijving, eigenaar, afdeling, labels, herzieningsdatum; code en document-id zichtbaar ontbreken) |
| V2 | Elke versie heeft een eigen **revisie-id** en een versienummer. Het document-id staat vast, de revisie-id verschilt per versie. Een run verwijst naar de revisie-id waarmee hij startte. Wat voor alle versies geldt (map, eigenaar, document-id) staat op ontwerpniveau, wat per versie verschilt (naam, velden, blokken, status, reden van wijziging) op versieniveau | ◐ (versienummer en versiegeschiedenis bestaan, id's nog niet zichtbaar of gescheiden) |
| V3 | Elke versie heeft een status: concept, actief, historisch, vervallen | ◐ (concept, actief, gearchiveerd) |
| V4 | Er is **geen ingebouwd goedkeuringsmechanisme**. Wil een bedrijf dat een procedure pas actief wordt na controle en goedkeuring, dan tekent het dat zelf als procedure. Daarvoor leveren we een voorbeeldprocedure mee. De publicatie kan aan een procedure worden gekoppeld (later) | ○ later |
| V5 | Bij elke publicatie is een **reden van wijziging** verplicht | ◐ (notitie is mogelijk, niet verplicht) |
| V6 | Het systeem toont welke versie de actieve is en of er een nieuwer concept is; werken aan een concept laat de actieve versie ongemoeid | ◐ |
| V7 | Een geplande **ingangsdatum** voor een nieuwe versie | ○ |
| V8 | Een **herzieningsdatum** met een melding naar de eigenaar | ◐ (datum, geen melding) |
| V9 | **Terugzetten** naar een eerdere versie als nieuw concept | ○ |
| V10 | **Versies vergelijken**: wat is er veranderd in velden, blokken, pijlen | ○ |
| V11 | Een lopende run blijft de versie volgen waarmee hij startte; bij een run toont het scherm welke versie dat is | ✓ |
| V12 | Elke run krijgt een **kenmerk** (automatische nummering, bijvoorbeeld INSP-2026-0042) met een voorvoegsel dat de key-user per procedure kiest. Starttijd, eindtijd en wie startte zijn vaste gegevens van de run | ○ |
| V13 | Alles wordt **bewaard**. Gegevens verwijderen gebeurt alleen bewust: een run of selectie van runs handmatig verwijderen, of met een zoekopdracht op de tabel. Dat komt in het logboek | ○ |
| V14 | Logboek met vaste soorten gebeurtenissen, doorzoekbaar, met wie, wat, wanneer, oud en nieuw. Geen registratie van openen of lezen | ◐ |
| V15 | Meldingen per persoon met een eigen frequentie (direct, dagelijks, wekelijks, nooit) | ○ |
| V16 | Een stabiele, gedocumenteerde API en export, zodat de interne opslag mag veranderen | ○ |
| V17 | ~~Bevestiging van kennisname~~ vervalt. Wie een run bekijkt ziet vanzelf of het loopt en waar het zit | ✗ vervalt |
| V18 | Een **run** hoort onder zijn procedure. Het starten van een procedure maakt een run. De run is te openen tijdens het verloop of daarna om alle ingevulde gegevens te zien | ◐ (zaak bestaat, scherm laat gegevens zien) |
| V19 | Een run toont het blokschema met wat **klaar** is, waar hij **nu** is en wat **nog komt**, zodat de gebruiker ziet of het loopt zonder iemand te volgen | ○ |
| V20 | Elke procedure heeft een **tabel van haar runs**: een rij per run, kolommen voor kenmerk, status, starttijd, eindtijd, wie startte, huidig blok en de gekozen variabelen, met een zoekbalk boven elke kolom, sorteren en kolommen kiezen | ◐ (lijst zonder filter per kolom) |

## 6. Wie we zijn en wie mag wat (alleen wat de basis nodig heeft)

| # | Eis | Status |
|---|---|---|
| W1 | Een afdelingsboom met personen en rollen; de procedure kiest hieruit bij wie een taak terechtkomt | ✓ |
| W2 | De key-user bouwt voor zijn eigen afdeling; een beheerder wijst dat toe | ✓ |
| W5 | Alle rechten (zien, bewerken, bouwen) volgen uit eigenschappen van de medewerker: afdeling, functie, rol. De key-user stelt ze in per register, map en procedure | ◐ (rollen en afdeling voor registers en bouwen; functie en mappen nog niet) |
| W3 | Login en gescheiden bedrijven | ✓ |
| W4 | Een logboek van elke wijziging, dat niet te vervalsen is | ✓ |

## 7. Menu en uiterlijk

Vijf plekken: Mijn werk, Processen, Registers, Organisatie, Bedrijfskaart. Bestanden komen als zesde plek erbij. Vlak en leeg: lijsten zonder kaarten, instellingen in een paneel. Nederlands en Engels. Stevig en betrouwbaar, niet speels.

## 8. Wat even wacht

Herhaalblok, subprocessen, wachtblok en planning. Starten op een planning of gebeurtenis. API, webhooks en import of export voor technische gebruikers. Sjablonen delen. Escalatie en vervanging bij afwezigheid. Procesinzicht en kwaliteitsoverzicht. De afdelingsboom als rijk systeemregister met eigen velden voor personen. Alles wat de bedrijfskaart verder uitbreidt.

## 9. Voorstel voor de volgorde

1. **Formuliereditor echt WYSIWYG** (F1 tot F11): dit is wat de gebruiker het vaakst aanraakt en het verschilt het meest van wat nu staat. Daarbij hoort het openen vanuit het blok (P5), de extra veldtypes (F2) en invulbaarheid (F5).
2. **Bestanden en mappen** (M1 tot M5), omdat formulieren en procedures ze nodig hebben (F9).
3. **Registers afmaken** (R2, R4, R7, R8) en de actieblokken aanvullen (B6).
4. **Proefdraaien en ongedaan maken** (P10, P11).

## 10. Gekozen bibliotheken (voorstel)

| Taak | Voorstel | Licentie | Opmerking |
|---|---|---|---|
| Blokschema | Eigen canvas (staat er al); eventueel later @xyflow/svelte voor zoomen en minikaart | MIT | Niet nodig om nu te wisselen |
| Formulier slepen | SortableJS of svelte-dnd-action, met eigen elementen en indeling erboven | MIT | Een kant-en-klare Svelte formulierbouwer is niet gevonden die past (de gevonden zijn GPL of onduidelijk); GrapesJS (BSD) is een webpaginabouwer, te zwaar en niet gekoppeld aan gegevens |
| Opgemaakte tekst in een formulier | Tiptap | MIT | Voor uitlegblokken met opmaak |
| Tabel met filter per kolom | Eigen tabel (sorteren staat er al), voor grote lijsten later TanStack Virtual | MIT | Een zwaar raster zoals AG Grid is niet nodig |
| Documenten maken | docx of docxtemplater voor Word, pdf-lib of pdfmake voor pdf | MIT | In de browser; omzetten van Word naar pdf op de server is lastig binnen Cloudflare, dus kiezen we bij die stap |

Elke bibliotheek controleer ik op licentie en onderhoud voor ik hem toevoeg.

## 11. Besluiten over metadata en versiebeheer (19 december 2026)

1. **Geen standaard controle- en goedkeuringsmechanisme.** Dat volgt uit de procedure die de gebruiker zelf tekent.
2. **Document-id en revisie-id** komen erin. De code is een vrij vak, de runs krijgen automatische nummering. Datum, wie en status zijn vaste metadata.
3. **Een start geeft een run.** De run is tijdens en na afloop te openen. Per procedure is er een filterbare tabel van runs.
4. **Alles blijft bewaard,** tenzij iemand het bewust verwijdert, handmatig of met een zoekopdracht.
5. **Geen bevestiging van kennisname.** Een run laat zien of hij loopt en welke blokken volgen.
