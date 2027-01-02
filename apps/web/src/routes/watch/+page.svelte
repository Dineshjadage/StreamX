<script>
  import { accountChanged } from '#lib/account.js';
  import { uploadStatus } from '#lib/uploadStatus.js';
  import { pollVisible } from '#lib/poll.js';
  import Pager from '#lib/Pager.svelte';
  import { onMount } from 'svelte';
  import '../home.css';
  let videos = $state([]);
  let status = $state('loading');
  let email = $state('');
  let password = $state('');
  let message = $state('');
  let busy = $state(false);
  let stats = $state({ total: 0, views: 0, watchedMs: 0, page: 1, pageSize: 20 });
  let fetching = $state(false);
  let request = 0;
  async function load(page = stats.page) {
    const current = ++request;
    fetching = true;
    try {
      const response = await fetch('/auth/studio/videos?page=' + page, { cache: 'no-store' });
      if (current !== request) return;
      if (response.status === 401) { status = 'login'; return; }
      if (response.status === 403) { status = 'denied'; return; }
      if (!response.ok) throw Error();
      const { videos: items, ...summary } = await response.json();
      if (current !== request) return;
      if (!items.length && page > 1) return load(1);
      videos = items;
      stats = summary;
      status = 'ready';
    } catch { if (current === request) status = 'error'; }
    finally { if (current === request) fetching = false; }
  }
  let title = $state('');
  let category = $state('');
  let premium = $state(false);
  let files = $state();
  function duration(ms) {
    const seconds = Math.floor(ms / 1000);
    return Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's';
  }
  onMount(() => {
    void load();
    return pollVisible(() => {
      if (status === 'ready' && !fetching && !busy && videos.some(v => ['QUEUED','PROCESSING'].includes(v.source?.state))) return load();
    }, 5000);
  });
  async function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!files?.length || !title.trim() || busy) return;
    busy = true;
    message = '';
    try {
      const response = await fetch('/auth/studio/videos?title=' + encodeURIComponent(title.trim()) + '&category=' + encodeURIComponent(category.trim()) + '&premium=' + premium, {
        method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: files[0]
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          await load(1);
          return;
        }
        message = (await response.json()).error || 'Upload failed.';
        return;
      }
      form.reset();
      premium = false;
      category = '';
      title = '';
      await load(1);
    } catch { message = 'Upload failed. Check your connection.'; }
    finally { busy = false; }
  }
  async function signOut() {
    try {
      const response = await fetch('/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!response.ok) throw Error();
      ++request;
      fetching = false;
      accountChanged();
      videos = [];
      title = category = '';
      premium = false;
      files = undefined;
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
      if (response.ok) { accountChanged(); await load(1); }
      else message = response.status === 429 ? 'Too many attempts. Try again later.' : 'Sign-in failed. Check your details.';
    } catch { message = 'Sign-in is temporarily unavailable.'; }
    finally { busy = false; password = ''; }
  }
</script>
<svelte:head><title>My uploads | StreamX</title></svelte:head>
<main class="shelves saved"><a href="/">← Explore</a><h1>{status === 'ready' ? 'Creator dashboard' : 'My uploads'}</h1>
  {#if status === 'loading'}<p>Loading uploads…</p>
  {:else if status === 'login'}<form onsubmit={login}>
    <label>Email <input type="email" autocomplete="username" bind:value={email} required /></label>
    <label>Password <input type="password" autocomplete="current-password" bind:value={password} required /></label>
    <button class="primary" disabled={busy}>Sign in</button>
  </form>
  {:else if status === 'denied'}<p>Your account needs uploader access to use private previews.</p>
  {:else if status === 'error'}<p>Could not load uploads.</p><button class="primary" onclick={() => load()}>Retry</button>
  {:else}
    <section aria-label="Private preview totals">
      <div>Uploads<strong>{stats.total}</strong></div>
      <div>Preview views<strong>{stats.views}</strong></div>
      <div>Watch time<strong>{duration(stats.watchedMs)}</strong></div>
    </section>
    <p>Private previews only. These plays are excluded from subscriber earnings.</p>
    <a class="broadcast" href="/live">Go live →</a>
    <details><summary>Upload video</summary>
      <form onsubmit={upload}>
        <label>Video title<input required maxlength="200" bind:value={title} /></label>
        <label>Category<input maxlength="40" placeholder="General" bind:value={category} /></label>
        <label>MP4 file<input type="file" accept="video/mp4,.mp4" required bind:files={files} /></label>
        <label><input type="checkbox" bind:checked={premium} /> Premium release after approval</label>
        <button class="primary" disabled={busy || !title.trim()}>{busy ? 'Uploading…' : 'Upload MP4'}</button>
      </form>
    </details>
    <h2>My uploads</h2>
    {#each videos as video}
      <article><div><strong>{video.title}{video.premium ? ' · Premium' : ''}</strong>
        <p>{uploadStatus(video)} · {video.views} {video.views === 1 ? 'view' : 'views'} · {duration(video.watchedMs)} watched</p></div>
        {#if video.source?.state === 'READY'}<a href={'/watch/' + video.id}>Play video →</a>
        {/if}
      </article>
    {:else}<p>Your uploaded videos will appear here.</p>{/each}
    <Pager page={stats.page} total={stats.total} pageSize={stats.pageSize} busy={fetching || busy} change={load} />
  {/if}
  {#if status === 'ready' || status === 'denied'}<button class="primary" onclick={signOut}>Sign out</button>{/if}
  {#if message}<p role="alert">{message}</p>{/if}
</main>
<style>
  .broadcast { display:inline-block; margin-top:1rem; color:var(--mint); }
  form { max-width: 22rem; } label { display: grid; margin: .8rem 0; gap: .3rem; }
  input { font: inherit; padding: .6rem; }
  article { padding: .8rem 0; border-bottom: 1px solid #394139; display:flex; justify-content:space-between; gap:.8rem; }
  section { display:grid; grid-template-columns:repeat(auto-fit,minmax(135px,1fr)); gap:12px; margin-bottom:1rem; }
  section div { background:#1d2921; padding:1rem; border-radius:10px; }
  section strong { display:block; font:2rem Georgia,serif; color:var(--mint); }
  details { margin:1.5rem 0; }
  summary { cursor:pointer; color:var(--mint); }
  input, article div { min-width:0; overflow-wrap:anywhere; }
  article a { flex-shrink:0; color: var(--mint); }
</style>
