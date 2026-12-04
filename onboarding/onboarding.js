// Welcome page (R7): the consent gate and the delete-all option.
(function () {
  const S = window.DB_STORAGE;
  const $ = (id) => document.getElementById(id);

  const ack = $("ack");
  const btn = $("continueBtn");
  ack.addEventListener("change", () => { btn.disabled = !ack.checked; });

  $("feedbackLink").href = chrome.runtime.getURL("feedback/index.html");
  $("privacyLink").href = chrome.runtime.getURL("docs/privacy.html");

  S.getSettings().then((st) => window.DB_APPEARANCE.applyAppearance(document.documentElement, st.appearance.theme)).catch(() => {});

  S.getConsent().then((c) => {
    if (c.accepted) {
      ack.checked = true;
      btn.disabled = false;
      btn.textContent = "Already accepted";
      $("doneMsg").classList.remove("hidden");
    }
  }).catch(() => {});

  btn.addEventListener("click", async () => {
    try {
      await S.acceptConsent();
      $("doneMsg").classList.remove("hidden");
      btn.textContent = "Accepted";
      btn.disabled = true;
    } catch (err) {
      alert("Could not save your choice. Refresh this page and try again.");
    }
  });

  $("deleteBtn").addEventListener("click", async () => {
    const ok = confirm("Delete all Datebird data? This removes every profile, setting and history entry from this browser. It cannot be undone.");
    if (!ok) return;
    try {
      await S.deleteAllData();
      $("deleteMsg").textContent = "All Datebird data was deleted from this browser.";
      $("deleteMsg").classList.remove("hidden");
      btn.textContent = "I understand, continue";
      btn.disabled = true;
      ack.checked = false;
    } catch (err) {
      $("deleteMsg").textContent = "Could not delete the data: " + err.message;
      $("deleteMsg").classList.remove("hidden");
    }
  });
})();
