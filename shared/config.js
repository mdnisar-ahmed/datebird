// Links shown in the extension (R8). Replace the placeholders before publishing.
(function () {
  const DB_CONFIG = Object.freeze({
    feedbackUrl: "https://github.com/swift-guy0/datebird/issues/new/choose",
    privacyUrl: "https://swift-guy0.github.io/datebird/privacy.html",
    contact: "[contact email or form link]",
    // J6: the Tally form that receives feedback. Empty until the form exists: then only the GitHub option is shown.
    feedback: { tallyFormId: "" }
  });
  if (typeof window !== "undefined") window.DB_CONFIG = DB_CONFIG;
  if (typeof globalThis !== "undefined") globalThis.DB_CONFIG = DB_CONFIG;
})();
