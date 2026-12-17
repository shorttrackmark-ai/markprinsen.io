<script lang="ts">
  // The company map: the same app seen in three layers. Layer 3 = building blocks (the language), 2 = design
  // (who we are, what we have, what we do, and how they connect), 1 = in use (cases and items). Each layer is made from the one above it.
  import { Workflow, Database, Users, ArrowDown } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { session } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import { ordered } from '../lib/units';

  type Proc = { id: number; name: string; folder: string; running: number; cases: number; steps: number; uses: { register: number; how: string[] }[] };
  type Reg = { id: number; name: string; folder: string; items: number; fields: number; refers: number[] };
  type Dept = { id: number; kind: 'department' | 'job' | 'group'; name: string; parents: number[]; people: number; manager: string | null; builders: string[]; roles: string[] };
  let m = $state<{ blocks: any; org: { people: number; departments: Dept[]; roles: { name: string; people: number }[]; functions: string[] }; registers: Reg[]; processes: Proc[]; use: any } | null>(null);
  api.get('/map').then(r => (m = r as any));

  const top = (f: string) => (f || '').split('/')[0] || '';
  const regName = (id: number) => m?.registers.find(r => r.id === id)?.name || '';
  const usedBy = (id: number) => (m?.processes || []).filter(p => p.uses.some(u => u.register === id));
  const how = (id: number, p: Proc) => p.uses.find(u => u.register === id)?.how || [];
  function group<T extends { folder: string }>(xs: T[]) {
    const g = new Map<string, T[]>();
    for (const x of xs) { const k = top(x.folder); if (!g.has(k)) g.set(k, []); g.get(k)!.push(x); }
    return [...g.entries()].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[0].localeCompare(b[0], 'nl')));
  }
  const tree = $derived(ordered((m?.org.departments || []).map(d => ({ ...d, people: [] as number[], builders: [] as number[], manager: null as number | null, extra: d }))).map(o => ({ ...o, d: (o as any).extra as Dept })));
  const procGroups = $derived(group(m?.processes || []));
  const regGroups = $derived(group(m?.registers || []));
  const empty = $derived(!!m && !m.processes.length && !m.registers.length);

  // ---- layer 3: every building block, in groups. n = how often it is used in the published designs (undefined = just listed)
  type Blk = { label: string; hint?: string; n?: number };
  const FIELD_ORDER = ['text', 'textarea', 'number', 'date', 'choice', 'multi', 'yesno', 'person', 'record', 'calc', 'scan'];
  const STEP_ORDER = ['task', 'approval', 'automation', 'register', 'end'];
  const OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'filled', 'empty', 'contains'];
  const FN_GROUPS: [string, string[]][] = [
    ['calc', ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'ROUND', 'FLOOR', 'CEIL', 'ABS', 'NUMBER']],
    ['text', ['TEXT', 'LEN', 'UPPER', 'LOWER', 'TRIM', 'CONCAT', 'CONTAINS']],
    ['logic', ['IF', 'AND', 'OR', 'NOT', 'ISEMPTY', 'COALESCE']],
    ['date', ['TODAY', 'NOW', 'YEAR', 'MONTH', 'WEEKDAY', 'ADDDAYS', 'DAYS', 'WORKDAYS']],
  ];
  const groups = $derived.by((): { title: string; blocks: Blk[]; mono?: boolean }[] => {
    if (!m) return [];
    const b = m.blocks;
    const o = (k: string): Blk => ({ label: t('map.o.' + k), hint: t('map.o.' + k + '.h'), n: b.opts[k] });
    const known = new Set(FN_GROUPS.flatMap(g => g[1]));
    const other = (m.org.functions || []).filter(f => !known.has(f));
    return [
      { title: t('map.g.data'), blocks: FIELD_ORDER.map(k => ({ label: t('ft.' + k), n: b.fields[k] })) },
      { title: t('map.g.field'), blocks: ['required', 'limits', 'help', 'half', 'personRole', 'formula', 'showWhen', 'rule'].map(o) },
      { title: t('map.g.steps'), blocks: STEP_ORDER.map(k => ({ label: t('b.step.' + k), hint: t('map.st.' + k), n: b.steps[k] })) },
      { title: t('map.g.step'), blocks: ['route', 'due', 'instructions', 'calcStep', 'mapValues'].map(o) },
      { title: t('map.g.who'), blocks: ['starter', 'manager', 'role', 'person', 'field'].map(k => ({ label: t('map.w.' + k), n: b.assign[k] })) },
      { title: t('map.g.rules'), blocks: [...OPS.map(k => ({ label: t('op.' + k), n: b.ops[k] })), { label: t('map.op.any'), n: b.ops.any }, { label: t('map.op.formula'), n: b.ops.formula }] },
      ...FN_GROUPS.map(([k, fns]) => ({ title: t('map.g.formulas') + ' · ' + t('map.fn.' + k), blocks: fns.map(label => ({ label })), mono: true })),
      ...(other.length ? [{ title: t('map.g.formulas') + ' · ' + t('map.fn.other'), blocks: other.map(label => ({ label })), mono: true }] : []),
      { title: t('map.g.org'), blocks: ['dept', 'role', 'person', 'manager', 'owner', 'review', 'folder', 'tag', 'version', 'status', 'audit', 'scan'].map(k => ({ label: t('map.s.' + k), hint: t('map.s.' + k + '.h') })) },
    ];
  });
  const total = $derived(groups.reduce((a, g) => a + g.blocks.length, 0));
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{t('map.title')}</h1><p class="muted">{t('map.lead', { c: session.company })}</p></div></div>

  {#if !m}<div class="skeleton" style="height:420px"></div>
  {:else}
  <div class="layers" aria-label={t('map.layers')}>

    <!-- LAYER 3: building blocks -->
    <section class="layer l3">
      <header><span class="n">3</span><div><span class="eyebrow">{t('map.layer', { n: 3 })}</span><h2>{t('map.l3')} <small class="muted">· {total}</small></h2></div></header>
      <p class="what">{t('map.l3.what')}</p>
      <div class="gridg">
        {#each groups as g}
          <div class="grp"><h3>{g.title}</h3>
            <div class="chips">{#each g.blocks as k}<span class="blk" class:mono={g.mono} class:zero={k.n === 0 || (k.n === undefined && false)} title={k.hint}>{k.label}{#if k.n}<b>{t('map.usedN', { n: k.n })}</b>{/if}</span>{/each}</div>
            {#if g.title === t('map.g.steps')}<ul class="stepdoc">{#each STEP_ORDER as k}<li><b>{t('b.step.' + k)}</b> {t('map.st.' + k)}</li>{/each}</ul>{/if}
          </div>
        {/each}
      </div>
    </section>

    <div class="made" aria-hidden="true"><ArrowDown size={16} />{t('map.madeFrom')}</div>

    <!-- LAYER 2: design -->
    <section class="layer l2">
      <header><span class="n">2</span><div><span class="eyebrow">{t('map.layer', { n: 2 })}</span><h2>{t('map.l2')}</h2></div></header>
      <p class="what">{t('map.l2.what2')}</p>

      <div>
        <h3><Users size={15} /> {t('map.who')} <small>{t('map.whoHint')}</small>{#if session.user?.admin}<a class="small manage" href="#/org">{t('map.manageOrg')} →</a>{/if}</h3>
        {#if tree.length}
          <ul class="orgtree">
            {#each tree as o}
              <li style={'padding-left:' + o.depth * 20 + 'px'}><span class="kind k-{o.kind}">{t('unit.' + o.kind)}</span> <b>{o.name}</b>
                <span class="meta">{o.d.people === 1 ? t('map.depPerson') : t('map.depPeople', { n: o.d.people })}{#if o.kind === 'department'} · {o.d.manager ? t('map.depManager', { n: o.d.manager }) : t('map.noManager')}{/if}{#if o.d.builders.length} · {t('unit.buildersN', { n: o.d.builders.join(', ') })}{/if}</span></li>
            {/each}
          </ul>
        {:else}<div class="notice">{t('map.noDeps')}</div>{/if}
        {#if m.org.roles.length}
          <div class="row rolesrow"><span class="eyebrow">{t('map.rolesTitle')}</span>
            {#each m.org.roles as r}<span class="link"><b>{r.name}</b> {r.people}</span>{/each}</div>
        {/if}
      </div>

      {#if empty}<div class="notice">{t('map.empty')}</div>
      {:else}
      <div class="two design">
        <div><h3><Workflow size={15} /> {t('map.do')} <small>{t('map.doHint')}</small></h3>
          {#each procGroups as [dept, ps]}
            <div class="dept">{dept || t('map.noDept')}</div>
            {#each ps as p (p.id)}
              <div class="node proc">
                <a href={'#/handbook/' + p.id}><b>{p.name}</b></a>
                <span class="meta">{t('map.stepsN', { n: p.steps })}{#if p.running}&nbsp;·&nbsp;{t('map.runN', { n: p.running })}{/if}</span>
                <div class="links" class:none={!p.uses.length}>{#each p.uses as u}<a class="link" href={'#/registers/' + u.register}><Database size={12} />{u.how.map(h => t('map.how.' + h)).join(', ')} <b>{regName(u.register)}</b></a>{/each}</div>
              </div>
            {/each}
          {/each}</div>
        <div><h3><Database size={15} /> {t('map.have')} <small>{t('map.haveHint')}</small></h3>
          {#each regGroups as [dept, rs]}
            <div class="dept">{dept || t('map.noDept')}</div>
            {#each rs as r (r.id)}
              <div class="node reg">
                <a href={'#/registers/' + r.id}><b>{r.name}</b></a>
                <span class="meta">{t('map.fieldsN', { n: r.fields })} · {t('map.itemsN', { n: r.items })}</span>
                <div class="links">
                  {#each r.refers as id}<a class="link" href={'#/registers/' + id}>{t('map.refersTo')} <b>{regName(id)}</b></a>{/each}
                  {#each usedBy(r.id) as p}<a class="link by" href={'#/handbook/' + p.id}><Workflow size={12} />{how(r.id, p).map(h => t('map.how.' + h)).join(', ')} <b>{p.name}</b></a>{:else}<span class="muted small">{t('map.unused')}</span>{/each}
                </div>
              </div>
            {/each}
          {/each}</div>
      </div>
      {/if}
    </section>

    <div class="made" aria-hidden="true"><ArrowDown size={16} />{t('map.madeFrom')}</div>

    <!-- LAYER 1: in use -->
    <section class="layer l1">
      <header><span class="n">1</span><div><span class="eyebrow">{t('map.layer', { n: 1 })}</span><h2>{t('map.l1')}</h2></div></header>
      <p class="what">{t('map.l1.what')}</p>
      <div class="stats">
        <a class="stat" href="#/cases"><b class="tnum">{m.use.open}</b><span>{t('map.open')}</span></a>
        <a class="stat" href="#/cases"><b class="tnum">{m.use.cases}</b><span>{t('map.cases')}</span></a>
        <div class="stat"><b class="tnum">{m.use.items}</b><span>{t('map.items')}</span></div>
        <div class="stat"><b class="tnum">{m.org.people}</b><span>{t('map.items.people')}</span></div>
      </div>
    </section>
  </div>
  {/if}
</div>

<style>
  .layers { display: flex; flex-direction: column; gap: 0; max-width: 1100px; }
  .layer { border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--surface); padding: 20px 22px; display: flex; flex-direction: column; gap: 14px; }
  .l3 { border-left: 5px solid var(--ink-2); }
  .l2 { border-left: 5px solid var(--accent); }
  .l1 { border-left: 5px solid var(--ok, var(--accent)); background: var(--surface-2); }
  header { display: flex; align-items: center; gap: 14px; }
  header h2 { margin: 0; }
  .n { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-weight: 720; background: var(--surface-2); border: 1.5px solid var(--line-strong, var(--line)); flex: none; }
  .l2 .n { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
  .what { margin: 0; color: var(--ink-2); max-width: 78ch; }
  .made { align-self: flex-start; margin-left: 38px; display: flex; align-items: center; gap: 6px; padding: 6px 0; color: var(--muted); font-size: 12.5px; font-weight: 600; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  .gridg { display: grid; grid-template-columns: 1fr 1fr; gap: 18px 28px; }
  .grp .stepdoc { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 3px; font-size: 13px; color: var(--ink-2); }
  h3 { margin: 0 0 8px; font-size: 13.5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  h3 small { color: var(--muted); font-weight: 500; }
  .manage { margin-left: auto; font-weight: 560; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .blk { display: inline-flex; align-items: baseline; gap: 7px; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface-2); font-weight: 600; font-size: 13px; }
  .blk.mono { font-family: ui-monospace, Consolas, monospace; font-size: 12px; font-weight: 520; padding: 3px 8px; }
  .blk b { font-weight: 500; font-size: 11.5px; color: var(--muted); }
  .blk.zero { opacity: .55; }
  .orgtree { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .orgtree li { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; padding: 5px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
  .kind { font-size: 11px; font-weight: 640; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); min-width: 74px; }
  .k-department { color: var(--accent-strong); }
  .rolesrow { flex-wrap: wrap; gap: 6px; margin-top: 12px; align-items: center; }
  .rolesrow .link b { margin-right: 4px; }
  .dept { font-size: 11.5px; font-weight: 640; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 12px 0 6px; }
  .dept:first-of-type { margin-top: 0; }
  .node { border: 1px solid var(--line); border-radius: 6px; padding: 9px 12px; margin-bottom: 8px; display: flex; flex-direction: column; gap: 4px; background: var(--surface); }
  .node.proc { border-left: 3px solid var(--accent); }
  .node.reg { border-left: 3px solid var(--ink-2); }
  .node.proc:not(:has(.link)) { flex-direction: row; align-items: baseline; gap: 10px; padding: 6px 12px; }
  .meta { font-size: 12px; color: var(--muted); }
  .links { display: flex; flex-wrap: wrap; gap: 5px; }
  .links.none { display: none; }
  .link { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); text-decoration: none !important; }
  a.link:hover { border-color: var(--accent); }
  .link b { font-weight: 640; color: var(--ink); }
  .stats { display: flex; gap: 12px; flex-wrap: wrap; }
  .stat { min-width: 140px; flex: 1; padding: 12px 16px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); display: flex; flex-direction: column; gap: 2px; text-decoration: none !important; color: inherit; }
  a.stat:hover { border-color: var(--accent); }
  .stat b { font-size: 26px; font-weight: 700; }
  .stat span { font-size: 12.5px; color: var(--muted); }
  @media (max-width: 880px) { .two, .gridg { grid-template-columns: 1fr; gap: 18px; } .layer { padding: 16px; } }
</style>
