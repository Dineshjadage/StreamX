<script>
  let { id } = $props();
  let reason = $state('');
  let status = $state('');
  async function submit(event) {
    event.preventDefault();
    if (status === 'sending' || !reason.trim()) return;
    status = 'sending';
    try {
      const response = await fetch('/auth/videos/' + id + '/report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason })
      });
      status = response.ok ? 'sent' : response.status === 401 ? 'login' : 'error';
    } catch { status = 'error'; }
  }
</script>

<details>
  <summary>Report video</summary>
  {#if status === 'sent'}
    <p role="status">Report received for review.</p>
  {:else}
    <form onsubmit={submit}>
      <label>What should the review team check?
        <textarea bind:value={reason} rows="3" required maxlength="500"></textarea>
      </label>
      <button disabled={!reason.trim() || status === 'sending'}>Send report</button>
    </form>
    {#if status === 'login'}<a href="/premium">Sign in to send a report</a>
    {:else if status === 'error'}<p role="alert">Unable to send this report. Check the video and try again.</p>{/if}
  {/if}
</details>
<style>
  details { margin:1rem 0; max-width:32rem; }
  summary { cursor:pointer; color:var(--muted); }
  label { display:grid; gap:.5rem; margin-top:.75rem; }
  textarea { font:inherit; width:100%; padding:.6rem; resize:vertical; }
  button,a { color:var(--mint); padding:.6rem 0; }
  a { display:block; text-decoration:underline; }
  button:disabled { opacity:.55; }
</style>
