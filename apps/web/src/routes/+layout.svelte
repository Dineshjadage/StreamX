<script>
  import { onMount } from 'svelte';
  import { accountEvent } from '#lib/account.js';

  let { children } = $props();
  let generation = $state(0);

  onMount(() => {
    // Drop page-local state and players before loading data for the new session.
    // Explore already refreshes in place so it can retain the current view.
    const reset = () => {
      if (window.location.pathname !== '/') generation++;
    };
    const account = event => { if (event.key === accountEvent) reset(); };
    const restore = event => { if (event.persisted) reset(); };
    window.addEventListener('storage', account);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('storage', account);
      window.removeEventListener('pageshow', restore);
    };
  });
</script>

{#key generation}
  {@render children()}
{/key}
