// Feedback logic (J6). Pure functions, so they can be tested in Node.
// Nothing here sends anything: the page opens a link only when the user presses Send.
(function () {
  const GITHUB_REPO = "https://github.com/swift-guy0/datebird";
  const TOPICS = ["Login fill", "Scout now", "Alerts/voice", "Design", "Bug", "Idea"];
  const MAX_MESSAGE = 500;

  // Removes anything that could identify a person: emails, long digit runs, and the exact
  // username, password and security answers the caller passes in (case-insensitive).
  function scrub(text, secrets) {
    let out = String(text || "");
    for (const s of secrets || []) {
      const v = String(s || "").trim();
      if (v.length >= 3) out = out.replace(new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[removed]");
    }
    out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
    out = out.replace(/\b\d{6,}\b/g, "[number]");
    return out;
  }

  // The tech info sent with feedback (only when the user ticks "Include tech info").
  function techInfo(input) {
    const i = input || {};
    const lines = [
      `Datebird ${i.version || "unknown"} (${i.build || "unknown"} build)`,
      `Browser: ${i.browser || "unknown"}`,
      `System: ${i.system || "unknown"}`,
      `Theme: ${i.theme || "system"}`
    ];
    const recent = (i.recent || []).slice(-10);
    if (recent.length) {
      lines.push("Recent events:");
      for (const r of recent) lines.push("- " + r);
    }
    return scrub(lines.join("\n"), i.secrets || []);
  }

  // The Tally form, pre-filled. The user drops the blurred screenshot into the file box.
  function buildTallyUrl(formId, answers) {
    const a = answers || {};
    const params = new URLSearchParams();
    if (a.rating) params.set("rating", String(a.rating));
    if (a.topics && a.topics.length) params.set("topics", a.topics.join(", "));
    if (a.message) params.set("message", String(a.message).slice(0, MAX_MESSAGE));
    if (a.tech) params.set("tech", a.tech);
    return `https://tally.so/r/${encodeURIComponent(formId)}?${params.toString()}`;
  }

  // The GitHub issue form, pre-filled. Screenshots are attached by hand on GitHub.
  function buildGithubUrl(answers) {
    const a = answers || {};
    const title = "Feedback: " + ((a.topics && a.topics[0]) || "general");
    const body = [
      a.rating ? `Rating: ${a.rating}/5` : "",
      a.topics && a.topics.length ? `About: ${a.topics.join(", ")}` : "",
      a.message ? `\n${String(a.message).slice(0, MAX_MESSAGE)}` : "",
      a.tech ? `\n**Tech info**\n\`\`\`\n${a.tech}\n\`\`\`` : ""
    ].filter(Boolean).join("\n");
    return `${GITHUB_REPO}/issues/new?template=feedback.yml&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  // Asks again only after 14 days (feedback sent or dismissed).
  const NAG_DAYS = 14;
  function shouldAsk(lastAt, now) {
    if (!lastAt) return true;
    return now - lastAt >= NAG_DAYS * 24 * 3600 * 1000;
  }

  const api = { TOPICS, MAX_MESSAGE, scrub, techInfo, buildTallyUrl, buildGithubUrl, shouldAsk, NAG_DAYS };
  if (typeof window !== "undefined") window.DB_FEEDBACK = api;
  if (typeof globalThis !== "undefined") globalThis.DB_FEEDBACK = api;
})();
