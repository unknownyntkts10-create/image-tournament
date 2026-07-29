// This file is a plain classic script (not type="module") on purpose:
// browsers block ES module scripts from loading other local module files
// when the page is opened via file:// (double-click). Using classic
// scripts + globals (window.DB / window.Tournament, set up in db.js and
// tournament.js) keeps the app 100% functional straight from a local file.
const db = window.DB;
const T = window.Tournament;

/* ============================= helpers ============================= */

const $app = document.getElementById("app");
const $nav = document.getElementById("nav-actions");
const $toast = document.getElementById("toast");
const $modalRoot = document.getElementById("modal-root");

function toast(msg, ms = 2200) {
  $toast.textContent = msg;
  $toast.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => $toast.classList.remove("show"), ms);
}

function h(strings, ...vals) {
  return strings.reduce((acc, s, i) => acc + s + (vals[i] ?? ""), "");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// URL object cache so we don't leak blob URLs
const urlCache = new Map(); // key -> url
function trackedURL(key, blob) {
  if (urlCache.has(key)) return urlCache.get(key);
  const url = URL.createObjectURL(blob);
  urlCache.set(key, url);
  return url;
}
function revokeKey(key) {
  const u = urlCache.get(key);
  if (u) { URL.revokeObjectURL(u); urlCache.delete(key); }
}
function revokeAllTracked() {
  for (const u of urlCache.values()) URL.revokeObjectURL(u);
  urlCache.clear();
}

async function getImageURL(id, variant) {
  const key = `${variant}:${id}`;
  if (urlCache.has(key)) return urlCache.get(key);
  const rec = await db.getImage(id);
  if (!rec) return "";
  return trackedURL(key, rec[variant]);
}

function showModal({ title, body, actions }) {
  $modalRoot.innerHTML = h`
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card">
        <h3>${escapeHtml(title)}</h3>
        <p>${body}</p>
        <div class="modal-actions" id="modal-actions"></div>
      </div>
    </div>`;
  const actionsEl = document.getElementById("modal-actions");
  actions.forEach((a) => {
    const btn = document.createElement("button");
    btn.className = `btn ${a.className || ""}`;
    btn.textContent = a.label;
    btn.onclick = () => { closeModal(); a.onClick && a.onClick(); };
    actionsEl.appendChild(btn);
  });
  document.getElementById("modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  });
}
function closeModal() { $modalRoot.innerHTML = ""; }

/* ============================= app state ============================= */

// uiState.mode: 'upload' | 'match' | 'bracket' | 'champion'
const uiState = { mode: "upload", forcedBracket: false };
let state = null; // mirrors the persisted tournament record while a tournament exists

async function persist() {
  if (state) await db.saveState(state);
}

function pushUndoSnapshot() {
  if (!state) return;
  const snap = {
    rounds: JSON.parse(JSON.stringify(state.rounds)),
    currentRoundIndex: state.currentRoundIndex,
    status: state.status,
    championId: state.championId,
    runnerUpId: state.runnerUpId,
  };
  state.undoStack = state.undoStack || [];
  state.undoStack.push(snap);
  if (state.undoStack.length > 200) state.undoStack.shift();
}

function popUndoSnapshot() {
  if (!state || !state.undoStack || state.undoStack.length === 0) return false;
  const snap = state.undoStack.pop();
  state.rounds = snap.rounds;
  state.currentRoundIndex = snap.currentRoundIndex;
  state.status = snap.status;
  state.championId = snap.championId;
  state.runnerUpId = snap.runnerUpId;
  return true;
}

/* ============================= routing / nav ============================= */

async function boot() {
  registerServiceWorker();
  const saved = await db.loadState();
  if (saved && saved.rounds) {
    state = saved;
    uiState.mode = state.status === "completed" ? "champion" : "match";
  } else {
    state = null;
    uiState.mode = "upload";
  }
  render();
}

function goHome() {
  uiState.forcedBracket = false;
  uiState.mode = state ? (state.status === "completed" ? "champion" : "match") : "upload";
  render();
}

function goBracket() {
  uiState.forcedBracket = true;
  uiState.mode = "bracket";
  render();
}

function renderNav() {
  if (!state) { $nav.innerHTML = ""; return; }
  $nav.innerHTML = h`
    ${uiState.mode === "bracket"
      ? `<button class="btn btn-sm" id="btn-back">← Kembali</button>`
      : `<button class="btn btn-sm" id="btn-bracket">🏆 Bracket</button>`}
    <button class="btn btn-sm btn-danger" id="btn-reset">Reset</button>
  `;
  document.getElementById("btn-bracket")?.addEventListener("click", goBracket);
  document.getElementById("btn-back")?.addEventListener("click", goHome);
  document.getElementById("btn-reset")?.addEventListener("click", confirmReset);
}

document.getElementById("nav-home").addEventListener("click", () => {
  if (uiState.mode === "bracket") { goHome(); return; }
  if (!state) { render(); return; }
});

function confirmReset() {
  showModal({
    title: "Reset turnamen?",
    body: "Semua gambar dan progres turnamen akan dihapus permanen dari perangkat ini. Tindakan ini tidak bisa dibatalkan.",
    actions: [
      { label: "Batal", className: "btn-ghost" },
      {
        label: "Ya, Reset", className: "btn-danger", onClick: async () => {
          revokeAllTracked();
          await db.resetEverything();
          state = null;
          uiState.mode = "upload";
          uiState.forcedBracket = false;
          render();
          toast("Turnamen direset");
        },
      },
    ],
  });
}

function render() {
  renderNav();
  if (uiState.mode === "upload") renderUpload();
  else if (uiState.mode === "match") renderMatch();
  else if (uiState.mode === "bracket") renderBracket();
  else if (uiState.mode === "champion") renderChampion();
}

/* ============================= image processing ============================= */

function loadImageEl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function drawResized(img, maxDim, quality) {
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const hh = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = hh;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, hh);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
}

async function makeVariants(file) {
  const { img, url } = await loadImageEl(file);
  const thumb = await drawResized(img, 220, 0.8);
  const display = await drawResized(img, 1150, 0.86);
  URL.revokeObjectURL(url);
  return { thumb, display };
}

const ACCEPTED_TYPES = /^image\/(jpeg|png|webp)$/i;

/* ============================= UPLOAD VIEW ============================= */

let uploadBusy = false;

async function renderUpload() {
  const count = await db.countImages();
  $app.innerHTML = h`
    <section class="hero">
      <h1>Image Tournament</h1>
      <p>Pilih gambar terbaikmu lewat turnamen ala sepak bola — 100% offline, semua data tetap di perangkatmu.</p>
    </section>

    <div class="dropzone" id="dropzone">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
        <path d="M12 16V4m0 0L7 9m5-5l5 5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <div class="dz-title">Seret &amp; lepas gambar di sini</div>
      <div class="dz-sub">atau pilih dari perangkatmu — JPG, JPEG, PNG, WEBP · mendukung ribuan gambar sekaligus</div>
      <button class="btn btn-primary" id="btn-pick">Pilih Gambar</button>
      <input type="file" id="file-input" accept="image/jpeg,image/png,image/webp" multiple hidden>
    </div>

    <div id="upload-progress" style="display:none;margin-top:14px;">
      <div class="progress-track"><div class="progress-fill" id="upload-progress-fill" style="width:0%"></div></div>
      <p style="text-align:center;color:var(--text-dim);font-size:13px;" id="upload-progress-text"></p>
    </div>

    <div class="stats-row">
      <div class="stat-card"><div class="num" id="count-num">${count}</div><div class="label">Gambar dimasukkan</div></div>
      <div class="stat-card"><div class="num">${count >= 2 ? Math.ceil(Math.log2(Math.max(2,count))) + (T.isPow2(count) ? 0 : 1) : "–"}</div><div class="label">Estimasi total babak</div></div>
    </div>

    <div class="thumb-grid" id="thumb-grid"></div>

    <div class="action-bar">
      <button class="btn btn-ghost btn-sm" id="btn-clear" ${count === 0 ? "disabled" : ""}>Hapus Semua</button>
      <button class="btn btn-primary" id="btn-start" ${count < 2 ? "disabled" : ""}>Mulai Turnamen (${count})</button>
    </div>
  `;

  await renderThumbGrid();

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("file-input");
  document.getElementById("btn-pick").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => handleFiles(e.target.files));

  ["dragenter", "dragover"].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("drag"); })
  );
  ["dragleave", "drop"].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("drag"); })
  );
  dropzone.addEventListener("drop", (e) => {
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });

  document.getElementById("btn-clear").addEventListener("click", () => {
    showModal({
      title: "Hapus semua gambar?",
      body: "Semua gambar yang sudah diunggah akan dihapus.",
      actions: [
        { label: "Batal", className: "btn-ghost" },
        { label: "Hapus", className: "btn-danger", onClick: async () => { await db.clearImages(); revokeAllTracked(); renderUpload(); } },
      ],
    });
  });

  document.getElementById("btn-start").addEventListener("click", startTournament);
}

