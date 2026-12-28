<script>
  import { onMount } from 'svelte';
  import '../home.css';
  let videos = $state([]);
  let status = $state('loading');
  let email = $state('');
  let password = $state('');
  let message = $state('');
  let busy = $state(false);
  async function load() {
    try {
      const response = await fetch('/auth/studio/videos', { cache: 'no-store' });
      if (response.status === 401) { status = 'login'; return; }
      if (response.status === 403) { status = 'denied'; return; }
      if (!response.ok) throw Error();
      videos = (await response.json()).videos;
      status = 'ready';
    } catch { status = 'error'; }
  }
  onMount(() => { void load(); });
  async function signOut() {
    try {
      const response = await fetch('/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!response.ok) throw Error();
      videos = [];
      email = '';
      message = '';
      status = 'login';
    } catch { message = 'Could not sign out. Try again.'; }
  }
  async function login(event) {
    event.preventDefault();
    busy = true;
    message = '';
    try {
      const response = await fetch('/auth/login', { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({email, password}) });
      if (response.ok) await load();
      else message = response.status === 429 ? 'Too many attempts. Try again later.' : 'Sign-in failed. Check your details.';
    } catch { message = 'Sign-in is temporarily unavailable.'; }
    finally { busy = false; password = ''; }
  }
</script>
<svelte:head><title>My uploads | StreamX</title></svelte:head>
<main class="shelves saved"><a href="/">← Explore</a><h1>My uploads</h1>
  {#if status === 'loading'}<p>Loading uploads…</p>
  {:else if status === 'login'}<form onsubmit={login}>
    <label>Email <input type="email" autocomplete="username" bind:value={email} required /></label>
    <label>Password <input type="password" autocomplete="current-password" bind:value={password} required /></label>
    <button class="primary" disabled={busy}>Sign in</button>
  </form>
  {:else if status === 'denied'}<p>Your account needs uploader access to use private previews.</p>
  {:else if status === 'error'}<p>Could not load uploads.</p><button class="primary" onclick={load}>Retry</button>
  {:else}
    {#each videos as video}
      <article><strong>{video.title}</strong>
        {#if video.source?.state === 'READY'}<a href={'/watch/' + video.id}>Play video →</a>
        {:else}<span>{video.source?.state?.toLowerCase() ?? 'Source unavailable'}</span>{/if}
      </article>
    {:else}<p>Your uploaded videos will appear here.</p>{/each}
  {/if}
  {#if status === 'ready' || status === 'denied'}<button class="primary" onclick={signOut}>Sign out</button>{/if}
  {#if message}<p role="alert">{message}</p>{/if}
</main>
<style>
  form { max-width: 22rem; } label { display: grid; margin: .8rem 0; gap: .3rem; }
  input { font: inherit; padding: .6rem; }
  article { padding: .8rem 0; border-bottom: 1px solid #394139; display:flex; justify-content:space-between; gap:.8rem; }
  article a { color: var(--mint); }
</style>
