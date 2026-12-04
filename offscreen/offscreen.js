// Plays one audio clip when the service worker asks (I2). It runs in an offscreen document,
// so the sound works even when the portal tab is in the background.
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "db:play-clip") return;
  const done = () => chrome.runtime.sendMessage({ type: "db:clip-done", id: msg.id }).catch(() => {});
  const audio = new Audio(msg.url);
  audio.volume = Math.max(0, Math.min(1, (Number(msg.volume) || 0) / 100));
  audio.onended = done;
  audio.onerror = done;
  audio.play().catch(done);
});