async function renderThumbGrid() {
  const grid = document.getElementById("thumb-grid");
  if (!grid) return;
  const metas = await db.getAllImagesMeta();
  grid.innerHTML = metas.map((m) => h`
    <div class="thumb-cell" data-id="${m.id}">
      <img data-lazy-id="${m.id}" loading="lazy" alt="">
      <button class="rm" data-remove="${m.id}" title="Hapus">✕</button>
    </div>`).join("");

  // Lazily assign object URLs (keeps memory reasonable, avoids blocking render)
  const imgs = grid.querySelectorAll("img[data-lazy-id]");
  for (const imgEl of imgs) {
    const id = Number(imgEl.getAttribute("data-lazy-id"));
    getImageURL(id, "thumb").then((url) => { if (url) imgEl.src = url; });
  }
  grid.querySelectorAll("[data-remove]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = Number(e.currentTarget.getAttribute("data-remove"));
      revokeKey(`thumb:${id}`);
      await db.deleteImage(id);
      renderUpload();
    });
  });
}

function updateUploadProgressUI(done, total) {
  const wrap = document.getElementById("upload-progress");
  const fill = document.getElementById("upload-progress-fill");
  const text = document.getElementById("upload-progress-text");
  if (!wrap) return;
  wrap.style.display = "block";
  const pct = Math.round((done / total) * 100);
  fill.style.width = pct + "%";
  text.textContent = `Memproses gambar… ${done} dari ${total}`;
}

