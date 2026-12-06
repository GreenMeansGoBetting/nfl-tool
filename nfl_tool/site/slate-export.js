// ---- Export Slate: every game's Game Pack in one ZIP (owner only) ----
// The owner, 2026-12-06: posting the slate to Discord meant 14 games x 2
// Save image clicks. "Export Slate" (owner-only button on the TD Summary and
// Props Summary toolbars) makes one picture per game: the Props Summary card
// on the left, the TD Summary card on the right, each EXACTLY what its own
// Save image makes (the owner: "keep the integrity of what is presented on
// both tools summary cards" -- never a cut-down version). It opens both pages
// in hidden frames, clicks each game in their schedule strips, takes each
// card with summaryCardPng (common.js), and joins the two side by side.
// The frames share this device's storage, so the member's picks, Out
// switches and Hide column choices come along like on Save image.

const SLATE_EXPORT_PAGES = [
  // left to right in the picture
  { kind: "props", url: "player-props.html#summary" },
  { kind: "td", url: "index.html?view=summary" },
];
const SLATE_EXPORT_GAP = 24; // px between the two cards, at the PNG's 2x scale
// Opening the pages in frames saves their last tab and game, like a click
// would; these go back to what they were afterwards.
const SLATE_EXPORT_RESTORE_KEYS = ["nfl-tool.td-view.v1", "nfl-tool.props-view.v1", "nfl-tool.selected-game.v1"];
const SLATE_EXPORT_CARD_WAIT_MS = 20000;
let slateExportCancel = false;

function slateExportWeek() {
  const weeks = [...new Set((DATA.schedule || []).map((g) => g.week))];
  return DATA.current_week && weeks.includes(DATA.current_week) ? DATA.current_week : Math.min(...weeks);
}
function slateExportGames() {
  const week = slateExportWeek();
  return (DATA.schedule || []).filter((g) => g.week === week);
}

function ensureSlateExportModal() {
  let overlay = document.getElementById("slate-export-modal");
  if (overlay) return overlay;
  overlay = document.createElement("div");
  overlay.id = "slate-export-modal";
  overlay.className = "modal-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `<div class="modal-box sx-box">
    <button type="button" class="modal-close" aria-label="Close">&times;</button>
    <div id="sx-content"></div>
  </div>`;
  document.body.appendChild(overlay);
  const close = () => {
    slateExportCancel = true;
    overlay.hidden = true;
  };
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector(".modal-close").addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    const chip = e.target.closest(".sx-game");
    if (chip && !overlay.classList.contains("sx-running")) {
      chip.classList.toggle("active");
      slateExportCount();
    }
    const quick = e.target.closest("[data-sx-pick]");
    if (quick && !overlay.classList.contains("sx-running")) {
      const pick = quick.dataset.sxPick;
      overlay.querySelectorAll(".sx-game").forEach((c) => c.classList.toggle("active", pick === "all" || (pick === "upcoming" && !c.dataset.final)));
      slateExportCount();
    }
    if (e.target.closest("#sx-go")) runSlateExport();
  });
  return overlay;
}

function slateExportCount() {
  const n = document.querySelectorAll("#slate-export-modal .sx-game.active").length;
  const go = document.getElementById("sx-go");
  go.textContent = `Export ${n} Game Pack${n === 1 ? "" : "s"}`;
  go.disabled = n === 0;
}

function openSlateExport() {
  const overlay = ensureSlateExportModal();
  if (overlay.classList.contains("sx-running")) {
    overlay.hidden = false;
    return;
  }
  const games = slateExportGames();
  document.getElementById("sx-content").innerHTML = `<h3 class="sx-title">Export Slate &middot; Week ${slateExportWeek()}</h3>
    <p class="sx-note">One picture per game: Props Summary on the left, TD Summary on the right, each exactly as Save image makes it (your picks included). All of them download together in one ZIP file, numbered in kickoff order.</p>
    <div class="sx-quick"><button type="button" class="results-game-chip" data-sx-pick="upcoming">Not Played Yet</button><button type="button" class="results-game-chip" data-sx-pick="all">All</button><button type="button" class="results-game-chip" data-sx-pick="none">None</button></div>
    <div class="sx-games">${games
      .map((g) => {
        const final = g.status === "final";
        return `<button type="button" class="results-game-chip sx-game${final ? "" : " active"}" data-away="${g.away}" data-home="${g.home}"${final ? ` data-final="1" title="Final"` : ""}>${teamLogoMini(g.away, 18)} ${g.away} @ ${g.home} ${teamLogoMini(g.home, 18)}</button>`;
      })
      .join("")}</div>
    <div class="sx-go-row"><button type="button" id="sx-go" class="summary-save-btn"></button><span id="sx-status" class="sx-status"></span></div>`;
  slateExportCount();
  overlay.hidden = false;
}

function slateExportLoadScript(src, ready) {
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

// A hidden, full-size copy of one page. Kept inside the window (see-through,
// behind everything) rather than pushed off screen, where browsers can stop
// drawing a frame.
function slateExportFrame(url) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.className = "sx-frame";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.src = url;
    frame.addEventListener("load", () => resolve(frame), { once: true });
    frame.addEventListener("error", reject, { once: true });
    document.body.appendChild(frame);
  });
}

function slateExportWaitFor(test, ms) {
  // Counts its own checks rather than reading the clock, which a page under
  // test can hold still.
  const step = 120;
  return new Promise((resolve) => {
    let waited = 0;
    const tick = () => {
      let ok = false;
      try {
        ok = test();
      } catch (e) {
        ok = false;
      }
      if (ok || waited >= ms) return resolve(ok);
      waited += step;
      setTimeout(tick, step);
    };
    tick();
  });
}

// Click one game in a frame's schedule strip and wait until that game's
// Summary card has drawn with every picture loaded. False if it never did.
async function slateExportShowGame(frame, away, home) {
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  const strip = await slateExportWaitFor(() => doc.querySelector(`#matchup-row .matchup-card[data-away="${away}"][data-home="${home}"]`), SLATE_EXPORT_CARD_WAIT_MS);
  if (!strip) return false;
  doc.querySelector(`#matchup-row .matchup-card[data-away="${away}"][data-home="${home}"]`).click();
  // This page's own teams.js (a const there is not on the frame's window).
  const names = [TEAM_NAMES[away] || away, TEAM_NAMES[home] || home];
  const drawn = await slateExportWaitFor(() => {
    const card = doc.getElementById("summary-card");
    const title = card?.querySelector(".sc-matchup")?.textContent || "";
    return card.querySelector(".sc-inner") && names.every((n) => title.includes(n)) && [...card.querySelectorAll("img")].every((i) => i.complete);
  }, SLATE_EXPORT_CARD_WAIT_MS);
  if (!drawn) return false;
  // The card re-fits itself as its pictures arrive; let that settle. (A
  // timer, not animation frames: those stop while this tab is in the
  // background, and the owner may switch tabs during a long export.)
  await new Promise((r) => setTimeout(r, 400));
  return true;
}

function slateExportImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// The two card PNGs side by side on the cards' own background.
async function slateExportJoin(left, right, bg) {
  const [a, b] = await Promise.all([slateExportImage(left), slateExportImage(right)]);
  const canvas = document.createElement("canvas");
  canvas.width = a.width + SLATE_EXPORT_GAP + b.width;
  canvas.height = Math.max(a.height, b.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(a, 0, 0);
  ctx.drawImage(b, a.width + SLATE_EXPORT_GAP, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function runSlateExport() {
  const overlay = document.getElementById("slate-export-modal");
  const status = document.getElementById("sx-status");
  const go = document.getElementById("sx-go");
  const chosen = [...overlay.querySelectorAll(".sx-game.active")].map((c) => ({ away: c.dataset.away, home: c.dataset.home }));
  if (!chosen.length || overlay.classList.contains("sx-running")) return;
  const week = slateExportWeek();
  const saved = {};
  SLATE_EXPORT_RESTORE_KEYS.forEach((k) => {
    try {
      saved[k] = localStorage.getItem(k);
    } catch (e) {
      // no storage: nothing to put back
    }
  });
  overlay.classList.add("sx-running");
  go.disabled = true;
  slateExportCancel = false;
  const frames = [];
  const skipped = [];
  let made = 0;
  try {
    status.textContent = "Opening the Props and TD pages...";
    await slateExportLoadScript("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js", () => window.JSZip);
    for (const p of SLATE_EXPORT_PAGES) frames.push(await slateExportFrame(p.url));
    const zip = new window.JSZip();
    for (const [i, g] of chosen.entries()) {
      if (slateExportCancel) break;
      const label = `${g.away} @ ${g.home}`;
      status.textContent = `Drawing ${i + 1} of ${chosen.length} · ${label}`;
      const pngs = [];
      let bg = "#070b13";
      for (const frame of frames) {
        if (!(await slateExportShowGame(frame, g.away, g.home))) break;
        const card = frame.contentDocument.getElementById("summary-card");
        bg = frame.contentWindow.getComputedStyle(card).backgroundColor || bg;
        pngs.push(await frame.contentWindow.summaryCardPng(card));
      }
      if (pngs.length !== frames.length) {
        skipped.push(label);
        continue;
      }
      const blob = await slateExportJoin(pngs[0], pngs[1], bg);
      // 01, 02, ... over the games exported (the chips are in kickoff order).
      const n = String(i + 1).padStart(2, "0");
      zip.file(`${n} ${g.away}-at-${g.home} Game Pack.png`, blob);
      made += 1;
    }
    if (made) {
      status.textContent = "Zipping...";
      // PNGs are already compressed; storing them is instant.
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Week ${week} Game Packs.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    status.textContent = `${slateExportCancel ? "Stopped. " : ""}Saved ${made} Game Pack${made === 1 ? "" : "s"}${made ? ` (Week ${week} Game Packs.zip)` : ""}${skipped.length ? ` · Couldn't draw: ${skipped.join(", ")}` : ""}`;
  } catch (e) {
    status.textContent = `Couldn't finish the export (${e && e.message ? e.message : e}). Save image still works one card at a time.`;
  } finally {
    frames.forEach((f) => f.remove());
    SLATE_EXPORT_RESTORE_KEYS.forEach((k) => {
      try {
        if (saved[k] === null || saved[k] === undefined) localStorage.removeItem(k);
        else localStorage.setItem(k, saved[k]);
      } catch (e) {
        // no storage
      }
    });
    overlay.classList.remove("sx-running");
    go.disabled = false;
  }
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#slate-export-btn")) openSlateExport();
});
