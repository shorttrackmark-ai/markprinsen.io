// Interface language: Dutch by default, English switchable. Keys are grouped per screen.
export type Lang = 'nl' | 'en';
const state = $state({ lang: 'nl' as Lang });
export const lang = () => state.lang;
export function setLang(l: Lang) {
  state.lang = l === 'en' ? 'en' : 'nl';
  document.documentElement.lang = state.lang;
  try { localStorage.setItem('ordovia.lang', state.lang); } catch { /* storage blocked */ }
}

const nl = {
  // navigation
  'nav.home': 'Mijn werk', 'nav.cases': 'Zaken', 'nav.handbook': 'Handboek', 'nav.registers': 'Registers', 'nav.build': 'Inrichten',
  'nav.processes': 'Processen', 'nav.forms': 'Formulieren', 'nav.org': 'Organisatie', 'nav.assurance': 'Borging & audit', 'nav.settings': 'Instellingen',
  'nav.signout': 'Afmelden', 'nav.theme': 'Thema', 'nav.menu': 'Menu',
  // auth
  'auth.title': 'Welkom bij Ordovia', 'auth.tagline': 'Het proceshandboek dat echt draait.', 'auth.email': 'E-mailadres', 'auth.password': 'Wachtwoord',
  'auth.signin': 'Inloggen', 'auth.ms': 'Inloggen met Microsoft', 'auth.or': 'of', 'auth.new': 'Nieuw bedrijf?', 'auth.create': 'Start gratis',
  'auth.have': 'Al een account?', 'auth.company': 'Bedrijfsnaam', 'auth.name': 'Je naam', 'auth.demo': 'Vul met een voorbeeldbedrijf (processen, formulieren, zaken)',
  'auth.createBtn': 'Bedrijf aanmaken', 'auth.wrong': 'E-mailadres of wachtwoord klopt niet.', 'auth.choose': 'Bij welk bedrijf wil je inloggen?',
  'auth.ms.unknown': 'Dit Microsoft-account is (nog) niet gekoppeld aan een bedrijf in Ordovia. Log één keer in met je wachtwoord en koppel Microsoft via Instellingen.',
  'auth.ms.failed': 'Inloggen met Microsoft is niet gelukt. Probeer het opnieuw.', 'auth.pwhint': 'Minimaal 10 tekens.',
  'kind.class': 'Klasse', 'kind.instance': 'Instantie', 'kind.class.hint': 'Klasse = het ontwerp: hoe iets eruitziet en werkt.', 'kind.instance.hint': 'Instantie = één echt exemplaar, gemaakt van een klasse.',
  'nav.work': 'Werk (instanties)', 'nav.design': 'Ontwerpen (klassen)', 'f.classes': 'Klassen', 'f.classPane': 'Klasse (proces)', 'f.class': 'Klasse',
  'f.noFolder': 'Zonder map', 'f.tags': 'Labels', 'f.open': 'Map openen', 'f.close': 'Map sluiten', 'f.folder': 'Map', 'f.folderHelp': 'Bijvoorbeeld Inkoop/Leveranciers. Een / maakt een submap.', 'f.tagsHelp': 'Typ een label en druk op Enter.', 'f.addTag': 'Label toevoegen', 'f.instances': 'Instanties', 'f.instancesOf': 'Instanties van {n}', 'f.classOf': 'Klasse: {n}', 'f.running': '{n} lopend',
  'f.explainProcess': 'Een proces is een klasse: het ontwerp. Elke keer dat iemand het start, ontstaat een instantie, een zaak.', 'f.explainForm': 'Een register is een klasse: de velden en regels. Elk item dat je erin vastlegt is een instantie.', 'f.explainStep': 'Een formulier is een klasse. Elke keer dat iemand het invult, ontstaat een instantie.', 'f.explainCases': 'Een zaak is een instantie van een proces. Het proces zelf (de klasse) staat in het Handboek.', 'f.explainItems': 'Links staan de klassen, rechts hun instanties.',
  'f.showAll': 'Toon alle {n}', 'f.allDepts': 'Alle afdelingen', 'f.noDept': 'Zonder afdeling', 'f.allProcesses': 'Alle processen', 'f.allForms': 'Alle formulieren', 'f.registers': 'Registers', 'f.stepForms': 'Formulieren in processen', 'f.empty': 'Niets gevonden.', 'f.version': 'Versie', 'f.status': 'Status', 'f.starter': 'Gestart door', 'f.every': 'Alle', 'f.allRegs': 'Alle registers', 'f.todo': 'Te doen', 'f.request': 'Aanvragen',
  'auth.try': 'Probeer direct, zonder account', 'auth.tryhint': 'Een proefbedrijf met voorbeeldprocessen. Wordt na 3 dagen vanzelf gewist.', 'auth.trylimit': 'Er zijn net te veel proefbedrijven gemaakt. Probeer het later opnieuw.',
  'scan.title': 'Scannen', 'scan.btn': 'Scan', 'scan.hint': 'Houd de code in het kader. Het gaat vanzelf.', 'scan.type': 'Of typ / scan de code met een scanner', 'scan.use': 'Gebruiken',
  'scan.starting': 'Camera starten…', 'scan.denied': 'De camera is geblokkeerd. Sta de camera toe in je browser, of typ de code hieronder.', 'scan.nocam': 'Geen camera beschikbaar. Typ de code hieronder.',
  'scan.fill': 'Scan om velden in te vullen', 'scan.filled': '{n} velden ingevuld uit de code', 'scan.filled1': 'Code ingevuld', 'scan.nomatch': 'Deze code past bij geen enkel veld.',
  'scan.unknown': 'Geen item met code “{c}”.', 'scan.new': 'Nieuw item met deze code', 'scan.found': 'Gevonden',
  'lbl.title': 'Labels ({n})', 'lbl.print': 'Afdrukken', 'lbl.small': 'Klein', 'lbl.large': 'Groot', 'lbl.hint': 'De QR-code opent het item in Ordovia. Het streepjescode is de scancode van het item.', 'lbl.make': 'Labels maken', 'lbl.all': 'Labels van alles op het scherm',
  'auth.demohint': 'Voorbeeldcollega’s (wachtwoord demo1234): anna@, bram@, carla@, daan@, eva@example.com',
  // home
  'home.hi': 'Goedemorgen', 'home.hiAfternoon': 'Goedemiddag', 'home.hiEvening': 'Goedenavond',
  'home.tasks': 'Te doen', 'home.noTasks': 'Niets te doen. Lekker bezig.', 'home.start': 'Iets aanvragen of melden', 'home.mine': 'Door mij gestart',
  'home.due': 'Uiterlijk {d}', 'home.overdue': 'Te laat', 'home.noneStarted': 'Je hebt nog niets gestart.',
  // cases & tasks
  'case.status.open': 'Loopt', 'case.status.done': 'Afgerond', 'case.status.stuck': 'Vastgelopen', 'case.status.cancelled': 'Geannuleerd',
  'case.timeline': 'Tijdlijn', 'case.data': 'Gegevens', 'case.tasks': 'Taken', 'case.flow': 'Verloop', 'case.started': 'Gestart door {n}', 'case.all': 'Alle zaken', 'case.mine': 'Mijn zaken',
  'task.instructions': 'Werkinstructie', 'task.complete': 'Afronden', 'task.approve': 'Goedkeuren', 'task.reject': 'Afwijzen', 'task.comment': 'Toelichting',
  'task.commentReject': 'Waarom wijs je af?', 'task.notYours': 'Deze taak is voor: {w}', 'task.done': 'Afgerond door {n} op {d}', 'task.doneToast': 'Taak afgerond',
  'task.for': 'Voor', 'task.earlier': 'Eerder in deze zaak', 'task.noForm': 'Geen formulier nodig. Rond af als je klaar bent.',
  'start.submit': 'Versturen', 'start.ok': 'Aanvraag verstuurd', 'start.next': 'Daarna: {s}',
  // events (timeline)
  'ev.case.started': 'Zaak gestart', 'ev.task.created': 'Taak “{name}” klaargezet', 'ev.task.completed': '“{name}” afgerond', 'ev.task.overdue': '“{name}” is te laat',
  'ev.step.automation': '“{name}” berekend', 'ev.step.route': 'Route gekozen', 'ev.case.done': 'Afgerond: {outcome}', 'ev.case.stuck': 'Zaak vastgelopen',
  'decision.approve': 'Goedgekeurd', 'decision.reject': 'Afgewezen',
  // handbook
  'hb.title': 'Handboek', 'hb.lead': 'Zo werken we. Wat hier staat, is precies wat er draait.', 'hb.owner': 'Eigenaar', 'hb.purpose': 'Doel', 'hb.scope': 'Toepassing',
  'hb.version': 'Versie {v}', 'hb.review': 'Herziening', 'hb.steps': 'Stappen', 'hb.who': 'Wie', 'hb.form': 'Formulier', 'hb.within': 'binnen {n} werkdagen',
  'hb.input': 'Invoer', 'hb.start': 'Start dit proces', 'hb.stats': '{c} zaken · gemiddeld {d} dagen', 'hb.published': 'Gepubliceerd {d} door {n}',
  'hb.then': 'Dan', 'hb.otherwise': 'Anders', 'hb.goto': 'ga naar', 'hb.next': 'Volgende stap', 'hb.end': 'Einde',
  // registers
  'reg.title': 'Registers', 'reg.lead': 'Gegevens die blijven bestaan: leveranciers, klanten, machines, certificaten.', 'reg.add': 'Toevoegen', 'reg.records': '{n} items',
  'reg.saved': 'Opgeslagen', 'reg.history': 'Wijzigingen', 'reg.edit': 'Bewerken',
  // build
  'b.processes': 'Processen', 'b.forms': 'Formulieren', 'b.new': 'Nieuw', 'b.newProcess': 'Nieuw proces', 'b.newForm': 'Nieuw formulier', 'b.name': 'Naam',
  'b.status.draft': 'Concept', 'b.status.active': 'Actief', 'b.status.archived': 'Gearchiveerd', 'b.changed': 'Wijzigingen niet gepubliceerd',
  'b.save': 'Opslaan', 'b.saved': 'Opgeslagen', 'b.publish': 'Publiceren', 'b.published': 'Versie {v} gepubliceerd', 'b.archive': 'Archiveren', 'b.problems': 'Nog op te lossen voor publicatie',
  'b.ready': 'Klaar om te publiceren', 'b.versions': 'Versies', 'b.note': 'Wat is er veranderd? (voor de audit trail)', 'b.owner': 'Eigenaar', 'b.department': 'Afdeling',
  'b.review': 'Volgende herziening', 'b.description': 'Omschrijving', 'b.kind': 'Soort', 'b.kind.step': 'Formulier (in een proces)', 'b.kind.register': 'Register (blijvende gegevens)',
  'b.purpose': 'Doel van het proces', 'b.scope': 'Toepassing', 'b.startForm': 'Aanvraagformulier (invoer)', 'b.none': '— geen —', 'b.starters': 'Wie mag starten',
  'b.everyone': 'Iedereen', 'b.steps': 'Stappen', 'b.addStep': 'Stap toevoegen', 'b.preview': 'Voorbeeld', 'b.diagram': 'Stroomschema',
  'b.step.task': 'Taak', 'b.step.approval': 'Goedkeuring', 'b.step.automation': 'Automatisch', 'b.step.end': 'Einde',
  'b.step.type': 'Soort stap', 'b.step.name': 'Naam van de stap', 'b.step.who': 'Wie doet dit?', 'b.step.form': 'Formulier', 'b.step.due': 'Termijn (werkdagen)',
  'b.step.instructions': 'Werkinstructie', 'b.step.outcome': 'Uitkomst', 'b.step.set': 'Berekeningen', 'b.step.routes': 'Routes', 'b.step.addRoute': 'Route toevoegen',
  'b.step.then': 'ga naar', 'b.step.otherwise': 'Anders verder met', 'b.step.following': 'de volgende stap', 'b.step.delete': 'Stap verwijderen', 'b.step.when': 'Als',
  'b.who.starter': 'De aanvrager', 'b.who.manager': 'Leidinggevende van de aanvrager', 'b.who.role': 'Iemand met rol…', 'b.who.person': 'Een vaste persoon…', 'b.who.field': 'De persoon gekozen in veld…',
  'b.fields': 'Velden', 'b.addField': 'Veld toevoegen', 'b.field.label': 'Vraag / label', 'b.field.key': 'Technische naam', 'b.field.type': 'Soort', 'b.field.required': 'Verplicht',
  'b.field.half': 'Halve breedte', 'b.field.help': 'Hulptekst', 'b.field.options': 'Opties (één per regel)', 'b.field.formula': 'Formule', 'b.field.showWhen': 'Alleen tonen als',
  'b.field.rule': 'Controle', 'b.field.ruleMsg': 'Melding als de controle faalt', 'b.field.min': 'Minimum', 'b.field.max': 'Maximum', 'b.field.role': 'Alleen mensen met rol',
  'b.field.register': 'Register', 'b.field.delete': 'Veld verwijderen', 'b.field.advanced': 'Meer opties',
  'ft.text': 'Tekst', 'ft.textarea': 'Lange tekst', 'ft.number': 'Getal', 'ft.date': 'Datum', 'ft.choice': 'Keuze', 'ft.multi': 'Meerkeuze', 'ft.yesno': 'Ja / nee',
  'ft.scan': 'Scan (QR / barcode)', 'ft.person': 'Persoon', 'ft.record': 'Uit register', 'ft.calc': 'Berekening', 'ft.section': 'Kopje',
  'rule.add': 'Voorwaarde toevoegen', 'rule.all': 'alle', 'rule.any': 'één van', 'rule.match': 'Moet voldoen aan', 'rule.conds': 'voorwaarden', 'rule.formula': 'Formule (geavanceerd)',
  'op.eq': 'is', 'op.ne': 'is niet', 'op.gt': 'groter dan', 'op.gte': 'minstens', 'op.lt': 'kleiner dan', 'op.lte': 'hoogstens', 'op.filled': 'is ingevuld', 'op.empty': 'is leeg', 'op.contains': 'bevat',
  'yes': 'Ja', 'no': 'Nee', 'cancel': 'Annuleren', 'close': 'Sluiten', 'back': 'Terug', 'edit': 'Bewerken', 'delete': 'Verwijderen', 'loading': 'Laden…', 'search': 'Zoeken',
  // org
  'org.title': 'Organisatie', 'org.people': 'Mensen', 'org.departments': 'Afdelingen', 'org.addPerson': 'Persoon toevoegen', 'org.addDept': 'Afdeling toevoegen',
  'org.manager': 'Leidinggevende', 'org.roles': 'Rollen', 'org.rolesHint': 'Komma-gescheiden, bijv. Financiën, Kwaliteit', 'org.admin': 'Beheerder (mag inrichten)',
  'org.active': 'Actief', 'org.password': 'Wachtwoord', 'org.passwordKeep': 'Leeg laten om niet te wijzigen', 'org.ms': 'Microsoft gekoppeld', 'org.saved': 'Opgeslagen',
  // assurance
  'as.title': 'Borging & audit', 'as.lead': 'Alles wat een auditor vraagt, op één plek.', 'as.chain': 'Audit trail', 'as.intact': 'Intact: {n} gebeurtenissen, geen enkele gewijzigd of verwijderd.',
  'as.broken': 'Let op: de keten is verbroken bij gebeurtenis #{id}.', 'as.verify': 'Opnieuw controleren', 'as.export': 'Exporteren (CSV)', 'as.reviews': 'Herziening nodig',
  'as.noReviews': 'Alle processen en formulieren zijn op tijd herzien.', 'as.overdue': 'Te late taken', 'as.noOverdue': 'Geen te late taken.', 'as.noOwner': 'Zonder eigenaar',
  'as.events': 'Gebeurtenissen', 'as.when': 'Wanneer', 'as.who': 'Wie', 'as.what': 'Wat', 'as.subject': 'Onderwerp', 'as.more': 'Meer laden', 'as.system': 'Systeem',
  'as.fingerprint': 'Vingerafdruk laatste gebeurtenis', 'as.never': 'Geen datum',
  // settings
  'set.title': 'Instellingen', 'set.company': 'Bedrijf', 'set.lang': 'Standaardtaal', 'set.ms': 'Microsoft 365', 'set.msLead': 'Koppel je Microsoft-organisatie, dan loggen collega’s in met hun werkaccount.',
  'set.msLink': 'Koppel mijn Microsoft-account', 'set.msLinked': 'Gekoppeld aan je Microsoft-organisatie', 'set.msAutojoin': 'Collega’s uit onze Microsoft-organisatie mogen zelf aansluiten',
  'set.msUnlink': 'Ontkoppelen', 'set.msOff': 'Microsoft-inloggen is nog niet ingeschakeld op deze server (MS_CLIENT_ID en MS_CLIENT_SECRET).', 'set.msTaken': 'Deze Microsoft-organisatie is al gekoppeld aan een ander bedrijf.',
  'set.msDone': 'Microsoft is gekoppeld.', 'set.me': 'Mijn account', 'set.myLang': 'Mijn taal',
  // errors
  'err.required': 'Vul dit in.', 'err.number': 'Vul een getal in.', 'err.date': 'Kies een geldige datum.', 'err.option': 'Kies een geldige optie.', 'err.email': 'Vul een geldig e-mailadres in.',
  'err.taken': 'Dit bestaat al.', 'err.too_many': 'Even rustig: probeer het over een uur opnieuw.', 'err.min': 'Minimaal {x}.', 'err.max': 'Maximaal {x}.', 'err.minlen': 'Minimaal {x} tekens.', 'err.maxlen': 'Maximaal {x} tekens.',
  'err.rule': 'Deze waarde klopt niet.', 'err.self': 'Je kunt je eigen beheerrechten niet intrekken.', 'err.offline': 'Geen verbinding met de server.', 'err.server': 'Er ging iets mis. Probeer het opnieuw.',
  'err.not_found': 'Niet gevonden.', 'err.not_yours': 'Dit is niet jouw taak.', 'err.task_done': 'Deze taak is al afgerond.', 'err.not_allowed': 'Dat mag je niet.', 'err.admin': 'Alleen voor beheerders.',
  'err.check': 'Controleer de gemarkeerde velden.',
  'fm.make': 'Formulier maken',
  'fm.edit': 'Formulier bewerken',
  'fm.close': 'Formulier sluiten',
  'fm.remove': 'Weghalen',
  'fm.copy': 'Eigen kopie maken',
  'fm.existing': 'of kies een bestaand formulier…',
  'fm.fields': '{n} velden',
  'fm.of': 'Formulier van stap “{n}”',
  'fm.ofStart': 'Aanvraagformulier (invoer van het proces)',
  'fm.shared': 'Los formulier, ook elders gebruikt',
  'fm.none': 'Geen formulier in deze stap',
  'nav.company': 'Bedrijf',
  'nav.manage': 'Beheer',
  'nav.find': 'Zoek proces of klasse',
  'nav.newProcess': 'Nieuw proces',
  'nav.newClass': 'Nieuwe klasse',
  'nav.overview': 'Alles in een lijst',
  'nav.classes': 'Klassen',
  'nav.empty': 'Nog niets. Maak een proces of een klasse.',
  'nav.draft': 'concept',
  'tab.overview': 'Overzicht',
  'tab.cases': 'Zaken',
  'tab.design': 'Ontwerp',
  'tab.records': 'Items',
  'tab.classdesign': 'Ontwerp van de klasse',
  'br.title': 'Processen en klassen',
  'br.lead': 'Alles wat dit bedrijf beschrijft, per map. Open een map in het menu links.',
  'br.process': 'Proces',
  'br.class': 'Klasse',
};
type Key = keyof typeof nl;
const en: Record<Key, string> = {
  'nav.home': 'My work', 'nav.cases': 'Cases', 'nav.handbook': 'Handbook', 'nav.registers': 'Registers', 'nav.build': 'Set up',
  'nav.processes': 'Processes', 'nav.forms': 'Forms', 'nav.org': 'Organisation', 'nav.assurance': 'Assurance & audit', 'nav.settings': 'Settings',
  'nav.signout': 'Sign out', 'nav.theme': 'Theme', 'nav.menu': 'Menu',
  'auth.title': 'Welcome to Ordovia', 'auth.tagline': 'The process handbook that actually runs.', 'auth.email': 'E-mail address', 'auth.password': 'Password',
  'auth.signin': 'Sign in', 'auth.ms': 'Sign in with Microsoft', 'auth.or': 'or', 'auth.new': 'New company?', 'auth.create': 'Start free',
  'auth.have': 'Already have an account?', 'auth.company': 'Company name', 'auth.name': 'Your name', 'auth.demo': 'Fill with an example company (processes, forms, cases)',
  'auth.createBtn': 'Create company', 'auth.wrong': 'E-mail address or password is not right.', 'auth.choose': 'Which company do you want to sign in to?',
  'auth.ms.unknown': 'This Microsoft account is not linked to a company in Ordovia (yet). Sign in once with your password and link Microsoft under Settings.',
  'auth.ms.failed': 'Signing in with Microsoft did not work. Please try again.', 'auth.pwhint': 'At least 10 characters.',
  'kind.class': 'Class', 'kind.instance': 'Instance', 'kind.class.hint': 'Class = the design: what something looks like and how it works.', 'kind.instance.hint': 'Instance = one real example, made from a class.',
  'nav.work': 'Work (instances)', 'nav.design': 'Design (classes)', 'f.classes': 'Classes', 'f.classPane': 'Class (process)', 'f.class': 'Class',
  'f.noFolder': 'No folder', 'f.tags': 'Tags', 'f.open': 'Open folder', 'f.close': 'Close folder', 'f.folder': 'Folder', 'f.folderHelp': 'For example Purchasing/Suppliers. A / makes a subfolder.', 'f.tagsHelp': 'Type a tag and press Enter.', 'f.addTag': 'Add tag', 'f.instances': 'Instances', 'f.instancesOf': 'Instances of {n}', 'f.classOf': 'Class: {n}', 'f.running': '{n} running',
  'f.explainProcess': 'A process is a class: the design. Each time someone starts it, an instance is created: a case.', 'f.explainForm': 'A register is a class: the fields and rules. Every item you record in it is an instance.', 'f.explainStep': 'A form is a class. Each time someone fills it in, an instance is created.', 'f.explainCases': 'A case is an instance of a process. The process itself (the class) is in the Handbook.', 'f.explainItems': 'The classes are on the left, their instances on the right.',
  'f.showAll': 'Show all {n}', 'f.allDepts': 'All departments', 'f.noDept': 'No department', 'f.allProcesses': 'All processes', 'f.allForms': 'All forms', 'f.registers': 'Registers', 'f.stepForms': 'Forms in processes', 'f.empty': 'Nothing found.', 'f.version': 'Version', 'f.status': 'Status', 'f.starter': 'Started by', 'f.every': 'All', 'f.allRegs': 'All registers', 'f.todo': 'To do', 'f.request': 'Request',
  'auth.try': 'Try it now, no account', 'auth.tryhint': 'A trial company with example processes. Deleted automatically after 3 days.', 'auth.trylimit': 'Too many trial companies were just made. Try again later.',
  'scan.title': 'Scan', 'scan.btn': 'Scan', 'scan.hint': 'Hold the code inside the frame. It happens by itself.', 'scan.type': 'Or type / scan the code with a scanner', 'scan.use': 'Use',
  'scan.starting': 'Starting camera…', 'scan.denied': 'The camera is blocked. Allow it in your browser, or type the code below.', 'scan.nocam': 'No camera available. Type the code below.',
  'scan.fill': 'Scan to fill in fields', 'scan.filled': '{n} fields filled in from the code', 'scan.filled1': 'Code filled in', 'scan.nomatch': 'This code matches none of the fields.',
  'scan.unknown': 'No item with code “{c}”.', 'scan.new': 'New item with this code', 'scan.found': 'Found',
  'lbl.title': 'Labels ({n})', 'lbl.print': 'Print', 'lbl.small': 'Small', 'lbl.large': 'Large', 'lbl.hint': 'The QR code opens the item in Ordovia. The barcode is the item’s scan code.', 'lbl.make': 'Make labels', 'lbl.all': 'Labels for everything on screen',
  'auth.demohint': 'Example colleagues (password demo1234): anna@, bram@, carla@, daan@, eva@example.com',
  'home.hi': 'Good morning', 'home.hiAfternoon': 'Good afternoon', 'home.hiEvening': 'Good evening',
  'home.tasks': 'To do', 'home.noTasks': 'Nothing to do. Well done.', 'home.start': 'Request or report something', 'home.mine': 'Started by me',
  'home.due': 'Due {d}', 'home.overdue': 'Overdue', 'home.noneStarted': 'You have not started anything yet.',
  'case.status.open': 'Running', 'case.status.done': 'Done', 'case.status.stuck': 'Stuck', 'case.status.cancelled': 'Cancelled',
  'case.timeline': 'Timeline', 'case.data': 'Details', 'case.tasks': 'Tasks', 'case.flow': 'Progress', 'case.started': 'Started by {n}', 'case.all': 'All cases', 'case.mine': 'My cases',
  'task.instructions': 'Work instruction', 'task.complete': 'Complete', 'task.approve': 'Approve', 'task.reject': 'Reject', 'task.comment': 'Comment',
  'task.commentReject': 'Why are you rejecting?', 'task.notYours': 'This task is for: {w}', 'task.done': 'Completed by {n} on {d}', 'task.doneToast': 'Task completed',
  'task.for': 'For', 'task.earlier': 'Earlier in this case', 'task.noForm': 'No form needed. Complete it when you are done.',
  'start.submit': 'Submit', 'start.ok': 'Request submitted', 'start.next': 'Next: {s}',
  'ev.case.started': 'Case started', 'ev.task.created': 'Task “{name}” assigned', 'ev.task.completed': '“{name}” completed', 'ev.task.overdue': '“{name}” is overdue',
  'ev.step.automation': '“{name}” calculated', 'ev.step.route': 'Route chosen', 'ev.case.done': 'Done: {outcome}', 'ev.case.stuck': 'Case stuck',
  'decision.approve': 'Approved', 'decision.reject': 'Rejected',
  'hb.title': 'Handbook', 'hb.lead': 'How we work. What is written here is exactly what runs.', 'hb.owner': 'Owner', 'hb.purpose': 'Purpose', 'hb.scope': 'Scope',
  'hb.version': 'Version {v}', 'hb.review': 'Review', 'hb.steps': 'Steps', 'hb.who': 'Who', 'hb.form': 'Form', 'hb.within': 'within {n} working days',
  'hb.input': 'Input', 'hb.start': 'Start this process', 'hb.stats': '{c} cases · {d} days on average', 'hb.published': 'Published {d} by {n}',
  'hb.then': 'Then', 'hb.otherwise': 'Otherwise', 'hb.goto': 'go to', 'hb.next': 'Next step', 'hb.end': 'End',
  'reg.title': 'Registers', 'reg.lead': 'Data that lives on: suppliers, customers, machines, certificates.', 'reg.add': 'Add', 'reg.records': '{n} items',
  'reg.saved': 'Saved', 'reg.history': 'Changes', 'reg.edit': 'Edit',
  'b.processes': 'Processes', 'b.forms': 'Forms', 'b.new': 'New', 'b.newProcess': 'New process', 'b.newForm': 'New form', 'b.name': 'Name',
  'b.status.draft': 'Draft', 'b.status.active': 'Active', 'b.status.archived': 'Archived', 'b.changed': 'Unpublished changes',
  'b.save': 'Save', 'b.saved': 'Saved', 'b.publish': 'Publish', 'b.published': 'Version {v} published', 'b.archive': 'Archive', 'b.problems': 'To fix before publishing',
  'b.ready': 'Ready to publish', 'b.versions': 'Versions', 'b.note': 'What changed? (for the audit trail)', 'b.owner': 'Owner', 'b.department': 'Department',
  'b.review': 'Next review', 'b.description': 'Description', 'b.kind': 'Kind', 'b.kind.step': 'Form (used in a process)', 'b.kind.register': 'Register (data that lives on)',
  'b.purpose': 'Purpose of the process', 'b.scope': 'Scope', 'b.startForm': 'Request form (input)', 'b.none': '— none —', 'b.starters': 'Who may start',
  'b.everyone': 'Everyone', 'b.steps': 'Steps', 'b.addStep': 'Add step', 'b.preview': 'Preview', 'b.diagram': 'Flowchart',
  'b.step.task': 'Task', 'b.step.approval': 'Approval', 'b.step.automation': 'Automatic', 'b.step.end': 'End',
  'b.step.type': 'Kind of step', 'b.step.name': 'Step name', 'b.step.who': 'Who does this?', 'b.step.form': 'Form', 'b.step.due': 'Deadline (working days)',
  'b.step.instructions': 'Work instruction', 'b.step.outcome': 'Outcome', 'b.step.set': 'Calculations', 'b.step.routes': 'Routes', 'b.step.addRoute': 'Add route',
  'b.step.then': 'go to', 'b.step.otherwise': 'Otherwise continue with', 'b.step.following': 'the next step', 'b.step.delete': 'Delete step', 'b.step.when': 'If',
  'b.who.starter': 'The requester', 'b.who.manager': "The requester's manager", 'b.who.role': 'Someone with role…', 'b.who.person': 'A specific person…', 'b.who.field': 'The person chosen in field…',
  'b.fields': 'Fields', 'b.addField': 'Add field', 'b.field.label': 'Question / label', 'b.field.key': 'Technical name', 'b.field.type': 'Kind', 'b.field.required': 'Required',
  'b.field.half': 'Half width', 'b.field.help': 'Help text', 'b.field.options': 'Options (one per line)', 'b.field.formula': 'Formula', 'b.field.showWhen': 'Only show when',
  'b.field.rule': 'Check', 'b.field.ruleMsg': 'Message when the check fails', 'b.field.min': 'Minimum', 'b.field.max': 'Maximum', 'b.field.role': 'Only people with role',
  'b.field.register': 'Register', 'b.field.delete': 'Delete field', 'b.field.advanced': 'More options',
  'ft.text': 'Text', 'ft.textarea': 'Long text', 'ft.number': 'Number', 'ft.date': 'Date', 'ft.choice': 'Choice', 'ft.multi': 'Multiple choice', 'ft.yesno': 'Yes / no',
  'ft.scan': 'Scan (QR / barcode)', 'ft.person': 'Person', 'ft.record': 'From register', 'ft.calc': 'Calculation', 'ft.section': 'Heading',
  'rule.add': 'Add condition', 'rule.all': 'all', 'rule.any': 'one of the', 'rule.match': 'Must meet', 'rule.conds': 'conditions', 'rule.formula': 'Formula (advanced)',
  'op.eq': 'is', 'op.ne': 'is not', 'op.gt': 'greater than', 'op.gte': 'at least', 'op.lt': 'less than', 'op.lte': 'at most', 'op.filled': 'is filled in', 'op.empty': 'is empty', 'op.contains': 'contains',
  'yes': 'Yes', 'no': 'No', 'cancel': 'Cancel', 'close': 'Close', 'back': 'Back', 'edit': 'Edit', 'delete': 'Delete', 'loading': 'Loading…', 'search': 'Search',
  'org.title': 'Organisation', 'org.people': 'People', 'org.departments': 'Departments', 'org.addPerson': 'Add person', 'org.addDept': 'Add department',
  'org.manager': 'Manager', 'org.roles': 'Roles', 'org.rolesHint': 'Comma separated, e.g. Finance, Quality', 'org.admin': 'Administrator (may set up)',
  'org.active': 'Active', 'org.password': 'Password', 'org.passwordKeep': 'Leave empty to keep', 'org.ms': 'Microsoft linked', 'org.saved': 'Saved',
  'as.title': 'Assurance & audit', 'as.lead': 'Everything an auditor asks for, in one place.', 'as.chain': 'Audit trail', 'as.intact': 'Intact: {n} events, none changed or removed.',
  'as.broken': 'Warning: the chain is broken at event #{id}.', 'as.verify': 'Verify again', 'as.export': 'Export (CSV)', 'as.reviews': 'Review needed',
  'as.noReviews': 'All processes and forms have been reviewed on time.', 'as.overdue': 'Overdue tasks', 'as.noOverdue': 'No overdue tasks.', 'as.noOwner': 'Without owner',
  'as.events': 'Events', 'as.when': 'When', 'as.who': 'Who', 'as.what': 'What', 'as.subject': 'Subject', 'as.more': 'Load more', 'as.system': 'System',
  'as.fingerprint': 'Fingerprint of the latest event', 'as.never': 'No date',
  'set.title': 'Settings', 'set.company': 'Company', 'set.lang': 'Default language', 'set.ms': 'Microsoft 365', 'set.msLead': 'Link your Microsoft organisation and colleagues sign in with their work account.',
  'set.msLink': 'Link my Microsoft account', 'set.msLinked': 'Linked to your Microsoft organisation', 'set.msAutojoin': 'Colleagues from our Microsoft organisation may join by themselves',
  'set.msUnlink': 'Unlink', 'set.msOff': 'Microsoft sign-in is not enabled on this server yet (MS_CLIENT_ID and MS_CLIENT_SECRET).', 'set.msTaken': 'This Microsoft organisation is already linked to another company.',
  'set.msDone': 'Microsoft is linked.', 'set.me': 'My account', 'set.myLang': 'My language',
  'err.required': 'Please fill this in.', 'err.number': 'Enter a number.', 'err.date': 'Choose a valid date.', 'err.option': 'Choose a valid option.', 'err.email': 'Enter a valid e-mail address.',
  'err.taken': 'This already exists.', 'err.too_many': 'Slow down: try again in an hour.', 'err.min': 'At least {x}.', 'err.max': 'At most {x}.', 'err.minlen': 'At least {x} characters.', 'err.maxlen': 'At most {x} characters.',
  'err.rule': 'This value is not right.', 'err.self': 'You cannot remove your own admin rights.', 'err.offline': 'No connection to the server.', 'err.server': 'Something went wrong. Please try again.',
  'err.not_found': 'Not found.', 'err.not_yours': 'This is not your task.', 'err.task_done': 'This task has already been completed.', 'err.not_allowed': 'You are not allowed to do that.', 'err.admin': 'Administrators only.',
  'err.check': 'Please check the highlighted fields.',

  'fm.make': 'Create form',
  'fm.edit': 'Edit form',
  'fm.close': 'Close form',
  'fm.remove': 'Remove',
  'fm.copy': 'Make own copy',
  'fm.existing': 'or pick an existing form…',
  'fm.fields': '{n} fields',
  'fm.of': 'Form of step “{n}”',
  'fm.ofStart': 'Request form (input of the process)',
  'fm.shared': 'Shared form, used elsewhere too',
  'fm.none': 'No form in this step',
  'nav.company': 'Company',
  'nav.manage': 'Admin',
  'nav.find': 'Find process or class',
  'nav.newProcess': 'New process',
  'nav.newClass': 'New class',
  'nav.overview': 'Everything in a list',
  'nav.classes': 'Classes',
  'nav.empty': 'Nothing yet. Create a process or a class.',
  'nav.draft': 'draft',
  'tab.overview': 'Overview',
  'tab.cases': 'Cases',
  'tab.design': 'Design',
  'tab.records': 'Items',
  'tab.classdesign': 'Class design',
  'br.title': 'Processes and classes',
  'br.lead': 'Everything this company describes, by folder. Open a folder in the menu on the left.',
  'br.process': 'Process',
  'br.class': 'Class',
};
const dict: Record<Lang, Record<Key, string>> = { nl, en };

export function t(key: Key | string, vars: Record<string, unknown> = {}): string {
  const s = (dict[state.lang] as Record<string, string>)[key] ?? (nl as Record<string, string>)[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}
/** Validation codes from the shared logic ("min:1", "rule:message") → readable text. */
export function errText(code: string | undefined): string {
  if (!code) return '';
  const [k, ...rest] = code.split(':');
  const arg = rest.join(':');
  if (k === 'rule' && arg) return arg;
  return t('err.' + k, { x: arg });
}
export function fmtDate(s: string | null | undefined, withTime = false): string {
  if (!s) return '';
  const d = new Date(s.length <= 10 ? s + 'T00:00:00' : s.replace(' ', 'T') + 'Z');
  return d.toLocaleString(state.lang === 'nl' ? 'nl-NL' : 'en-GB', withTime ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtValue(v: unknown): string {
  if (v == null || v === '') return '–';
  if (typeof v === 'boolean') return v ? t('yes') : t('no');
  if (typeof v === 'number') return v.toLocaleString(state.lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumFractionDigits: 2 });
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return (v as { name?: string }).name || JSON.stringify(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtDate(String(v));
  return String(v);
}