async function handleFiles(fileList) {
  if (uploadBusy) { toast("Sedang memproses, mohon tunggu…"); return; }
  const files = Array.from(fileList).filter((f) => ACCEPTED_TYPES.test(f.type));
  if (!files.length) { toast("Tidak ada file gambar yang didukung (JPG/PNG/WEBP)"); return; }
  uploadBusy = true;
  updateUploadProgressUI(0, files.length);
  let done = 0;
  let failed = 0;
  for (const file of files) {
    try {
      const { thumb, display } = await makeVariants(file);
      await db.addImage({ name: file.name, thumb, display });
    } catch (err) {
      console.error("Gagal memproses gambar:", file.name, err);
      failed++;
    }
    done++;
    updateUploadProgressUI(done, files.length);
    if (done % 6 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  uploadBusy = false;
  document.getElementById("upload-progress").style.display = "none";
  const count = await db.countImages();
  document.getElementById("count-num").textContent = count;
  document.getElementById("btn-start").disabled = count < 2;
  document.getElementById("btn-start").textContent = `Mulai Turnamen (${count})`;
  document.getElementById("btn-clear").disabled = count === 0;
  await renderThumbGrid();
  toast(failed ? `${done - failed} gambar berhasil, ${failed} gagal` : `${done} gambar berhasil dimasukkan`);
}

async function startTournament() {
  const ids = await db.getAllImageIds();
  if (ids.length < 2) { toast("Minimal 2 gambar diperlukan"); return; }
  const shuffled = T.shuffle(ids);
  const firstRound = T.planRound(shuffled);
  state = {
    status: "in_progress",
    totalImages: ids.length,
    totalMatchesPlanned: T.totalMatches(ids.length),
    rounds: [firstRound],
    currentRoundIndex: 0,
    championId: null,
    runnerUpId: null,
    undoStack: [],
    createdAt: Date.now(),
  };
  await persist();
  uiState.mode = "match";
  render();
}

/* ============================= MATCH VIEW ============================= */

function currentPair() {
  const round = state.rounds[state.currentRoundIndex];
  if (!round) return null;
  if (round.nextPairIndex >= round.pairs.length) return null;
  return round.pairs[round.nextPairIndex];
}

async function renderMatch() {
  if (!state) { uiState.mode = "upload"; return render(); }
  const round = state.rounds[state.currentRoundIndex];
  const pair = currentPair();

  const completed = T.completedMatchesCount(state.rounds);
  const total = state.totalMatchesPlanned;
  const remaining = total - completed;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const alive = T.remainingParticipantsCount(state.rounds, state.currentRoundIndex);

  if (!pair) {
    // Shouldn't normally happen (round transitions handled in pickWinner), but guard anyway.
    $app.innerHTML = `<div class="empty-state">Memuat pertandingan berikutnya…</div>`;
    return;
  }

  $app.innerHTML = h`
    <div class="round-header">
      <div class="round-name">${escapeHtml(round.name)}</div>
      <div class="match-counter">Pertandingan ${completed + 1} dari ${total}</div>
    </div>
    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>

    <div class="info-row">
      <div class="stat-card"><div class="num">${state.totalImages}</div><div class="label">Peserta Awal</div></div>
      <div class="stat-card"><div class="num">${alive}</div><div class="label">Masih Bertahan</div></div>
      <div class="stat-card"><div class="num">${remaining}</div><div class="label">Pertandingan Tersisa</div></div>
      <div class="stat-card"><div class="num">${pct}%</div><div class="label">Progres</div></div>
    </div>

    <div class="vs-wrap">
      <div class="pick-card" id="card-a"><span class="pick-label">A</span><img id="img-a" alt=""></div>
      <div class="vs-badge">VS</div>
      <div class="pick-card" id="card-b"><span class="pick-label">B</span><img id="img-b" alt=""></div>
    </div>

    <div class="match-toolbar">
      <button class="btn btn-sm" id="btn-undo" ${(state.undoStack || []).length === 0 ? "disabled" : ""}>↩ Undo</button>
    </div>
  `;

  getImageURL(pair.a, "display").then((u) => { const el = document.getElementById("img-a"); if (el) el.src = u; });
  getImageURL(pair.b, "display").then((u) => { const el = document.getElementById("img-b"); if (el) el.src = u; });

  document.getElementById("card-a").addEventListener("click", () => pickWinner(pair.a, pair.b));
  document.getElementById("card-b").addEventListener("click", () => pickWinner(pair.b, pair.a));
  document.getElementById("btn-undo").addEventListener("click", doUndo);
}

async function pickWinner(winnerId, loserId) {
  const round = state.rounds[state.currentRoundIndex];
  const pair = round.pairs[round.nextPairIndex];
  if (!pair) return;

  pushUndoSnapshot();

  // quick visual feedback
  const winnerCard = winnerId === pair.a ? document.getElementById("card-a") : document.getElementById("card-b");
  const loserCard = winnerId === pair.a ? document.getElementById("card-b") : document.getElementById("card-a");
  winnerCard?.classList.add("chosen");
  loserCard?.classList.add("rejected");

  pair.winner = winnerId;
  round.nextPairIndex += 1;

  if (round.nextPairIndex >= round.pairs.length) {
    // round complete — figure out what's next
    const advancing = T.advancingFromRound(round);
    if (advancing.length === 1) {
      state.status = "completed";
      state.championId = advancing[0];
      state.runnerUpId = loserId; // loser of the Final (the only match in that round)
    } else {
      const nextRound = T.planRound(advancing);
      state.rounds.push(nextRound);
      state.currentRoundIndex += 1;
    }
  }

  await persist();

  setTimeout(() => {
    if (state.status === "completed") { uiState.mode = "champion"; }
    render();
  }, 260);
}

async function doUndo() {
  const ok = popUndoSnapshot();
  if (!ok) return;
  await persist();
  uiState.mode = state.status === "completed" ? "champion" : "match";
  render();
  toast("Dibatalkan (undo)");
}

/* ============================= BRACKET VIEW ============================= */

async function renderBracket() {
  if (!state) { uiState.mode = "upload"; return render(); }

  $app.innerHTML = h`
    <h2 style="margin:4px 0 14px;">Bracket Turnamen</h2>
    <p style="color:var(--text-dim);font-size:13px;margin-top:-8px;">
      Ketuk nama babak untuk membuka/menutup detail pertandingan.
    </p>
    <div class="bracket-scroll" id="bracket-scroll"></div>
  `;

  const scroll = document.getElementById("bracket-scroll");

  state.rounds.forEach((round, idx) => {
    const col = document.createElement("div");
    col.className = "bracket-col";
    const decided = round.pairs.filter((p) => p.winner !== null).length;
    col.innerHTML = h`
      <h3 data-toggle="${idx}" style="cursor:pointer;">
        ${escapeHtml(round.name)} <span style="opacity:.6">(${round.size})</span><br>
        <span style="font-size:10px;">${decided}/${round.pairs.length} selesai ${idx === state.rounds.length - 1 && state.status !== "completed" ? "· berlangsung" : ""}</span>
      </h3>
      <div class="bracket-body" id="bracket-body-${idx}" style="display:none;"></div>
    `;
    scroll.appendChild(col);
  });

  if (state.status === "completed") {
    const col = document.createElement("div");
    col.className = "bracket-col";
    col.innerHTML = h`<h3>🏆 Juara</h3><div class="bracket-match" id="bracket-champ"></div>`;
    scroll.appendChild(col);
  }

  scroll.querySelectorAll("[data-toggle]").forEach((elm) => {
    elm.addEventListener("click", () => toggleBracketColumn(Number(elm.getAttribute("data-toggle"))));
  });

  // auto-expand the current / last round for convenience
  const lastIdx = state.rounds.length - 1;
  toggleBracketColumn(lastIdx, true);

  if (state.status === "completed") {
    const champBox = document.getElementById("bracket-champ");
    const url = await getImageURL(state.championId, "thumb");
    champBox.innerHTML = h`<div class="bracket-slot winner"><img src="${url}"> Juara</div>`;
  }
}

async function toggleBracketColumn(idx, forceOpen) {
  const body = document.getElementById(`bracket-body-${idx}`);
  if (!body) return;
  const isOpen = body.style.display !== "none";
  if (isOpen && !forceOpen) { body.style.display = "none"; return; }
  if (isOpen && forceOpen) return;

  body.style.display = "flex";
  body.style.flexDirection = "column";
  body.style.gap = "10px";
  if (body.dataset.loaded === "1") return;
  body.innerHTML = `<div style="text-align:center;color:var(--text-dim);font-size:12px;padding:8px;"><span class="spinner"></span></div>`;

  const round = state.rounds[idx];
  const rows = [];

  for (const byeId of round.byes) {
    const url = await getImageURL(byeId, "thumb");
    rows.push(h`<div class="bracket-match"><div class="bracket-slot bye"><img src="${url}"> Bye (otomatis lolos)</div></div>`);
  }
  for (const pair of round.pairs) {
    const urlA = await getImageURL(pair.a, "thumb");
    const urlB = await getImageURL(pair.b, "thumb");
    const aCls = pair.winner === null ? "pending" : pair.winner === pair.a ? "winner" : "loser";
    const bCls = pair.winner === null ? "pending" : pair.winner === pair.b ? "winner" : "loser";
    rows.push(h`
      <div class="bracket-match">
        <div class="bracket-slot ${aCls}"><img src="${urlA}"> #${pair.a}</div>
        <div class="bracket-slot ${bCls}"><img src="${urlB}"> #${pair.b}</div>
      </div>`);
  }
  body.innerHTML = rows.join("");
  body.dataset.loaded = "1";
}

/* ============================= CHAMPION VIEW ============================= */

async function renderChampion() {
  if (!state || state.status !== "completed") { uiState.mode = "upload"; return render(); }

  $app.innerHTML = h`
    <div class="champion-wrap">
      <div class="champion-crown">🥇</div>
      <div class="champion-photo"><img id="champ-img" alt=""></div>
      <div class="champion-title">Juara Turnamen!</div>
      <div class="runnerup-row"><img id="runner-img" alt=""> <span>🥈 Runner-up</span></div>

      <div class="journey-title">Perjalanan Sang Juara</div>
      <div class="journey-list" id="journey-list"></div>

      <div class="action-bar" style="position:static;background:none;margin-top:26px;">
        <button class="btn btn-ghost" id="btn-view-bracket">Lihat Bracket</button>
        <button class="btn btn-primary" id="btn-new">Turnamen Baru</button>
      </div>
    </div>
    <div class="confetti" id="confetti"></div>
  `;

  getImageURL(state.championId, "display").then((u) => { document.getElementById("champ-img").src = u; });
  getImageURL(state.runnerUpId, "thumb").then((u) => { document.getElementById("runner-img").src = u; });

  const journeyEl = document.getElementById("journey-list");
  const items = [];
  for (const round of state.rounds) {
    if (round.byes.includes(state.championId)) {
      items.push(h`<div class="journey-item"><div class="round">${escapeHtml(round.name)}</div><span class="vs-text">Bye — otomatis lolos</span></div>`);
      continue;
    }
    const pair = round.pairs.find((p) => p.a === state.championId || p.b === state.championId);
    if (!pair) continue;
    const oppId = pair.a === state.championId ? pair.b : pair.a;
    const url = await getImageURL(oppId, "thumb");
    items.push(h`<div class="journey-item"><div class="round">${escapeHtml(round.name)}</div><img src="${url}"><span class="vs-text">Menang</span></div>`);
  }
  journeyEl.innerHTML = items.join("");

  spawnConfetti();

  document.getElementById("btn-view-bracket").addEventListener("click", goBracket);
  document.getElementById("btn-new").addEventListener("click", () => {
    showModal({
      title: "Mulai turnamen baru?",
      body: "Ini akan menghapus semua gambar dan hasil turnamen saat ini.",
      actions: [
        { label: "Batal", className: "btn-ghost" },
        {
          label: "Ya, Mulai Baru", className: "btn-primary", onClick: async () => {
            revokeAllTracked();
            await db.resetEverything();
            state = null;
            uiState.mode = "upload";
            render();
          },
        },
      ],
    });
  });
}

function spawnConfetti() {
  const box = document.getElementById("confetti");
  if (!box) return;
  const colors = ["#6c5ce7", "#00d3a7", "#ffd166", "#ff5470", "#cfd3da"];
  let piece = "";
  for (let i = 0; i < 60; i++) {
    const left = Math.random() * 100;
    const delay = Math.random() * 0.6;
    const dur = 2.2 + Math.random() * 1.6;
    const color = colors[i % colors.length];
    piece += `<span style="left:${left}%;background:${color};animation-duration:${dur}s;animation-delay:${delay}s;"></span>`;
  }
  box.innerHTML = piece;
  setTimeout(() => { if (box) box.innerHTML = ""; }, 4200);
}

/* ============================= service worker ============================= */

function registerServiceWorker() {
  if (location.protocol === "file:") return; // SW unsupported on file://, app still fully works
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  });
}

/* ============================= boot ============================= */

boot();
