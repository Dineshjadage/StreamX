<script>
  import ReportVideo from '#lib/ReportVideo.svelte';
  import Player from '#lib/Player.svelte';
  import { onMount, tick } from 'svelte';
  import './home.css';

  let admin = $state(false);
  let saved = $state([]);
  let view = $state('Explore');
  let selected = $state(null);
  let dialog;
  let all = $state([]);
  let loading = $state(true);
  let failed = $state(false);
  let categories = $derived([...new Set(all.map(film => film.category))].sort());
  let feature = $derived(all[0]);
  let savedFilms = $derived(all.filter(film => saved.includes(film.id)));
  async function refresh() {
    loading = true;
    failed = false;
    try {
      const response = await fetch('/auth/catalog', { cache: 'no-store' });
      if (!response.ok) throw Error();
      all = (await response.json()).videos;
    } catch { failed = true; }
    finally { loading = false; }
  }
  function poster(film) {
    return '/auth/catalog/' + film.id + '/hls/poster.jpg';
  }
  function fallback(event) {
    event.currentTarget.onerror = null;
    event.currentTarget.src = '/images/above-the-clouds.webp';
  }
  let query = $state('');
  let category = $state('');
  let filtering = $derived(Boolean(query.trim() || category));
  let results = $derived(all.filter(film =>
    (!category || film.category === category) &&
    [film.title, film.creator, film.category].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
  ));
  function resetFilters() { query = ''; category = ''; }
  onMount(() => {
    void refresh();
    fetch('/auth/me').then(response => response.ok ? response.json() : null)
      .then(data => { admin = data?.user?.role === 'ADMIN'; }).catch(() => {});
    try {
      const ids = JSON.parse(localStorage.getItem('streamx:saved') || '[]');
      if (Array.isArray(ids)) saved = ids.filter(id => typeof id === "string");
    } catch { /* Browsing also works with storage disabled. */ }
  });
  function toggle(id) {
    saved = saved.includes(id) ? saved.filter(item => item !== id) : [...saved, id];
    try { localStorage.setItem('streamx:saved', JSON.stringify(saved)); } catch { /* Session-only saves. */ }
  }
  async function show(film) {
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
      <button aria-pressed={view === name} class={{active: view === name}} onclick={() => view = name}>{name}{name === 'Saved' && savedFilms.length ? ' (' + savedFilms.length + ')' : ''}</button>
    {/each}
    <a href="/live">Live</a>
    <a href="/premium">Premium</a>
    <a href="/watch">My uploads</a>
    {#if admin}<a href="/admin">Admin</a>{/if}
  </nav>
</div></header>
{#snippet card(film)}
  <button class="card" onclick={() => show(film)}>
    <img src={poster(film)} onerror={fallback} alt="" loading="lazy" />
    <small>{film.category}</small><strong>{film.title}</strong><span>{film.creator}</span>
  </button>
{/snippet}
<main id="main">
  {#if loading}
    <section class="shelves saved"><p role="status">Loading videos…</p></section>
  {:else if failed}
    <section class="shelves saved"><p role="alert">The video library is unavailable.</p><button class="primary" onclick={refresh}>Try again</button></section>
  {:else if view === 'Explore' && !feature}
    <section class="hero">
      <img src="/images/above-the-clouds.webp" alt="" />
      <div class="hero-content"><h1>Explore StreamX</h1>
        <p>Approved public videos will appear here.</p>
        <a class="primary" href="/watch">Upload a video →</a>
      </div>
    </section>
  {:else if view === 'Explore'}
    <div class="filters">
      <input type="search" bind:value={query} aria-label="Search titles or creators" placeholder="Search titles or creators" />
      <select bind:value={category} aria-label="Filter by category">
        <option value="">All categories</option>
        {#each categories as option}<option value={option}>{option}</option>{/each}
      </select>
    </div>
    {#if filtering}
      <section class="shelves saved"><h1>Search results</h1>
        <p aria-live="polite">{results.length} {results.length === 1 ? 'film' : 'films'}</p>
        {#if results.length}<div class="grid picks">{#each results as film}{@render card(film)}{/each}</div>
        {:else}<p>Try another title, creator, or category.</p>{/if}
        <button class="primary" onclick={resetFilters}>Clear filters</button>
      </section>
    {:else}
    <section class="hero" aria-labelledby="feature-title">
      <img src={poster(feature)} onerror={fallback} alt="" fetchpriority="high" />
      <div class="hero-content"><small>Latest release</small><h1 id="feature-title">{feature.title}</h1>
        <p>A film by {feature.creator}</p><button class="primary" onclick={() => show(feature)}>Watch now <span aria-hidden="true">↗</span></button>
      </div>
    </section>
    {#if all.length > 1}
      <section class="shelves"><h2>More videos</h2>
        <div class="grid picks">{#each all.slice(1) as film}{@render card(film)}{/each}</div>
      </section>
    {/if}
    {/if}
  {:else}
    <section class="shelves saved"><h1>Saved films</h1>
      {#if savedFilms.length}<div class="grid picks">{#each savedFilms as film}{@render card(film)}{/each}</div>
      {:else}<p>Save a film from its details to find it here.</p><button class="primary" onclick={() => view = 'Explore'}>Explore films</button>{/if}
    </section>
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
      <button class="primary" aria-pressed={saved.includes(selected.id)} onclick={() => toggle(selected.id)}>{saved.includes(selected.id) ? 'Remove from saved' : 'Save film'}</button>
      <ReportVideo id={selected.id} />
    </div>
  {/if}
</dialog>
