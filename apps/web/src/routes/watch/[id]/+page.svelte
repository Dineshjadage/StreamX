<script>
  import Player from '$lib/Player.svelte';
  import '../../home.css';
  let { data } = $props();
</script>
<svelte:head><title>Private preview | StreamX</title></svelte:head>
<main class="shelves saved"><a href="/watch">← My uploads</a><h1>Private preview</h1>
  {#key data.id}<Player videoId={data.id} src={'/auth/studio/videos/' + data.id + '/hls/index.m3u8'} title="Private video" hls />{/key}
</main>
