<script>
  import { onMount } from 'svelte';
  let { src, title, poster, hls = false, videoId } = $props();
  let video;
  let message = $state('');
  onMount(() => {
    const player = video;
    let playId;
    let since;
    let total = 0;
    let reported = 0;
    function start() {
      if (!videoId || since !== undefined || player.paused || player.seeking) return;
      if (!playId) playId = crypto.randomUUID();
      since = performance.now();
    }
    function flush() {
      if (since !== undefined) {
        const now = performance.now();
        total += now - since;
        since = now;
      }
      const watchedMs = Math.min(86400000, Math.floor(total));
      if (watchedMs <= reported) return;
      reported = watchedMs;
      fetch('/auth/studio/videos/' + videoId + '/preview', {
        method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playId, watchedMs })
      }).catch(() => { reported = 0; });
    }
    function pause() { flush(); since = undefined; }
    function end() {
      pause();
      playId = undefined;
      total = reported = 0;
    }
    const events = { playing: start, waiting: pause, seeking: pause, pause, ended: end, error: pause };
    for (const [name, handler] of Object.entries(events)) player.addEventListener(name, handler);
    const timer = videoId && setInterval(flush, 5000);
    window.addEventListener('pagehide', pause);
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
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('pagehide', pause);
      for (const [name, handler] of Object.entries(events)) player.removeEventListener(name, handler);
      pause();
      engine?.destroy();
    };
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
