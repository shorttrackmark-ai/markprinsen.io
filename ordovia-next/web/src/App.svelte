<script lang="ts">
  import { onMount, type Component } from 'svelte';
  import { Inbox, CirclePlus, Search, FolderTree, ShieldCheck, Settings, LogOut, Sun, Moon } from 'lucide-svelte';
  import { session, loadSession, route, match, toasts, go, loadUnits } from './lib/state.svelte';
  import { t } from './lib/i18n.svelte';
  import { api } from './lib/api';
  import Login from './routes/Login.svelte';

  // Screens are loaded on demand, so the first paint stays small.
  const routes: [string, () => Promise<{ default: Component<any> }>, boolean?][] = [
    ['/', () => import('./routes/Home.svelte')],
    ['/start', () => import('./routes/StartList.svelte')],
    ['/start/:id', () => import('./routes/Start.svelte')],
    ['/search', () => import('./routes/Search.svelte')],
    ['/inrichten', () => import('./routes/Explorer.svelte'), true],
    ['/inrichten/:id', () => import('./routes/Explorer.svelte'), true],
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

  let menuOpen = $state(false);
  let theme = $state<'light' | 'dark' | ''>((() => { try { return (localStorage.getItem('ordovia.theme') as 'light' | 'dark') || ''; } catch { return ''; } })());
  $effect(() => { if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme; });
  const toggleTheme = () => {
    const dark = theme === 'dark';
    theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('ordovia.theme', theme); } catch { /* ignore */ }
  };
  $effect(() => { route.path; menuOpen = false; });
  $effect(() => { if (session.user) loadUnits(); });
  onMount(loadSession);

  async function signOut() { await api.post('/auth/logout').catch(() => {}); session.user = null; location.hash = '#/'; }

  // Four places, the same on every screen: your work, starting something, finding something, and (for builders) setting things up.
  const builder = $derived(!!(session.user?.admin || session.user?.builder));
  const setup = (p: string) => ['/inrichten', '/build', '/handbook', '/registers', '/org', '/map', '/assurance'].some(x => p === x || p.startsWith(x + '/') || p.startsWith(x + '?'));
  const nav = $derived([
    { href: '/', icon: Inbox, label: t('nav.work'), badge: session.openTasks, on: route.path === '/' || route.path.startsWith('/task') || route.path.startsWith('/cases') },
    { href: '/start', icon: CirclePlus, label: t('nav.start'), on: route.path.startsWith('/start') },
    { href: '/search', icon: Search, label: t('nav.search'), on: route.path.startsWith('/search') || (!builder && setup(route.path)) },
    ...(builder ? [{ href: '/inrichten', icon: FolderTree, label: t('nav.build'), on: setup(route.path) }] : []),
  ]);
  /** Ctrl+K (or Cmd+K) opens the search from anywhere. */
  function keys(e: KeyboardEvent) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); go('/search'); } }
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).map(s => s[0]).slice(0, 2).join('').toUpperCase();
</script>

