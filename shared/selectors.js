// Every portal selector lives here, so the portal can change without touching logic.
// If the portal changes its markup, fix the value here and nothing else.
(function () {
  const SELECTORS = {
    signIn: {
      username: "#signInName",
      password: "#password",
      submit: "#continue",
      submitAria: "Sign In"
    },

    securityQuestions: {
      // Question text, e.g. id "kbq2aReadOnly". The digits pair it with the answer input.
      question: 'p[id^="kbq"][id$="ReadOnly"]',
      // Answer input, e.g. id "kba2_response".
      answer: 'input[id^="kba"][id$="_response"]',
      submit: "#continue",
      submitAria: "Continue"
    },

    // Any visible match here means a challenge is shown. We never click past it.
    captcha: [
      'iframe[src*="captcha" i]', 'iframe[src*="recaptcha" i]', 'iframe[src*="hcaptcha" i]',
      'iframe[src*="turnstile" i]', ".g-recaptcha", ".h-captcha", ".cf-turnstile",
      '[name="cf-turnstile-response"]'
      // Broad "captcha" id/class matches were removed: they also match the portal's
      // own page text (for example id "captcha-content-en"), which is not a challenge.
    ].join(","),

    // TODO (confirm with the real page): the portal's login error container.
    loginError: '[role="alert"]',

    // Home page path. The session refresh only runs here (not on login or schedule pages).
    homePath: /^\/en-US\/?$/,

    // ---- Error and session states (Phase 9) ----
    // TODO (confirm with real screens): the wording the portal shows for each state.
    // Matched against the error box text (if its selector is set) or the page text
    // when the page is short (error pages are short). Stop-gap patterns, not confirmed.
    errorPatterns: {
      portalDown: /\bSDH\b|system (is )?(down|unavailable)|temporarily unavailable/i,
      rateLimit: /\b1015\b|rate limit/i,
      sessionExpired: /session (has )?expired|you have been signed out|sign in again/i,
      // K4: "Unable to load appointment available days" or PSE0501. The calendar is blocked for this account.
      pse0501: /Unable to load appointment available days|\bPSE0501\b/i
    },
    // Waiting room (Phase 11). TODO (send me the page or its URL): the queue page.
    // Matched against the page URL, or the selector when it is set.
    // Stop-gap pattern below is not confirmed. A queue on another host needs that host
    // added to the manifest's content script matches.
    waitingRoom: {
      urlPattern: /waiting[-_]?room|queue/i,
      selector: null
    },

    // Session loss: a tab that was on the schedule page moves to this login host.
    loginHostPattern: /(^|\.)b2clogin\.com$/,

    // ---- Schedule page ----
    // The location dropdown. Present on the schedule page only.
    postSelect: "#post_select",

    // TODO (send me the page HTML): container that appears when dates load.
    // While null, the checker falls back to watching the page and matching date text.
    calendar: null,
    // TODO: an available (enabled) date cell. While null, dates are read from text.
    dateCell: null,
    // TODO: the "no appointments available" message. While null, text is matched.
    noSlots: null,
    // TODO: the portal's error container. While null, no error is detected.
    errorBox: null,
    // TODO: URL pattern of the appointment request sent after a location change. While null,
    // the DOM is watched and every finished request is logged, so the right URL can be found.
    appointmentRequestPattern: null,

    // TODO (send me the booking step's HTML): the Submit control. The extension only scrolls to
    // it and focuses it when you press "Go to Submit". It never clicks it. You confirm the booking.
    submitButton: null,

    // TODO (booking step): the time radio buttons. Used only to tell you where to go next.
    timeSlotRadio: null,

    // Human check (I3): a Cloudflare-style "are you human" page. Detection only. Datebird never
    // clicks, solves, hides or retries it.
    humanCheck: {
      titleText: /just a moment/i,
      iframe: 'iframe[src*="challenges.cloudflare.com"]',
      text: /verify you are human/i
    }
  };

  const api = { SELECTORS };
  if (typeof window !== "undefined") window.DB_SELECTORS = api.SELECTORS;
  if (typeof globalThis !== "undefined") globalThis.DB_SELECTORS = api.SELECTORS;
})();
