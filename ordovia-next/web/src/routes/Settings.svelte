<script lang="ts">
  import { api } from '../lib/api';
  import { session, route, toast } from '../lib/state.svelte';
  import { t, lang, setLang, type Lang } from '../lib/i18n.svelte';

  let s = $state<any>(null);
  if (session.user?.admin) api.get('/admin/settings').then(r => (s = r));
  const ms = route.query.get('ms');
  if (ms === 'linked') toast(t('set.msDone')); else if (ms === 'taken') toast(t('set.msTaken'), 'danger');

  async function save(patch: Record<string, unknown>) {
    const r = await api.put('/admin/settings', patch);
    Object.assign(s, patch); if (r.company) session.company = r.company; s.ms_tid = r.ms_tid; session.microsoft.linkedOrg = !!r.ms_tid;
    toast(t('b.saved'));
  }
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('set.title')}</h1></div></div>

  <section class="card pad stack narrow">
    <h2>{t('set.me')}</h2>
    <p><b>{session.user?.name}</b> <span class="muted">· {session.user?.email}</span></p>
    <div class="field"><span class="label">{t('set.myLang')}</span>
      <div class="choices">{#each [['nl', 'Nederlands'], ['en', 'English']] as [code, name]}<label class="choice"><input type="radio" name="mylang" checked={lang() === code} onchange={() => setLang(code as Lang)} />{name}</label>{/each}</div></div>
  </section>

  {#if session.user?.admin && s}
    <section class="card pad stack narrow">
      <h2>{t('set.company')}</h2>
      <form class="row" onsubmit={(e) => { e.preventDefault(); save({ company: s.company }); }}>
        <input class="input grow" bind:value={s.company} aria-label={t('set.company')} /><button class="btn">{t('b.save')}</button></form>
      <div class="field"><span class="label">{t('set.lang')}</span>
        <div class="choices">{#each [['nl', 'Nederlands'], ['en', 'English']] as [code, name]}<label class="choice"><input type="radio" name="lang" checked={s.lang === code} onchange={() => save({ lang: code })} />{name}</label>{/each}</div></div>
    </section>

    <section class="card pad stack narrow">
      <div class="row"><svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg><h2>{t('set.ms')}</h2></div>
      <p class="muted">{t('set.msLead')}</p>
      {#if !session.msEnabled}
        <div class="notice warn">{t('set.msOff')}</div>
      {:else if s.ms_tid}
        <div class="notice ok">{t('set.msLinked')} <code class="small">{s.ms_tid}</code></div>
        <label class="check"><input type="checkbox" checked={s.ms_autojoin} onchange={(e) => save({ ms_autojoin: e.currentTarget.checked })} />{t('set.msAutojoin')}</label>
        <div><button class="btn ghost sm danger" onclick={() => save({ ms_unlink: true })}>{t('set.msUnlink')}</button></div>
      {:else}
        <div><a class="btn primary" href="/api/auth/ms/start?mode=link">{t('set.msLink')}</a></div>
      {/if}
    </section>
  {:else if !session.user?.admin && session.msEnabled && !session.microsoft.me}
    <section class="card pad stack narrow"><h2>{t('set.ms')}</h2><div><a class="btn" href="/api/auth/ms/start?mode=link">{t('set.msLink')}</a></div></section>
  {/if}
</div>

<style>
  .narrow { max-width: 720px; }
  .grow { flex: 1; min-width: 200px; }
</style>
