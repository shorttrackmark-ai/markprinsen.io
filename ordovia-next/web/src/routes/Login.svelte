<script lang="ts">
  import { api, ApiError } from '../lib/api';
  import { session, loadSession, route } from '../lib/state.svelte';
  import { t, errText, lang, setLang } from '../lib/i18n.svelte';

  let mode = $state<'signin' | 'signup'>(route.query.get('signup') ? 'signup' : 'signin');
  let email = $state(''), password = $state(''), company = $state(''), name = $state(''), demo = $state(true);
  let errors = $state<Record<string, string>>({});
  let message = $state(route.query.get('ms') === 'unknown' ? t('auth.ms.unknown') : route.query.get('ms') === 'failed' ? t('auth.ms.failed') : '');
  let choose = $state<{ id: string; name: string }[]>([]);
  let busy = $state(false);

  async function signin(tenant?: string) {
    busy = true; message = ''; errors = {};
    try {
      const r = await api.post('/auth/login', { email, password, tenant });
      if (r.choose) { choose = r.choose; return; }
      await loadSession(); location.hash = '#/';
    } catch (e) { message = e instanceof ApiError && e.status === 401 ? t('auth.wrong') : t('err.' + ((e as ApiError).code || 'server')); }
    finally { busy = false; }
  }
  async function tryIt() {
    busy = true; message = '';
    try { await api.post('/auth/try', { lang: lang() }); await loadSession(); location.hash = '#/'; }
    catch (e) { message = e instanceof ApiError && e.status === 429 ? t('auth.trylimit') : t('err.server'); }
    finally { busy = false; }
  }
  async function signup() {
    busy = true; message = ''; errors = {};
    try { await api.post('/auth/signup', { company, name, email, password, demo, lang: lang() }); await loadSession(); location.hash = '#/'; }
    catch (e) { if (e instanceof ApiError && e.status === 422) errors = e.errors; else message = t('err.server'); }
    finally { busy = false; }
  }
</script>

