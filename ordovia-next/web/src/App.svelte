<script lang="ts">
  import { onMount, type Component } from 'svelte';
  import { Inbox, Workflow, Database, Users, ShieldCheck, Settings, LogOut, Menu, X, Sun, Moon, Layers } from 'lucide-svelte';
  import { session, loadSession, route, match, toasts } from './lib/state.svelte';
  import { t } from './lib/i18n.svelte';
  import { api } from './lib/api';
  import Login from './routes/Login.svelte';

  // Screens are loaded on demand, so the first paint stays small.
  const routes: [string, () => Promise<{ default: Component<any> }>, boolean?][] = [
    ['/', () => import('./routes/Home.svelte')],
    ['/start/:id', () => import('./routes/Start.svelte')],
    ['/task/:id', () => import('./routes/Task.svelte')],
    ['/cases', () => import('./routes/Cases.svelte')],
    ['/cases/:id', () => import('./routes/Case.svelte')],
    ['/map', () => import('./routes/Map.svelte')],
    ['/handbook', () => import('./routes/Handbook.svelte')],
    // a process and a class are one page each, with tabs: overview / cases / design, and items / design
    ['/handbook/:id', () => import('./routes/ProcessPage.svelte')],
    ['/handbook/:id/cases', () => import('./routes/ProcessPage.svelte')],
    ['/build/processes/new', () => import('./routes/ProcessEditor.svelte'), true],
    ['/build/processes/:id', () => import('./routes/ProcessPage.svelte'), true],
    ['/registers', () => import('./routes/Handbook.svelte')],
    ['/registers/:id', () => import('./routes/ClassPage.svelte')],
    ['/build/processes', () => import('./routes/Handbook.svelte'), true],
    ['/build/forms', () => import('./routes/Handbook.svelte'), true],
    ['/build/forms/:id', () => import('./routes/ClassPage.svelte'), true],
    ['/org', () => import('./routes/Org.svelte'), true],
    ['/assurance', () => import('./routes/Assurance.svelte'), true],
    ['/settings', () => import('./routes/Settings.svelte')],
  ];
  let current = $derived.by(() => {
    for (const [pattern, load, admin] of routes) { const params = match(pattern, route.path); if (params) return { pattern, load, admin: !!admin, params }; }
    return null;
  });
  let Page = $state<Component<any> | null>(null);
  let pageKey = $state('');
  $effect(() => {
    const c = current;
    if (!c || !session.user) return;
    const key = route.path;
    c.load().then(m => { Page = m.default; pageKey = key; });
  });

  let navOpen = $state(false);
  let theme = $state<'light' | 'dark' | ''>((() => { try { return (localStorage.getItem('ordovia.theme') as 'light' | 'dark') || ''; } catch { return ''; } })());
  $effect(() => { if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme; });
  const toggleTheme = () => {
    const dark = theme === 'dark';
    theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('ordovia.theme', theme); } catch { /* ignore */ }
  };
  $effect(() => { route.path; navOpen = false; });
  onMount(loadSession);

  async function signOut() { await api.post('/auth/logout').catch(() => {}); session.user = null; location.hash = '#/'; }

  // five places: your work, the processes, the registers, the organisation, the company map
  const isReg = (p: string) => p.startsWith('/registers') || p.startsWith('/build/forms');
  const isProc = (p: string) => p.startsWith('/handbook') || p.startsWith('/build/processes') || p.startsWith('/cases') || p.startsWith('/start');
  const nav = $derived([
    { href: '/', icon: Inbox, label: t('nav.home'), badge: session.openTasks, on: route.path === '/' || route.path.startsWith('/task') },
    { href: '/handbook', icon: Workflow, label: t('nav.processes'), on: isProc(route.path) },
    { href: '/registers', icon: Database, label: t('nav.registers'), on: isReg(route.path) },
    ...(session.user?.admin ? [{ href: '/org', icon: Users, label: t('nav.org'), on: route.path.startsWith('/org') }] : []),
    { href: '/map', icon: Layers, label: t('nav.map'), on: route.path.startsWith('/map') },
  ]);
  const active = (href: string, exact = false) => (exact ? route.path === href : route.path === href || route.path.startsWith(href + '/'));
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).map(s => s[0]).slice(0, 2).join('').toUpperCase();
</script>

