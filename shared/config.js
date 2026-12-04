// Links shown in the extension (R8). Replace the placeholders before publishing.
(function () {
  const DB_CONFIG = Object.freeze({
    feedbackUrl: "https://github.com/mdnisar-ahmed/datebird/issues/new/choose",
    privacyUrl: "https://mdnisar-ahmed.github.io/datebird/privacy.html",
    contact: "[contact email or form link]"
  });
  if (typeof window !== "undefined") window.DB_CONFIG = DB_CONFIG;
  if (typeof globalThis !== "undefined") globalThis.DB_CONFIG = DB_CONFIG;
})();