<div class="wrap">
  <section class="pitch" aria-hidden="true">
    <div class="brand"><span class="logo">O</span> Ordovia</div>
    <div class="claim">
      <h1>{t('auth.tagline')}</h1>
      <ul>
        <li><span class="n">1</span>{lang() === 'nl' ? 'Leg vast hoe je werkt, als een eenvoudige stappenlijst.' : 'Describe how you work, as a simple list of steps.'}</li>
        <li><span class="n">2</span>{lang() === 'nl' ? 'Iedereen krijgt de juiste taak, met het juiste formulier.' : 'Everyone gets the right task, with the right form.'}</li>
        <li><span class="n">3</span>{lang() === 'nl' ? 'Elke stap wordt vastgelegd: je ziet altijd wie wat deed.' : 'Every step is recorded: you always see who did what.'}</li>
      </ul>
    </div>
    <div class="lang">
      <button class:on={lang() === 'nl'} onclick={() => setLang('nl')}>NL</button><button class:on={lang() === 'en'} onclick={() => setLang('en')}>EN</button>
    </div>
  </section>

  <section class="panel">
    <div class="box">
      {#if choose.length}
        <h2>{t('auth.choose')}</h2>
        <div class="list card">{#each choose as c}<button class="item" onclick={() => signin(c.id)}><span class="main"><span class="title">{c.name}</span></span></button>{/each}</div>
      {:else if mode === 'signin'}
        <h2>{t('auth.title')}</h2>
        {#if session.msEnabled}
          <a class="btn lg block ms" href="/api/auth/ms/start"><svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>{t('auth.ms')}</a>
          <div class="or"><span>{t('auth.or')}</span></div>
        {/if}
        <form class="stack" onsubmit={(e) => { e.preventDefault(); signin(); }}>
          <label class="field"><span class="label">{t('auth.email')}</span><input class="input" type="email" autocomplete="username" bind:value={email} required /></label>
          <label class="field"><span class="label">{t('auth.password')}</span><input class="input" type="password" autocomplete="current-password" bind:value={password} required /></label>
          {#if message}<div class="notice danger" role="alert">{message}</div>{/if}
          <button class="btn primary lg block" disabled={busy}>{t('auth.signin')}</button>
        </form>
        <div class="or"><span>{t('auth.or')}</span></div>
        <button class="btn lg block" type="button" onclick={tryIt} disabled={busy}>{t('auth.try')}</button>
        <p class="help small muted center">{t('auth.tryhint')}</p>
        <p class="muted switch">{t('auth.new')} <button class="link" onclick={() => (mode = 'signup')}>{t('auth.create')}</button></p>
      {:else}
        <h2>{t('auth.create')}</h2>
        <form class="stack" onsubmit={(e) => { e.preventDefault(); signup(); }}>
          <label class="field" class:invalid={errors.company}><span class="label">{t('auth.company')}</span><input class="input" bind:value={company} autocomplete="organization" />{#if errors.company}<span class="error">{errText(errors.company)}</span>{/if}</label>
          <label class="field" class:invalid={errors.name}><span class="label">{t('auth.name')}</span><input class="input" bind:value={name} autocomplete="name" />{#if errors.name}<span class="error">{errText(errors.name)}</span>{/if}</label>
          <label class="field" class:invalid={errors.email}><span class="label">{t('auth.email')}</span><input class="input" type="email" bind:value={email} autocomplete="username" />{#if errors.email}<span class="error">{errText(errors.email)}</span>{/if}</label>
          <label class="field" class:invalid={errors.password}><span class="label">{t('auth.password')}</span><input class="input" type="password" bind:value={password} autocomplete="new-password" />
            {#if errors.password}<span class="error">{errText(errors.password)}</span>{:else}<span class="help">{t('auth.pwhint')}</span>{/if}</label>
          <label class="check"><input type="checkbox" bind:checked={demo} /><span>{t('auth.demo')}</span></label>
          {#if demo}<p class="help small muted">{t('auth.demohint')}</p>{/if}
          {#if message}<div class="notice danger" role="alert">{message}</div>{/if}
          <button class="btn primary lg block" disabled={busy}>{t('auth.createBtn')}</button>
        </form>
        <p class="muted switch">{t('auth.have')} <button class="link" onclick={() => (mode = 'signin')}>{t('auth.signin')}</button></p>
      {/if}
    </div>
  </section>
</div>

<style>
  .wrap { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); }
  .pitch { background-color: #16273f; color: #eaf6f4; padding: 40px max(40px, env(safe-area-inset-left)); display: flex; flex-direction: column; justify-content: space-between; gap: 32px; }
  :global(:root[data-theme='dark']) .pitch { background-color: #0f1a2b; }
  @media (prefers-color-scheme: dark) { .pitch { background-color: #0f1a2b; } }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 17px; }
  .logo { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 3px; background: #fff; color: #16273f; font-weight: 700; }
  .claim h1 { color: #fff; font-size: clamp(1.6rem, 3vw, 2.2rem); line-height: 1.2; font-weight: 650; max-width: 14ch; }
  .claim ul { list-style: none; padding: 0; margin: 28px 0 0; display: flex; flex-direction: column; gap: 14px; max-width: 44ch; }
  .claim li { display: flex; gap: 12px; align-items: baseline; color: #cfe6e2; font-size: 15px; }
  .n { flex: none; width: 20px; height: 20px; border: 1px solid rgb(255 255 255 / .4); display: inline-grid; place-items: center; font-size: 12px; font-weight: 600; color: #fff; border-radius: 2px; }
  .lang { display: flex; gap: 4px; }
  .lang button { background: none; border: 1px solid rgb(255 255 255 / .3); color: #cfe6e2; border-radius: 4px; padding: 4px 10px; font: 600 12px var(--font); cursor: pointer; }
  .lang button.on { background: #fff; color: #16273f; }
  .panel { display: grid; place-items: center; padding: 32px max(20px, env(safe-area-inset-right)) 32px 20px; }
  .box { width: min(400px, 100%); display: flex; flex-direction: column; gap: 22px; }
  .ms { gap: 10px; }
  .or { display: flex; align-items: center; gap: 12px; color: var(--faint); font-size: 12.5px; }
  .or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--line); }
  .switch, .center { text-align: center; }
  .link { background: none; border: 0; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer; padding: 0; }
  @media (max-width: 860px) { .wrap { grid-template-columns: 1fr; } .pitch { padding: 28px 20px; } .claim ul { display: none; } .claim h1 { font-size: 1.7rem; } }
</style>
