// Storage helpers for profiles, activeProfileId and settings (chrome.storage.local).
// All access to storage goes through this file.
(function () {
  const KEY_PROFILES = "profiles";
  const KEY_ACTIVE = "activeProfileId";
  const KEY_SETTINGS = "settings";
  // Defaults come from shared/defaults.js (must load before this file).
  const D = (typeof window !== "undefined" ? window : globalThis).DB_DEFAULTS;

  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  // Every storage call goes through here. After an extension reload, an old page's
  // content script loses chrome.storage; this turns that into a clear message.
  function storageArea() {
    if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
      throw new Error("Datebird: the extension was reloaded. Refresh this page.");
    }
    return chrome.storage.local;
  }

  async function read(keys) {
    return storageArea().get(keys);
  }

  async function getProfiles() {
    const data = await read([KEY_PROFILES]);
    return Array.isArray(data[KEY_PROFILES]) ? data[KEY_PROFILES] : [];
  }

  async function getActiveProfileId() {
    const data = await read([KEY_ACTIVE]);
    return data[KEY_ACTIVE] || null;
  }

  async function getActiveProfile() {
    const [profiles, activeId] = await Promise.all([getProfiles(), getActiveProfileId()]);
    return profiles.find((p) => p.id === activeId) || null;
  }

  // Insert or update a profile. New profiles get an id and timestamps.
  // The first profile saved becomes active automatically.
  async function saveProfile(input) {
    const profiles = await getProfiles();
    const now = new Date().toISOString();
    let profile;
    const idx = input.id ? profiles.findIndex((p) => p.id === input.id) : -1;
    if (idx >= 0) {
      profile = { ...profiles[idx], ...input, updatedAt: now };
      profiles[idx] = profile;
    } else {
      profile = { ...input, id: uuid(), createdAt: now, updatedAt: now };
      profiles.push(profile);
    }
    const update = { [KEY_PROFILES]: profiles };
    if (profiles.length === 1) update[KEY_ACTIVE] = profile.id;
    await storageArea().set(update);
    return profile;
  }

  // Delete a profile. If it was active, the next profile becomes active,
  // or none if no profiles remain.
  async function deleteProfile(id) {
    const profiles = (await getProfiles()).filter((p) => p.id !== id);
    const activeId = await getActiveProfileId();
    const update = { [KEY_PROFILES]: profiles };
    if (activeId === id) update[KEY_ACTIVE] = profiles.length ? profiles[0].id : null;
    await storageArea().set(update);
  }

  async function setActiveProfile(id) {
    await storageArea().set({ [KEY_ACTIVE]: id || null });
  }

  // Saved settings merged over defaults, so new keys always have a value.
  async function getSettings() {
    const data = await read([KEY_SETTINGS]);
    return D.deepMerge(D.SETTINGS_DEFAULTS, D.migrateSettings(data[KEY_SETTINGS]));
  }

  // Deep-merge a partial patch into the saved settings.
  async function saveSettings(patch) {
    const data = await read([KEY_SETTINGS]);
    const next = D.deepMerge(D.migrateSettings(data[KEY_SETTINGS]) || {}, patch);
    await storageArea().set({ [KEY_SETTINGS]: next });
  }

  // ---- Check history (Phase 10). Newest entries last. Only the last 500 are kept. ----
  const KEY_HISTORY = "history";
  const HISTORY_LIMIT = 500;

  async function getHistory() {
    const data = await read([KEY_HISTORY]);
    return Array.isArray(data[KEY_HISTORY]) ? data[KEY_HISTORY] : [];
  }

  async function addHistory(entry) {
    const history = await getHistory();
    history.push(entry);
    await storageArea().set({ [KEY_HISTORY]: history.slice(-HISTORY_LIMIT) });
  }

  async function clearHistory() {
    await storageArea().set({ [KEY_HISTORY]: [] });
  }

  // ---- Consent (R7): the welcome page is accepted once, per version of the text ----
  const KEY_CONSENT = "consent";
  const CONSENT_VERSION = 1;

  async function getConsent() {
    const data = await read([KEY_CONSENT]);
    const c = data[KEY_CONSENT];
    return { accepted: !!(c && c.accepted && c.version === CONSENT_VERSION), at: c && c.at ? c.at : null };
  }

  async function acceptConsent() {
    await storageArea().set({ [KEY_CONSENT]: { accepted: true, version: CONSENT_VERSION, at: new Date().toISOString() } });
  }

  // Delete every piece of data the extension stores (profiles, settings, history, consent).
  async function deleteAllData() {
    await storageArea().remove([KEY_PROFILES, KEY_ACTIVE, KEY_SETTINGS, KEY_HISTORY, KEY_CONSENT]);
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.session) {
      await chrome.storage.session.clear().catch(() => {});
    }
  }

  const api = {
    getConsent,
    acceptConsent,
    deleteAllData,
    getHistory,
    addHistory,
    clearHistory,
    getProfiles,
    saveProfile,
    deleteProfile,
    setActiveProfile,
    getActiveProfile,
    getActiveProfileId,
    getSettings,
    saveSettings,
    KEYS: { KEY_PROFILES, KEY_ACTIVE, KEY_SETTINGS }
  };
  if (typeof window !== "undefined") window.DB_STORAGE = api;
  if (typeof globalThis !== "undefined") globalThis.DB_STORAGE = api;
})();
