<script>
  import { onMount } from 'svelte';
  import { accountChanged } from '#lib/account.js';
  import Pager from '#lib/Pager.svelte';
  import ReportVideo from '#lib/ReportVideo.svelte';
  import Player from '#lib/Player.svelte';
  import '../home.css';

  let plan = $state(null);
  let selected = $state(null);
  let email = $state('');
  let password = $state('');
  let displayName = $state('');
  let registering = $state(false);
  let busy = $state(true);
  let message = $state('');

  async function refresh(page = 1) {
    const response = await fetch('/auth/premium?page=' + page, { cache: 'no-store' });
    if (response.status === 401) plan = null;
    else if (response.ok) plan = await response.json();
    else throw Error('Unable to load your subscription.');
    if (plan && !plan.videos.length && page > 1) {
      return refresh(Math.max(1, Math.min(page - 1, Math.ceil(plan.total / plan.pageSize))));
    }
    if (!plan?.active || !plan.videos.some(video => video.id === selected?.id)) selected = null;
  }

  async function action(path, body = {}, page = 1) {
    busy = true;
    message = '';
    try {
      if (path) {
        const response = await fetch('/auth/' + path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        if (!response.ok) {
          if (response.status === 401) plan = selected = null;
          const result = await response.json().catch(() => ({}));
          throw Error(result.error || 'Request failed. Please try again.');
        }
        if (path === 'login' || path === 'logout') accountChanged();
        if (path === 'logout') {
          plan = selected = null;
          email = displayName = '';
          return;
        }
        if (path === 'premium/cancel') {
          selected = null;
          plan.active = false;
          plan.expiresAt = null;
        }
        if (path === 'register') {
          registering = false;
          message = 'Account created. Sign in to continue.';
        }
      }
      await refresh(page);
    } catch (error) { message = error.message; }
    finally { busy = false; password = ''; }
  }
  onMount(() => { void action(); });
</script>
<svelte:head><title>Premium | StreamX</title></svelte:head>
<main class="shelves saved">
  <a href="/">← Explore</a>
  <h1>StreamX Premium</h1>
  {#if plan}
    <section>
      <small>{plan.sandbox ? 'Test checkout · No charges' : 'Membership'}</small>
      {#if plan.active}
        <h2>Active until {new Date(plan.expiresAt).toLocaleString()}</h2>
        {#if plan.sandbox}<button disabled={busy} onclick={() => action('premium/cancel')}>Cancel test access immediately</button>{/if}
      {:else if plan.sandbox}
        <h2>30 days of premium access</h2>
        <button class="primary" disabled={busy} onclick={() => action('premium/subscribe')}>Start test subscription</button>
      {:else}<p>Premium checkout is unavailable.</p>{/if}
    </section>
    {#if selected && plan.active}
      <h2>{selected.title}</h2>
      {#key selected.id}<Player title={selected.title} hls src={'/auth/premium/videos/' + selected.id + '/hls/index.m3u8'} /><ReportVideo id={selected.id} />{/key}
    {/if}
    <h2>Premium videos</h2>
    {#each plan.videos as video}
      <article><strong>{video.title} · {video.creator.displayName}</strong>
        {#if plan.active}<button onclick={() => selected = video}>Play video</button>
        {:else}<span>Subscribers only</span>{/if}
      </article>
    {:else}<p>Approved premium videos will appear here.</p>{/each}
    <Pager page={plan.page} total={plan.total} pageSize={plan.pageSize} {busy} change={page => action(null, {}, page)} />
    <button disabled={busy} onclick={() => action('logout')}>Sign out</button>
  {:else if !busy}
    <form onsubmit={event => {
      event.preventDefault();
      action(registering ? 'register' : 'login', { email, password, displayName });
    }}>
      {#if registering}<label>Display name<input bind:value={displayName} maxlength="100" required /></label>{/if}
      <label>Email<input type="email" bind:value={email} autocomplete="username" required /></label>
      <label>Password<input type="password" bind:value={password} minlength={registering ? 12 : 1} maxlength="128" autocomplete={registering ? 'new-password' : 'current-password'} required /></label>
      <button class="primary">{registering ? 'Create account' : 'Sign in'}</button>
      <button type="button" onclick={() => { registering = !registering; message = ''; }}>{registering ? 'Back to sign in' : 'Register'}</button>
    </form>
  {/if}
  {#if busy}<p>Loading…</p>{/if}
  {#if message}<p role="alert">{message}</p>{/if}
</main>
<style>
  section { background:#1b2920; border-radius:14px; padding:1.5rem; margin-bottom:2rem; }
  small, button:not(.primary) { color:var(--mint); }
  h2 { margin-top:.7rem; }
  article { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; border-bottom:1px solid #394139; }
  strong,h2 { overflow-wrap:anywhere; }
  button { padding:.9rem; }
  form { max-width:24rem; }
  label { display:grid; margin:.8rem 0; gap:.35rem; }
  input { min-width:0; font:inherit; padding:.7rem; }
</style>
