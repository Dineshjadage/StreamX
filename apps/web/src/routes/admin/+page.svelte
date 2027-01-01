<script>
  import { onMount } from 'svelte';
  import Player from '#lib/Player.svelte';
  import '../home.css';

  const sections = {
    pending: 'Review queue', reports: 'Open reports', published: 'Published',
    withheld: 'Withheld', users: 'Accounts'
  };
  let section = $state('pending');
  let page = $state(1);
  let data = $state(null);
  let preview = $state(null);
  let busy = $state(true);
  let notice = $state('');
  let error = $state('');
  let denied = $state(false);

  function check(response) {
    if (response.status === 401 || response.status === 403) {
      denied = true;
      data = preview = null;
      throw Error(response.status === 401 ? 'Sign in with an administrator account.' : 'Administrator access required.');
    }
    if (response.status === 409) throw Error('Another moderator updated this item. Refresh the list.');
    if (!response.ok) throw Error('Request failed. Refresh the list and try again.');
  }

  async function load(next = section, number = page) {
    busy = true;
    error = notice = '';
    preview = null;
    try {
      const response = await fetch('/auth/admin/dashboard?section=' + next + '&page=' + number);
      check(response);
      const result = await response.json();
      if (!result.items.length && number > 1) return await load(next, 1);
      section = next;
      page = number;
      data = result;
    } catch (e) {
      error = e.message;
      data = null;
    } finally { busy = false; }
  }

  async function decide(path, body, prompt) {
    if (busy || !window.confirm(prompt)) return;
    busy = true;
    error = notice = '';
    try {
      const response = await fetch('/auth/admin/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      check(response);
      await load();
      notice = 'Decision saved.';
    } catch (e) { error = e.message; }
    finally { busy = false; }
  }

  function moderate(video, approved) {
    const action = approved ? 'Publish' : section === 'pending' ? 'Withhold' : 'Unpublish';
    const detail = !approved && section !== 'pending' ? ' This closes all open reports for this video.' : '';
    decide('videos/' + video.id + '/approval', { approved, revision: video.revision },
      action + ' “' + video.title + '”?' + detail);
  }
  onMount(() => { void load(); });
</script>

<svelte:head><title>Moderation | StreamX</title></svelte:head>
<main class="shelves saved">
  <a href="/">← Explore</a> · <a href="/live">Moderate live streams →</a>
  <div class="heading">
    <h1>Moderation</h1>
    {#if !denied}<button disabled={busy} onclick={() => load()}>Refresh</button>{/if}
  </div>
  {#if data}
    <div class="sections" role="group" aria-label="Dashboard sections">
      {#each Object.entries(sections) as [key, label]}
        <button aria-pressed={section === key} disabled={busy} onclick={() => load(key, 1)}>
          {label}<strong>{data.counts[key]}</strong>
        </button>
      {/each}
    </div>
  {/if}
  <p role="status">{busy ? 'Loading…' : notice}</p>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if denied}<a href="/watch">Account sign-in and sign-out →</a>{/if}
  {#if data}
    <section aria-label={sections[section]}>
      {#each data.items as item (item.id)}
        <article>
          {#if section === 'users'}
            {const grant = $derived(item.role === 'VIEWER')}
            <div class="row">
              <div><small>{item.role}</small><h2>{item.displayName}</h2><p>{item.email}</p></div>
              {#if item.role !== 'ADMIN'}
                {const label = $derived(grant ? 'Allow uploads' : 'Revoke uploads')}
                <button disabled={busy} onclick={() => decide('users/' + item.id + '/role',
                  { role: grant ? 'UPLOADER' : 'VIEWER' }, label + ' for ' + item.email + '?')}>{label}</button>
              {/if}
            </div>
          {:else}
            {const video = $derived(item.video ?? item)}
            <div class="row">
              <div>
                <small>{video.premium ? 'Premium' : 'Public'} · {video.category}</small>
                <h2>{video.title}</h2>
                <p>{video.creator.displayName} · {new Date(item.createdAt).toLocaleDateString()}</p>
              </div>
              <button disabled={busy} aria-expanded={preview === item.id}
                onclick={() => preview = preview === item.id ? null : item.id}>
                {preview === item.id ? 'Close preview' : 'Preview'}
              </button>
            </div>
            {#if section === 'reports'}<blockquote>{item.reason}</blockquote>{/if}
            {#if preview === item.id}
              <Player title={video.title} hls src={'/auth/admin/videos/' + video.id + '/hls/index.m3u8'} />
            {/if}
            <div class="actions">
              {#if section === 'reports'}
                <button disabled={busy} onclick={() => decide('reports/' + item.id + '/dismiss', {},
                  'Close this report and keep the video published?')}>Dismiss report</button>
              {/if}
              {#if section === 'pending' || section === 'withheld'}
                <button class="publish" disabled={busy} onclick={() => moderate(video, true)}>
                  {section === 'pending' ? 'Approve' : 'Restore'}
                </button>
              {/if}
              {#if section !== 'withheld'}
                <button class="stop" disabled={busy} onclick={() => moderate(video, false)}>
                  {section === 'pending' ? 'Withhold' : 'Unpublish'}
                </button>
              {/if}
            </div>
          {/if}
        </article>
      {:else}<p>No items in this section.</p>{/each}
      {#if page > 1 || data.counts[section] > data.pageSize}
        <div class="row">
          <button disabled={busy || page === 1} onclick={() => load(section, page - 1)}>Previous</button>
          Page {page}
          <button disabled={busy || page * data.pageSize >= data.counts[section]} onclick={() => load(section, page + 1)}>Next</button>
        </div>
      {/if}
    </section>
  {/if}
</main>
<style>
  main { max-width:1120px; }
  .heading,.row,.actions { display:flex; align-items:center; flex-wrap:wrap; gap:.75rem; }
  .heading,.row { justify-content:space-between; }
  .heading { margin:1rem 0; }
  .heading h1 { margin:0; font-weight:500; letter-spacing:-.04em; }
  .sections { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:.55rem; }
  button { min-height:42px; border:1px solid #465349; padding:.55rem .95rem; border-radius:2rem; }
  .sections button { text-align:left; border-radius:12px; background:#19211b; padding:.8rem; }
  @media(max-width:510px) {
    .sections { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .sections button { font-size:.9rem; padding:.65rem; }
    .sections button:last-child { grid-column:1 / -1; display:flex; align-items:center; justify-content:space-between; }
    .heading h1 { font-size:2rem; }
  }
  strong { display:block; font:2rem Georgia,serif; }
  .sections [aria-pressed=true],.publish { background:var(--mint); color:#102017; }
  button:hover:enabled { border-color:var(--mint); }
  button:disabled { opacity:.6; cursor:default; }
  article { padding:1.35rem 0; border-bottom:1px solid #38443a; overflow-wrap:anywhere; }
  .row>div { min-width:0; }
  h2 { margin:.2rem 0; font-size:1.7rem; }
  small, a { color:var(--mint); }
  .actions,.row { margin:.7rem 0; }
  .stop, p[role=alert] { color:#ffb8a7; }
  p[role=status]:not(:empty) { margin-top:1rem; }
  blockquote { margin:1rem 0; border-left:3px solid #ffb8a7; padding:.75rem; background:#24221f; white-space:pre-wrap; }
</style>
