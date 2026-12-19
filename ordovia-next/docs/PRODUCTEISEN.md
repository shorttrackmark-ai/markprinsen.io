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
| P5 | Klikken op een blok toont zijn instellingen; bij een formulierblok opent daar de formuliereditor | ◐ (formulier opent in een venster, nog niet in het paneel zelf) |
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
| F1 | Je bouwt het formulier visueel met slepen: elementen toevoegen vanuit een lijst, op een plek laten vallen, verplaatsen, rijen en kolommen, een voorbeeld zien. Het voelt als Google Sites | ◐ (een lijst van velden met voorbeeld) |
| F12 | Een formulier is als sjabloon te bewaren en opnieuw te gebruiken | ○ |
| F13 | Uit de ingevulde gegevens een document maken (Word of pdf) volgens een sjabloon, automatisch als actie in een procedure | ○ later |
| F2 | Invoer: tekst, lange tekst, getal, bedrag, datum, tijd, keuzelijst, keuzerondjes, vinkjes, ja/nee, e-mail, telefoon, link, bestand, afbeelding, handtekening, scan | ◐ (tekst, lange tekst, getal, datum, keuze, meerkeuze, ja/nee, persoon, verwijzing, scan, berekening) |
| F3 | Opmaak: kopjes, uitleg, scheidingslijnen, kolommen naast elkaar | ◐ (kopje, halve breedte) |
| F4 | Zichtbaarheid: een element toont alleen als een voorwaarde klopt | ✓ |
| F5 | Invulbaarheid: een element is alleen te bewerken als een voorwaarde klopt, anders alleen lezen of vergrendeld | ○ |
| F6 | Verplicht, formaat- en bereikcontrole met een eigen foutmelding, zodat de ontvanger het goed krijgt | ✓ |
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
