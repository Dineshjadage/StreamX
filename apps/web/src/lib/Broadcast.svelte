<script>
  import { onMount, tick } from 'svelte';

  let { refresh } = $props();
  const format = 'video/webm;codecs=vp8,opus';
  let title = $state('');
  let phase = $state('idle');
  let message = $state('');
  let preview = $state();
  let camera;
  let recorder;
  let broadcast;
  let generation = 0;

  function stop(id) {
    return fetch('/auth/live/' + id + '/stop', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', keepalive: true
    });
  }

  function close(reason = '') {
    const current = ++generation;
    const id = broadcast;
    broadcast = undefined;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = undefined;
    camera?.getTracks().forEach(track => track.stop());
    camera = undefined;
    if (preview) preview.srcObject = null;
    phase = 'idle';
    message = reason;
    if (id) {
      stop(id).then(response => {
        if (!response.ok && response.status !== 404) throw Error();
        refresh();
      }).catch(() => {
        if (current === generation) message = 'Camera off. The server will close the stream after 20 seconds of inactivity.';
      });
    }
  }

  onMount(() => {
    const leave = () => close();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  });

  async function prepare() {
    message = '';
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder?.isTypeSupported(format)) {
      message = 'Use a browser with WebM recording on HTTPS or localhost.';
      return;
    }
    const current = ++generation;
    phase = 'permission';
    try {
      const input = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } }, audio: true
      });
      if (generation !== current) {
        input.getTracks().forEach(track => track.stop());
        return;
      }
      camera = input;
      for (const track of input.getTracks()) {
        track.onended = () => { if (current === generation) close('Camera or microphone disconnected.'); };
      }
      phase = 'preview';
      await tick();
      if (current === generation) {
        preview.srcObject = input;
        await preview.play();
      }
    } catch {
      if (current === generation) close('Check camera and microphone access, then try again.');
    }
  }

  async function start() {
    if (phase !== 'preview' || !title.trim()) return;
    const current = generation;
    phase = 'starting';
    try {
      const response = await fetch('/auth/live', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title })
      });
      const result = await response.json();
      if (!response.ok) {
        if (generation === current) close(result.error || 'Broadcast unavailable.');
        return;
      }
      const id = result.id;
      if (generation !== current) {
        await stop(id);
        return;
      }
      broadcast = id;
      const capture = new MediaRecorder(camera, { mimeType: format, videoBitsPerSecond: 1600000 });
      recorder = capture;
      let sequence = 0;
      let pending = 0;
      let queue = Promise.resolve();
      const failed = () => {
        if (current === generation) close('Broadcast stopped. Check your connection and uploader access.');
      };
      capture.onerror = failed;
      capture.onstop = failed;
      capture.ondataavailable = event => {
        if (!event.data.size || current !== generation) return;
        if (++pending > 6) return failed();
        queue = queue.then(async () => {
          if (current !== generation) return;
          const reply = await fetch('/auth/live/' + id + '/chunks/' + sequence++, {
            method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: event.data,
            signal: AbortSignal.timeout(10000)
          });
          if (!reply.ok) throw Error();
          const { ready } = await reply.json();
          pending--;
          if (ready && current === generation && phase !== 'live') {
            phase = 'live';
            refresh();
          }
        }).catch(failed);
      };
      capture.start(1000);
    } catch {
      if (current === generation) close('Unable to start your broadcast.');
    }
  }
</script>

<section aria-label="Broadcast studio">
  <small>Creator studio</small>
  <h2>Start a broadcast</h2>
  <p>Your camera and microphone will be public once you go live. Leaving this page ends the broadcast.</p>
  {#if phase === 'idle'}
    <button class="primary" onclick={prepare}>Preview camera</button>
  {:else}
    {#if phase !== 'permission'}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={preview} muted playsinline aria-label="Your camera preview"></video>
      <label>Broadcast title
        <input bind:value={title} disabled={phase !== 'preview'} maxlength="120" placeholder="What are you sharing?" />
      </label>
    {/if}
    <p role="status" class={{ onair: phase === 'live' }}>
      {#if phase === 'permission'}Waiting for camera permission…
      {:else if phase === 'preview'}Private preview · Only you can see this
      {:else if phase === 'starting'}Connecting to StreamX…
      {:else}● Live now · Public{/if}
    </p>
    {#if phase === 'preview'}
      <button class="primary" disabled={!title.trim()} onclick={start}>Go live</button>
    {/if}
    <button class="end" onclick={() => close()}>
      {phase === 'live' || phase === 'starting' ? 'End broadcast' : 'Cancel'}
    </button>
  {/if}
  {#if message}<p role="alert">{message}</p>{/if}
</section>

<style>
  section { padding:1.3rem; border-radius:16px; background:#19251e; }
  small { color:var(--mint); }
  h2 { margin:.4rem 0; font-size:1.9rem; }
  p { margin:.7rem 0; }
  video { width:100%; max-height:45vh; border-radius:.7rem; background:black; }
  label { display:grid; gap:.4rem; margin:.8rem 0; }
  input { min-width:0; font:inherit; padding:.65rem; background:#101411; border:1px solid #506357; border-radius:.5rem; }
  button { margin-top:.6rem; }
  button:disabled { opacity:.5; cursor:default; }
  .end { color:#ffb5a9; padding:.75rem; }
  .onair { color:#ffb5a9; font-weight:bold; }
</style>
