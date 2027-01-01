<script>
  let { page, total, pageSize, busy = false, change } = $props();
  let pages = $derived(Math.max(1, Math.ceil(total / pageSize)));
</script>
{#if pages > 1 || page > 1}
  <div class="pager" role="group" aria-label="Video pages">
    <button disabled={busy || page <= 1} onclick={() => change(page - 1)}>Previous</button>
    <span aria-live="polite">Page {page} of {pages}</span>
    <button disabled={busy || page >= pages} onclick={() => change(page + 1)}>Next</button>
  </div>
{/if}
<style>
  .pager { display:flex; align-items:center; flex-wrap:wrap; justify-content:center; gap:.8rem; padding:1.3rem 0; }
  button { color:var(--mint); padding:.6rem .9rem; border:1px solid #465349; border-radius:2rem; }
  button:disabled { opacity:.45; cursor:default; }
  span { font-size:.9rem; }
</style>
