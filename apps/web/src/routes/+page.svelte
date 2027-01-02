<script>
  import ReportVideo from '#lib/ReportVideo.svelte';
  import Player from '#lib/Player.svelte';
  import Pager from '#lib/Pager.svelte';
  import { accountEvent } from '#lib/account.js';
  import { onMount, tick } from 'svelte';
  import './home.css';

  let role = $state(null);
  let view = $state('Explore');
  let selected = $state(null);
  let dialog;
  let films = $state([]);
  let guest = $state([]);
  let savedCount = $state(0);
  let saving = $state(false);
  let message = $state('');
  let busy = $state(true);
  let failed = $state(false);
  let categories = $state([]);
  let page = $state(1);
  let pageSize = $state(20);
  let total = $state(0);
  let query = $state('');
  let category = $state('');
  let filtering = $derived(Boolean(query.trim() || category));
  let feature = $derived(films[0]);
  let timer;
  let controller;

  async function refresh(number = 1, includeCategories = true) {
    clearTimeout(timer);
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    busy = true;
    failed = false;
    try {
      const params = new URLSearchParams({ page: String(number) });
      if (!includeCategories || view === 'Saved') params.set('categories', 'false');
      if (view === 'Saved' && role) params.set('saved', 'true');
      if (view === 'Explore') {
        params.set('q', query.trim());
        params.set('category', category);
      }
      const response = await fetch('/auth/catalog?' + params, { cache: 'no-store', signal });
      if (signal.aborted) return;
      if (response.status === 401 && role) return resetAccount();
      if (!response.ok) throw Error();
      const data = await response.json();
      if (signal.aborted) return;
      role = data.role;
      if (data.categories) categories = data.categories;
      pageSize = data.pageSize;
      if (role) guest = [];
      savedCount = role ? data.savedCount : guest.length;
      if (view === 'Saved' && !role) {
        total = guest.length;
        films = guest.slice((number - 1) * pageSize, number * pageSize);
      } else {
        total = data.total;
        films = data.videos.map(film => ({
          ...film, saved: role ? film.saved : guest.some(item => item.id === film.id)
        }));
      }
      if (!films.length && number > 1) {
        const lastPage = Math.max(1, Math.ceil(total / pageSize));
        return refresh(Math.min(number - 1, lastPage), false);
      }
      page = number;
    } catch { if (!signal.aborted) failed = true; }
    finally { if (!signal.aborted) busy = false; }
  }

  function resetAccount() {
    dialog?.close();
    selected = null;
    role = null;
    guest = [];
    films = [];
    savedCount = 0;
    void refresh();
  }
  function switchView(name) {
    view = name;
    query = category = '';
    void refresh();
  }
  function search() {
    controller?.abort();
    clearTimeout(timer);
    busy = true;
    timer = setTimeout(() => refresh(1, false), 220);
  }
  function poster(film) {
    return '/auth/catalog/' + film.id + '/hls/poster.jpg';
  }
  function fallback(event) {
    event.currentTarget.onerror = null;
    event.currentTarget.src = '/images/above-the-clouds.webp';
  }

  onMount(() => {
    void refresh();
    const storage = event => { if (event.key === accountEvent) resetAccount(); };
    const restore = event => { if (event.persisted) resetAccount(); };
    const focus = () => { if (!saving && !busy) void refresh(page); };
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', restore);
    window.addEventListener('focus', focus);
    return () => {
      clearTimeout(timer);
      controller?.abort();
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('focus', focus);
    };
  });

  async function toggle(film) {
    if (saving) return;
    saving = true;
    message = '';
    const saved = !film.saved;
    try {
      if (role) {
        const result = await fetch('/auth/saved/' + film.id, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ saved })
        });
        if (result.status === 401) return resetAccount();
        if (!result.ok) throw Error();
      } else {
        guest = saved ? [...guest, film] : guest.filter(item => item.id !== film.id);
      }
      film.saved = saved;
      await refresh(page, false);
    } catch { message = 'Could not update your saved films. Please try again.'; }
    finally { saving = false; }
  }
  async function show(film) {
    message = '';
    selected = film;
    await tick();
    dialog.showModal();
  }
</script>

