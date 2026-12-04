// Loud repeating alarm (Phase 8). Generated with the Web Audio API, so no sound file is needed.
// start(volumePct, onBlocked) returns { stop() }.
// Browsers may block sound until the user interacts with the page. If so, onBlocked is called,
// and the alarm starts on the next click or key press.
(function () {
  function clampVolume(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return 80;
    return Math.min(100, Math.max(0, n));
  }

  function start(volumePct, onBlocked) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      if (onBlocked) onBlocked();
      return { stop() {} };
    }

    const ctx = new Ctx();
    const master = ctx.createGain();
    master.gain.value = clampVolume(volumePct) / 100;
    master.connect(ctx.destination);

    let timer = null;
    let began = false;
    let stopped = false;

    // Three short high beeps, repeated every 1.5 s.
    function beepBurst() {
      if (ctx.state !== "running") return;
      const t = ctx.currentTime;
      for (let k = 0; k < 3; k++) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const start = t + k * 0.25;
        osc.type = "square";
        osc.frequency.value = 1000;
        env.gain.setValueAtTime(0, start);
        env.gain.linearRampToValueAtTime(1, start + 0.01);
        env.gain.linearRampToValueAtTime(0, start + 0.2);
        osc.connect(env);
        env.connect(master);
        osc.start(start);
        osc.stop(start + 0.22);
      }
    }

    function begin() {
      if (began || stopped) return;
      began = true;
      beepBurst();
      timer = setInterval(beepBurst, 1500);
    }

    function tryStart() {
      if (!stopped && ctx.state === "running") begin();
    }

    ctx.resume().then(tryStart).catch(() => {});

    // If the browser still hasn't allowed sound after a moment, wait for the next interaction.
    setTimeout(() => {
      if (began || stopped) return;
      if (onBlocked) onBlocked();
      const again = () => {
        ctx.resume().then(tryStart).catch(() => {});
      };
      document.addEventListener("pointerdown", again, { capture: true });
      document.addEventListener("keydown", again, { capture: true });
    }, 800);

    return {
      stop() {
        stopped = true;
        if (timer) clearInterval(timer);
        try { ctx.close(); } catch (err) { /* already closed */ }
      }
    };
  }

  const api = { start };
  if (typeof window !== "undefined") window.DB_ALARM = api;
  if (typeof globalThis !== "undefined") globalThis.DB_ALARM = api;
})();
