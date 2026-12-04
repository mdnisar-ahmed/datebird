// Security question catalogue and text normalizer.
// To add a question, append a string to SECURITY_QUESTIONS.
// Loaded in the popup (window global) and in the content script.
(function () {
  // The portal's question list, in order. Matching is by text (see normalizeText), so the
  // order on the portal does not matter. "Other" is added by the popup, at the end.
  const SECURITY_QUESTIONS = [
    "What is your mother's maiden name?",
    "What was the name of your first/current/favorite pet?",
    "What was your first car?",
    "What elementary school did you attend?",
    "What is the name of the town/city where you were born?",
    "What was the first company that you worked for?",
    "In what city or town was your first job?",
    "Where did you meet your spouse?",
    "What is your sibling's middle name?",
    "Who was your childhood hero?",
    "What is the name of a college you applied to but didn't attend?",
    "What is the name of the road/street you grew up on?",
    "What is your least favorite food?",
    "What is your favorite food?",
    "What high school did you attend?"
  ];

  // Normalize text so the portal's wording can be compared with saved wording.
  // Apostrophes (straight or curly) are removed, so "didn't" and "didn’t" are the same.
  // Then: lowercase, other punctuation becomes a space, whitespace collapses, trim.
  function normalizeText(text) {
    return String(text || "")
      .replace(/[\u2018\u2019\u02BC\u0060\u00B4']/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const api = { SECURITY_QUESTIONS, normalizeText };
  if (typeof window !== "undefined") window.DB_QUESTIONS = api;
  if (typeof globalThis !== "undefined") globalThis.DB_QUESTIONS = api;
})();
