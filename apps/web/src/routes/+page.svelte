<script>
  import Player from '$lib/Player.svelte';
  import { onMount, tick } from 'svelte';
  import { feature, sessions, picks } from './catalog.js';
  import './home.css';

  let saved = $state([]);
  let view = $state('Explore');
  let selected = $state(null);
  let dialog;
  const all = [feature, ...sessions, ...picks];
  const categories = [...new Set(all.map(film => film.category))].sort();
  let query = $state('');
  let category = $state('');
  let filtering = $derived(Boolean(query.trim() || category));
  let results = $derived(all.filter(film =>
    (!category || film.category === category) &&
    [film.title, film.creator, film.category].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
  ));
  function resetFilters() { query = ''; category = ''; }
  onMount(() => {
    try {
      const ids = JSON.parse(localStorage.getItem('streamx:saved') || '[]');
      if (Array.isArray(ids)) saved = ids.filter(id => all.some(film => film.id === id));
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
      <button aria-pressed={view === name} class={{active: view === name}} onclick={() => view = name}>{name}{name === 'Saved' && saved.length ? ' (' + saved.length + ')' : ''}</button>
    {/each}
    <a href="/premium">Premium</a>
    <a href="/watch">My uploads</a>
  </nav>
</div></header>
{#snippet card(film)}
  <button class="card" onclick={() => show(film)}>
    <img src={'/images/' + film.id + '.webp'} alt="" loading="lazy" />
    <small>{film.category}</small><strong>{film.title}</strong><span>{film.creator}</span>
  </button>
{/snippet}
<main id="main">
  {#if view === 'Explore'}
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
      <img src="/images/above-the-clouds.webp" alt="A lone climber on a sunlit ridge above a glacial valley" fetchpriority="high" />
      <div class="hero-content"><small>Featured film</small><h1 id="feature-title">{feature.title}</h1>
        <p>A film by {feature.creator}</p><button class="primary" onclick={() => show(feature)}>Preview collection <span aria-hidden="true">↗</span></button>
      </div>
    </section>
    <div class="shelves">
      <section><h2>Creator sessions</h2><div class="grid sessions">{#each sessions as film}{@render card(film)}{/each}</div></section>
      <section><h2>Creator picks</h2><div class="grid picks">{#each picks as film}{@render card(film)}{/each}</div></section>
    </div>
    {/if}
  {:else}
    <section class="shelves saved"><h1>Saved films</h1>
      {#if saved.length}<div class="grid picks">{#each all.filter(f => saved.includes(f.id)) as film}{@render card(film)}{/each}</div>
      {:else}<p>Save a film from its details to find it here.</p><button class="primary" onclick={() => view = 'Explore'}>Explore films</button>{/if}
    </section>
  {/if}
</main>
<footer>StreamX <span>Preview collection</span></footer>
<dialog bind:this={dialog} onclose={() => selected = null} aria-labelledby="detail-title">
  {#if selected}
    {#if selected.id === feature.id}
      <Player src="/previews/collection.webm" title="StreamX collection preview" poster="/images/above-the-clouds.webp" />
    {:else}
    <img src={'/images/' + selected.id + '.webp'} alt="" />
    {/if}
    <button class="close" aria-label="Close film details" onclick={() => dialog.close()}>×</button>
    <div class="detail"><small>{selected.category} · Preview</small><h2 id="detail-title">{selected.id === feature.id ? 'Collection preview' : selected.title}</h2>{#if selected.id === feature.id}<p>An eight-second look at the Explore collection.</p>{:else}<p class="by">By {selected.creator}</p><p>{selected.note}</p>{/if}
      <button class="primary" aria-pressed={saved.includes(selected.id)} onclick={() => toggle(selected.id)}>{saved.includes(selected.id) ? 'Remove from saved' : 'Save film'}</button>
    </div>
  {/if}
</dialog>