{#if !session.ready}
  <div class="boot" aria-busy="true"><span class="logo">O</span></div>
{:else if !session.user}
  <Login />
{:else}
  <div class="shell" class:nav-open={navOpen}>
    <aside class="side">
      <div class="brand"><span class="logo">O</span><span class="company">{session.company}</span>
        <button class="icon-btn close" onclick={() => (navOpen = false)} aria-label={t('close')}><X size={18} /></button></div>
      <nav aria-label="Ordovia">
        {#each nav as n}
          <a href={'#' + n.href} class="nav" class:on={n.on}><n.icon size={18} strokeWidth={1.8} /><span>{n.label}</span>{#if n.badge}<b class="count">{n.badge}</b>{/if}</a>
        {/each}
      </nav>
      <div class="me">
        <a href="#/settings" class="who" class:on={active('/settings')}><span class="avatar">{initials(session.user.name)}</span>
          <span class="who-text"><b>{session.user.name}</b><small>{session.user.department || session.user.email}</small></span><Settings size={16} /></a>
        <div class="row tools">
          {#if session.user.admin}<a class="icon-btn" href="#/assurance" title={t('nav.assurance')} aria-label={t('nav.assurance')}><ShieldCheck size={17} /></a>{/if}
          <button class="icon-btn" onclick={toggleTheme} title={t('nav.theme')} aria-label={t('nav.theme')}><Sun size={17} class="sun" /><Moon size={17} class="moon" /></button>
          <button class="btn ghost sm" onclick={signOut}><LogOut size={15} />{t('nav.signout')}</button>
        </div>
      </div>
    </aside>
    <div class="scrim" onclick={() => (navOpen = false)} role="presentation"></div>
    <main>
      <header class="topbar"><button class="icon-btn" onclick={() => (navOpen = true)} aria-label={t('nav.menu')}><Menu size={20} /></button><span class="company">{session.company}</span></header>
      {#if current && current.admin && !(session.user.admin || (session.user.builder && current.pattern.startsWith('/build')))}
        <div class="page"><div class="notice warn">{t('err.admin')}</div></div>
      {:else if !current}
        <div class="page"><h1>{t('err.not_found')}</h1></div>
      {:else if Page && pageKey === route.path}
        {#key pageKey}<Page params={current.params} />{/key}
      {:else}
        <div class="page"><div class="skeleton" style="height:28px;width:220px"></div><div class="skeleton" style="height:180px;margin-top:20px"></div></div>
      {/if}
    </main>
  </div>
{/if}

<div class="toasts" aria-live="polite">
  {#each toasts as m (m.id)}<div class="toast {m.tone}">{m.text}</div>{/each}
</div>

<style>
  .boot { height: 100vh; display: grid; place-items: center; }
  .logo { display: inline-grid; place-items: center; width: 30px; height: 30px; border-radius: 3px; background: #fff; color: var(--navy) !important; color: var(--accent-ink); font-weight: 760; font-size: 15px; flex: none; }
  .shell { display: grid; grid-template-columns: var(--side) 1fr; min-height: 100vh; }
  .side { --ink: var(--navy-ink); --ink-2: #d3dcea; --muted: var(--navy-muted); --faint: #7f93b1; --line: #2a4472; --surface-2: var(--navy-2); --accent-soft: #2a4a7d; --accent-strong: #ffffff; position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 6px; padding: 16px 12px; border-right: 0; background: var(--navy); color: var(--navy-ink); overflow-y: auto; }
  .brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 14px; }
  .company { font-weight: 680; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .brand .close { display: none; margin-left: auto; }
  nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
  .group { padding: 18px 10px 6px; } .group.first { padding-top: 4px; }
  .nav { display: flex; align-items: center; gap: 11px; padding: 8px 10px; border-radius: 4px; color: var(--ink-2); font-weight: 540; text-decoration: none !important; }
  .nav:hover { background: var(--surface-2); color: var(--ink); }
  .nav.on { background: var(--navy-2); color: #fff; box-shadow: inset 3px 0 0 #7fb0ee; }
  .nav span { flex: 1; }
  .count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 3px; background: #fff; color: var(--navy); font-size: 11.5px; font-weight: 700; display: grid; place-items: center; }
  .me { border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 6px; }
  .who { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 4px; color: var(--muted); text-decoration: none !important; }
  .who:hover, .who.on { background: var(--surface-2); }
  .who-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .who-text b { color: var(--ink); font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who-text small { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .avatar { width: 32px; height: 32px; border-radius: 3px; display: grid; place-items: center; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); font-size: 12px; font-weight: 680; flex: none; }
  .tools { justify-content: space-between; padding: 0 4px; }
  :global(.moon) { display: none; }
  :global(:root[data-theme='dark'] .sun) { display: none; } :global(:root[data-theme='dark'] .moon) { display: inline; }
  main { min-width: 0; }
  .topbar { display: none; }
  .scrim { display: none; }
  :global(.page) { max-width: 1120px; margin: 0 auto; padding: 36px max(24px, env(safe-area-inset-right)) 72px max(24px, env(safe-area-inset-left)); display: flex; flex-direction: column; gap: 28px; }
  :global(.page.wide) { max-width: 1440px; }
  :global(.page-head) { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
  :global(.page-head > .titles) { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 6px; }
  :global(.crumb) { font-size: 13px; color: var(--muted); }
  .toasts { position: fixed; right: max(20px, env(safe-area-inset-right)); bottom: max(20px, env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; z-index: 100; }
  .toast { padding: 11px 16px; border-radius: 4px; background: var(--ink); color: var(--bg); font-weight: 560; box-shadow: var(--shadow-lg); animation: rise .2s ease-out; max-width: 380px; }
  .toast.danger { background: var(--danger); color: #fff; }
  @keyframes rise { from { transform: translateY(8px); opacity: 0; } }
  @media (max-width: 880px) {
    .shell { grid-template-columns: 1fr; }
    .side { position: fixed; inset: 0 auto 0 0; width: min(300px, 86vw); z-index: 50; transform: translateX(-105%); transition: transform .2s ease; box-shadow: var(--shadow-lg); padding-top: max(16px, env(safe-area-inset-top)); }
    .nav-open .side { transform: none; }
    .nav-open .scrim { display: block; position: fixed; inset: 0; background: rgb(0 0 0 / .35); z-index: 40; }
    .brand .close { display: inline-grid; }
    .topbar { display: flex; align-items: center; gap: 10px; position: sticky; top: 0; z-index: 30; padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) 10px max(12px, env(safe-area-inset-left)); background: var(--surface); border-bottom: 1px solid var(--line); }
    :global(.page) { padding: 22px max(16px, env(safe-area-inset-right)) 56px max(16px, env(safe-area-inset-left)); gap: 22px; }
  }
</style>
