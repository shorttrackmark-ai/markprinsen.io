# Ordovia Next: de basis (concept ter bevestiging)

Doel: een universeel platform waarmee bedrijven soepeler en overzichtelijker werken. BPM, QMS en ERP vanuit één basis.
Intuïtief no-code voor de key-user, met formules en koppelingen voor de technische gebruiker.

## Drie lagen
1. **Bouwstenen** (staat vast): veldtypes, bloktypes, pijlen met voorwaarden, formules.
2. **Ontwerp** (bouwt de key-user): de afdelingsboom, registers, processen.
3. **Uitvoering** (ontstaat vanzelf): items in registers, zaken (lopende processen), taken.

## Wie we zijn: de afdelingsboom
- Het bedrijf is één boom van **afdelingen** (Inkoop, Inkoop › Leveranciers, Operatie › Onderhoud).
- Processen en registers hangen aan een afdeling. Er is geen aparte map. Labels blijven voor dwarsverbanden.
- **Bouwrechten per afdeling**: een key-user wijst toe wie in welke afdeling mag bouwen.

## Systeemregisters (gewone registers met extra gedrag)
| Register | Draagt | Vaste velden |
|---|---|---|
| Persoon | de login (Google of Microsoft), actief ja/nee | naam, e-mail, afdeling, rollen |
| Rol | de rechten: bouwen, goedkeuren, starten | naam, rechten |
| Afdeling | de boom, de leidinggevende | naam, bovenliggende afdeling, leidinggevende |

Elk ander register (Machine, Leverancier, Afwijking) bouwt de key-user zelf. Aan de systeemregisters kun je eigen velden toevoegen en ernaar verwijzen.

## Registers
- Een register is een class: velden, relaties, items. Alle items staan in één universele opslag, geen aparte tabellen per toepassing.
- Een veld verwijst naar één of meerdere items (relatie). Bij elk item zie je de relaties in beide richtingen en de historie.
- Veldtypes (uitbreidbaar): tekst, lange tekst, getal, bedrag, percentage, datum, tijd, ja/nee, keuze, meerkeuze, e-mail, telefoon, link, bestand, afbeelding, scan, persoon, verwijzing naar item(s), berekening, tabelregels, kopje.

## Processen: het blokschema
Een proces is een tekening van blokken en pijlen. Een blok openen toont zijn invoervelden en instellingen.
- **Pijlen dragen de logica.** Aan een pijl hangt een voorwaarde; de eerste die klopt wint, met een "anders"-pijl als standaard.
- **Blokken:**
  - *Start*: handmatig, volgens planning, door een gebeurtenis of vanuit een ander proces. Met invoervelden.
  - *Formulier*: iemand voert gegevens in. Invoervelden, plus weergave van registergegevens (een item of een lijst uit een register, ook als keuzelijst).
  - *Goedkeuring*: een formulier met goedkeuren of afwijzen.
  - *Actie*: automatisch, zonder mens. Waarde zetten, item aanmaken, wijzigen, verwijderen, koppelen of ontkoppelen, berekenen, een webhook aanroepen.
  - *Herhaal*: voor elk item in een lijst, met een eigen binnenste schema.
  - *Subproces*: een ander proces aanroepen met invoer en uitvoer.
  - *Wacht*: tot een datum, een termijn of een gebeurtenis.
  - *Einde*: met een uitkomst.
- **Variabelen** hebben een type en gelden voor de hele zaak. Elke waarde mag een formule zijn.
- Het formulier is het blok: er is geen aparte formulierbouwer.

## Uitvoering
- Een zaak onthoudt de versie van het proces waarmee hij begon, zijn gegevens, zijn koppelingen en zijn historie. Gepubliceerde versies zijn onveranderlijk.
- Zaken kunnen dagen of maanden wachten en overleven een herstart.
- Alle wijzigingen komen in het logboek (ketting-hash).

## Technische gebruiker
Formules en variabelen overal. Koppelingen: API, webhooks, import en export. Later: sjablonen delen en een eigen code-blok.

## Principes (blijven gelden)
Processen meten, nooit mensen. Transparant. Eén keer invoeren. Een taak terugsturen met een vraag. Geen chat, geen toezicht. Alles blijft binnen Cloudflare.

## Aanpak
Nieuwe kern bouwen, bestaande delen hergebruiken (formules, audit, scan en labels, login, kaart). De huidige procesbouwer en menustructuur worden vervangen; de demo wordt opnieuw opgebouwd. Het nieuwe draait naast het oude tot het klaar is.

## Gebruiksrechten
Per register stel je in welke rollen mogen lezen, toevoegen en aanpassen. Items hebben geen eigen rechten. Bouwrechten gelden per afdeling.

## Volgorde van bouwen
1. **Data:** universele opslag voor items en relaties, de afdelingsboom, de systeemregisters Persoon, Rol, Afdeling en de rechten.
2. **Engine:** voert een schema uit (blokken, pijlen, variabelen, acties, wachten, herhalen, subproces), los van de editor.
3. **Canvas:** drag-and-drop tekenen, blokken openen, eigenschappenpaneel.
4. **Uitbreiden:** herhaal, subproces, wacht en planning, API en webhooks, import en export.
Elke stap is los te testen. Het nieuwe draait naast het oude tot het klaar is.
