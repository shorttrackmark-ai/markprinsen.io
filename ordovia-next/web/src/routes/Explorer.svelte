<script lang="ts">
  // Inrichten as an explorer: the company is the root, each afdeling is a page with its sub-afdelingen,
  // its procedures (with a small picture of the flowchart), its registers and its people. New things are made "here".
  import { Plus, Workflow, Database, Users, Network, Map as MapIcon, Play, ShieldCheck, List, ChevronRight, Building2 } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { org, loadUnits, session, go, toast } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import { trail, unitColor, type UnitRow } from '../lib/units';
  import MiniFlow from '../lib/ui/MiniFlow.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';

  let { params }: { params: { id?: string } } = $props();
  const id = $derived(params.id ? Number(params.id) : null);
  let procs = $state<any[] | null>(null), forms = $state<any[]>([]), people = $state<any[]>([]);
  api.get<any[]>('/admin/processes').then(r => (procs = r.filter(p => p.status !== 'archived')));
  api.get<any[]>('/admin/forms').then(r => (forms = r.filter(f => f.kind === 'register' && !f.owner_process && f.status !== 'archived')));
  api.get<{ people: any[] }>('/directory').then(d => (people = d.people)).catch(() => {});
  loadUnits(true);

  const units = $derived(org.units);
  const unit = $derived(id ? units.find(u => u.id === id) : undefined);
  const depts = (us: UnitRow[]) => us.filter(u => u.kind === 'department');
  const children = $derived(depts(units.filter(u => (id ? u.parents.includes(id) : !u.parents.length))).sort((a, b) => a.name.localeCompare(b.name, 'nl')));
  const roles = $derived(id ? units.filter(u => u.kind !== 'department' && u.parents.includes(id)) : []);
  /** this unit and everything under it */
  function below(root: number): Set<number> {
    const out = new Set([root]); let grew = true;
    while (grew) { grew = false; for (const u of units) if (!out.has(u.id) && u.parents.some(p => out.has(p))) { out.add(u.id); grew = true; } }
    return out;
  }
  const count = (uid: number) => { const s = below(uid); return { p: (procs || []).filter(p => s.has(p.unit)).length, r: forms.filter(f => s.has(f.unit)).length }; };
  const here = $derived((procs || []).filter(p => (id ? p.unit === id : !p.unit)));
  const regsHere = $derived(forms.filter(f => (id ? f.unit === id : !f.unit)));
  const members = $derived(unit ? people.filter(p => unit.people.includes(p.id)) : []);
  const color = $derived(unitColor(units, id));
  const path = $derived(id ? trail(units, id) : []);
  const open = (p: any) => '#/build/processes/' + p.id;

  let creating = $state(false), name = $state('');
  async function createRegister(e: SubmitEvent) {
    e.preventDefault();
    try { const r = await api.post<{ id: number }>('/admin/forms', { name, kind: 'register', unit: id }); creating = false; go('/build/forms/' + r.id); }
    catch (x) { toast(x instanceof ApiError && x.status === 403 ? t('err.not_allowed') : x instanceof ApiError ? t('err.required') : t('err.server'), 'danger'); }
  }
  let addOpen = $state(false);
</script>

