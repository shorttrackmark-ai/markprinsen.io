// Demo company: departments, people, a supplier register, and three processes (leave, purchasing, incident with
// corrective action). The cases are created by the real engine, so the audit trail is genuine.
import { TABLE, type TenantDO, type Me } from './tenant';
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
  t.startCase(me(bram), incident, { title: L('Printer offline', 'Printer offline'), category: 'IT', severity: 1, likelihood: 2, details: L('Opnieuw opgestart, werkt weer.', 'Restarted, works again.') });
}
