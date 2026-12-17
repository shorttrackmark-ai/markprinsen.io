// Demo company: departments, people, a supplier register, and three processes (leave, purchasing, incident with
// corrective action). The cases are created by the real engine, so the audit trail is genuine.
import { TABLE, type TenantDO, type Me } from './tenant';
import { upgradeCore, createUnit, setUnitPeople, setUnitBuilders } from './core';
import type { Field, FormBody, ProcessBody } from '../shared/model';
import { now } from './util';

export function seedDemo(t: TenantDO, admin: Me, demoPw: string, lang: 'nl' | 'en') {
  const L = (nl: string, en: string) => (lang === 'nl' ? nl : en);
  const sql = t.sql;
  const dep = { board: L('Directie', 'Management'), sales: L('Verkoop', 'Sales'), ops: L('Operatie', 'Operations'), fin: L('Financiën', 'Finance') };
  const role = { manager: L('Leidinggevende', 'Manager'), finance: L('Financiën', 'Finance'), quality: L('Kwaliteit', 'Quality') };

  sql.run('UPDATE people SET department = ?, roles = ? WHERE id = ?', dep.board, JSON.stringify([role.quality, role.manager]), admin.id);
  const person = (name: string, email: string, department: string, roles: string[]) =>
    sql.insert('INSERT INTO people(name, email, pw_hash, department, roles, created_at) VALUES (?,?,?,?,?,?)', name, email, demoPw, department, JSON.stringify(roles), now());
  const anna = person('Anna de Vries', 'anna@example.com', dep.sales, [role.manager]);
  const bram = person('Bram Jansen', 'bram@example.com', dep.sales, []);
  const carla = person('Carla Smit', 'carla@example.com', dep.ops, []);
  const daan = person('Daan Visser', 'daan@example.com', dep.ops, [role.manager]);
  const eva = person('Eva Mulder', 'eva@example.com', dep.fin, [role.finance]);
  for (const [d, m] of [[dep.board, admin.id], [dep.sales, anna], [dep.ops, daan], [dep.fin, eva]] as const) sql.run('INSERT INTO departments(name, manager) VALUES (?,?)', d, m);
  upgradeCore(sql);   // the departments are units from here on: managers are found there

  const review = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
  const publish = (def: 'form' | 'process', id: number, note: string) => {
    const body = sql.value<string>(`SELECT draft FROM ${TABLE[def]} WHERE id = ?`, id)!;
    sql.run('INSERT INTO versions(def, def_id, version, body, note, published_by, published_at) VALUES (?,?,?,?,?,?,?)', def, id, 1, body, note, admin.id, now());
    sql.run(`UPDATE ${TABLE[def]} SET version = 1, status = 'active' WHERE id = ?`, id);
    t.audit(admin, `${def}.published`, `${def}:${id}`, { version: 1, note });
  };
  const form = (name: string, description: string, kind: 'step' | 'register', fields: Field[], owner: number, department: string) => {
    const id = sql.insert('INSERT INTO forms(name, description, owner, department, kind, draft, review_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', name, description, owner, department, kind, JSON.stringify({ fields } satisfies Omit<FormBody, 'kind'>), review(330), now());
    publish('form', id, L('Eerste versie', 'First version'));
    return id;
  };
  const process = (name: string, description: string, body: ProcessBody, owner: number, department: string, reviewIn: number) => {
    const id = sql.insert('INSERT INTO processes(name, description, owner, department, draft, review_at, updated_at) VALUES (?,?,?,?,?,?,?)', name, description, owner, department, JSON.stringify(body), review(reviewIn), now());
    publish('process', id, L('Eerste versie', 'First version'));
    return id;
  };

  // ---------------------------------------------------------------- forms
  const supplier = form(L('Leverancier', 'Supplier'), L('Goedgekeurde leveranciers en hun voorwaarden.', 'Approved suppliers and their terms.'), 'register', [
    { key: 'name', label: L('Bedrijfsnaam', 'Company name'), type: 'text', required: true },
    { key: 'country', label: L('Land', 'Country'), type: 'choice', options: [L('Nederland', 'Netherlands'), L('België', 'Belgium'), L('Duitsland', 'Germany'), L('Overig', 'Other')], required: true, half: true },
    { key: 'payment_days', label: L('Betaaltermijn (dagen)', 'Payment term (days)'), type: 'number', min: 0, max: 120, half: true },
    { key: 'approved', label: L('Leveranciersbeoordeling goedgekeurd', 'Supplier assessment passed'), type: 'yesno' },
    { key: 'contact', label: L('Contact e-mail', 'Contact e-mail'), type: 'text' },
  ], eva, dep.fin);
  const leaveForm = form(L('Verlofaanvraag', 'Leave request'), '', 'step', [
    { key: 'kind', label: L('Soort verlof', 'Type of leave'), type: 'choice', options: [L('Vakantie', 'Vacation'), L('Bijzonder verlof', 'Special leave'), L('Anders', 'Other')], required: true },
    { key: 'from', label: L('Eerste dag', 'First day'), type: 'date', required: true, half: true },
    { key: 'to', label: L('Laatste dag', 'Last day'), type: 'date', required: true, half: true, rule: { clauses: [], formula: 'to >= from' }, ruleMessage: L('De laatste dag ligt vóór de eerste dag.', 'The last day is before the first day.') },
    { key: 'days', label: L('Werkdagen', 'Working days'), type: 'calc', formula: 'WORKDAYS(from, to)' },
    { key: 'note', label: L('Toelichting', 'Explanation'), type: 'textarea', required: true, showWhen: { clauses: [{ field: 'kind', op: 'eq', value: L('Anders', 'Other') }] } },
  ], admin.id, dep.board);
  const purchaseForm = form(L('Inkoopaanvraag', 'Purchase request'), '', 'step', [
    { key: 'item', label: L('Wat heb je nodig?', 'What do you need?'), type: 'text', required: true, max: 120 },
    { key: 'supplier', label: L('Leverancier', 'Supplier'), type: 'record', recordForm: supplier, required: true,
      rule: { clauses: [{ field: 'supplier.approved', op: 'eq', value: true }] }, ruleMessage: L('Deze leverancier is (nog) niet goedgekeurd.', 'This supplier has not been approved (yet).') },
    { key: 'qty', label: L('Aantal', 'Quantity'), type: 'number', required: true, min: 1, half: true },
    { key: 'price', label: L('Prijs per stuk (€, excl. btw)', 'Unit price (€, excl. VAT)'), type: 'number', required: true, min: 0, half: true },
    { key: 'total', label: L('Totaal (€)', 'Total (€)'), type: 'calc', formula: 'ROUND(qty * price, 2)' },
    { key: 'budget_holder', label: L('Budgethouder', 'Budget holder'), type: 'person', role: role.manager, required: true, showWhen: { clauses: [{ field: 'total', op: 'gt', value: 250 }] }, help: L('Nodig boven € 250.', 'Needed above € 250.') },
  ], eva, dep.fin);
  const incidentForm = form(L('Incidentmelding', 'Incident report'), '', 'step', [
    { key: 'title', label: L('Wat is er gebeurd?', 'What happened?'), type: 'text', required: true },
    { key: 'category', label: L('Soort', 'Category'), type: 'choice', options: [L('Kwaliteit', 'Quality'), L('Veiligheid', 'Safety'), L('Klacht', 'Complaint'), 'IT'], required: true },
    { key: 'severity', label: L('Ernst (1–5)', 'Severity (1–5)'), type: 'number', min: 1, max: 5, required: true, half: true },
    { key: 'likelihood', label: L('Kans (1–5)', 'Likelihood (1–5)'), type: 'number', min: 1, max: 5, required: true, half: true },
    { key: 'risk', label: L('Risicoscore', 'Risk score'), type: 'calc', formula: 'severity * likelihood' },
    { key: 'details', label: L('Omschrijving', 'Description'), type: 'textarea', required: true },
  ], daan, dep.ops);
  const supplierCheckForm = form(L('Leverancier om te beoordelen', 'Supplier to assess'), '', 'step', [
    { key: 'company', label: L('Bedrijfsnaam van de leverancier', 'Supplier company name'), type: 'text', required: true },
  ], eva, dep.fin);
  const actionForm = form(L('Corrigerende maatregel', 'Corrective action'), '', 'step', [
    { key: 'cause', label: L('Grondoorzaak', 'Root cause'), type: 'textarea', required: true, help: L('Vraag vijf keer "waarom?".', 'Ask "why?" five times.') },
    { key: 'action', label: L('Maatregel', 'Action'), type: 'textarea', required: true },
    { key: 'action_owner', label: L('Uitvoerder', 'Action owner'), type: 'person', required: true, half: true },
    { key: 'deadline', label: L('Deadline', 'Deadline'), type: 'date', required: true, half: true, rule: { clauses: [], formula: 'deadline >= TODAY()' }, ruleMessage: L('Kies een datum in de toekomst.', 'Choose a future date.') },
  ], daan, dep.ops);

  // ---------------------------------------------------------------- processes
  const reject = { clauses: [{ field: 'decision', op: 'eq' as const, value: 'reject' }] };
  const leave = process(L('Verlof aanvragen', 'Request leave'), L('Vrije dagen aanvragen; langer dan 3 dagen keurt je leidinggevende goed.', 'Ask for days off; more than 3 days is approved by your manager.'), {
    purpose: L('Verlof is geregistreerd en langere afwezigheid is tijdig afgestemd.', 'Leave is registered and longer absence is agreed in time.'), scope: L('Alle medewerkers', 'All employees'),
    startForm: leaveForm, starters: [], steps: [
      { id: 'check', type: 'automation', name: L('Langer dan 3 dagen?', 'More than 3 days?'), routes: [{ when: { clauses: [{ field: 'days', op: 'gt', value: 3 }] }, goto: 'approve' }], next: 'ok' },
      { id: 'approve', type: 'approval', name: L('Akkoord leidinggevende', 'Manager approval'), assignee: { kind: 'manager' }, dueDays: 2, routes: [{ when: reject, goto: 'no' }], next: 'ok',
        instructions: L('Kijk naar de teamplanning en drukke periodes. Stel bij afwijzen een alternatief voor.', 'Check team planning and peak periods. When rejecting, suggest an alternative.') },
      { id: 'ok', type: 'end', name: L('Goedgekeurd', 'Approved'), outcome: L('Goedgekeurd', 'Approved') },
      { id: 'no', type: 'end', name: L('Afgewezen', 'Rejected'), outcome: L('Afgewezen', 'Rejected') },
    ] }, admin.id, dep.board, 200);
  const purchase = process(L('Inkoop', 'Purchasing'), L('Iets bestellen; boven € 250 keurt de budgethouder goed, boven € 1.000 ook Financiën.', 'Order something; above € 250 the budget holder approves, above € 1,000 Finance as well.'), {
    purpose: L('Uitgaven zijn beheerst en elke aankoop is door de juiste persoon goedgekeurd.', 'Spending is controlled and every purchase is approved by the right person.'), scope: L('Alle aankopen bij externe leveranciers', 'All purchases from external suppliers'),
    startForm: purchaseForm, starters: [], steps: [
      { id: 'route', type: 'automation', name: L('Bepaal goedkeuring', 'Decide approval'), routes: [{ when: { clauses: [{ field: 'total', op: 'gt', value: 250 }] }, goto: 'bh' }], next: 'order' },
      { id: 'bh', type: 'approval', name: L('Akkoord budgethouder', 'Budget holder approval'), assignee: { kind: 'field', field: 'budget_holder' }, dueDays: 2,
        routes: [{ when: reject, goto: 'no' }, { when: { clauses: [{ field: 'total', op: 'gt', value: 1000 }] }, goto: 'fin' }], next: 'order', instructions: L('Past dit binnen het budget en is het echt nodig?', 'Does this fit the budget and is it really needed?') },
      { id: 'fin', type: 'approval', name: L('Akkoord Financiën', 'Finance approval'), assignee: { kind: 'role', role: role.finance }, dueDays: 3, routes: [{ when: reject, goto: 'no' }], next: 'order' },
      { id: 'order', type: 'task', name: L('Bestelling plaatsen', 'Place the order'), assignee: { kind: 'role', role: role.finance }, dueDays: 3, instructions: L('Bestel bij de gekozen leverancier en noteer het ordernummer.', 'Order from the chosen supplier and note the order number.') },
      { id: 'done', type: 'end', name: L('Besteld', 'Ordered'), outcome: L('Besteld', 'Ordered') },
      { id: 'no', type: 'end', name: L('Afgewezen', 'Rejected'), outcome: L('Afgewezen', 'Rejected') },
    ] }, eva, dep.fin, 120);
  const approveSup = process(L('Leverancier goedkeuren', 'Approve a supplier'), L('Zoek de leverancier in het register en zet hem op goedgekeurd.', 'Find the supplier in the register and mark it approved.'), {
    purpose: L('Alleen goedgekeurde leveranciers worden gebruikt.', 'Only approved suppliers are used.'), scope: L('Alle leveranciers', 'All suppliers'),
    startForm: supplierCheckForm, starters: [], steps: [
      { id: 'find', type: 'register', name: L('Leverancier opzoeken', 'Find the supplier'), register: { form: supplier, mode: 'find', match: 'name', value: 'company', as: 'sup' }, routes: [{ when: { clauses: [{ field: 'sup', op: 'empty' }] }, goto: 'new' }], next: 'review' },
      { id: 'new', type: 'register', name: L('Nieuwe leverancier vastleggen', 'Register the new supplier'), register: { form: supplier, mode: 'create', map: [{ field: 'name', value: 'company' }, { field: 'country', value: '"' + L('Overig', 'Other') + '"' }, { field: 'approved', value: 'false' }], as: 'sup' }, next: 'review' },
      { id: 'review', type: 'approval', name: L('Akkoord Financiën', 'Finance approval'), assignee: { kind: 'role', role: role.finance }, dueDays: 3, routes: [{ when: reject, goto: 'no' }], next: 'mark', instructions: L('Heeft de leverancier de beoordeling doorstaan?', 'Did the supplier pass the assessment?') },
      { id: 'mark', type: 'register', name: L('Zet op goedgekeurd', 'Mark as approved'), register: { form: supplier, mode: 'update', target: 'sup', map: [{ field: 'approved', value: 'true' }] }, next: 'ok' },
      { id: 'ok', type: 'end', name: L('Goedgekeurd', 'Approved'), outcome: L('Goedgekeurd', 'Approved') },
      { id: 'no', type: 'end', name: L('Afgewezen', 'Rejected'), outcome: L('Afgewezen', 'Rejected') },
    ] }, eva, dep.fin, 150);
  const incident = process(L('Incident en corrigerende maatregel', 'Incident and corrective action'), L('Meld een incident; bij middel of hoog risico volgt een oorzaakanalyse en maatregel.', 'Report an incident; medium or high risk gets a root-cause analysis and action.'), {
    purpose: L('Leren van incidenten en herhaling voorkomen (ISO 9001 §10.2).', 'Learn from incidents and prevent recurrence (ISO 9001 §10.2).'), scope: L('Kwaliteit, veiligheid, klachten en IT', 'Quality, safety, complaints and IT'),
    startForm: incidentForm, starters: [], steps: [
      { id: 'triage', type: 'automation', name: L('Risico middel of hoog?', 'Medium or high risk?'), routes: [{ when: { clauses: [{ field: 'risk', op: 'gte', value: 6 }] }, goto: 'capa' }], next: 'logged' },
      { id: 'capa', type: 'task', name: L('Oorzaak en maatregel', 'Root cause and action'), formId: actionForm, assignee: { kind: 'manager' }, dueDays: 5, instructions: L('Zoek de grondoorzaak, niet de schuldige. Eén eigenaar, een haalbare deadline.', 'Find the root cause, not the culprit. One owner, a realistic deadline.') },
      { id: 'verify', type: 'approval', name: L('Effectiviteit controleren', 'Verify effectiveness'), assignee: { kind: 'role', role: role.quality }, dueDays: 10, routes: [{ when: reject, goto: 'capa' }], next: 'closed', instructions: L('Is de maatregel uitgevoerd en werkt hij? Zo niet: afwijzen, dan gaat de zaak terug.', 'Was the action carried out and does it work? If not: reject, and the case goes back.') },
      { id: 'closed', type: 'end', name: L('Maatregel afgerond', 'Action completed'), outcome: L('Maatregel afgerond', 'Action completed') },
      { id: 'logged', type: 'end', name: L('Geregistreerd', 'Registered'), outcome: L('Geregistreerd', 'Registered') },
    ] }, daan, dep.ops, -5); // review date in the past: shows up under Assurance

  // ---------------------------------------------------------------- register records
  const sup = (name: string, country: string, days: number, approved: boolean) => {
    const id = sql.insert('INSERT INTO records(form_id, version, data, created_by, created_at) VALUES (?,?,?,?,?)', supplier, 1, JSON.stringify({ name, country, payment_days: days, approved, contact: null }), eva, now());
    t.audit(t.meOf(eva), 'record.created', `record:${id}`, { register: L('Leverancier', 'Supplier'), name });
    return id;
  };
  const coolblue = sup('Coolblue Zakelijk', L('Nederland', 'Netherlands'), 14, true);
  sup('Office Centre', L('België', 'Belgium'), 30, true);
  sup('Goedkoop Gadgets BV', L('Overig', 'Other'), 60, false);

  // ---------------------------------------------------------------- cases, run through the engine
  const me = (id: number) => t.meOf(id)!;
  const taskOf = (caseId: number) => sql.value<number>("SELECT id FROM tasks WHERE case_id = ? AND status = 'open' ORDER BY id DESC", caseId)!;
  const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  t.startCase(me(bram), leave, { kind: L('Vakantie', 'Vacation'), from: day(20), to: day(21) });
  t.startCase(me(bram), leave, { kind: L('Vakantie', 'Vacation'), from: day(30), to: day(40) });          // waits for Anna
  const p1 = t.startCase(me(bram), purchase, { item: L('Laptops', 'Laptops'), supplier: coolblue, qty: 2, price: 850, budget_holder: anna }).caseId;
  t.completeTask(me(anna), taskOf(p1), { decision: 'approve' });                                          // > € 1,000: now with Finance (Eva)
  const p2 = t.startCase(me(carla), purchase, { item: L('Veiligheidsschoenen', 'Safety shoes'), supplier: coolblue, qty: 3, price: 60 }).caseId;
  t.completeTask(me(eva), taskOf(p2), {});                                                                // ordered
  const i1 = t.startCase(me(carla), incident, { title: L('Natte vloer bij de ingang', 'Wet floor at the entrance'), category: L('Veiligheid', 'Safety'), severity: 4, likelihood: 3, details: L('Bijna uitgegleden na regen.', 'Nearly slipped after rain.') }).caseId;
  t.completeTask(me(daan), taskOf(i1), { data: { cause: L('Geen mat bij de ingang', 'No mat at the entrance'), action: L('Droogloopmat plaatsen en schoonmaakrooster aanpassen', 'Place a doormat and adjust the cleaning schedule'), action_owner: carla, deadline: day(14) } });
  t.startCase(me(carla), approveSup, { company: 'Coolblue Zakelijk' });                                   // found in the register, waits for Finance
  t.startCase(me(carla), approveSup, { company: 'Nieuwe Staalhandel BV' });                                // not found: registered by the step, waits for Finance
  t.startCase(me(bram), incident, { title: L('Printer offline', 'Printer offline'), category: 'IT', severity: 1, likelihood: 2, details: L('Opnieuw opgestart, werkt weer.', 'Restarted, works again.') });

  // the forms of the three starter processes belong to their process (they are made in the step)
  for (const [f, p] of [[leaveForm, leave], [purchaseForm, purchase], [incidentForm, incident], [actionForm, incident], [supplierCheckForm, approveSup]] as const) sql.run('UPDATE forms SET owner_process = ? WHERE id = ?', p, f);

  // ---- folders and tags for the three starter processes and the register
  const place = (table: 'processes' | 'forms', id: number, folder: string, tags: string[]) => sql.run(`UPDATE ${table} SET folder = ?, tags = ? WHERE id = ?`, folder, JSON.stringify(tags), id);
  place('processes', leave, L('HR/Verlof', 'HR/Leave'), [L('medewerkers', 'staff')]);
  place('processes', purchase, L('Inkoop/Bestellen', 'Purchasing/Ordering'), [L('financieel', 'financial'), L('goedkeuring', 'approval')]);
  place('processes', approveSup, L('Inkoop/Leveranciers', 'Purchasing/Suppliers'), [L('wettelijk', 'legal')]);
  place('processes', incident, L('Kwaliteit/Incidenten', 'Quality/Incidents'), [L('veiligheid', 'safety'), L('wettelijk', 'legal')]);
  place('forms', supplier, L('Inkoop/Leveranciers', 'Purchasing/Suppliers'), [L('wettelijk', 'legal')]);

  // ---- Machine inspection: two linked classes (Machine, Deviation) and one process that reads, changes, creates and links items
  const machineStatus = [L('In bedrijf', 'Running'), L('Geblokkeerd', 'Blocked')];
  const machines = form(L('Machines', 'Machines'), L('Alle machines met status, verantwoordelijke en laatste inspectie.', 'All machines with status, owner and last inspection.'), 'register', [
    { key: 'name', label: L('Naam', 'Name'), type: 'text', required: true },
    { key: 'code', label: L('Code (scan)', 'Code (scan)'), type: 'scan', required: true, half: true },
    { key: 'status', label: L('Status', 'Status'), type: 'choice', options: machineStatus, required: true, half: true },
    { key: 'owner', label: L('Verantwoordelijke', 'Owner'), type: 'person', half: true },
    { key: 'last_inspection', label: L('Laatste inspectie', 'Last inspection'), type: 'date', half: true },
  ], admin.id, dep.ops);
  const deviations = form(L('Afwijkingen', 'Deviations'), L('Vastgestelde afwijkingen, gekoppeld aan de machine waar ze bij horen.', 'Recorded deviations, linked to the machine they concern.'), 'register', [
    { key: 'title', label: L('Titel', 'Title'), type: 'text', required: true },
    { key: 'machine', label: L('Machine', 'Machine'), type: 'record', recordForm: machines, required: true, half: true },
    { key: 'found_on', label: L('Vastgesteld op', 'Found on'), type: 'date', half: true },
    { key: 'owner', label: L('Verantwoordelijke', 'Owner'), type: 'person', half: true },
    { key: 'status', label: L('Status', 'Status'), type: 'choice', options: [L('Open', 'Open'), L('Afgehandeld', 'Handled')], required: true, half: true },
    { key: 'description', label: L('Omschrijving', 'Description'), type: 'textarea' },
  ], admin.id, dep.ops);
  const inspectForm = form(L('Inspectie', 'Inspection'), '', 'step', [
    { key: 'machine', label: L('Machine', 'Machine'), type: 'record', recordForm: machines, required: true },
    { key: 'inspected', label: L('Inspectiedatum', 'Inspection date'), type: 'date', required: true, half: true },
    { key: 'temperature', label: L('Temperatuur (°C)', 'Temperature (°C)'), type: 'number', half: true },
    { key: 'result', label: L('Inspectieresultaat', 'Inspection result'), type: 'choice', options: [L('Goedgekeurd', 'Passed'), L('Afgekeurd', 'Failed')], required: true },
    { key: 'remarks', label: L('Opmerkingen', 'Remarks'), type: 'textarea', required: true, showWhen: { clauses: [{ field: 'result', op: 'eq', value: L('Afgekeurd', 'Failed') }] }, help: L('Wat is er mis? Dit komt in de afwijking.', 'What is wrong? This goes into the deviation.') },
  ], daan, dep.ops);
  const fixForm = form(L('Herstel', 'Repair'), '', 'step', [
    { key: 'repair', label: L('Wat is er gedaan?', 'What was done?'), type: 'textarea', required: true },
  ], daan, dep.ops);
  const sMachine = (id: string, name: string, map: { field: string; value: string }[], next: string) =>
    ({ id, type: 'register' as const, name, register: { form: machines, mode: 'update' as const, target: 'machine', map }, next });
  const inspect = process(L('Machine-inspectie', 'Machine inspection'), L('Inspecteer een machine; bij afkeuring wordt de machine geblokkeerd en volgt een afwijking met herstel.', 'Inspect a machine; if it fails it is blocked and a deviation with a repair follows.'), {
    purpose: L('Alleen veilige machines blijven in bedrijf.', 'Only safe machines stay in operation.'), scope: L('Alle machines', 'All machines'),
    startForm: inspectForm, starters: [], steps: [
      { id: 'get', type: 'register', name: L('Machine ophalen', 'Fetch the machine'), register: { form: machines, mode: 'find', match: '@id', value: 'machine', as: 'mach' }, routes: [{ when: { clauses: [{ field: 'result', op: 'eq', value: L('Afgekeurd', 'Failed') }] }, goto: 'block' }], next: 'pass' },
      { ...sMachine('pass', L('Laatste inspectie bijwerken', 'Update last inspection'), [{ field: 'last_inspection', value: 'inspected' }], 'ok') },
      { ...sMachine('block', L('Machine blokkeren', 'Block the machine'), [{ field: 'status', value: '"' + machineStatus[1] + '"' }, { field: 'last_inspection', value: 'inspected' }], 'dev') },
      { id: 'dev', type: 'register', name: L('Afwijking aanmaken en koppelen', 'Create and link a deviation'), register: { form: deviations, mode: 'create', as: 'dev', map: [
        { field: 'title', value: 'CONCAT("' + L('Afgekeurd: ', 'Failed: ') + '", mach.name)' }, { field: 'machine', value: 'machine' }, { field: 'found_on', value: 'inspected' },
        { field: 'owner', value: 'mach.owner' }, { field: 'status', value: '"' + L('Open', 'Open') + '"' }, { field: 'description', value: 'remarks' }] }, next: 'fix' },
      { id: 'fix', type: 'task', name: L('Afwijking herstellen', 'Repair the deviation'), formId: fixForm, assignee: { kind: 'field', field: 'mach.owner' }, dueDays: 5, instructions: L('Herstel de machine en beschrijf wat je gedaan hebt.', 'Repair the machine and describe what you did.'), next: 'free' },
      { ...sMachine('free', L('Machine weer vrijgeven', 'Release the machine'), [{ field: 'status', value: '"' + machineStatus[0] + '"' }], 'close') },
      { id: 'close', type: 'register', name: L('Afwijking afhandelen', 'Close the deviation'), register: { form: deviations, mode: 'update', target: 'dev', map: [{ field: 'status', value: '"' + L('Afgehandeld', 'Handled') + '"' }] }, next: 'fixed' },
      { id: 'ok', type: 'end', name: L('Goedgekeurd', 'Passed'), outcome: L('Goedgekeurd', 'Passed') },
      { id: 'fixed', type: 'end', name: L('Afgekeurd en hersteld', 'Failed and repaired'), outcome: L('Afgekeurd en hersteld', 'Failed and repaired') },
    ] }, daan, dep.ops, 90);
  sql.run('UPDATE forms SET owner_process = ? WHERE id IN (?, ?)', inspect, inspectForm, fixForm);
  place('processes', inspect, L('Operatie/Onderhoud', 'Operations/Maintenance'), [L('veiligheid', 'safety')]);
  place('forms', machines, L('Operatie/Onderhoud', 'Operations/Maintenance'), [L('veiligheid', 'safety')]);
  place('forms', deviations, L('Operatie/Onderhoud', 'Operations/Maintenance'), [L('veiligheid', 'safety'), L('kwaliteit', 'quality')]);
  const machine = (name: string, code: string, owner: number, ownerName: string, last: string | null) =>
    sql.insert('INSERT INTO records(form_id, version, data, created_by, created_at) VALUES (?,?,?,?,?)', machines, 1, JSON.stringify({ name, code, status: machineStatus[0], owner, owner_label: ownerName, last_inspection: last }), admin.id, now());
  const z1 = machine('Zaagmachine Z1', 'MCH-0001', carla, 'Carla Smit', null);
  const k2 = machine('Kantbank K2', 'MCH-0002', admin.id, sql.value<string>('SELECT name FROM people WHERE id = ?', admin.id)!, null);   // the demo visitor owns this one: the repair task lands on their list
  machine('Compressor C1', 'MCH-0003', daan, 'Daan Visser', null);
  {
    const d = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
    t.startCase(t.meOf(carla)!, inspect, { machine: z1, inspected: d(-1), temperature: 41, result: L('Goedgekeurd', 'Passed') });                    // passes: last inspection is set
    t.startCase(t.meOf(carla)!, inspect, { machine: k2, inspected: d(0), temperature: 78, result: L('Afgekeurd', 'Failed'), remarks: L('Lager loopt heet en maakt lawaai.', 'The bearing runs hot and is noisy.') }); // fails: blocked, deviation created, task for the owner
  }

  // ---- a fuller company: more processes (classes) in folders, more registers, so the structure shows at a realistic size
  const simple = (name: string, folder: string, tags: string[], department: string, who: 'starter' | 'manager' | 'role', roleName?: string, instances = 0) => {
    const body: ProcessBody = { purpose: L('Zo voeren we dit uit: ', 'How we carry this out: ') + name.toLowerCase() + '.', scope: '', startForm: null, starters: [], steps: [
      { id: 's1', type: 'task', name: L('Uitvoeren', 'Carry out'), instructions: L('Voer de werkzaamheden uit en rond af.', 'Do the work and finish.'), assignee: who === 'role' ? { kind: 'role', role: roleName! } : { kind: who }, dueDays: 5 },
      { id: 'end', type: 'end', name: L('Klaar', 'Done'), outcome: L('Afgerond', 'Done') }] };
    const id = process(name, '', body, admin.id, department, 90 + Math.floor(Math.random() * 200));
    place('processes', id, folder, tags);
    for (let k = 0; k < instances; k++) t.startCase(me(k % 2 ? bram : carla), id, {});
    return id;
  };
  const cat: [string, string, string[], string, 'starter' | 'manager' | 'role', string?, number?][] = [
    [L('Leveranciersbeoordeling', 'Supplier assessment'), L('Inkoop/Leveranciers', 'Purchasing/Suppliers'), [L('wettelijk', 'legal')], dep.fin, 'role', role.finance, 1],
    [L('Nieuwe leverancier aanmelden', 'Onboard a supplier'), L('Inkoop/Leveranciers', 'Purchasing/Suppliers'), [L('financieel', 'financial')], dep.fin, 'role', role.finance],
    [L('Afwijkende levering', 'Deviating delivery'), L('Inkoop/Leveranciers', 'Purchasing/Suppliers'), [L('kwaliteit', 'quality')], dep.ops, 'manager', undefined, 2],
    [L('Inkooporder plaatsen', 'Place a purchase order'), L('Inkoop/Bestellen', 'Purchasing/Ordering'), [L('financieel', 'financial')], dep.fin, 'starter', undefined, 2],
    [L('Factuur controleren', 'Check an invoice'), L('Financiën/Facturen', 'Finance/Invoices'), [L('financieel', 'financial')], dep.fin, 'role', role.finance, 2],
    [L('Declaratie indienen', 'Submit an expense claim'), L('Financiën/Facturen', 'Finance/Invoices'), [L('medewerkers', 'staff')], dep.fin, 'manager', undefined, 1],
    [L('Kredietcontrole klant', 'Customer credit check'), L('Financiën/Debiteuren', 'Finance/Receivables'), [L('financieel', 'financial')], dep.fin, 'role', role.finance],
    [L('Betalingsherinnering', 'Payment reminder'), L('Financiën/Debiteuren', 'Finance/Receivables'), [L('financieel', 'financial')], dep.fin, 'starter', undefined, 1],
    [L('Nieuwe medewerker', 'New employee'), L('HR/In dienst', 'HR/Hiring'), [L('medewerkers', 'staff')], dep.board, 'manager', undefined, 1],
    [L('Uit dienst', 'Leaving employee'), L('HR/In dienst', 'HR/Hiring'), [L('medewerkers', 'staff')], dep.board, 'manager'],
    [L('Ziekmelding', 'Sick leave report'), L('HR/Verlof', 'HR/Leave'), [L('medewerkers', 'staff'), L('wettelijk', 'legal')], dep.board, 'manager', undefined, 1],
    [L('Functioneringsgesprek', 'Performance review'), L('HR/Gesprekken', 'HR/Reviews'), [L('medewerkers', 'staff')], dep.board, 'manager'],
    [L('Interne audit', 'Internal audit'), L('Kwaliteit/Audits', 'Quality/Audits'), [L('wettelijk', 'legal'), L('kwaliteit', 'quality')], dep.board, 'role', role.quality, 1],
    [L('Klacht afhandelen', 'Handle a complaint'), L('Kwaliteit/Klachten', 'Quality/Complaints'), [L('klant', 'customer'), L('kwaliteit', 'quality')], dep.sales, 'manager', undefined, 2],
    [L('Wijzigingsverzoek', 'Change request'), L('Kwaliteit/Wijzigingen', 'Quality/Changes'), [L('kwaliteit', 'quality')], dep.board, 'role', role.quality],
    [L('Documentbeheer: herziening', 'Document review'), L('Kwaliteit/Wijzigingen', 'Quality/Changes'), [L('wettelijk', 'legal')], dep.board, 'role', role.quality],
    [L('Onderhoud machine', 'Machine maintenance'), L('Operatie/Onderhoud', 'Operations/Maintenance'), [L('veiligheid', 'safety')], dep.ops, 'manager', undefined, 2],
    [L('Storing melden', 'Report a breakdown'), L('Operatie/Onderhoud', 'Operations/Maintenance'), [L('veiligheid', 'safety')], dep.ops, 'starter', undefined, 2],
    [L('Keuring gereedschap', 'Tool inspection'), L('Operatie/Veiligheid', 'Operations/Safety'), [L('veiligheid', 'safety'), L('wettelijk', 'legal')], dep.ops, 'manager'],
    [L('Gevaarlijke stoffen registreren', 'Register hazardous substances'), L('Operatie/Veiligheid', 'Operations/Safety'), [L('wettelijk', 'legal')], dep.ops, 'role', role.quality],
    [L('Goederen ontvangen', 'Receive goods'), L('Operatie/Magazijn', 'Operations/Warehouse'), [L('voorraad', 'stock')], dep.ops, 'starter', undefined, 2],
    [L('Voorraadtelling', 'Stock count'), L('Operatie/Magazijn', 'Operations/Warehouse'), [L('voorraad', 'stock')], dep.ops, 'manager'],
    [L('Offerte opstellen', 'Prepare a quote'), L('Verkoop/Offertes', 'Sales/Quotes'), [L('klant', 'customer')], dep.sales, 'starter', undefined, 1],
    [L('Order verwerken', 'Process an order'), L('Verkoop/Orders', 'Sales/Orders'), [L('klant', 'customer')], dep.sales, 'starter', undefined, 2],
    [L('Retour afhandelen', 'Handle a return'), L('Verkoop/Orders', 'Sales/Orders'), [L('klant', 'customer')], dep.sales, 'manager'],
    [L('Privacyverzoek (AVG)', 'Privacy request (GDPR)'), L('Kwaliteit/Klachten', 'Quality/Complaints'), [L('wettelijk', 'legal'), L('klant', 'customer')], dep.board, 'role', role.quality],
  ];
  for (const c of cat) simple(c[0], c[1], c[2], c[3], c[4], c[5], c[6] ?? 0);

  const asset = (name: string, description: string, folder: string, tags: string[], rows: [string, string][]) => {
    const id = form(name, description, 'register', [
      { key: 'name', label: L('Naam', 'Name'), type: 'text', required: true },
      { key: 'code', label: L('Code (scan)', 'Code (scan)'), type: 'scan', required: true },
      { key: 'notes', label: L('Opmerking', 'Notes'), type: 'textarea' }], admin.id, dep.ops);
    place('forms', id, folder, tags);
    for (const [n, code] of rows) sql.run('INSERT INTO records(form_id, version, data, created_by, created_at) VALUES (?,?,?,?,?)', id, 1, JSON.stringify({ name: n, code, notes: null }), admin.id, now());
  };
  asset(L('Gereedschap', 'Tools'), L('Keuringsplichtig gereedschap.', 'Tools that must be inspected.'), L('Operatie/Veiligheid', 'Operations/Safety'), [L('veiligheid', 'safety'), L('wettelijk', 'legal')], [['Boormachine B7', 'GRD-0007'], ['Slijptol S3', 'GRD-0003']]);
  asset(L('Klanten', 'Customers'), L('Klanten met klantnummer.', 'Customers with customer number.'), L('Verkoop/Orders', 'Sales/Orders'), [L('klant', 'customer')], [['Bakkerij Smit', 'KLT-1001'], ['Van Dijk Installatie', 'KLT-1002']]);
  asset(L('Certificaten', 'Certificates'), L('Certificaten en keurmerken.', 'Certificates and marks.'), L('Kwaliteit/Audits', 'Quality/Audits'), [L('wettelijk', 'legal')], [['ISO 9001', 'CRT-0001'], ['VCA**', 'CRT-0002']]);

  // ---- jobs and groups in the organisation tree, and a builder: Daan (manager Operations) may build in Operations and everything below it
  upgradeCore(sql);
  const unitOf = (n: string) => sql.value<number>("SELECT id FROM units WHERE kind = 'department' AND lower(name) = lower(?) ORDER BY id", n)!;
  const buyer = createUnit(sql, { kind: 'job', name: L('Inkoper', 'Buyer'), parent: unitOf(L('Inkoop', 'Purchasing')) });
  const keeper = createUnit(sql, { kind: 'job', name: L('Magazijnbeheerder', 'Warehouse keeper'), parent: unitOf(dep.ops) });
  const safety = createUnit(sql, { kind: 'group', name: L('Veiligheidscommissie', 'Safety committee'), parent: unitOf(dep.board) });
  setUnitPeople(sql, keeper, [carla]); setUnitPeople(sql, safety, [daan, eva, admin.id]); setUnitPeople(sql, buyer, []);
  setUnitBuilders(sql, unitOf(dep.ops), [daan]);
}
