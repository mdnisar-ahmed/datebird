// Feature flags. scripts/build-dist.js writes its own copy into each release folder:
//   public   -> automation false (login helper only: no checks, no alarms, no notifications)
//   personal -> automation true  (everything)
// This source file is the personal default, so development keeps every feature.
(function () {
  const FEATURES = Object.freeze({ automation: true, automaticLogin: true });
  if (typeof window !== "undefined") window.DB_FEATURES = FEATURES;
  if (typeof globalThis !== "undefined") globalThis.DB_FEATURES = FEATURES;
})();
