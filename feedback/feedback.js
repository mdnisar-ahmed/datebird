// Feedback page (J6). Sends nothing by itself: Send opens a pre-filled link (Tally, or GitHub) in a new tab.
(function () {
  const C = window.DB_FEEDBACK;
  const $ = (id) => document.getElementById(id);
  const MAX_SHOTS = 2;
  const MAX_BYTES = 10 * 1024 * 1024;
  const state = { rating: 0, topics: [], shots: [] }; // shots: { blob, url, name }

  // ---------- Topics, rating, message ----------
  C.TOPICS.forEach((t) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "topic";
    b.textContent = t;
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => {
      const on = state.topics.includes(t);
      state.topics = on ? state.topics.filter((x) => x !== t) : [...state.topics, t];
      b.setAttribute("aria-pressed", String(!on));
    });
    $("topics").appendChild(b);
  });

  document.querySelectorAll(".rate").forEach((b) => {
    b.addEventListener("click", () => {
      state.rating = Number(b.dataset.rating);
      document.querySelectorAll(".rate").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      refreshSend();
    });
  });

  $("message").addEventListener("input", () => { $("count").textContent = $("message").value.length; });

  function refreshSend() {
    $("send").disabled = !state.rating;
    $("sendHint").textContent = state.rating ? "" : "Pick a rating to send.";
  }

  // ---------- Screenshots ----------
  function addFile(file) {
    if (!/^image\/(png|jpeg)$/.test(file.type)) return alert("Please choose a PNG or JPG image.");
    if (file.size > MAX_BYTES) return alert("That image is larger than 10 MB.");
    if (state.shots.length >= MAX_SHOTS) return alert("You can attach up to 2 screenshots.");
    const shot = { blob: file, url: URL.createObjectURL(file), name: file.name || "screenshot.png" };
    state.shots.push(shot);
    renderThumbs();
  }

  function renderThumbs() {
    const box = $("thumbs");
    box.textContent = "";
    state.shots.forEach((s, i) => {
      const wrap = document.createElement("div");
      wrap.className = "thumb";
      const img = document.createElement("img");
      img.src = s.url;
      img.alt = "Screenshot " + (i + 1);
      const x = document.createElement("button");
      x.type = "button";
      x.className = "x";
      x.textContent = "✕";
      x.setAttribute("aria-label", "Remove screenshot " + (i + 1));
      x.addEventListener("click", () => { URL.revokeObjectURL(s.url); state.shots.splice(i, 1); renderThumbs(); });
      const blur = document.createElement("button");
      blur.type = "button";
      blur.className = "blur";
      blur.textContent = "Blur";
      blur.addEventListener("click", () => openBlur(i));
      wrap.append(img, x, blur);
      box.appendChild(wrap);
    });
  }

  $("pick").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", (e) => Array.from(e.target.files).forEach(addFile));
  const drop = $("drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); });
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    Array.from(e.dataTransfer.files).forEach(addFile);
  });
  document.addEventListener("paste", (e) => {
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    items.filter((i) => i.type.startsWith("image/")).forEach((i) => addFile(i.getAsFile()));
  });

  // ---------- Blur tool: pixelate the boxes the user draws (all local, no upload) ----------
  let editing = null;
  let boxes = [];
  let drawing = null;

  function openBlur(index) {
    editing = index;
    boxes = [];
    const img = new Image();
    img.onload = () => {
      const c = $("blurCanvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d").drawImage(img, 0, 0);
      $("blur").showModal();
      editing = { index, img };
    };
    img.src = state.shots[index].url;
  }

  function canvasPoint(e) {
    const c = $("blurCanvas");
    const r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) };
  }

  function redraw() {
    const c = $("blurCanvas");
    const ctx = c.getContext("2d");
    ctx.drawImage(editing.img, 0, 0);
    for (const b of boxes) pixelate(ctx, b);
  }

  function pixelate(ctx, b) {
    const size = Math.max(8, Math.round(Math.min(b.w, b.h) / 6));
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.round(b.w / size));
    small.height = Math.max(1, Math.round(b.h / size));
    const sctx = small.getContext("2d");
    sctx.drawImage(ctx.canvas, b.x, b.y, b.w, b.h, 0, 0, small.width, small.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, small.width, small.height, b.x, b.y, b.w, b.h);
  }

  $("blurCanvas").addEventListener("pointerdown", (e) => {
    drawing = canvasPoint(e);
    $("blurCanvas").setPointerCapture(e.pointerId);
  });
  $("blurCanvas").addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = canvasPoint(e);
    const box = { x: Math.min(drawing.x, p.x), y: Math.min(drawing.y, p.y), w: Math.abs(p.x - drawing.x), h: Math.abs(p.y - drawing.y) };
    redraw();
    const ctx = $("blurCanvas").getContext("2d");
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 3;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    drawing.box = box;
  });
  $("blurCanvas").addEventListener("pointerup", () => {
    if (drawing && drawing.box && drawing.box.w > 4 && drawing.box.h > 4) {
      boxes.push(drawing.box);
      redraw();
    }
    drawing = null;
  });

  $("blurReset").addEventListener("click", () => { boxes = []; redraw(); });
  $("blurCancel").addEventListener("click", () => $("blur").close());
  $("blurSave").addEventListener("click", () => {
    redraw();
    $("blurCanvas").toBlob((blob) => {
      const old = state.shots[editing.index];
      URL.revokeObjectURL(old.url);
      state.shots[editing.index] = { blob, url: URL.createObjectURL(blob), name: "blurred-" + old.name.replace(/\.(jpe?g)$/i, ".png") };
      renderThumbs();
      $("blur").close();
    }, "image/png");
  });

  // Each blurred screenshot can be downloaded, so it can go into the form's file box.
  function download(shot) {
    const a = document.createElement("a");
    a.href = shot.url;
    a.download = shot.name.endsWith(".png") ? shot.name : shot.name.replace(/\.[^.]+$/, "") + ".png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---------- Tech info ----------
  async function techText() {
    const data = await chrome.storage.local.get(["profiles", "settings"]);
    const session = await chrome.storage.session.get("voiceLog").catch(() => ({}));
    const secrets = [];
    for (const p of data.profiles || []) {
      secrets.push(p.username, p.password);
      for (const q of p.securityQuestions || []) secrets.push(q.answer);
    }
    const recent = (session.voiceLog || []).slice(-10).map((e) => {
      const time = new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `${time} ${e.event} (${e.level || "info"})`;
    });
    const manifest = chrome.runtime.getManifest();
    const features = window.DB_FEATURES || {};
    return C.techInfo({
      version: manifest.version_name || manifest.version,
      build: features.automation ? "personal" : "public",
      browser: navigator.userAgent.match(/(Chrome|Firefox|Edg)\/[\d.]+/)?.[0] || "unknown",
      system: navigator.platform || "unknown",
      theme: (data.settings && data.settings.appearance && data.settings.appearance.theme) || "system",
      recent,
      secrets
    });
  }

  async function refreshTech() {
    $("techText").textContent = $("tech").checked ? await techText() : "Not included.";
  }
  $("tech").addEventListener("change", refreshTech);

  // ---------- Send ----------
  $("send").addEventListener("click", async () => {
    const tech = $("tech").checked ? await techText() : "";
    const answers = { rating: state.rating, topics: state.topics, message: $("message").value, tech };
    const cfg = (window.DB_CONFIG && window.DB_CONFIG.feedback) || {};
    const url = cfg.tallyFormId ? C.buildTallyUrl(cfg.tallyFormId, answers) : C.buildGithubUrl(answers);
    // The screenshots: copy the first to the clipboard if the browser allows, and download each one.
    if (state.shots.length) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": state.shots[0].blob })]);
      } catch (err) { /* not allowed here: the downloads still work */ }
      state.shots.forEach(download);
    }
    window.open(url, "_blank", "noopener");
    await chrome.storage.local.set({ feedbackAt: Date.now() });
    $("form").classList.add("hidden");
    $("thanks").classList.remove("hidden");
  });

  $("close").addEventListener("click", () => window.close());

  // ---------- Start ----------
  $("githubLink").href = C.buildGithubUrl({ rating: state.rating, topics: state.topics, message: "" });
  const cfg = (window.DB_CONFIG && window.DB_CONFIG.feedback) || {};
  $("sendHint").textContent = cfg.tallyFormId ? "Pick a rating to send." : "Pick a rating to send. Sends through GitHub (no form is set up yet).";
  chrome.storage.local.get("settings").then((d) => window.DB_APPEARANCE.applyAppearance(document.documentElement, d.settings && d.settings.appearance ? d.settings.appearance.theme : "system")).catch(() => {});
  refreshTech();
})();
