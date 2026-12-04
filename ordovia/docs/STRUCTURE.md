# How Ordovia keeps a growing company tidy

Ordovia is **the interface between departments and systems**: a process is a service with a defined input (its request form),
a status you can follow, and a result. It does not replace e-mail or chat; it replaces the "can you send me…" between them.

## Three layers

1. **Organisation** – *Areas* (a department or domain, with an owner), *people*, *tags*.
2. **Definitions** (what you design). Every definition has: **area, owner, status (draft → active → archived), review date, version history, audit trail.**
   - **Service** (a *flow*): input = request form, steps, outputs, due times. Only *active* services can be started.
   - **Form** – three intended kinds (not built yet, see *Decisions*): **register** (long-lived master data such as suppliers, shown under Data),
     **request** (the input of exactly one service) and **step** (used in a task; shared ones like "Approval" allowed).
   - **Document** (not built yet): policies, work instructions, templates, attached to an area / service / step, with owner and review date.
   - **Dashboard.**
3. **Runtime** (what happens): *run*, *task*, *record*, *event*. A form is either submitted or gone – no half-filled records.

Integration: *API tokens* (act as a chosen person), *public web forms* (a service's request form, no login), *webhook steps*, *callbacks*.

## Rules of the road

- One owner, one area per definition. Unowned or area-less things show up in **Control › Health**.
- Delete only what is archived. Archive first; restore any time.
- An *active* service can never have open issues: saving it with issues makes it a draft again.
- Changes are logged (**Control › Activity**); a flow's earlier versions can be looked at and restored.
- Review dates: a service not reviewed within its cycle is flagged in Health and in the handbook.
- Duplicate instead of copy-pasting (not built yet).

## Decisions pending

- Form *kinds* (register / request / step) and hiding request/step forms inside their service.
- Documents as a first-class thing (text first, files on R2 later).
- Retention per class (archive finished runs after N months).

## Files and documents (built)

- **Files** live in R2 (`FILES` binding), their register in D1 (`files`). 10 MB per file; programs, web pages and scripts are refused; served with `nosniff` and a sandbox policy. A file is private to its uploader until it becomes part of a document or a saved record; loose uploads are removed after a day.
- **Documents** (norms, policies, procedures, work instructions, templates): area, owner, status, review cycle, version history (each upload is a version and counts as a review). Linked to process steps (`Documents at this step`) so they appear in the task and in the handbook. Missing owner/area/review and broken step links show up in Health.
- **File fields** in forms: the file is stored with the record and opens from the data view and the "earlier in this process" panel. Not available in public web forms.
- **Formats**: a text field can be an IBAN, Dutch postcode, phone number, web address or code, or follow your own pattern; values are checked on the server and written in one standard spelling. Number fields can require whole numbers.
- Health also warns when a formula uses a name that no earlier step provides (typo detector with "did you mean").

## Folders, chapters and Microsoft (built)
- Documents have an optional `folder` (text path, two levels: "Quality / ISO 9001"). A folder filter sits on the library page.
- A step links a document *and* the part that matters: `node.docSections = {docId: "Chapter 4.2"}`; shown at the task, in the handbook and on the document page.
- `GET /api/v1/openapi.json` (public, Swagger 2.0) imports as a Power Automate / Logic Apps custom connector. The API page explains the steps.
- Notification webhook format `teams` posts an Adaptive Card for a Teams workflow webhook (setting `notify_format`).
- Not built yet: AI steps (extract, classify, draft) and Microsoft sign-in.

## One address (built)
The example no longer has its own Worker. `ordovia` has a second D1 (`DB_DEMO`) and R2 bucket (`FILES_DEMO`); "Try the example" sets the cookie `ordovia_mode=example`, and from then on that browser's requests use the example database and its own session cookie. "Exit example" clears it. Hourly cron resets the example at 03:xx UTC. `npm run deploy` migrates both databases. The old `ordovia-demo` Worker is obsolete.

## Classes and objects (stage 1, built)
- **Class** = a form with `is_class = 1` (tick "This is a class of objects" in the form builder). Its records are **objects**: each has a page under Objects (attributes, processes that worked on it, processes you can start on it).
- **Subject**: the start step of a flow can say "Works on: <class>" (`node.subjectForm`). Whoever starts it chooses the object; the run stores `subject_form_id` / `subject_id`, and formulas read it as `subject.<attribute>` (also under the class slug). A Record step with mode update and record id `subject.id` writes results back to the object.
- **Person attributes** (`persons.attrs`, field definitions in settings `person_fields`): job title, employee number... Formulas read `initiator.job_title`; a task can be assigned to "everyone whose attribute is ..." (`assignee {type:'attr', key, value, label}`).
- Example: Machine class + "Machine calibration" process (metrologist by job title; result updates the machine).
- Not yet: file/photo attributes on persons, time-driven starts ("calibration due in 30 days"), a sub-process step, class library packs.

## Links (built)
One mechanism to connect anything to anything: table `links` (a → b, each end = type document | object | flow, plus an optional step of a flow), `note` (the chapter, page or remark that matters) and `show_if` (a formula over a run's data: at a step the link only shows when it is true). Both ends show a link: a document lists where it is used, a machine lists its photo and procedure, a step lists what it needs. A photo is a document of kind `photo` (shown as a picture). Panel: `FB.org.links` (public/js/links.js) on documents, objects, processes (handbook) and steps (designer); API `/api/links`, `/api/link-search`. Who may link: administrators and the owner of a document at either end. Deleting a document, object or process removes its links. Older step documents (`node.docIds`) still show, read-only, as "set in the flow".

## Usability pass (2026-11-12)
Home shows the person's tasks first (relative due dates), then starting a process (searchable above six), then recent cases; a started process is a **case** (nav "Cases", page /processes). A process without a request form asks before starting (no empty cases by accident). A task says who it is for ("you"), what happens next (`afterwards`, from the flow graph), and the case it belongs to. New workspaces start clean (example data only when ticked) and show a getting-started card to admins until a first process exists. Lists are sortable registers.

## Describe with AI (built)
No AI service and no key: Build › Describe with AI. The user describes a process; the app writes a prompt (format with an example, rules, the formula language, the workspace's areas, tags, person attributes and existing forms); the user pastes it into any AI (Copilot, ChatGPT, Claude) and pastes the JSON answer back. `src/bundle.js` extracts the JSON (fences, smart quotes, trailing commas), resolves every name against the workspace, checks every formula, refuses webhook steps, and returns a plan; `/api/admin/ai/preview` summarises it (or lists plain-language problems, with a "copy a message for the AI" button), `/api/admin/ai/apply` creates missing tags, forms (draft) and processes (draft, auto-layout). 154 smoke checks include an AI-built leave process that really runs end to end.

## Governance: everything has a home (built)
New forms start as drafts. Forms, processes and documents cannot become active without an area (409 "Choose an area first…"); documents need an area from the start. Health now also finds: person-attribute rules nobody satisfies, documents linked to nothing, classes without objects or processes, processes unused for six months (archive?), and near-duplicate names of processes, forms and documents.

## Templates (built)
Build › Templates: 11 ready-made processes in five packs (Health & safety: incident & corrective action, safety inspection, risk assessment, toolbox talk; People: leave, onboarding; Purchasing & finance: purchase request; Quality & equipment: machine calibration (with a Machine class), supplier approval; IT: access request). `src/templates.js`; each template is a bundle (the same format as "Describe with AI"), so it goes through the same checks and `applyPlan`: added as drafts in the chosen area, existing forms reused, missing tags created (Health reminds that nobody has them yet). test/templates.test.js verifies every template is valid, fully reachable and starts without getting stuck.

## Keeping the process moving (built)
- **Absence cover:** "I'm away…" on My tasks (and Absence in the people dialog): until a date, the chosen deputy receives the tasks that would go to the absent person (`D.covering`, migration 0008).
- **Escalation:** the hourly job flags an overdue task once and also hands it to the process owner (`tasks.escalated_at`), who sees it marked "overdue – handed to you", may complete or reassign it; the timeline records it. Process owners can also open the cases of their processes.
- **Reassign:** owner or administrator, to any active person, recorded in the timeline. `POST /api/admin/overdue-check` runs the same check on demand.

## Case report and CSV export (built)
Cases › a case › Report: a print-ready record (summary with process version, route diagram, steps with who/when, the information entered per step, the full timeline) for auditors and files; print or save as PDF from the browser. Every register has "Export CSV" (what is on screen).

## External links: the single source stays where it lives (built)
A link can point outside Ordovia (link type `url`, migration 0009; https only): a SharePoint or OneDrive file, a Teams channel, a Google Drive file, any page. It is labelled by where it lives, shows with a name and the part that matters, can carry a condition, and appears on objects, processes and steps like any other link. Ordovia only records where things are; nothing is copied and nothing is fetched.

## Process insight (built)
Handbook › a process › Performance (process owner or administrator; `GET /api/flows/:id/insight`): cases, typical time to finish (median, 9 in 10), where cases wait (average wait per step, slowest first, open and late counts), how cases end (outcomes, rejected highlighted), cases per month, share of late steps. Deliberately per process, not general BI: it is what only Ordovia knows.

## Transparency: what Ordovia knows about me (built)
Click your name in the top bar: `/me` (`GET /api/me/data`) lists everything linked to you: profile, tags and attributes, tasks done and waiting, cases started, information entered (with content in the download), files, documents and processes you own, sign-ins, API tokens, and changes made as a builder; with the reason for each and the promise that Ordovia records what is *done* in a process, nothing else (no reading, no typing speed, no activity outside processes, no scoring or ranking). One-click JSON download. Only your own data is included.

Core principle: a form is both the process step and the information (completing the step is entering the data), so data entry is never extra work and the data is the shared single source.

## Enter once (built)
A task's form takes over what an earlier step of the same case already collected: fields with the same key and type, for simple types (text, number, date, e-mail, choice, person, record). They show "Taken over from “<step>”. Change it if it is not right." Yes/no, radio and long-text answers stay empty by default (a second approval must not inherit the first decision). Per field the builder can choose Automatic, Always or Never ("Take over from earlier steps"). Later answers win over earlier ones; a take-over wins over a default value.

## Corrections as an ordinary route (built)
No messaging: if a reviewer must send work back, the process has a "Needs correction" branch (reason required) that loops to a task for the requester (the same form, all earlier answers filled in) and back to the review. The task page says "This step came back (round N)". Performance counts, per step and never per person, how often a step was done again and how many cases came back ("Done again"); a step that shows it often points to a form or instructions to improve. The Purchase request template and the AI prompt use the pattern.

## Milestone notifications and form rules (built)
- **End step notifications:** on an End step of a process, "Send a notification when a case ends here" posts `{event: "case.ended", text, process, outcome, case, link}` (plain JSON or a Teams card) to an https address, e.g. a Power Automate flow ("When an HTTP request is received") or a Teams workflow; the case timeline records it. Together with the Webhook step this lets a process *do things in Microsoft 365* through Power Automate, with nothing installed. A direct Microsoft Graph step (send mail, create items) is possible later but needs an Entra app registration, admin consent and a stored secret: ask first.
- **Standard form rules in the builder:** mandatory, min/max (numbers), whole numbers, min/max length, earliest/latest date (formulas such as TODAY()), format, pattern with message, placeholder, plus the free formula rule; checked on the screen and again on the server.

## Quieter navigation (built)
Menu for everyone: My tasks, Cases, Handbook, Data, Documents, Dashboards, Areas. Admin: Build (Flows, Forms, Templates, People & tags), Control (Health, Settings, and "More": API & web forms, Activity, SQL console). Objects live under Data (a class opens its objects; "Table view" shows the plain register); Describe with AI is reached from Flows and Templates. The Data page shows registers and objects by default; forms that exist only as steps of a process (kind "step", worked out from the flows: used as a task or request form and not as a record target or class) are one click away under "Forms of processes".

## First-time builder fixes (iteration 12)
New process / form / dashboard open a proper dialog (name, and the area it belongs to) instead of a browser prompt. In the designer a step's form can be created on the spot ("+ New form for this step": named after the step, in the process's area, as a draft) and opened with "Edit this form" (the process is saved first); archived forms are no longer offered.

## Rule builder (built)
Conditions are built, not typed: on a decision arrow ("When is this arrow taken?") and on a form field ("Show this field only when"): choose a field (by its label), "is / is not / contains / is greater than / is at least / is before / is ticked / is filled in…" depending on its type, and a value (a dropdown for choices, a date or "today" for dates); parts are joined with "and also" or "or". It reads and writes the ordinary formula (`days > 3 and type != "Sick"`), so existing rules open in it; rules it cannot read (functions, mixed and/or) show as a formula to edit, and "Edit as formula" is always available. `public/js/cond.js`, test/cond.test.js.

## Process checks (hardened)
A process cannot go live (and Health reports it as an error) when: it lacks exactly one Start or any End; a step has no way out or cannot be reached; steps are connected only to each other and cut off from Start; from some step no path leads to an End (a loop without an exit); a decision has no "otherwise" arrow, has several arrows without a rule, or a lone arrow carries a rule (the case would get stuck); plus the earlier checks (forms exist, rules and formulas valid, https addresses, public web form limits). Messages are plain sentences with the step name. test/process-checks.test.js; all templates pass.

## Phone use
On screens up to 800 px: inputs are 16 px (no zoom on focus), larger tap targets, the form's submit button is full width and stays at the bottom while scrolling, toasts appear at the top, registers wrap instead of scrolling sideways (the home "recent cases" list is a register).

## Companies (multi-tenant)
Every company has its own Durable Object database (`TenantDO`, EU) and file prefix; `ControlDO` is the register of companies and sign-in addresses. See docs/TENANCY.md. Code: src/tenantdb.js (D1-shaped adapter), src/tenant-do.js, src/tenancy.js, src/control.js; `Ctx.init()` picks the company per request. Sign-up (`POST /api/setup`) creates a company; sign-in finds it by e-mail. Run the local smoke tests with `--var DATA_REGION:local`: smoke-example, smoke, smoke-tenants.

## Accounts
An administrator adds a person without a password: they get an invitation link by e-mail and choose their own password (src/accounts.js: single-use links for invite / reset / e-mail change, table account_tokens). "Forgot your password?" on the sign-in page; "Your account" card on /me (change password, change e-mail with confirmation). E-mail goes through src/mail.js: no provider yet, so the screen shows the link to hand over; locally mails land in an outbox (GET /api/dev/outbox, local only). Sign-in is rate limited. Security review: docs/SECURITY.md. Test: scripts/smoke-accounts.mjs (needs a local server with --var DATA_REGION:local).

## Plan & billing (Stripe)
Plans by company size are in src/plans.js (prices are placeholders; Stripe price ids come from the STRIPE_PRICES variable). Billing stays OFF (nothing enforced, no banners) until the Worker secret STRIPE_SECRET_KEY exists; STRIPE_WEBHOOK_SECRET verifies the webhook (POST /api/stripe/webhook). New companies get a 14-day trial without a card. Stripe Checkout (subscription, tax, trial carried over) and the Customer Portal are started from /admin/billing. The webhook writes the billing_* settings into the company's own database; `billingAccess()` turns them into full / read-only (trial over, subscription ended, or payment failed for more than 7 days). Read-only: every change is refused with HTTP 402 and a clear message, everything can still be read and exported, and signing in, choosing a plan and changing your own password still work. A plan limits the number of active people. Usage per company and month (active people, processes started, storage) is recorded hourly in the control register (table usage). Tests: test/billing.test.js, scripts/smoke-billing.mjs (mock Stripe).

## Language (Dutch default, English)
The app's text is English in the code; Dutch is applied in the browser by `public/js/i18n.js`: a dictionary of whole sentences plus patterns (`{}` = a name or number carried over, and translated itself when it is a known phrase) looks up every text node, placeholder, title and the browser's own dialogs, and keeps watching the page. Unknown text stays English and is listed in `FB.i18n.missing`. The dictionary lives in `i18n/nl-*.json` (English → Dutch); `scripts/geni18n.mjs` (run by `npm test` and `npm run deploy`) bundles it into `public/js/nl.js` for the browser and `src/nl.gen.js` for the Worker. To find gaps, open the app in Dutch and read `FB.i18n.missing` in the console. Dates show as dd-mm-jjjj, numbers follow nl-NL.
Choice of language: the person's own (`persons.lang`, /me → Your account), else the company default (`settings.lang`, set at sign-up, Dutch unless chosen otherwise; Settings), else Dutch; a visitor without account chooses on the sign-in page (kept in the browser). Mails are written in the recipient's language.
Content: the ready-made templates are translated on the server before they are stored (`src/localize.js`), so a Dutch company gets Dutch forms and processes it can edit; only text people read is translated, never ids or field keys, and text inside formulas ("Approve") follows the option lists so rules keep working (tests check this). The example company keeps one English dataset and is shown in Dutch through the dictionary (the text inside input boxes stays English there).
Tests: test/i18n.test.js, test/templates.test.js (both languages), scripts/smoke-lang.mjs.

## Trust and leaving
**Export** (`GET /api/admin/export.zip`, administrators): one streamed ZIP (src/zip.js, src/backup.js): README, data.json (all tables, no password or token fingerprints, no sessions), a CSV per register (semicolon for Dutch Excel, comma for English), and every uploaded file with an index. **Back-ups**: every night at 03:xx UTC each company's data is written as JSON to its own place in the EU bucket (`t<id>/backups/`), the last 30 are kept; "Back up now" and a list with **Restore** are under Settings. Restoring needs the company name typed, first keeps a safety copy of the current state (`before-restore-…`), replaces all rows in one transaction inside the company's own database, rebuilds the register views, synchronises the sign-in register and signs everybody out. **Leaving** (`POST /api/admin/delete-company`, name typed): stops the Stripe subscription, deletes the files and back-ups, wipes the company's database and releases its e-mail addresses; allowed even when the workspace is read-only. **Monitoring**: Worker observability is on (Cloudflare dashboard / `wrangler tail`); server errors, cron failures and browser errors are also written (kind, place, short message, no content, deduplicated per 5 minutes, kept 14 days) to the control register; `GET /api/status` + the page /status show database and file checks and the error counts; edit `public/status-notice.json` to announce maintenance. **Legal**: draft terms, privacy statement and data processing agreement in Dutch and English under /legal (marked "draft – needs legal review", placeholders in [brackets]); linked from sign-in and sign-up. Tests: test/zip.test.js, scripts/smoke-trust.mjs.

## The website
Public pages are static files in public/: the Dutch landing page (/, index.html) and pricing (/prijzen), the English ones under /en/ (/en/, /en/pricing), shared public/site.css and public/site.js (which also redirects old `/#/…` links to `/app/#/…` and fills the plan tables from `GET /api/plans`, the one place that knows the plans: a price that is still a placeholder in src/plans.js is not shown). Three screenshots of the example are in public/img (made with a browser script from the Dutch example). **The app lives at /app/** (public/app/index.html; assets at /js and /css; links in mails, Stripe return URLs and public form links use /app/#/…). Entrances: `/app/#/signup` opens the sign-up form, `/app/#/try` opens the example at once. Legal pages: /legal; status: /status. Domain: still workers.dev; when a domain is chosen add it as a custom domain on the Worker (the app could then also move to app.<domain>). Test: scripts/smoke-site.mjs.

## Wait steps (timers), help per screen
A **Wait** step ("wait 3 days") stops the case, writes a row in `timers` (migration 0012) and continues from that step when the time is over. The hourly job (`fireTimers`, same code path as a person completing a task, via a request-less context) continues due cases; administrators can also press it by hand (`POST /api/admin/timers/run`). Resolution is therefore about one hour. A case that ended while waiting does not wake up. The designer has "+ Wait"; the process check asks for a waiting time; the case page shows "Waiting until …". Escalation of overdue tasks (to the process owner) was already there. **Help**: the "?" in the top bar (or the ? key) explains the current screen (public/js/help.js, Dutch in i18n/nl-11-help.json; test/help.test.js keeps them translated). Tests: test/wait.test.js, scripts/smoke-timers.mjs.

## Document approval (draft → approved → published)
Optional, per company (Settings: "Documents need approval before they are published"; migration 0013 gives every document version a `stage`, existing ones are published). With it on, a new document starts as a draft and a new version as a draft version; `documents.version` keeps pointing to the published version, so the library, process steps and links keep showing it. An administrator (not the person who uploaded it, unless there is only one administrator) approves; the owner or an administrator publishes; an unpublished version can be removed. Drafts and unpublished files are visible to the owner and administrators only. Waiting versions show in Health and with a badge in the library; approvals and publications go in the audit log. Test: scripts/smoke-approval.mjs.

## Sign in with Microsoft
src/msauth.js (OpenID Connect code flow + PKCE, token verification), routes `/api/ms/start` (modes login, link, invite) and `/api/ms/callback`, `/api/me/microsoft/unlink`; persons.ms_tid/ms_oid (migration 0014) and the control register's `ms_identities` (which Microsoft account belongs to which company) and `oauth_states`. Off until MS_CLIENT_ID and the secret MS_CLIENT_SECRET exist: see docs/MICROSOFT.md. Tests: test/msauth.test.js, scripts/smoke-microsoft.mjs (mock Microsoft that signs real tokens; start the Worker with the MS_* vars and MS_AUTHORITY/MS_ISSUER_BASE pointing at the mock).

## Order of the app (menu) – from December 2026
Five things for everybody: **My tasks**, **Processes** (per department; admins build here: new process, template, AI, edit), **Data** (filled-in forms per department), **Files** (the library, was "Documents"), **Dashboard**. Administrators get a **Management** group: Forms, Departments, People & roles, Health, Settings, Plan & billing, and under "More": API & web forms, Activity, SQL console. Running cases are a tab of Processes (`/cases`; `/processes/:id` is still one case). `/handbook` and `/admin/flows` lead to `/processes`; the process page is still `/handbook/:id`, the designer `/admin/flows/:id`. A new company sees "Which process do you want to arrange first?" with template cards instead of an empty app. Code: public/js/processes.js (Processes, Cases), menu in app.js `FB.shell`, first-process cards in templates.js.

## Revision management (forms and processes keep working together)
- **Forms have versions** (`forms.version`, `form_versions`, migration 0015). Every change that matters (fields, rules, name) is a new version with an optional note and an automatic list of what changed (src/revisions.js: `diffForm`). History and "Restore" are in the form builder. Field keys are fixed once saved.
- **A running case keeps the form versions it started with** (`instances.forms` = {formId: version}); new cases use the latest. Filled-in forms record the version they were made with (`submissions.form_version`).
- **A change may not break a process.** Saving a form checks every non-archived process that uses it (`formImpact`): if the change creates a new problem in an active process the save is refused (409) and the processes and problems are listed. The process check (`lintFlow`) now also finds rules, calculations and "person in field" assignments that use a field no form of the process has.
- **Data is protected.** A field's type may only change to a compatible one (text kinds, number→text) when filled-in forms exist. A removed field becomes *retired* (`forms.retired`): its data stays and its column stays in the SQL view `form_<slug>`, so dashboards and queries keep working.
- **Processes**: every save is a version (`flow_versions`) with a note and a list of what changed (`diffFlow`); the process page shows the revisions to everybody (`GET /api/handbook/:id` → `revisions`), the designer history shows notes and changes.
- Documents already had versions and the approval cycle. Tests: test/revisions.test.js, scripts/smoke-revisions.mjs.

## Step input, visibility and test mode
- **A step asks some fields of a form.** A task step (and the request at Start) may ask only chosen fields (`node.fields`); the rest are filled in at other steps. Together the steps fill in ONE filled-in form per case (`submissions`: one row per case and form that grows step by step); what each person entered at a step is also kept on the task (`tasks.data`, migration 0016). Rules across fields are checked as soon as everything they read is known (`askForm`). The process check refuses a field a step asks that the form does not have, and a required field that no step asks.
- **Who sees what a step collects** (`node.visibleTo`: everyone / only the person who does the step / people with tags). The case page shows a **case file** (what each step collected) filtered per person (`caseFile`, `canSeeStep`); administrators and the process owner always see everything; whoever entered something sees it. The case page's raw variables are for administrators/owner only. Note: the person who does a step gets the values their rules need, even from steps hidden from them.
- **Test mode** (button *Test* in the designer, `POST /api/admin/flows/:id/test`, public/js/testmode.js): walk through the process on screen, even with unsaved changes, as different people ("You are looking as…"), see who gets each step and what each person sees of the case file; nothing is saved or sent (the server replays the steps in memory with the real engine and rules). Tests: scripts/smoke-steps.mjs.

## Own classes
Process and Person are the built-in classes. Anything else the company keeps track of (machine, supplier, vehicle, location…) is an own class: a form with "This is a class of objects". **Data → "+ New class"** (public/js/classes.js) makes one in a dialog: choose a starting point (Machine, Supplier, Vehicle, Location or Something else), a name and a department; it starts with sensible fields (in the language of the person making it) and opens in the form builder. Every object gets its own page and history, can be picked in forms (field type "Link to record") and be what a process works on (Start → "Works on").

## Folders, and class versus instance
- **Folders** (`folders` table, `folder_id` on processes, forms, documents, dashboards; migrations 0015–0017) form a tree of any depth **per section** (`process`, `data`, `file`, `dashboard`). API: `/api/folders`, `/api/admin/folders` (+ `/move`, `/from-areas`), and a paged `/api/browse` (one folder at a time, search with path) for picking a link without scrolling thousands of files. UI: `public/js/explorer.js` (tree, breadcrumbs, folder cards, HTML5 drag&drop and "Move to…"), used by Processes and Data. A document's old text path ("Quality / ISO 9001") still works and is turned into folders. Deleting a folder never deletes its content. Test: `scripts/smoke-folders.mjs`.
- **Design versus real thing** is always marked with `Org.kind(k)`: navy outline = design (Class, Form, Process), teal solid = real thing (Object, Filled-in form, Case), plus a one-line strip on class, object and filled-in-form pages and a legend on Data. Dutch terms: Soort / Formulier / Proces versus Exemplaar / Ingevuld formulier / Zaak (`i18n/nl-22-kinds.json`; one place to change them).
- **Describe with AI** only gets the tags, areas and forms that exist; the prompt forbids inventing them, and the preview warns when a tag or department would be newly created (`planBundle` warnings).
- **Touch**: `@media (pointer: coarse), (max-width: 800px)` at the end of `public/css/app.css` sets 44px tap targets and 16px field text; explorer grid uses `minmax(0, 1fr)` so nothing scrolls sideways. Checked at 390 px and 820 px wide.

## Decisions, rules and forms that show things
- **Routes of a decision** (public/js/flows.js `mountRoutes`): select a decision and its panel lists "If [rule] then go to [step]" top to bottom (↑↓ changes the order the rules are checked in), then "Otherwise". Underneath it is still the arrows with `condition`: the engine takes the first arrow whose condition is true, else the arrow without condition (src/engine.js). Process levels: **Process** (design) → **Case** (one run, `instances`) → **Task** (one step of a case for one person, `tasks`).
- **Rule builder with groups** (public/js/cond.js): a rule is a tree of "all of these / any of these" groups with a "turn around (NOT)" switch and rows; it is written as an ordinary formula (`a and (b or c)`, `NOT(…)`), shown live under the builder, and "Edit as formula" gives the code. A formula the blocks cannot show stays a formula. Principle: always a no-code and a code option.
- **Forms can show things without asking**: a *Text to read* block and a *File or image to show* (a document from Files, always its current published version) are stored as `type: 'heading'` with `show: 'text' | 'file'` (`text`, `documentId`), so every place that skips headings skips them. Test: `scripts/smoke-display.mjs`.
- **Any step can branch**: the routes panel ("Where does it go next?") is in every step's panel, not only decisions; the engine already took the first true arrow from any step. A decision block stays available and also shows its routes in short lines under the diamond; a click on such a line opens that arrow. So routes are editable in two places (the step panel, the arrow).
- **Linked choice fields**: a dropdown/choice field can have `optionsFrom: { type: 'areas' | 'tags' (category) | 'class' (formId) }`; `linkOptions()` in src/index.js fills `options` whenever the forms are read, so rendering and validation always use the current list. Builder: "Options come from". Test: scripts/smoke-display.mjs.
- **Look**: light business theme on every device (dark only when `data-theme="dark"` is set on purpose; no OS auto-dark). No coloured side bars, no uppercase tracking on badges: flat 1px borders and navy.

## Local editing (who may change what)
Administrators change everything. Besides them, **the owner of a process or a form** and **the owner of its department** (`areas.owner_id`) may open and change it: designer / form builder, history, restore and test (`opts.edits: 'flow' | 'form'` on the `/api/admin/flows/:id…` and `/api/admin/forms/:id…` routes, `Context.canEditItem`). They cannot create, delete, hand over (owner), move to another department or turn a form into a class; those stay with administrators. Lists tell which items one may edit (`canEdit` in `/api/handbook` and `/api/meta`); drafts are visible to those who may edit them. Test: `scripts/smoke-editors.mjs`. Not yet: creating new items as a local editor, per-person editing of single steps.
- **Local creating**: a department owner may create processes and forms, only in a department they own (`opts.edits: 'create'`, `ownsAreaOrAdmin`); the creator becomes the owner. Buttons show for them (`Org.canCreate`).
- **Filter above every column**: `public/js/org.js` (end of file) watches `#main` and adds a filter row to every `table.grid` with 3 or more rows, whoever drew it; the texts survive redraws.
- **Dutch term**: the Dutch UI says *Procedure* (the English source text stays "Process"); *Zaak* stays for one run.