{#if !session.ready}
  <div class="boot" aria-busy="true"><span class="logo">O</span></div>
{:else if !session.user}
  <Login />
{:else}
  <div class="shell">
    <header class="top">
      <a class="brand" href="#/"><span class="logo">{(session.company || 'O').trim()[0]?.toUpperCase()}</span><span class="company">{session.company}</span></a>
      <nav class="tabs" aria-label="Ordovia">
        {#each nav as n}<a href={'#' + n.href} class="tab" class:on={n.on} aria-current={n.on ? 'page' : undefined}><n.icon size={17} strokeWidth={1.9} /><span>{n.label}</span>{#if n.badge}<b class="count">{n.badge}</b>{/if}</a>{/each}
      </nav>
      <span class="spacer"></span>
      <a class="kbd hide-s" href="#/search" title={t('nav.searchAll')}>Ctrl K</a>
      <div class="acct">
        <button class="avatar" onclick={() => (menuOpen = !menuOpen)} aria-expanded={menuOpen} aria-label={session.user.name} title={session.user.name}>{initials(session.user.name)}</button>
        {#if menuOpen}
          <div class="menu" role="menu">
            <div class="who"><b>{session.user.name}</b><small>{session.user.department || session.user.email}</small></div>
            <a href="#/settings" role="menuitem"><Settings size={16} />{t('nav.settings')}</a>
            {#if session.user.admin}<a href="#/assurance" role="menuitem"><ShieldCheck size={16} />{t('nav.assurance')}</a>{/if}
            <button role="menuitem" onclick={toggleTheme}><Sun size={16} class="sun" /><Moon size={16} class="moon" />{t('nav.theme')}</button>
            <button role="menuitem" onclick={signOut}><LogOut size={16} />{t('nav.signout')}</button>
          </div>
        {/if}
      </div>
    </header>
    {#if menuOpen}<div class="scrim" onclick={() => (menuOpen = false)} role="presentation"></div>{/if}
    <main>
      {#if current && current.admin && !(session.user.admin || (session.user.builder && (current.pattern.startsWith('/build') || current.pattern.startsWith('/inrichten'))))}
        <div class="page"><div class="notice warn">{t('err.admin')}</div></div>
      {:else if !current}
        <div class="page"><h1>{t('err.not_found')}</h1></div>
      {:else if Page && pageKey === route.path}
        {#key pageKey}<Page params={current.params} />{/key}
      {:else}
        <div class="page"><div class="skeleton" style="height:28px;width:220px"></div><div class="skeleton" style="height:180px;margin-top:20px"></div></div>
      {/if}
    </main>
    <nav class="bottom" aria-label="Ordovia">
      {#each nav as n}<a href={'#' + n.href} class:on={n.on} aria-current={n.on ? 'page' : undefined}><span class="bi"><n.icon size={22} strokeWidth={1.9} />{#if n.badge}<b class="count">{n.badge}</b>{/if}</span><span>{n.label}</span></a>{/each}
    </nav>
  </div>
{/if}

<svelte:window onkeydown={keys} />

<div class="toasts" aria-live="polite">
  {#each toasts as m (m.id)}<div class="toast {m.tone}">{m.text}</div>{/each}
</div>

<style>
  .boot { height: 100vh; display: grid; place-items: center; }
  .logo { display: inline-grid; place-items: center; width: 30px; height: 30px; border-radius: 3px; background: var(--navy); color: #fff; font-weight: 760; font-size: 15px; flex: none; }
  .shell { min-height: 100vh; display: flex; flex-direction: column; }
  .top { position: sticky; top: 0; z-index: 40; display: flex; align-items: center; gap: 22px; padding: 0 max(20px, env(safe-area-inset-right)) 0 max(20px, env(safe-area-inset-left)); background: var(--surface); border-bottom: 1px solid var(--line); min-height: 56px; }
  .brand { display: flex; align-items: center; gap: 10px; color: var(--ink); text-decoration: none !important; margin-right: 6px; }
  .company { font-weight: 680; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs { display: flex; gap: 4px; align-self: stretch; }
  .tab { display: flex; align-items: center; gap: 8px; padding: 0 12px; color: var(--ink-2); font-weight: 540; text-decoration: none !important; border-bottom: 3px solid transparent; margin-bottom: -1px; }
  .tab:hover { color: var(--ink); background: var(--surface-2); }
  .tab.on { color: var(--ink); font-weight: 680; border-bottom-color: var(--accent); }
  .count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 3px; background: var(--accent); color: var(--accent-ink); font-size: 11.5px; display: grid; place-items: center; }
  .kbd { font-size: 12px; color: var(--muted); border: 1px solid var(--line); border-radius: 3px; padding: 3px 7px; text-decoration: none !important; }
  .acct { position: relative; }
  .avatar { width: 34px; height: 34px; border-radius: 4px; display: grid; place-items: center; background: var(--accent-soft); border: 0; color: var(--accent-strong); font: 700 12.5px var(--font); cursor: pointer; }
  .menu { position: absolute; right: 0; top: calc(100% + 8px); z-index: 60; min-width: 240px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); box-shadow: var(--shadow-lg); padding: 6px; display: flex; flex-direction: column; }
  .menu .who { display: flex; flex-direction: column; padding: 8px 10px 10px; border-bottom: 1px solid var(--line); margin-bottom: 4px; } .menu .who small { color: var(--muted); }
  .menu a, .menu button { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border: 0; background: none; color: var(--ink); font: 500 14px var(--font); text-align: left; cursor: pointer; border-radius: 3px; text-decoration: none !important; }
  .menu a:hover, .menu button:hover { background: var(--surface-2); }
  .scrim { position: fixed; inset: 0; z-index: 35; }
  .bottom { display: none; }
  :global(.moon) { display: none; }
  :global(:root[data-theme='dark'] .sun) { display: none; } :global(:root[data-theme='dark'] .moon) { display: inline; }
  main { min-width: 0; }

  :global(.page) { max-width: 1120px; margin: 0 auto; padding: 36px max(24px, env(safe-area-inset-right)) 72px max(24px, env(safe-area-inset-left)); display: flex; flex-direction: column; gap: 28px; }
  :global(.page.wide) { max-width: 1440px; }
  :global(.page-head) { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
  :global(.page-head > .titles) { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 6px; }
  :global(.crumb) { font-size: 13px; color: var(--muted); }
  .toasts { position: fixed; right: max(20px, env(safe-area-inset-right)); bottom: max(20px, env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; z-index: 100; }
  .toast { padding: 11px 16px; border-radius: 4px; background: var(--ink); color: var(--bg); font-weight: 560; box-shadow: var(--shadow-lg); animation: rise .2s ease-out; max-width: 380px; }
  .toast.danger { background: var(--danger); color: #fff; }
  @keyframes rise { from { transform: translateY(8px); opacity: 0; } }
  @media (max-width: 760px) {
    .tabs, .kbd { display: none; }
    .top { padding-top: env(safe-area-inset-top); min-height: 52px; }
    .bottom { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; position: fixed; left: 0; right: 0; bottom: 0; z-index: 45; background: var(--surface); border-top: 1px solid var(--line); padding: 4px 4px max(8px, env(safe-area-inset-bottom)); }
    .bottom a { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 0; min-height: 52px; color: var(--muted); font-size: 12px; font-weight: 560; text-decoration: none !important; }
    .bottom a.on { color: var(--accent); font-weight: 700; }
    .bi { position: relative; display: grid; } .bi .count { position: absolute; left: 60%; top: -6px; height: 17px; min-width: 17px; font-size: 10.5px; padding: 0 4px; }
    main { padding-bottom: 76px; }
    :global(.page) { padding: 20px max(16px, env(safe-area-inset-right)) 32px max(16px, env(safe-area-inset-left)); gap: 20px; }
  }
</style>