<div class="page wide" style="--c:{color}">
  <div class="page-head">
    <div class="titles">
      <nav class="trail" aria-label={t('ex.path')}>
        <a href="#/inrichten"><Building2 size={14} />{session.company || t('nav.company')}</a>
        {#each path.slice(0, -1) as u}<ChevronRight size={13} class="faint" /><a href={'#/inrichten/' + u.id}>{u.name}</a>{/each}
      </nav>
      <h1>{#if unit}<span class="sq"></span>{unit.name}{:else}{t('nav.build')}{/if}</h1>
      {#if unit?.description}<p class="muted">{unit.description}</p>{:else if !id}<p class="muted">{t('ex.lead')}</p>{/if}
    </div>
    <div class="add">
      <button class="btn primary" onclick={() => (addOpen = !addOpen)} aria-expanded={addOpen}><Plus size={16} />{t('ex.newHere')}</button>
      {#if addOpen}
        <div class="menu" role="menu">
          <a role="menuitem" href={'#/build/processes/new' + (id ? '?unit=' + id : '')}><Workflow size={16} /><span><b>{t('b.newProcess')}</b><small>{t('ex.newProcHint')}</small></span></a>
          <button role="menuitem" onclick={() => { addOpen = false; name = ''; creating = true; }}><Database size={16} /><span><b>{t('ls.newRegister')}</b><small>{t('ex.newRegHint')}</small></span></button>
          {#if session.user?.admin}<a role="menuitem" href="#/org"><Network size={16} /><span><b>{t('ex.newUnit')}</b><small>{t('ex.newUnitHint')}</small></span></a>{/if}
        </div>
      {/if}
    </div>
  </div>
  {#if addOpen}<div class="scrim" onclick={() => (addOpen = false)} role="presentation"></div>{/if}

  {#if !id}
    <div class="quick">
      <a class="btn ghost sm" href="#/build/processes"><List size={15} />{t('ex.allProcs')}</a>
      <a class="btn ghost sm" href="#/build/forms"><Database size={15} />{t('ex.allRegs')}</a>
      <a class="btn ghost sm" href="#/cases"><Play size={15} />{t('nav.cases')}</a>
      <a class="btn ghost sm" href="#/map"><MapIcon size={15} />{t('nav.map')}</a>
      {#if session.user?.admin}<a class="btn ghost sm" href="#/org"><Network size={15} />{t('nav.org')}</a><a class="btn ghost sm" href="#/assurance"><ShieldCheck size={15} />{t('nav.assurance')}</a>{/if}
    </div>
  {/if}

  {#if children.length}
    <section class="section">
      <header><h2>{id ? t('ex.subUnits') : t('ex.units')}</h2></header>
      <div class="tiles">
        {#each children as u}
          {@const n = count(u.id)}
          <a class="card tile" href={'#/inrichten/' + u.id} style="--c:{unitColor(units, u.id)}">
            <b>{u.name}</b>
            <span class="muted small">{t('ex.counts', { p: n.p, r: n.r })}{#if u.people.length}{' · ' + t('ex.people', { n: u.people.length })}{/if}</span>
          </a>
        {/each}
      </div>
    </section>
  {:else if !id && units.length === 0 && procs}
    <div class="notice">{t('ex.noUnits')}{#if session.user?.admin} <a href="#/org">{t('nav.org')} →</a>{/if}</div>
  {/if}

  {#if id || !procs || here.length}
  <section class="section">
    <header><h2>{id ? t('nav.processes') : t('nav.processes') + ' · ' + t('ex.noUnitHint')}</h2>{#if procs}<span class="badge">{here.length}</span>{/if}</header>
    {#if !procs}<div class="skeleton" style="height:150px"></div>
    {:else if here.length}
      <div class="procs">
        {#each here as p (p.id)}
          <div class="card proc">
            <a class="pic" href={open(p)} aria-label={p.name}><MiniFlow steps={p.steps || []} color={unitColor(units, p.unit)} height={130} /></a>
            <div class="meta">
              <a class="name" href={open(p)}><b>{p.name}</b></a>
              <span class="row small" style="--gap:6px">
                {#if p.status !== 'active'}<span class="badge warn">{t('nav.draft')}</span>{:else}<span class="badge ok">v{p.version}</span>{/if}
                {#if p.dirty && p.status === 'active'}<span class="badge">{t('ex.changed')}</span>{/if}
                <span class="muted">{t('ex.steps', { n: (p.steps || []).length })} · {t('ex.runs', { n: p.instances || 0 })}</span>
              </span>
            </div>
            <div class="acts">
              <a class="btn sm" href={open(p)}>{t('ex.open')}</a>
              {#if p.status === 'active'}<a class="btn ghost sm" href={'#/start/' + p.id}><Play size={14} />{t('nav.start')}</a>{/if}
            </div>
          </div>
        {/each}
      </div>
    {:else}<p class="muted small none">{t('ex.noProcs')}</p>{/if}
  </section>
  {/if}

  {#if id || regsHere.length}
  <section class="section">
    <header><h2>{id ? t('nav.registers') : t('nav.registers') + ' · ' + t('ex.noUnitHint')}</h2><span class="badge">{regsHere.length}</span></header>
    {#if regsHere.length}
      <div class="card list">
        {#each regsHere as f (f.id)}
          <div class="item">
            <span class="ic"><Database size={16} /></span>
            <a class="main" href={f.status === 'active' ? '#/registers/' + f.id : '#/build/forms/' + f.id}><span class="title">{f.name}</span><span class="sub">{(f.fields || []).length} {t('ex.fields')} · {t('ex.items', { n: f.instances || 0 })}</span></a>
            {#if f.status !== 'active'}<span class="badge warn">{t('nav.draft')}</span>{/if}
            <a class="btn ghost sm" href={'#/build/forms/' + f.id}>{t('ex.design')}</a>
          </div>
        {/each}
      </div>
    {:else}<p class="muted small none">{t('ex.noRegs')}</p>{/if}
  </section>
  {/if}

  {#if unit}
    <section class="section">
      <header><h2>{t('ex.peopleTitle')}</h2><span class="badge">{members.length}</span>{#if session.user?.admin}<a class="small" href="#/org">{t('ex.manage')} →</a>{/if}</header>
      {#if members.length || roles.length}
        <div class="people">
          {#each members as m}<span class="person"><span class="av">{m.name.split(/\s+/).map((s: string) => s[0]).slice(0, 2).join('').toUpperCase()}</span>{m.name}</span>{/each}
          {#each roles as r}<span class="person role"><Users size={14} />{r.name}{#if r.people.length}{' · ' + r.people.length}{/if}</span>{/each}
        </div>
      {:else}<p class="muted small none">{t('ex.noPeople')}</p>{/if}
    </section>
  {/if}
</div>

<Dialog bind:open={creating} title={t('ls.newRegister')}>
  <form class="stack" onsubmit={createRegister}>
    <label class="field"><span class="label">{t('b.name')}</span><!-- svelte-ignore a11y_autofocus --><input class="input" bind:value={name} required autofocus /></label>
    <p class="muted small">{unit ? t('ex.madeIn', { u: unit.name }) : t('ex.madeNowhere')}</p>
    <div class="row"><button class="btn primary">{t('b.new')}</button></div>
  </form>
</Dialog>

<style>
  .trail { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; }
  .trail a { display: inline-flex; align-items: center; gap: 5px; color: var(--muted); }
  .trail a:hover { color: var(--accent); }
  h1 { display: flex; align-items: center; gap: 12px; }
  .sq { width: 16px; height: 16px; border-radius: 3px; background: var(--c); flex: none; }
  .add { position: relative; }
  .menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 50; width: 300px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); box-shadow: 0 10px 30px rgb(0 0 0 / 0.14); padding: 6px; display: flex; flex-direction: column; }
  .menu a, .menu button { display: flex; gap: 12px; align-items: flex-start; padding: 10px; border: 0; background: none; color: var(--ink); text-align: left; font: inherit; cursor: pointer; border-radius: var(--r-sm); text-decoration: none !important; }
  .menu a:hover, .menu button:hover { background: var(--surface-2); }
  .menu span { display: flex; flex-direction: column; gap: 2px; } .menu small { color: var(--muted); }
  .menu :global(svg) { margin-top: 2px; color: var(--accent); flex: none; }
  .scrim { position: fixed; inset: 0; z-index: 45; }
  .quick { display: flex; flex-wrap: wrap; gap: 8px; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
  .tile { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; border-top: 4px solid var(--c); color: inherit; text-decoration: none !important; min-height: 78px; }
  .tile b { color: var(--ink); font-size: 15.5px; } .tile:hover { background: var(--surface-2); }
  .procs { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  .proc { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
  .pic { display: block; }
  .meta { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
  .name { color: var(--ink); } .name b { font-weight: 640; }
  .acts { display: flex; gap: 8px; margin-top: auto; }
  .ic { color: var(--muted); display: inline-flex; }
  .item .main { color: inherit; text-decoration: none !important; }
  .none { margin: 0; }
  .people { display: flex; flex-wrap: wrap; gap: 8px; }
  .person { display: inline-flex; align-items: center; gap: 8px; padding: 5px 12px 5px 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); font-size: 13.5px; }
  .person.role { padding-left: 10px; color: var(--ink-2); }
  .av { width: 26px; height: 26px; border-radius: 3px; display: grid; place-items: center; background: color-mix(in srgb, var(--c) 16%, var(--surface)); color: var(--ink); font-size: 11px; font-weight: 700; }
  @media (max-width: 600px) { .menu { right: auto; left: 0; width: min(300px, calc(100vw - 40px)); } }
</style>
