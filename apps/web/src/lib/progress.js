// Reports are cumulative. Replaying the same body cannot count a session twice.
export async function sendProgress(videoId, playId, watchedMs, send = fetch) {
  const request = {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playId, watchedMs })
  };
  for (const delay of [0, 500, 2000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const response = await send('/auth/studio/videos/' + videoId + '/preview', request);
      if (response.ok) return true;
      if (response.status < 500 && response.status !== 429 && response.status !== 408) return false;
    } catch {
      // A temporarily offline browser can recover on the next attempt.
    }
  }
  return false;
}
