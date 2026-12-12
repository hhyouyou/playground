// The authoritative LAN host must keep simulating while its tab is hidden.
// Rendering remains on the main thread; this worker only supplies steady ticks.
setInterval(() => {
  postMessage({ type: 'tick' });
}, 50);
