// Schedule the next refresh after the current one finishes. Callers handle UI errors.
export function pollVisible(refresh, interval, source = document) {
  let timer;
  let running = false;
  let stopped = false;
  function schedule() {
    if (!stopped && !source.hidden) timer = setTimeout(run, interval);
  }
  async function run() {
    clearTimeout(timer);
    if (stopped || running || source.hidden) return;
    running = true;
    try { await refresh(); }
    finally {
      running = false;
      schedule();
    }
  }
  source.addEventListener('visibilitychange', run);
  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
    source.removeEventListener('visibilitychange', run);
  };
}
