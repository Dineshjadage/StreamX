<script>
  import { onMount } from 'svelte';
  import { pollVisible } from '#lib/poll.js';
  import Player from '#lib/Player.svelte';
  import Broadcast from '#lib/Broadcast.svelte';
  import '../home.css';

  let user = $state(null);
  let streams = $state([]);
  let active = $state('');
  let selected = $derived(streams.find(s => s.id === active));
  let error = $state('');
  let notice = $state('');
  let loading = $state(true);
  let request = 0;
  let controller;
  let disposed = false;

  async function refresh() {
    if (disposed) return;
    const current = ++request;
    controller?.abort();
    controller = new AbortController();
    try {
      const response = await fetch('/auth/live', {
        cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (current !== request) return;
      streams = data.streams;
      error = '';
      if (active && !selected) {
        active = '';
        notice = 'This broadcast has ended.';
      }
    } catch {
      if (current === request) error = 'Unable to refresh live broadcasts. Retrying…';
    } finally { if (current === request) loading = false; }
  }

  async function end(stream) {
    if (!window.confirm('End “' + stream.title + '” for all viewers?')) return;
    try {
      const response = await fetch('/auth/live/' + stream.id + '/stop', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      if (!response.ok) throw Error();
      await refresh();
    } catch { notice = 'Could not end this stream. Check your administrator access.'; }
  }

  onMount(() => {
    fetch('/auth/me').then(r => r.ok ? r.json() : null)
      .then(data => { user = data?.user; }).catch(() => {});
    const stop = pollVisible(refresh, 4000);
    return () => {
      disposed = true;
      ++request;
      stop();
      controller?.abort();
    };
  });
</script>

<svelte:head><title>Live | StreamX</title></svelte:head>
<main class="shelves saved">
  <a href="/">← Explore</a>
  <h1>Live on StreamX</h1>
  <div class="layout">
    <section aria-label="Watch live">
      {#if selected}
        {#key selected.id}
          <Player hls live title={selected.title} src={'/auth/live/' + selected.id + '/hls/index.m3u8'} />
        {/key}
        <button class="close-player" onclick={() => active = ''}>Close player</button>
      {/if}
      <p role="status">{notice}</p>
      {#if error}<p role="alert">{error}</p>{/if}
      {#each streams as stream (stream.id)}
        <article>
          <button class="channel" aria-pressed={stream.id === active} onclick={() => { notice = ''; active = stream.id; }}>
            <small>● {stream.id === active ? 'Watching' : 'Watch live'}</small>
            <strong>{stream.title}</strong><span>{stream.creator}</span>
          </button>
          {#if user?.role === 'ADMIN'}
            <button class="stop" onclick={() => end(stream)}>Stop stream</button>
          {/if}
        </article>
      {:else}
        {#if loading}<p>Checking for broadcasts…</p>
        {:else if !error}<div class="empty"><h2>No live broadcasts</h2><p>New streams will appear here automatically.</p></div>{/if}
      {/each}
    </section>
    <aside>
      {#if user?.role === 'UPLOADER' || user?.role === 'ADMIN'}
        <Broadcast {refresh} />
      {:else if !user}
        <a href="/watch">Sign in as a creator to go live →</a>
      {/if}
    </aside>
  </div>
</main>

<style>
  main { max-width:1300px; }
  h1 { margin-top:1rem; letter-spacing:-.045em; font-weight:500; }
  .layout { display:grid; gap:1.5rem; grid-template-columns:minmax(0,2fr) minmax(300px,1fr); }
  a,.close-player { color:var(--mint); }
  .empty,article { padding:1.25rem; background:#19211b; border-radius:16px; margin-bottom:.85rem; }
  article { display:flex; align-items:center; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
  .channel { text-align:left; flex:1; min-width:0; overflow-wrap:anywhere; }
  small,.stop { color:#ffb5a9; }
  strong { display:block; margin:.3rem 0; font:1.6rem Georgia,serif; }
  span { color:var(--muted); }
  .close-player,.stop { padding:.8rem 0; }
  [role=status]:not(:empty) { margin:.9rem 0; }
  @media(max-width:760px) { .layout { grid-template-columns:minmax(0,1fr); } }
</style>
