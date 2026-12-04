// Visa application centers, keyed by option value (GUID).
// The GUID is what gets stored in settings.locations.enabled, so the list still
// works if the label text changes on the portal.
(function () {
  const LOCATIONS = [
    { id: "3f6bf614-b0db-ec11-a7b4-001dd80234f6", name: "CHENNAI VAC", code: "CHE" },
    { id: "436bf614-b0db-ec11-a7b4-001dd80234f6", name: "HYDERABAD VAC", code: "HYD" },
    { id: "466bf614-b0db-ec11-a7b4-001dd80234f6", name: "KOLKATA VAC", code: "KOL" },
    { id: "486bf614-b0db-ec11-a7b4-001dd80234f6", name: "MUMBAI VAC", code: "MUM" },
    { id: "4a6bf614-b0db-ec11-a7b4-001dd80234f6", name: "NEW DELHI VAC", code: "DEL" }
  ];

  const byId = new Map(LOCATIONS.map((l) => [l.id, l]));

  // Short code for a location. Known GUIDs use the table above. Unknown ones use the
  // last word of the label, so a new centre still gets a readable code.
  function codeFor(id, label) {
    if (byId.has(id)) return byId.get(id).code;
    const words = String(label || "").replace(/\s*VAC$/i, "").trim().split(/\s+/);
    return (words[words.length - 1] || "?").slice(0, 3).toUpperCase();
  }

  const api = { LOCATIONS, codeFor };
  if (typeof window !== "undefined") window.DB_LOCATIONS = api;
  if (typeof globalThis !== "undefined") globalThis.DB_LOCATIONS = api;
})();
