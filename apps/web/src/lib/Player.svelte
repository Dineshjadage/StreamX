<script>
  import { onMount } from 'svelte';
  let { src, title, poster, hls = false } = $props();
  let video;
  let message = $state('');
  onMount(() => {
    let stopped = false;
    let engine;
    async function attach() {
      if (!hls || video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = src;
        return;
      }
      const { default: Hls } = await import('hls.js');
      if (stopped) return;
      if (!Hls.isSupported()) {
        message = 'This browser cannot play HLS video.';
        return;
      }
      engine = new Hls();
      engine.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          message = 'Playback stopped. Check your connection and access to this video.';
          engine.destroy();
        }
      });
      engine.loadSource(src);
      engine.attachMedia(video);
    }
    attach().catch(() => { if (!stopped) message = 'The player could not start.'; });
    return () => { stopped = true; engine?.destroy(); };
  });
</script>

<!-- svelte-ignore a11y_media_has_caption -->
<video bind:this={video} controls playsinline preload="metadata" {poster} aria-label={title}
  onerror={() => message = 'Video unavailable. Check your connection or sign in again.'}></video>
{#if message}<p role="alert">{message}</p>{/if}
<style>
  video { width: 100%; max-height: 70vh; display: block; background: black; }
  p { padding: .8rem; }
</style>