<svelte:head><title>StreamX | Explore</title><meta name="description" content="Explore independent films and creator sessions on StreamX." /></svelte:head>
<a class="skip" href="#main">Skip to content</a>
<header><div class="bar">
  <a class="brand" href="/" aria-label="StreamX home">Stream<span>X</span></a>
  <nav aria-label="Main navigation">
    {#each ['Explore', 'Saved'] as name}
      <button aria-pressed={view === name} class={{active: view === name}} onclick={() => switchView(name)}>{name}{name === 'Saved' && savedCount ? ' (' + savedCount + ')' : ''}</button>
    {/each}
    <a href="/live">Live</a>
    <a href="/premium">Premium</a>
    <a href="/watch">My uploads</a>
    {#if role === 'ADMIN'}<a href="/admin">Admin</a>{/if}
  </nav>
</div></header>
{#snippet cards(items)}
  <div class="grid picks">
    {#each items as film (film.id)}
      <button class="card" onclick={() => show(film)}>
        <img src={poster(film)} onerror={fallback} alt="" loading="lazy" />
        <small>{film.category}</small><strong>{film.title}</strong><span>{film.creator}</span>
      </button>
    {/each}
  </div>
{/snippet}
<main id="main">
  {#if view === 'Explore' && (categories.length || filtering)}
    <div class="filters">
      <input type="search" bind:value={query} oninput={search} maxlength="200" aria-label="Search titles or creators" placeholder="Search titles or creators" />
      <select bind:value={category} onchange={search} aria-label="Filter by category">
        <option value="">All categories</option>
        {#each categories as option}<option value={option}>{option}</option>{/each}
      </select>
    </div>
  {/if}
  {#if busy}
    <section class="shelves saved"><p role="status">Loading videos…</p></section>
  {:else if failed}
    <section class="shelves saved"><p role="alert">The video library is unavailable.</p><button class="primary" onclick={() => refresh()}>Try again</button></section>
  {:else if view === 'Saved'}
    <section class="shelves saved"><h1>Saved films</h1>
      {#if !role}<p>Guest saves last until you leave this page. <a href="/premium">Sign in to save to your account.</a></p>{/if}
      {#if films.length}{@render cards(films)}
      {:else}<p>Save a film from its details to find it here.</p><button class="primary" onclick={() => switchView('Explore')}>Explore films</button>{/if}
    </section>
  {:else if filtering}
    <section class="shelves saved"><h1>Search results</h1>
      <p aria-live="polite">{total} {total === 1 ? 'film' : 'films'}</p>
      {#if films.length}{@render cards(films)}
      {:else}<p>Try another title, creator, or category.</p>{/if}
      <button class="primary" onclick={() => switchView('Explore')}>Clear filters</button>
    </section>
  {:else if !feature}
    <section class="hero">
      <img src="/images/above-the-clouds.webp" alt="" />
      <div class="hero-content"><h1>Explore StreamX</h1>
        <p>Approved public videos will appear here.</p>
        <a class="primary" href="/watch">Upload a video →</a>
      </div>
    </section>
  {:else}
    {#if page === 1}
      <section class="hero" aria-labelledby="feature-title">
        <img src={poster(feature)} onerror={fallback} alt="" fetchpriority="high" />
        <div class="hero-content"><small>Latest release</small><h1 id="feature-title">{feature.title}</h1>
          <p>A film by {feature.creator}</p><button class="primary" onclick={() => show(feature)}>Watch now <span aria-hidden="true">↗</span></button>
        </div>
      </section>
    {/if}
    {#if films.length > 1 || page > 1}
      <section class="shelves"><h2>More videos</h2>
        {@render cards(page === 1 ? films.slice(1) : films)}
      </section>
    {/if}
  {/if}
  {#if !busy && !failed}
    <Pager {page} {pageSize} {total} change={number => { void refresh(number, false); window.scrollTo(0, 0); }} />
  {/if}
</main>
<footer>StreamX <span>Public library</span></footer>
<dialog bind:this={dialog} onclose={() => selected = null} aria-labelledby="detail-title">
  {#if selected}
    <Player src={'/auth/catalog/' + selected.id + '/hls/index.m3u8'} title={selected.title} hls />
    <button class="close" aria-label="Close film details" onclick={() => dialog.close()}>×</button>
    <div class="detail">
      <small>{selected.category}</small>
      <h2 id="detail-title">{selected.title}</h2>
      <p class="by">By {selected.creator}</p>
      <button class="primary" disabled={saving} aria-pressed={selected.saved} onclick={() => toggle(selected)}>{selected.saved ? 'Remove from saved' : 'Save film'}</button>
      {#if !role}<p class="by">Guest saves last until you leave this page.</p>{/if}
      {#if message}<p role="alert">{message}</p>{/if}
      <ReportVideo id={selected.id} />
    </div>
  {/if}
</dialog>
