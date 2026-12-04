// Security question catalogue and text normalizer.
// To add a question, append a string to SECURITY_QUESTIONS.
// Loaded in the popup (window global) and in the content script.
(function () {
  const SECURITY_QUESTIONS = [
    "What is your mother's maiden name?",
    "What was the name of your first/current/favorite pet?",
    "What was your first car?",
    "What elementary school did you attend?",
    "What is the name of the town/city where you were born?",
    "What was the first company that you worked for?",
    "In what city or town was your first job?"
  ];

  // Normalize text so the portal's wording can be compared with saved wording.
  // Lowercase, strip punctuation, collapse whitespace, trim.
  function normalizeText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const api = { SECURITY_QUESTIONS, normalizeText };
  if (typeof window !== "undefined") window.DB_QUESTIONS = api;
  if (typeof globalThis !== "undefined") globalThis.DB_QUESTIONS = api;
})();
