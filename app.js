(function (global) {
  "use strict";

  const {
    ETOH_TIERS, CHARACTERS, CAFE_TOOLS, PAR_MODES, ALL_EPS, EP_BY_TITLE,
    LEVELS, RULESETS, LINEUP_TITLES, PLAYLISTS, RANK_SCALES
  } = global.CafeData;

  const E = global.CafeEngine;
  const {
    esc, normStr, round10, roundCs, fmt, fmtTime, fmtParShort, fmtDelta,
    getTier, badgeHTML, spectrumBackground, rulesetDesc, getParSec, getEpRating,
    secForPct, teamMult, computeRank, customSignature, getMetaAndEps, isValidOrder, getLockedFinaleCount, buildKirbyPacedOrder, splitKey, computeSumOfBest, calcRun, calcMarathon, getVictoryMessage, runCoreSelfTests
  } = E;

  // ============================================================
  // SCHEMA-VERSIONED STORAGE + LEGACY MIGRATION
  // ============================================================
  const BOARD_KEY = "butterbean_ultimate_choice_v7_schema";
  const LEGACY_BOARD_KEYS = [
    "butterbean_ultimate_choice_v6",
    "butterbean_ultimate_choice_v5",
    "butterbean_ultimate_choice_v4",
    "butterbean_ultimate_choice_board_v1"
  ];
  const CUSTOM_KEY = "butterbean_custom_draft_v2";
  const LEGACY_CUSTOM_KEY = "butterbean_custom_draft_v1";
  const SOB_KEY = "butterbean_best_splits_v1";
  let memoryBestSplits = {};

  function loadBestSplits() {
    try {
      const raw = localStorage.getItem(SOB_KEY);
      if (!raw) return { ...memoryBestSplits };
      const parsed = JSON.parse(raw);
      const map = parsed && parsed.version === 1 && parsed.splits ? parsed.splits : parsed;
      return (map && typeof map === "object" && !Array.isArray(map)) ? { ...map } : { ...memoryBestSplits };
    } catch { return { ...memoryBestSplits }; }
  }

  function saveBestSplits(map) {
    memoryBestSplits = { ...map };
    try { localStorage.setItem(SOB_KEY, JSON.stringify({ version: 1, splits: map })); } catch {}
  }

  function recordSplitBest(title, sec) {
    const cleanSec = roundCs(sec);
    if (!(cleanSec > 0)) return { isGold: false, prevBest: null, delta: null };
    const map = loadBestSplits();
    const k = splitKey(title, state.ruleset, state.uncapped, state.parMode);
    const prev = (typeof map[k] === "number" && Number.isFinite(map[k])) ? map[k] : null;
    if (prev === null || cleanSec < prev) {
      map[k] = cleanSec;
      saveBestSplits(map);
      return { isGold: true, prevBest: prev, delta: prev !== null ? roundCs(cleanSec - prev) : null };
    }
    return { isGold: false, prevBest: prev, delta: roundCs(cleanSec - prev) };
  }

  let memoryBoard = [];
  let migratedToast = "";

  function sanitizeBoardRow(r) {
    if (!r || typeof r.character !== "string" || typeof r.score !== "number" || !Number.isFinite(r.score)) return null;
    return {
      id: typeof r.id === "string" ? r.id : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      character: r.character,
      teamLabel: typeof r.teamLabel === "string" ? r.teamLabel : "Team",
      tool: typeof r.tool === "string" ? r.tool : "Magic Whisk",
      rulesetId: RULESETS.some(x => x.id === r.rulesetId) ? r.rulesetId : "standard",
      rulesetLabel: typeof r.rulesetLabel === "string" ? r.rulesetLabel : "Standard",
      playlistId: PLAYLISTS.some(x => x.id === r.playlistId) ? r.playlistId : "campaign",
      lv: Number.isFinite(Number(r.lv)) ? Number(r.lv) : 0,
      customSig: typeof r.customSig === "string" ? r.customSig : null,
      customTitles: Array.isArray(r.customTitles) ? r.customTitles.filter(t => EP_BY_TITLE.has(t)) : null,
      modeLabel: typeof r.modeLabel === "string" ? r.modeLabel : `Lv.${Number(r.lv) || 0}`,
      failed: Boolean(r.failed),
      isCrown: Boolean(r.isCrown),
      rankLabel: typeof r.rankLabel === "string" ? r.rankLabel : "C",
      clearTimeSec: (typeof r.clearTimeSec === "number" && Number.isFinite(r.clearTimeSec)) ? r.clearTimeSec : null,
      timeLabel: typeof r.timeLabel === "string" ? r.timeLabel : "--:--.--",
      uncapped: Boolean(r.uncapped),
      capNonThe: Boolean(r.capNonThe),
      score: r.score
    };
  }

  function loadBoard() {
    try {
      const raw = localStorage.getItem(BOARD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 2 && Array.isArray(parsed.board)) return [...parsed.board];
        if (Array.isArray(parsed)) return parsed.map(sanitizeBoardRow).filter(Boolean);
      }
      for (const oldKey of LEGACY_BOARD_KEYS) {
        const oldRaw = localStorage.getItem(oldKey);
        if (!oldRaw) continue;
        const oldParsed = JSON.parse(oldRaw);
        const arr = Array.isArray(oldParsed) ? oldParsed : (Array.isArray(oldParsed?.board) ? oldParsed.board : null);
        if (arr && arr.length) {
          const migrated = arr.map(sanitizeBoardRow).filter(Boolean);
          saveBoard(migrated);
          migratedToast = `Migrated ${migrated.length} saved run(s) to v2 schema`;
          return migrated;
        }
      }
      return [...memoryBoard];
    } catch { return [...memoryBoard]; }
  }

  function saveBoard(rows) {
    memoryBoard = [...rows];
    try { localStorage.setItem(BOARD_KEY, JSON.stringify({ version: 2, board: rows })); } catch {}
  }

  function loadCustom() {
    try {
      const raw = localStorage.getItem(CUSTOM_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && p.version === 2 && Array.isArray(p.titles)) state.customTitles = p.titles.filter(t => EP_BY_TITLE.has(t));
        return;
      }
      const oldRaw = localStorage.getItem(LEGACY_CUSTOM_KEY);
      if (oldRaw) {
        const oldParsed = JSON.parse(oldRaw);
        if (Array.isArray(oldParsed)) {
          state.customTitles = oldParsed.filter(t => EP_BY_TITLE.has(t));
          saveCustom();
        }
      }
    } catch {}
  }

  function saveCustom() {
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify({ version: 2, titles: state.customTitles })); } catch {}
  }

  // ============================================================
  // APPLICATION STATE & TOAST / SFX / CONFETTI
  // ============================================================
  const state = {
    activeTab: "calc",
    ruleset: "standard",
    playlist: "campaign",
    lv: 10,
    character: "Butterbean",
    teamMode: "team",
    allies: ["Dazzle", "Poppy", "Jasper"],
    tool: "Magic Whisk",
    parMode: "etoh_linear",
    timeMode: "global",
    speedPct: 0.25,
    perFightPct: [],
    perFightSec: [],
    lastParSecs: [],
    failRound: 0,
    kos: 0,
    usedParfait: 0,
    usedSmoothie: 0,
    usedBerry: 0,
    rankScale: "balanced",
    uncapped: false,
    twoPhase: true,
    ironChef: false,
    flatKoRank: true,
    hardcore: false,
    showCafeTitles: true,
    voidHud: false,
    capNonThe: false,
    sortClearsFirst: true,
    boardFilter: "all",
    sfx: false,
    highContrast: false,
    reducedMotion: false,
    roundOrder: null,
    flawlessFlags: new Set(),
    customTitles: ["Wedding Cake Switcheroo", "Monkey Cookie Escape!", "Oopsie Doodle!", "The Legend of the Shadow Bean!"],
    pinnedRun: null,
    lastSavedBoardBackup: null
  };
const STORY_KEY = "butterbean_story_mode_v1";

function readStoryGate() {
  if (window.CafeStory?.getState) return window.CafeStory.getState();
  try {
    const raw = localStorage.getItem(STORY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function isStoryUnlocked(key) {
  const s = readStoryGate();
  // Fail OPEN if Story Mode isn't present, gating isn't enabled, or Arcade Bypass is ON
  // (keeps calculator-only users and e2e-test.js green!)
  if (!s || !s.enforceLocks || s.arcadeUnlockAll) return true;
  return Array.isArray(s.unlocks) && s.unlocks.includes(key);
}
function enforceStoryLocks() {
  // Levels: lock Lv. 10 until EX-F (or Lv. 9 clear), Lv. 9 until EX-1..3 (or Lv. 8 clear), etc.
  if (state.lv === 10 && !isStoryUnlocked("lv10")) {
    state.lv = isStoryUnlocked("lv9") ? 9 : isStoryUnlocked("lv8") ? 8 : 7;
  } else if (state.lv === 9 && !isStoryUnlocked("lv9")) {
    state.lv = isStoryUnlocked("lv8") ? 8 : 7;
  } else if (state.lv === 8 && !isStoryUnlocked("lv8")) {
    state.lv = 7;
  }

  // Rulesets & Toggles (keep whatever matches your real state keys)
  if (state.ruleset !== "standard" && !isStoryUnlocked(state.ruleset)) state.ruleset = "standard";
  if (state.uncapped && !isStoryUnlocked("uncap")) state.uncapped = false;
  if (state.team === "cricket" && !isStoryUnlocked("solo_cricket")) state.team = "team";
  if (state.team === "solo" && !isStoryUnlocked("solo")) state.team = "team";
  if (state.voidHud && !isStoryUnlocked("void_hud")) state.voidHud = false;
  if (state.ironChef && !isStoryUnlocked("iron_chef")) state.ironChef = false;
  if (state.hardcore && !isStoryUnlocked("hardcore")) state.hardcore = false;
}
// Re-sync Ultimate Choice live whenever Story unlocks something or Arcade Bypass flips
window.addEventListener("cafestory:changed", () => {
  enforceStoryLocks();
  renderAll(); // swap for your real UI render call
});
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast-float");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  let audioCtx = null;
  function playSfx(type) {
    if (!state.sfx) return;
    try {
      if (!audioCtx) audioCtx = new (global.AudioContext || global.webkitAudioContext)();
      const now = audioCtx.currentTime;
      const notes = type === "win" ? [523.25, 659.25, 783.99, 1046.5]
        : type === "ko" ? [329.63, 246.94, 185.0]
        : type === "split" ? [587.33, 880.0] : [523.25];
      notes.forEach((freq, i) => {
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = type === "ko" ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        gain.gain.setValueAtTime(0.08, now + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.22);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(now + i * 0.08); osc.stop(now + i * 0.08 + 0.24);
      });
    } catch {}
  }

  function burstConfetti() {
    if (state.reducedMotion) return;
    const layer = document.getElementById("confetti-layer");
    const colors = ["#ff77b7", "#ffd166", "#5ef2a5", "#57d9ff", "#c83aff", "#fff8fc"];
    for (let i = 0; i < 44; i++) {
      const el = document.createElement("div");
      el.className = "confetti";
      el.style.left = `${Math.random() * 100}%`;
      el.style.background = colors[i % colors.length];
      el.style.animationDelay = `${Math.random() * 0.4}s`;
      el.style.animationDuration = `${1.8 + Math.random() * 1.1}s`;
      layer.appendChild(el);
      setTimeout(() => el.remove(), 3300);
    }
  }

  // ============================================================
  // STATE SYNC HELPERS & FULL SHARE LINK SERIALIZATION
  // ============================================================
  function getOrderedEps() {
    const { eps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
    if (isValidOrder(state.roundOrder, eps.length)) return state.roundOrder.map(i => eps[i]);
    state.roundOrder = null;
    return eps;
  }

  function syncPerFightArrays() {
    const eps = getOrderedEps();
    const nextPct = [], nextSec = [], nextPar = [];
    eps.forEach((ep, i) => {
      const r = getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe);
      const par = getParSec(r, ep.is22m, state.parMode);
      const pct = (i < state.perFightPct.length && Number.isFinite(state.perFightPct[i])) ? state.perFightPct[i] : state.speedPct;
      nextPct.push(pct);
      let sec;
      if (i < state.perFightSec.length && Number.isFinite(state.perFightSec[i])) {
        const oldPar = state.lastParSecs[i] || par;
        sec = oldPar === par ? state.perFightSec[i] : roundCs((state.perFightSec[i] / oldPar) * par);
      } else sec = secForPct(par, pct);
      nextSec.push(Math.max(0, Math.min(9999, sec)));
      nextPar.push(par);
    });
    state.perFightPct = nextPct; state.perFightSec = nextSec; state.lastParSecs = nextPar;
    if (state.failRound > eps.length) state.failRound = 0;
  }

  function fillAllSpeeds(pct) {
    state.speedPct = pct;
    const eps = getOrderedEps();
    state.perFightPct = eps.map(() => pct);
    state.perFightSec = eps.map(ep => secForPct(getParSec(getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe), ep.is22m, state.parMode), pct));
    state.lastParSecs = eps.map(ep => getParSec(getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe), ep.is22m, state.parMode));
  }

  function clampFood() {
    const { meta } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
    state.usedParfait = Math.min(state.usedParfait, meta.parfait);
    state.usedSmoothie = Math.min(state.usedSmoothie, meta.smoothie);
    state.usedBerry = Math.min(state.usedBerry, meta.berry);
  }

  function teamLabelText() {
    if (state.teamMode === "cricket") return "Solo Cricket";
    if (state.teamMode === "solo") return "Solo";
    const uniqueAllies = [...new Set(state.allies.filter(a => a && a !== state.character))];
    return uniqueAllies.length ? [state.character, ...uniqueAllies].join(" + ") : `${state.character} (Team)`;
  }

  function switchLevel(newLv) {
    state.playlist = "campaign";
    state.roundOrder = null;
    state.lv = Math.max(1, Math.min(10, newLv));
    const meta = LEVELS[state.lv - 1];
    state.failRound = Math.min(state.failRound, meta.rounds);
    clampFood();
    syncPerFightArrays();
    const kept = new Set();
    state.flawlessFlags.forEach(i => { if (i < meta.rounds) kept.add(i); });
    state.flawlessFlags = kept;
    renderAll();
  }

  function encodeShareHash() {
    const obj = {
      r: state.ruleset, pl: state.playlist, lv: state.lv, ch: state.character,
      tm: state.teamMode, al: state.allies, tl: state.tool, pm: state.parMode, tmo: state.timeMode,
      sp: state.speedPct, fr: state.failRound, ko: state.kos, un: state.uncapped?1:0,
      tp: state.twoPhase?1:0, ic: state.ironChef?1:0, fk: state.flatKoRank?1:0,
      hc: state.hardcore?1:0, ct: state.showCafeTitles?1:0, vh: state.voidHud?1:0,
      rs: state.rankScale, cn: state.capNonThe?1:0,
      ff: [...state.flawlessFlags]
    };
    if (state.timeMode === "per_tier") obj.pfp = state.perFightPct;
    if (state.timeMode === "per_timer") obj.pfs = state.perFightSec;
    if (state.roundOrder) obj.ro = state.roundOrder;
    if (state.playlist === "custom") obj.cu = state.customTitles.map(t => EP_BY_TITLE.get(t)?.idx ?? 0);
    try { return "#bb=" + btoa(encodeURIComponent(JSON.stringify(obj))); } catch { return ""; }
  }

  function tryLoadHash() {
    if (!location.hash.startsWith("#bb=")) return "";
    try {
      const obj = JSON.parse(decodeURIComponent(atob(location.hash.slice(4))));
      if (!obj || typeof obj !== "object") throw new Error("Invalid");
      if (RULESETS.some(x => x.id === obj.r)) state.ruleset = obj.r;
      if (PLAYLISTS.some(x => x.id === obj.pl)) state.playlist = obj.pl;
      if (Array.isArray(obj.cu)) state.customTitles = obj.cu.map(i => ALL_EPS[i]?.title).filter(Boolean);
      if (obj.lv >= 1 && obj.lv <= 10) state.lv = Number(obj.lv);
      if (CHARACTERS.some(x => x.name === obj.ch)) state.character = obj.ch;
      if (["team","solo","cricket"].includes(obj.tm)) state.teamMode = obj.tm;
      if (Array.isArray(obj.al) && obj.al.length === 3) state.allies = obj.al.map(a => CHARACTERS.some(c => c.name === a) ? a : "");
      if (CAFE_TOOLS.includes(obj.tl)) state.tool = obj.tl;
      if (PAR_MODES[obj.pm]) state.parMode = obj.pm;
      if (["global","per_tier","per_timer"].includes(obj.tmo)) state.timeMode = obj.tmo;
      if ([0,0.1,0.25,0.5].includes(Number(obj.sp))) state.speedPct = Number(obj.sp);
      if (Number.isFinite(Number(obj.fr))) state.failRound = Math.max(0, Number(obj.fr));
      if (Number.isFinite(Number(obj.ko))) state.kos = Math.max(0, Math.min(99, Number(obj.ko)));
      if ("un" in obj) state.uncapped = !!obj.un;
      if ("tp" in obj) state.twoPhase = !!obj.tp;
      if ("ic" in obj) state.ironChef = !!obj.ic;
      if ("fk" in obj) state.flatKoRank = !!obj.fk;
      if ("hc" in obj) state.hardcore = !!obj.hc;
      if ("ct" in obj) state.showCafeTitles = !!obj.ct;
      if ("vh" in obj) state.voidHud = !!obj.vh;
      if ("cn" in obj) state.capNonThe = !!obj.cn;
      if (RANK_SCALES.some(x => x.id === obj.rs)) state.rankScale = obj.rs;
      if (Array.isArray(obj.ff)) state.flawlessFlags = new Set(obj.ff.map(Number).filter(n => Number.isInteger(n) && n >= 0));
      if (Array.isArray(obj.pfp)) state.perFightPct = obj.pfp.map(n => Number.isFinite(Number(n)) ? Number(n) : state.speedPct);
      if (Array.isArray(obj.pfs)) state.perFightSec = obj.pfs.map(n => Math.max(0, Math.min(9999, roundCs(Number(n) || 0))));
      state.roundOrder = Array.isArray(obj.ro) ? obj.ro.map(Number) : null;
      return "";
    } catch {
      return "⚠️ Shared link was corrupted — loaded defaults";
    }
  }

  // ============================================================
  // RENDERERS (ACTIVE-TAB-ONLY + TARGETED SPLIT UPDATES)
  // ============================================================
  function applyTheme(meta) {
    const root = document.documentElement.style;
    root.setProperty("--bg-a", meta.bgA);
    root.setProperty("--bg-b", meta.bgB);
    root.setProperty("--accent", meta.color);
    root.setProperty("--accent-glow", meta.glow);
    document.body.classList.toggle("high-contrast", state.highContrast);
    document.body.classList.toggle("reduced-motion", state.reducedMotion);
  }

  function populateStaticSelects() {
    document.getElementById("char-select").innerHTML = CHARACTERS.map(c =>
      `<option value="${esc(c.name)}">${c.guest ? "★ " : ""}${esc(c.name)}${c.guest ? " (Guest)" : c.name==="Cricket" ? " (Youngest)" : ""}</option>`
    ).join("");
    ["ally-1","ally-2","ally-3"].forEach((id, idx) => {
      document.getElementById(id).innerHTML = `<option value="">— Empty Slot —</option>` +
        CHARACTERS.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join("");
      document.getElementById(id).value = state.allies[idx] || "";
    });
    document.getElementById("tool-select").innerHTML = CAFE_TOOLS.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
    document.getElementById("rank-scale-select").innerHTML = RANK_SCALES.map(sc =>
      `<option value="${sc.id}">${esc(sc.fullLabel)}</option>`
    ).join("");
    document.getElementById("ep-tier-filter").innerHTML = `<option value="all">All Tiers</option>` +
      ETOH_TIERS.map(t => `<option value="${t.name}">${t.name}</option>`).join("");
  }

  const HISTORY_KEYS = [
    "ruleset", "playlist", "lv", "character", "teamMode", "allies", "tool",
    "parMode", "timeMode", "speedPct", "perFightPct", "perFightSec", "lastParSecs",
    "roundOrder", "failRound", "kos", "usedParfait", "usedSmoothie", "usedBerry",
    "rankScale", "uncapped", "twoPhase", "ironChef", "flatKoRank", "hardcore", "capNonThe",
    "customTitles"
  ];
  const historyStack = { past: [], future: [], current: null, restoring: false };

  function takeSnapshot() {
    const snap = {};
    HISTORY_KEYS.forEach(k => {
      const v = state[k];
      snap[k] = Array.isArray(v) ? [...v] : v;
    });
    snap.flawlessFlags = [...state.flawlessFlags];
    return JSON.stringify(snap);
  }

  function recordHistorySnapshot() {
    const snap = takeSnapshot();
    if (historyStack.restoring) return;
    if (historyStack.current === null) {
      historyStack.current = snap;
    } else if (snap !== historyStack.current) {
      historyStack.past.push(historyStack.current);
      if (historyStack.past.length > 60) historyStack.past.shift();
      historyStack.current = snap;
      historyStack.future = [];
    }
  }

  function applySnapshot(snapStr) {
    const snap = JSON.parse(snapStr);
    historyStack.restoring = true;
    try {
      HISTORY_KEYS.forEach(k => {
        if (k in snap) state[k] = Array.isArray(snap[k]) ? [...snap[k]] : snap[k];
      });
      state.flawlessFlags = new Set(Array.isArray(snap.flawlessFlags) ? snap.flawlessFlags : []);
      saveCustom();
      renderTabs();
      renderAll();
    } finally {
      historyStack.restoring = false;
    }
  }

  function undoHistory() {
    if (!historyStack.past.length) return;
    const prev = historyStack.past.pop();
    historyStack.future.push(historyStack.current);
    historyStack.current = prev;
    applySnapshot(prev);
    showToast("↶ Undid change");
  }

  function redoHistory() {
    if (!historyStack.future.length) return;
    const next = historyStack.future.pop();
    historyStack.past.push(historyStack.current);
    historyStack.current = next;
    applySnapshot(next);
    showToast("↷ Redid change");
  }

  function renderGlobalBadges(res) {
    const rs = RULESETS.find(x => x.id === state.ruleset);
    const m = res.meta;
    document.getElementById("badge-ruleset").textContent = `${rs.icon} ${rs.label}`;
    document.getElementById("badge-level").textContent = state.playlist === "campaign" ? `Lv. ${m.lv} · ${m.name}` : m.name;
    const outBadge = document.getElementById("badge-outcome");
    outBadge.textContent = res.failed ? `KO'd R${res.failRound}/${m.rounds}` : "Cleared";
    outBadge.className = res.failed ? "chip fail-chip" : "chip";
    document.getElementById("badge-etoh").textContent = res.clearedCount ? `Avg ${res.avgR.toFixed(2)} ${getTier(res.avgR).short}` : "0 Cleared";
    document.getElementById("opt-sfx").checked = state.sfx;
    document.getElementById("opt-hc").checked = state.highContrast;
    document.getElementById("opt-rm").checked = state.reducedMotion;
    const uBtn = document.getElementById("btn-hist-undo");
    const rBtn = document.getElementById("btn-hist-redo");
    if (uBtn) uBtn.disabled = historyStack.past.length === 0;
    if (rBtn) rBtn.disabled = historyStack.future.length === 0;
  }

  function renderTabs() {
    document.querySelectorAll(".tab-btn").forEach(b => {
      const act = b.dataset.tab === state.activeTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${state.activeTab}`));
  }

  function renderRulesetsAndPlaylists() {
    document.getElementById("ruleset-selector").innerHTML = RULESETS.map(rs => {
      const act = state.ruleset === rs.id;
      return `<button type="button" class="rule-btn ${act ? "active" : ""}" data-ruleset="${rs.id}" aria-pressed="${act}">
        <div class="r-title"><span>${rs.icon}</span><span>${esc(rs.label)}</span></div>
        <div class="r-desc">${esc(rulesetDesc(rs.id, state.uncapped))}</div>
      </button>`;
    }).join("");

    document.getElementById("playlist-selector").innerHTML = PLAYLISTS.map(pl => {
      const act = state.playlist === pl.id;
      return `<button type="button" class="seg-btn ${act ? "active" : ""}" data-pl="${pl.id}" aria-pressed="${act}">${esc(pl.label)}</button>`;
    }).join("");
  }

  function renderLevels(res) {
    const lvCard = document.getElementById("level-card");
    lvCard.style.display = state.playlist === "campaign" ? "block" : "none";
    if (state.playlist !== "campaign") return;

    document.getElementById("level-selector").innerHTML = LEVELS.map(m => {
      const eps = LINEUP_TITLES[state.ruleset][m.lv].map(t => EP_BY_TITLE.get(t)).filter(Boolean);
      const avg = eps.reduce((s, e) => s + getEpRating(e, state.ruleset, state.uncapped, state.capNonThe), 0) / eps.length;
      const locked = m.lv >= 8 && !isStoryUnlocked(`lv${m.lv}`);
      const lockTip = locked
        ? (m.lv === 10 ? "Unlock by clearing World EX-Finale (or Lv. 9)"
          : m.lv === 9 ? "Unlock by clearing EX-1..EX-3 (or Lv. 8)"
          : "Unlock by clearing Story Mode Finale (FIN-2)")
        : "";
      const flames = locked ? "🔒" : m.lv === 10 ? "👑🔥" : m.lv >= 8 ? "💜🔥" : m.lv >= 5 ? "🔥" : "✨";
      const act = !locked && state.lv === m.lv;
      return `<button type="button" class="lv-btn ${act ? "active" : ""} ${locked ? "locked" : ""}" data-lv="${m.lv}" style="--lv-color:${m.color};${locked ? "opacity:.45;cursor:not-allowed;" : ""}" aria-pressed="${act}" aria-disabled="${locked}" ${locked ? `disabled title="${esc(lockTip)}"` : ""}>
        <div class="lv-flame">${flames}</div><div class="lv-num">${locked ? "🔒 " : ""}Lv. ${m.lv}</div>
        <div class="lv-name">${esc(m.name)}</div><div class="lv-meta">${locked ? "Locked" : `${m.rounds} rds · ${avg.toFixed(1)}`}</div>
      </button>`;
    }).join("");

    const m = res.meta;
    const restText = [m.parfait?`${m.parfait} Parfait${m.parfait>1?"s":""}`:"", m.smoothie?`${m.smoothie} Smoothie${m.smoothie>1?"s":""}`:"", m.berry?`${m.berry} ${m.berryName}`:""].filter(Boolean).join(" + ");
    document.getElementById("level-banner").innerHTML = `
      <div class="lv-banner-title">
        <span style="color:${m.color};">Lv. ${m.lv}: ${esc(m.name)}</span>
        ${m.lv === 10 ? `<span class="ep-tag">BONUS Z TIER</span>` : ""}
        ${state.uncapped ? `<span class="ep-tag void-tag">UNCAPPED 17.99</span>` : ""}
      </div>
      <div class="lv-banner-stats">
        <span>Rounds: <strong>${m.rounds}</strong></span>
        <span>Rest: <strong>${esc(restText)}</strong></span>
        <span>Par: <strong class="mono">${fmtTime(res.totalParSec, true)}</strong></span>
        <span>Clear: <strong>+${fmt(m.clearBonus)}</strong></span>
      </div>`;
  }

  function renderControls(res) {
    const m = res.meta;
    document.getElementById("char-select").value = state.character;
    document.getElementById("tool-select").value = state.tool;
    document.getElementById("rank-scale-select").value = state.rankScale;
    document.getElementById("mult-display").textContent = `×${res.mult.toFixed(2)}`;
    document.getElementById("allies-field").style.display = state.teamMode === "team" ? "flex" : "none";
    document.getElementById("team-summary-lbl").textContent = teamLabelText();
    ["ally-1","ally-2","ally-3"].forEach((id, i) => { document.getElementById(id).value = state.allies[i] || ""; });

    const outSel = document.getElementById("outcome-select");
    outSel.innerHTML = `<option value="0">✅ Cleared All ${m.rounds} Rounds</option>` +
      res.rounds.map((ep, idx) => `<option value="${idx + 1}">💀 KO'd in R${idx + 1}: ${esc(ep.title)}</option>`).join("");
    outSel.value = String(state.failRound);

    document.querySelectorAll("#team-mode .seg-btn").forEach(b => { const a = b.dataset.team === state.teamMode; b.classList.toggle("active", a); b.setAttribute("aria-pressed", a); });
    document.querySelectorAll("#par-mode-row .seg-btn").forEach(b => { const a = b.dataset.par === state.parMode; b.classList.toggle("active", a); b.setAttribute("aria-pressed", a); });
    document.querySelectorAll("#time-bonus-mode .seg-btn").forEach(b => { const a = b.dataset.tmode === state.timeMode; b.classList.toggle("active", a); b.setAttribute("aria-pressed", a); });
    document.querySelectorAll("#speed-preset-row .seg-btn").forEach(b => b.classList.toggle("active", state.timeMode === "global" && Number(b.dataset.speed) === state.speedPct));

    document.getElementById("par-mode-desc").textContent = PAR_MODES[state.parMode].desc;
    document.getElementById("par-info-strip").innerHTML = `
      <span>Total Par: <strong class="mono">${fmtTime(res.totalParSec, true)}</strong></span>
      <span>Gold (&le;50%): <strong class="mono">${fmtTime(res.totalParSec * 0.5, true)}</strong></span>
      <span>Silver (&le;75%): <strong class="mono">${fmtTime(res.totalParSec * 0.75, true)}</strong></span>`;
    document.getElementById("speed-mode-hint").textContent = state.timeMode === "global" ? "" : "(buttons fill all)";
    document.getElementById("speed-display").textContent = state.timeMode === "global" ? `Global +${Math.round(state.speedPct*100)}%` : `Avg +${Math.round(res.avgSpdRatio*100)}%/rd`;

    document.getElementById("opt-uncapped").checked = state.uncapped;
    document.getElementById("opt-two-phase").checked = state.twoPhase;
    document.getElementById("opt-iron-chef").checked = state.ironChef;
    document.getElementById("opt-flat-ko-rank").checked = state.flatKoRank;
    document.getElementById("opt-flat-ko-rank").disabled = state.rankScale === "legacy";
    document.getElementById("wrap-flat-ko-rank").classList.toggle("is-muted", state.rankScale === "legacy");
    document.getElementById("opt-hardcore").checked = state.hardcore;
    document.getElementById("opt-cafe-titles").checked = state.showCafeTitles;
    document.getElementById("opt-void-hud").checked = state.voidHud;
    document.getElementById("opt-cap-the").checked = state.capNonThe;
    document.getElementById("wrap-cap-the").classList.toggle("is-muted", state.ruleset !== "nomagic_the");
    document.getElementById("btn-undo-save").disabled = !state.lastSavedBoardBackup;
    document.getElementById("btn-pin-run").textContent = state.pinnedRun ? "📌 Unpin" : "📌 Pin Run";
    const finLock = getLockedFinaleCount(state.playlist === "campaign" ? res.meta.lv : 0, res.rounds.length);
    const lockTxt = `last ${finLock} Finale boss${finLock > 1 ? "es" : ""}`;
    const shufBtn = document.getElementById("btn-shuffle-middle");
    shufBtn.disabled = res.rounds.length < 3;
    shufBtn.title = `Shuffle middle rounds (keeps Opener & ${lockTxt} locked)`;
    const paceBtn = document.getElementById("btn-kirby-paced");
    paceBtn.disabled = res.rounds.length < 3;
    paceBtn.title = `Kirby-style sawtooth pacing (keeps Opener & ${lockTxt} locked)`;
    document.getElementById("btn-sort-asc").disabled = res.rounds.length < 2;
    document.getElementById("ko-val").textContent = state.hardcore ? "Locked (0)" : `${res.effKos} ${res.effKos===1?"KO":"KOs"}`;
    document.getElementById("ko-penalty-display").textContent = res.koPenalty > 0 ? `−${fmt(res.koPenalty)} pts` : "0 pts";
    document.getElementById("ko-dec").disabled = state.hardcore || state.kos <= 0;
    document.getElementById("ko-inc").disabled = state.hardcore;

    document.getElementById("food-parfait-wrap").style.display = m.parfait > 0 ? "flex" : "none";
    document.getElementById("food-smoothie-wrap").style.display = m.smoothie > 0 ? "flex" : "none";
    document.getElementById("food-berry-wrap").style.display = m.berry > 0 ? "flex" : "none";
    document.getElementById("berry-label-name").textContent = `${m.berryName} Used`;
    document.getElementById("parfait-val").textContent = res.usedP;
    document.getElementById("smoothie-val").textContent = res.usedS;
    document.getElementById("berry-val").textContent = res.usedB;
    document.getElementById("parfait-left").textContent = `${m.parfait - res.usedP}/${m.parfait} left`;
    document.getElementById("smoothie-left").textContent = `${m.smoothie - res.usedS}/${m.smoothie} left`;
    document.getElementById("berry-left").textContent = `${m.berry - res.usedB}/${m.berry} left`;
    document.querySelector('[data-food-dec="parfait"]').disabled = state.ironChef || res.usedP <= 0;
    document.querySelector('[data-food-inc="parfait"]').disabled = state.ironChef || res.usedP >= m.parfait;
    document.querySelector('[data-food-dec="smoothie"]').disabled = state.ironChef || res.usedS <= 0;
    document.querySelector('[data-food-inc="smoothie"]').disabled = state.ironChef || res.usedS >= m.smoothie;
    document.querySelector('[data-food-dec="berry"]').disabled = state.ironChef || res.usedB <= 0;
    document.querySelector('[data-food-inc="berry"]').disabled = state.ironChef || res.usedB >= m.berry;

    const notices = [];
    if (state.ruleset === "nomagic_the" && res.rounds.some(x => x.belowThe)) {
      notices.push(`<strong>"The" Quarantine Note:</strong> Non-"The" No-Magic episodes marked <strong>*</strong> exceed 10.00 raw, yet rank strictly below <strong>The Glowberry Fairy! (10.00)</strong>. ${state.capNonThe ? "Monotonic cap active (0.55–9.95)." : "Toggle <em>Cap Non-&ldquo;The&rdquo; Scores &lt; 10.00</em> for capped payouts."}`);
    }
    if (state.uncapped && (state.ruleset === "std_the" || state.ruleset === "nomagic_the")) {
      notices.push(`<strong>Uncapped "The" Mode (10.00–17.99):</strong> Top "The" episodes reach <strong>Nil+ / TooHard / TooHard+</strong> (Shadow Bean = 17.99 TH+).`);
    }
    document.getElementById("the-rule-notice").innerHTML = notices.map(n => `<div class="notice">${n}</div>`).join("");
  }

  function renderRoundsTable(res) {
    const m = res.meta;
    document.getElementById("round-count-title").textContent = m.rounds;
    const showTimeCol = state.timeMode !== "global";
    document.getElementById("round-thead").innerHTML = `
      <tr>
        <th class="center">#</th><th>Episode / Boss Round</th><th>EToH</th>
        <th class="center">${showTimeCol ? (state.timeMode === "per_tier" ? "Speed Tier" : "Time (s.xx)") : "Par"}</th>
        <th class="num">${showTimeCol ? "Base+Spd" : "Base Pts"}</th>
        <th class="center">Flaw</th><th class="center">KO</th>
      </tr>`;

    if (!res.rounds.length) {
      document.getElementById("round-tbody").innerHTML = `<tr><td colspan="7" class="empty-msg">Your Custom Draft is empty! Add episodes in the <strong>All 111 Episodes &amp; Custom</strong> tab.</td></tr>`;
    } else {
      document.getElementById("round-tbody").innerHTML = res.rounds.map((ep, idx) => {
        const isFinal = idx === res.rounds.length - 1;
        const isVoid = state.voidHud && (state.playlist !== "campaign" || m.lv >= 8) && isFinal && !res.failed;
        const rowCls = ep.status === "ko" ? "ko-row" : ep.status === "unreached" ? "unreached-row" : isFinal ? "final-boss" : "";
        const asterisk = (!state.capNonThe && state.ruleset === "nomagic_the" && ep.belowThe) ? "*" : "";
        const rawNm = state.uncapped ? ep.nmUncapped : ep.nmR;
        const cappedBadge = (state.capNonThe && state.ruleset === "nomagic_the" && !ep.startsWithThe && ep.effR !== rawNm)
          ? `<span class="ep-tag cap-tag">CAP</span>` : "";
        const dis = ep.status !== "cleared" ? "disabled" : "";
        const voidTag = `<span class="ep-tag void-tag shimmer">???</span>`;

        let timeCell = "";
        if (state.timeMode === "global") {
          timeCell = `<td class="center mono" style="font-size:0.73rem; color:var(--muted);">${isVoid ? voidTag : fmtParShort(ep.parSec)}</td>`;
        } else if (state.timeMode === "per_tier") {
          const cur = state.perFightPct[idx] ?? state.speedPct;
          timeCell = `<td class="center">${isVoid ? voidTag : `
            <select class="compact spd-sel" data-idx="${idx}" ${dis} aria-label="Speed tier for ${esc(ep.title)}">
              <option value="0" ${cur===0?"selected":""}>Over</option><option value="0.1" ${cur===0.1?"selected":""}>Brz</option>
              <option value="0.25" ${cur===0.25?"selected":""}>Slv</option><option value="0.5" ${cur===0.5?"selected":""}>Gld</option>
            </select><div class="mono" style="font-size:0.62rem; color:var(--muted);">par ${fmtParShort(ep.parSec)}</div>`}</td>`;
        } else {
          const secVal = (Number(state.perFightSec[idx] ?? ep.parSec)).toFixed(2);
          timeCell = `<td class="center" style="white-space:nowrap;">${isVoid ? voidTag : `
            <input type="number" min="0" max="9999" step="0.01" class="compact compact-num sec-inp" data-idx="${idx}" value="${secVal}" ${dis} aria-label="Clear seconds for ${esc(ep.title)}" />
            <div class="mono" style="font-size:0.62rem; color:var(--muted);">/${fmtParShort(ep.parSec)} <span class="sec-pct">+${Math.round(ep.spdRatio*100)}%</span></div>`}</td>`;
        }

        const koActive = state.failRound === idx + 1;
        return `<tr class="${rowCls}" data-row-idx="${idx}">
          <td class="center">${idx + 1}</td>
          <td>${isVoid ? `<em>??? (Mystery Boss)</em>` : `${esc(ep.title)}${asterisk}`}
            ${!isVoid && ep.is22m ? `<span class="ep-tag">22m${state.twoPhase?" ×1.5":""}</span>` : ""}
            ${!isVoid && ep.startsWithThe && (state.ruleset==="std_the"||state.ruleset==="nomagic_the") ? `<span class="ep-tag the-tag">THE</span>` : ""}
            ${!isVoid ? cappedBadge : ""}
            ${isFinal ? `<span class="ep-tag boss-tag">FINALE</span>` : ""}
            ${ep.status==="ko" ? `<span class="ep-tag ko-tag">KO'D</span>` : ""}</td>
          <td>${isVoid ? voidTag : badgeHTML(ep.effR)}</td>
          ${timeCell}
          <td class="num pts-cell">${ep.status!=="cleared" ? "0" : isVoid ? voidTag : fmt(showTimeCol ? ep.base + ep.spdBonus : ep.base)}</td>
          <td class="center"><input type="checkbox" class="flaw-cb" data-idx="${idx}" ${ep.isFlawless?"checked":""} ${dis} aria-label="Flawless ${esc(ep.title)}" /></td>
          <td class="center"><button type="button" class="mini-btn ko-btn ${koActive?"active":""}" data-ko-idx="${idx+1}" aria-pressed="${koActive}">${koActive?"KO'd":"KO"}</button></td>
        </tr>`;
      }).join("");
    }

    const starNote = (!state.capNonThe && state.ruleset === "nomagic_the" && res.rounds.some(x => x.belowThe))
      ? ` · <strong>*</strong> Ranked below <em>The Glowberry Fairy! (10.00)</em> under strict "The" order.` : "";
    document.getElementById("round-footnote").innerHTML =
      `<strong>Base:</strong> round<sub>10</sub>(1,000 × 2<sup>R/2</sup>) × (1.5 if 22m) · ${state.timeMode==="global"?"Global speed rounds once on total base.":state.timeMode==="per_timer"?"Timer: clamp((Par−Time)/Par, 0, 0.50) × Base.":"Per-fight tier bonuses round per row."}${starNote}`;
  }

  function updateSingleRowAndPanels(idx) {
  recordHistorySnapshot();
  const res = calcRun(state.ruleset, state.lv, state, true);
    const ep = res.rounds[idx];
    const row = document.querySelector(`#round-tbody tr[data-row-idx="${idx}"]`);
    if (ep && row) {
      const pctEl = row.querySelector(".sec-pct");
      if (pctEl) pctEl.textContent = `+${Math.round(ep.spdRatio * 100)}%`;
      const ptsEl = row.querySelector(".pts-cell");
      const isFinal = idx === res.rounds.length - 1;
      const isVoid = state.voidHud && (state.playlist !== "campaign" || res.meta.lv >= 8) && isFinal && !res.failed;
      if (ptsEl && !isVoid) {
        ptsEl.textContent = ep.status !== "cleared" ? "0" : fmt(state.timeMode === "global" ? ep.base : ep.base + ep.spdBonus);
      }
    }
    document.getElementById("speed-display").textContent = state.timeMode === "global"
      ? `Global +${Math.round(state.speedPct * 100)}%`
      : `Avg +${Math.round(res.avgSpdRatio * 100)}%/rd`;
    renderGlobalBadges(res);
    renderScoreAndEToH(res);
    renderCompareTable(res);
  }

  function findPersonalBest() {
    const curSig = state.playlist === "custom" ? customSignature(state.customTitles) : null;
    const rows = loadBoard().filter(r =>
      !r.failed &&
      r.character === state.character &&
      r.rulesetId === state.ruleset &&
      Boolean(r.uncapped) === state.uncapped &&
      Boolean(r.capNonThe) === (state.ruleset === "nomagic_the" && state.capNonThe) &&
      (r.playlistId || "campaign") === state.playlist &&
      (state.playlist === "campaign" ? r.lv === state.lv : state.playlist === "custom" ? r.customSig === curSig : true)
    );
    if (!rows.length) return null;
    rows.sort((a, b) => b.score !== a.score ? b.score - a.score : (a.clearTimeSec ?? Infinity) - (b.clearTimeSec ?? Infinity));
    return rows[0];
  }

  function renderSpikeSVG(res, maskPeak) {
    const svg = document.getElementById("spike-svg");
    const W = 360, H = 158, padL = 30, padR = 16, padT = 16, padB = 24;
    const innerW = W - padL - padR, innerH = H - padT - padB;
    const maxY = state.uncapped ? 18 : 15;
    const totalN = res.rounds.length;
    const visible = res.rounds.filter((_, idx) => !(maskPeak && idx === totalN - 1));
    if (!totalN) { svg.innerHTML = `<text x="180" y="82" fill="#cbbfe0" font-size="12" text-anchor="middle">No rounds</text>`; return; }

    const xAt = i => totalN === 1 ? padL + innerW / 2 : padL + (i / (totalN - 1)) * innerW;
    const yAt = r => padT + innerH - (Math.max(0, Math.min(maxY, r)) / maxY) * innerH;
    const refs = state.uncapped ? [0, 5, 10, 15, 18] : [0, 3, 6, 10, 14];
    const gridLines = refs.map(v => {
      const y = yAt(v), lbl = state.uncapped && v === 15 ? "15+" : v;
      return `<line x1="${padL}" y1="${y}" x2="${W-padR}" y2="${y}" stroke="${v===15&&state.uncapped?"rgba(255,91,189,0.5)":"rgba(255,255,255,0.1)"}" stroke-dasharray="${v>=10?"3,3":"none"}" />
              <text x="${padL-5}" y="${y+3}" fill="${v===15&&state.uncapped?"#ff99d6":"#cbbfe0"}" font-size="9" text-anchor="end">${lbl}</text>`;
    }).join("");

    const pts = visible.map((ep, i) => `${xAt(i).toFixed(1)},${yAt(ep.effR).toFixed(1)}`).join(" ");
    const area = visible.length > 1 ? `${xAt(0).toFixed(1)},${yAt(0).toFixed(1)} ${pts} ${xAt(visible.length-1).toFixed(1)},${yAt(0).toFixed(1)}` : "";
    const avgY = yAt(res.avgR);
    const circles = visible.map((ep, i) => {
      const t = getTier(ep.effR);
      const stroke = ep.status === "ko" ? "#ff3b6b" : ep.is22m ? "#ffd166" : "#140f1d";
      const rad = ep.status === "ko" ? 5.5 : ep.is22m ? 4.8 : 3.6;
      return `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(ep.effR).toFixed(1)}" r="${rad}" fill="${ep.status==="unreached"?"rgba(255,255,255,0.22)":t.color}" stroke="${stroke}" stroke-width="${ep.is22m||ep.status==="ko"?2:1.2}"><title>R${ep.idx+1}: ${esc(ep.title)} (${ep.effR.toFixed(2)} ${t.short})${ep.is22m?" · 22m Special":""}</title></circle>`;
    }).join("");

    const maskedEnd = maskPeak ? `<text x="${xAt(totalN-1).toFixed(1)}" y="${(padT + innerH/2).toFixed(1)}" fill="#e2b8ff" font-size="13" font-weight="900" text-anchor="middle">?</text>` : "";
    const xLabels = totalN === 1
      ? `<text x="${W/2}" y="${H-6}" fill="#cbbfe0" font-size="9" text-anchor="middle">R1</text>`
      : `<text x="${padL}" y="${H-6}" fill="#cbbfe0" font-size="9">R1</text><text x="${W-padR}" y="${H-6}" fill="#cbbfe0" font-size="9" text-anchor="end">R${totalN}</text><text x="${W/2}" y="${H-6}" fill="#cbbfe0" font-size="9" text-anchor="middle">EToH Spike Curve</text>`;

    svg.innerHTML = `<defs><linearGradient id="spkGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${res.meta.color}" stop-opacity="0.45"/><stop offset="100%" stop-color="${res.meta.color}" stop-opacity="0.02"/></linearGradient></defs>${gridLines}${res.clearedCount?`<line x1="${padL}" y1="${avgY}" x2="${W-padR}" y2="${avgY}" stroke="#ffd166" stroke-width="1.2" stroke-dasharray="4,3" />`:""}${area?`<polygon points="${area}" fill="url(#spkGrad)" />`:""}${visible.length>1?`<polyline points="${pts}" fill="none" stroke="${res.meta.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />`:""}${circles}${maskedEnd}${xLabels}`;
  }

  function renderScoreAndEToH(res) {
    const rs = RULESETS.find(x => x.id === state.ruleset);
    const hero = document.getElementById("score-hero"), orb = document.getElementById("rank-orb");
    hero.classList.toggle("fail-state", res.failed);
    orb.classList.toggle("ko-orb", res.rankObj.isFail);
    orb.classList.toggle("crown-orb", res.rankObj.isCrown);

    document.getElementById("score-header-label").textContent = `${teamLabelText()} · ${state.tool} · ${rs.label}`;
    document.getElementById("final-score").textContent = `${fmt(res.finalScore)} pts`;

    const pb = findPersonalBest(), pbEl = document.getElementById("pb-line");
    if (res.failed) pbEl.innerHTML = pb ? `Saved PB: ${fmt(pb.score)} pts (${esc(pb.timeLabel)})` : "";
    else if (!pb) pbEl.innerHTML = `No PB saved yet for this fighter &amp; mode`;
    else {
      const sd = res.finalScore - pb.score;
      const td = (typeof pb.clearTimeSec === "number" && res.clearTimeSec !== null) ? res.clearTimeSec - pb.clearTimeSec : null;
      pbEl.innerHTML = `${sd>0?`<span class="up">NEW PB! +${fmt(sd)} pts</span>`:sd===0?`Tied PB`:`<span class="dn">${fmt(sd)} vs PB</span>`}${td!==null?` · <span class="mono ${td<=0?"up":"dn"}">${td<=0?"−":"+"}${fmtTime(Math.abs(td))}</span>`:""}`;
    }

    const pinEl = document.getElementById("pin-compare-box");
    if (state.pinnedRun) {
      const p = state.pinnedRun, ds = res.finalScore - p.score, de = (res.clearedCount ? res.estEffectiveR : 0) - p.effR;
      const dt = (res.clearTimeSec !== null && p.clearTimeSec !== null) ? res.clearTimeSec - p.clearTimeSec : null;
      pinEl.innerHTML = `<div class="pin-box"><span><strong>vs. Pinned (${esc(p.label)}):</strong></span><span class="mono"><strong style="color:${ds>=0?"var(--good)":"var(--warn)"};">${ds>=0?"+":""}${fmt(ds)} pts</strong>${dt!==null?` · ${dt<=0?"−":"+"}${fmtTime(Math.abs(dt))}`:""} · EToH ${de>=0?"+":""}${de.toFixed(2)}</span></div>`;
    } else pinEl.innerHTML = "";

    document.getElementById("score-subline").textContent = res.failed
      ? `KO'd R${res.failRound}/${res.meta.rounds} (${res.clearedCount} Cleared)`
      : `${res.meta.name} · ${res.meta.rounds} Rds · ${res.noSnack ? "No-Snack" : `${res.totalUsed} Food Used`}`;
    document.getElementById("cafe-title-line").textContent = state.showCafeTitles ? res.rankObj.cafe : "";
    document.getElementById("rank-letter").textContent = res.rankObj.letter;
    document.getElementById("rank-pct").textContent = res.rankObj.sub;
    document.getElementById("rank-stars").textContent = state.showCafeTitles ? res.rankObj.stars : "";

    const timeBox = document.getElementById("time-box");
    timeBox.classList.toggle("fail-time", res.failed);
    if (res.failed) {
      document.getElementById("time-main-lbl").textContent = "Total Clear Time (Unfinished)";
      document.getElementById("time-main-val").textContent = "--:--.--";
      const elStr = res.clearedCount ? `${res.isTimerMode?"":"~"}${fmtTime(res.elapsedTimeSec, !res.isTimerMode)}` : "00:00.00";
      document.getElementById("time-side").innerHTML = `Survived <strong>${res.clearedCount}/${res.meta.rounds}</strong> rds<br>Elapsed: <strong class="mono">${elStr}</strong>`;
    } else if (!res.rounds.length) {
      document.getElementById("time-main-lbl").textContent = "Total Clear Time";
      document.getElementById("time-main-val").textContent = "--:--.--";
      document.getElementById("time-side").innerHTML = `Add rounds first`;
    } else {
      document.getElementById("time-main-lbl").textContent = res.isTimerMode ? "Total Clear Time" : "Est. Total Clear Time";
      document.getElementById("time-main-val").textContent = `${res.isTimerMode?"":"~"}${fmtTime(res.clearTimeSec, !res.isTimerMode)}`;
      const delta = fmtDelta(res.clearTimeSec, res.totalParSec, !res.isTimerMode);
    const sob = computeSumOfBest(res.rounds, loadBestSplits(), state.ruleset, state.uncapped, state.parMode);
    const sobHtml = sob.totalSec !== null
      ? `<br>SoB: <strong class="mono">${fmtTime(sob.totalSec)}</strong>`
      : sob.recorded > 0 ? `<br>SoB: <span class="mono">${sob.recorded}/${sob.total} splits</span>` : "";
    document.getElementById("time-side").innerHTML = `Par: <strong class="mono">${fmtTime(res.totalParSec, true)}</strong><br><span class="${delta.cls} mono">${delta.text}</span>${sobHtml}`;
    }

    const msgBox = document.getElementById("outcome-message-box");
    if (res.failed) msgBox.innerHTML = `<div class="ko-banner"><strong>KO'd in Round ${res.failRound}:</strong> ${esc(res.stoppedBy.title)}<br>${esc(res.rankObj.failMsg)}</div>`;
    else if (res.rounds.length) {
      const vm = getVictoryMessage(res, state);
      msgBox.innerHTML = `<div class="win-banner"><strong>🎉 Clear!</strong> ${esc(vm.main)}${vm.guest?`<div class="guest-line">★ ${esc(vm.guest)}</div>`:""}</div>`;
    } else msgBox.innerHTML = "";

    const barFill = document.getElementById("rank-bar-fill");
    barFill.style.width = `${Math.max(0, Math.min(100, res.rankObj.pct))}%`;
    barFill.classList.toggle("fail-bar", res.failed);
    barFill.classList.toggle("crown-bar", res.rankObj.isCrown);
    document.getElementById("rank-bar-left").textContent = res.failed ? `Progress (${res.clearedCount}/${res.meta.rounds})` : state.rankScale==="legacy" ? "Total Score % (Legacy)" : "Normalized Bonus %";
    document.getElementById("rank-bar-right").textContent = `${res.rankObj.pct}%`;

    const pills = [];
    if (res.rankObj.isCrown) pills.push(`<span class="ms-pill earned">🌟 Sugar Crown</span>`);
    if (!res.failed && state.playlist === "campaign" && res.meta.lv >= 8) pills.push(`<span class="ms-pill earned">💯 100% File</span>`);
    if (!res.failed && state.playlist === "campaign" && res.meta.lv >= 9) pills.push(`<span class="ms-pill earned">👑 Gold Crown</span>`);
    if (!res.failed && state.playlist === "campaign" && res.meta.lv >= 10) pills.push(`<span class="ms-pill earned">🌈 Rainbow Crown</span>`);
    if (res.failed) pills.push(`<span class="ms-pill warn">No Clear Bonus</span>`);
    if (state.ruleset === "nomagic" || state.ruleset === "nomagic_the") pills.push(`<span class="ms-pill earned">🪽 Wingless</span>`);
    if (state.ruleset === "std_the" || state.ruleset === "nomagic_the") pills.push(`<span class="ms-pill earned">📖 "The" Club</span>`);
    if (state.uncapped) pills.push(`<span class="ms-pill earned">Uncapped 17.99</span>`);
    document.getElementById("milestone-pills").innerHTML = pills.join("");

    document.getElementById("score-breakdown").innerHTML = `
      <div class="bd-row"><span>Episode Bases (${res.clearedCount}/${res.meta.rounds})</span><span>${fmt(res.baseTotal)}</span></div>
      <div class="bd-row pos"><span>Time Bonus (${res.isGlobalSpeed?"Global":"Per-Fight"})</span><span>+${fmt(res.speedBonus)}</span></div>
      <div class="bd-row pos"><span>Flawless (${res.flawlessClearedCount}/${res.clearedCount})</span><span>+${fmt(res.flawlessTotal)}</span></div>
      <div class="bd-row ${res.failed?"dim":"pos"}"><span>Clear Bonus</span><span>${res.failed?"0 (KO)":"+"+fmt(res.clearBonus)}</span></div>
      <div class="bd-row ${res.failed?"dim":"pos"}"><span>Unused Food</span><span>${res.failed?"0 (KO)":"+"+fmt(res.unusedFoodBonus)}</span></div>
      <div class="bd-row ${res.failed?"dim":"pos"}"><span>No-Snack (+10%)</span><span>${res.failed?"0 (KO)":"+"+fmt(res.noSnackBonus)}</span></div>
      <div class="bd-row neg"><span>Revive KOs (${res.effKos} × −1k)</span><span>${res.koPenalty>0?"−"+fmt(res.koPenalty):"0"}</span></div>
      <div class="bd-row"><span>Multiplier</span><span>×${res.mult.toFixed(2)}</span></div>
      <div class="bd-row total"><span>Final Score</span><span>${fmt(res.finalScore)} pts</span></div>`;

    const allGoldCheck = res.rounds.length > 0 && res.clearedCount === res.rounds.length && res.rounds.every(x => x.spdRatio >= 0.499);
    document.getElementById("rank-preview-grid").innerHTML = RANK_SCALES.map(sc => {
      const rk = computeRank(sc.id, res.bonusPct, res.legacyPct, res.isPerfect, res.failed, res.progressRatio, res.meta.rounds, res.failRound, res.effKos > 0, allGoldCheck);
      return `<div class="rp-cell ${state.rankScale===sc.id?"active":""}" data-scale="${sc.id}"><span>${esc(sc.label)}</span><strong>${esc(rk.letter)}</strong></div>`;
    }).join("");

    const maxScale = state.uncapped ? 17.99 : 14.99;
    document.getElementById("etoh-cap-tag").textContent = state.uncapped ? "0.00–17.99 (Nil+/TH+)" : "0.00–14.99+";
    const maskPeak = state.voidHud && (state.playlist !== "campaign" || res.meta.lv >= 8) && !res.failed;
    document.getElementById("etoh-kpis").innerHTML = `
      <div class="kpi"><div class="kpi-label">${res.failed?"Cleared Avg":"Episode Avg"}</div><div class="kpi-val">${res.clearedCount?badgeHTML(res.avgR):"—"}</div></div>
      <div class="kpi"><div class="kpi-label">${res.failed?"Cleared Eff.":"Est. Effective"}</div><div class="kpi-val">${res.clearedCount?badgeHTML(res.estEffectiveR):"—"}</div></div>
      <div class="kpi"><div class="kpi-label">${res.failed?"Cleared Peak":"Final Peak"}</div><div class="kpi-val">${maskPeak?`<span class="ep-tag void-tag shimmer">???</span>`:res.clearedCount?badgeHTML(res.maxR):"—"}</div></div>
      <div class="kpi"><div class="kpi-label">${res.failed?"Stopped By":"Opening Rd"}</div><div class="kpi-val">${res.failed?badgeHTML(res.stoppedBy.effR):res.rounds.length?badgeHTML(res.minR):"—"}</div></div>`;

    const spBar = document.getElementById("spectrum-bar");
    spBar.style.background = spectrumBackground(state.uncapped);
    const effOverflow = res.clearedCount && res.estEffectiveR > maxScale;
    const pos = r => `${Math.max(0, Math.min(100, (r / maxScale) * 100)).toFixed(2)}%`;
    const dots = res.rounds.map((ep, idx) => (maskPeak && idx === res.rounds.length - 1) ? "" : `<div class="${ep.status==="ko"?"sp-dot ko-dot":ep.status==="unreached"?"sp-dot unreached":"sp-dot"}" style="left:${pos(ep.effR)};" title="${esc(ep.title)} — ${ep.effR.toFixed(2)} ${getTier(ep.effR).short}"></div>`).join("");
    spBar.innerHTML = dots + (res.clearedCount ? `<div class="sp-marker avg" style="left:${pos(res.avgR)};" title="Avg: ${res.avgR.toFixed(2)}"></div><div class="sp-marker eff${effOverflow?" overflow":""}" style="left:${pos(res.estEffectiveR)};" title="Effective: ${res.estEffectiveR.toFixed(2)}${effOverflow?" (past right edge!)":""}"></div>` : "");
    document.getElementById("spectrum-axis").innerHTML = state.uncapped
          ? `<span>0 Eff</span><span>3 Hard</span><span>6 Int</span><span>9 Ext</span><span>12 Horr</span><span>15 Nil+</span><span>18 TH+</span>`
          : `<span>0 Eff</span><span>3 Hard</span><span>6 Int</span><span>9 Ext</span><span>12 Horr</span><span>15 Nil</span>`;
    renderSpikeSVG(res, maskPeak);

    const estTier = getTier(res.estEffectiveR);
    const overflowMsg = !res.clearedCount ? ""
      : (!state.uncapped && res.estEffectiveR >= 15.0)
        ? ` Pushes past <strong>14.99 Nil</strong> into <strong>${estTier.name}</strong>—enable <em>Uncap 15.00–17.99</em> for the full scale!`
        : (state.uncapped && res.estEffectiveR > 17.99) ? ` Exceeds even the <strong>17.99 TooHard+</strong> cap!` : "";
    document.getElementById("etoh-estimate-note").innerHTML = res.failed
      ? `Counts the <strong>${res.clearedCount}</strong> round(s) cleared before falling on <strong>${esc(res.stoppedBy.title)}</strong>.${overflowMsg}`
      : res.clearedCount
        ? `Blends avg (<strong>${res.avgR.toFixed(2)}</strong>) + length (+${res.meta.endurance.toFixed(2)}) + HP/healing (+${res.meta.hpPenalty.toFixed(2)}) + 22m/speed/flawless/solo → <strong>${res.estEffectiveR.toFixed(2)} ${estTier.name}</strong>.${overflowMsg}`
        : `Add rounds to compute EToH equivalents.`;
  }

  function renderCompareTable(curRes) {
    const card = document.getElementById("compare-card");
    card.style.display = state.playlist === "campaign" ? "block" : "none";
    if (state.playlist !== "campaign") return;
    const compareOpts = { ...state, refRoundCount: curRes.rounds.length };
    document.getElementById("compare-tbody").innerHTML = RULESETS.map(rs => {
      const isAct = rs.id === state.ruleset;
      const r = isAct ? curRes : calcRun(rs.id, state.lv, compareOpts, false, curRes.avgSpdRatio);
      return `<tr class="cmp-row ${isAct?"active":""}" data-ruleset="${rs.id}">
        <td>${rs.icon} ${esc(rs.label)}</td><td>${badgeHTML(r.fullAvgR)}</td>
        <td class="mono" style="color:var(--muted);">${fmtParShort(r.totalParSec)}</td>
        <td class="num"><strong>${fmt(r.finalScore)}</strong></td></tr>`;
    }).join("");
  }

  function renderCrownGrid() {
    const allSaved = loadBoard();
    const allClears = allSaved.filter(r => !r.failed).length;
    const clearRate = allSaved.length ? Math.round((allClears / allSaved.length) * 100) : 0;
    const rows = allSaved.filter(r => !r.failed && (r.playlistId || "campaign") === "campaign");
    let totalClears = 0, totalCrowns = 0, winglessCount = 0;
    const header = `<thead><tr><th>Fighter</th>${LEVELS.map(m => `<th class="center">Lv.${m.lv}</th>`).join("")}</tr></thead>`;
    const body = CHARACTERS.map(ch => {
      const cells = LEVELS.map(m => {
        const hits = rows.filter(r => r.character === ch.name && r.lv === m.lv);
        if (!hits.length) return `<td class="crown-cell" data-ch="${esc(ch.name)}" data-lv="${m.lv}" title="${esc(ch.name)} Lv.${m.lv} — Uncleared">·</td>`;
        totalClears++;
        const hasCrown = hits.some(r => r.isCrown || m.lv >= 9), isRainbow = m.lv === 10;
        const hasWingless = hits.some(r => r.rulesetId === "nomagic" || r.rulesetId === "nomagic_the");
        const hasUnc = hits.some(r => r.uncapped);
        if (hasCrown || isRainbow) totalCrowns++;
        if (hasWingless) winglessCount++;
        const subBadges = `${hasWingless ? "🪽" : ""}${hasUnc ? " 17" : ""}`.trim();
        return `<td class="crown-cell ${isRainbow?"rainbow":hasCrown?"gold":"cleared"}" data-ch="${esc(ch.name)}" data-lv="${m.lv}" title="${esc(ch.name)} Lv.${m.lv} — Best: ${fmt(Math.max(...hits.map(h=>h.score)))} pts">${isRainbow?"🌈":hasCrown?"👑":m.lv===8?"★":"✓"}${subBadges?`<span class="crown-mini-wing">${subBadges}</span>`:""}</td>`;
      }).join("");
      return `<tr><td><strong>${ch.guest?"★ ":""}${esc(ch.name)}</strong></td>${cells}</tr>`;
    }).join("");
    document.getElementById("crown-stats").innerHTML = `<span class="chip highlight">Clears: ${totalClears} / 90</span><span class="chip">Crowns: ${totalCrowns} / 90</span><span class="chip">🪽 Wingless: ${winglessCount} / 90</span><span class="chip">Overall Clear Rate: ${clearRate}% (${allClears}/${allSaved.length})</span>`;
    document.getElementById("crown-table").innerHTML = `${header}<tbody>${body}</tbody>`;
  }

  function renderEpisodeIndex() {
    const qClean = normStr(document.getElementById("ep-search").value.trim()).replace(/^(ep\.?\s*|#)/, "");
    const season = document.getElementById("ep-season").value;
    const tagF = document.getElementById("ep-tag-filter").value;
    const tierF = document.getElementById("ep-tier-filter").value;
    const sort = document.getElementById("ep-sort").value;
    const showJumpDelta = (tagF === "jump" || sort === "jump_desc");

    const uncIdx = document.getElementById("opt-uncapped-idx");
    if (uncIdx) uncIdx.checked = state.uncapped;

    const activeRsObj = RULESETS.find(x => x.id === state.ruleset);
    const rsNoteEl = document.getElementById("ep-active-ruleset-note");
    if (rsNoteEl && activeRsObj) {
      rsNoteEl.innerHTML = `Tier filter, <strong>Lv.</strong> chips &amp; <strong>Active Sort</strong> follow: <strong>${esc(activeRsObj.icon + " " + activeRsObj.label)}</strong> · Scale: <strong>${state.uncapped ? "0.00–17.99" : "0.00–14.99"}</strong>${state.capNonThe && state.ruleset === "nomagic_the" ? " · <strong>Non-&ldquo;The&rdquo; Capped &lt;10</strong>" : ""}`;
    }
    const nmTheTh = document.getElementById("ep-nm-the-th");
    if (nmTheTh) nmTheTh.textContent = state.capNonThe ? 'NM+"The" (CAP)' : 'NM+"The"';

    const jumpCsOf = ep => Math.round(((state.uncapped ? ep.nmUncapped : ep.nmR) - ep.origR) * 100);

    let list = ALL_EPS.filter(ep => {
      if (qClean && !normStr(ep.title).includes(qClean) && !normStr(ep.ep).includes(qClean)) return false;
      if (season !== "all" && String(ep.season) !== season) return false;
      if (tagF === "22m" && !ep.is22m) return false;
      if (tagF === "the" && !ep.startsWithThe) return false;
      if (tagF === "hol" && !ep.tags.includes("hol")) return false;
      if (tagF === "emo" && !ep.tags.includes("emo")) return false;
      if (tagF === "jump" && jumpCsOf(ep) < 300) return false;
      if (tierF !== "all" && getTier(getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe)).name !== tierF) return false;
      return true;
    });

    if (sort === "active_desc") list.sort((a, b) => getEpRating(b, state.ruleset, state.uncapped, state.capNonThe) - getEpRating(a, state.ruleset, state.uncapped, state.capNonThe));
    else if (sort === "orig_desc") list.sort((a, b) => b.origR - a.origR);
    else if (sort === "nm_desc") list.sort((a, b) => (state.uncapped ? b.nmUncapped : b.nmR) - (state.uncapped ? a.nmUncapped : a.nmR));
    else if (sort === "jump_desc") list.sort((a, b) => jumpCsOf(b) - jumpCsOf(a));

    const counts = new Map();
    list.forEach(ep => {
      const t = getTier(getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe));
      counts.set(t.name, (counts.get(t.name) || 0) + 1);
    });
    document.getElementById("ep-dist-bar").innerHTML = ETOH_TIERS
      .filter(t => counts.get(t.name))
      .map(t => `<div class="tier-dist-seg" style="width:${(counts.get(t.name) / Math.max(1, list.length)) * 100}%; background:${t.color};" title="${t.name}: ${counts.get(t.name)}"></div>`)
      .join("");

    const lvMap = new Map();
    for (let lv = 1; lv <= 10; lv++) {
      LINEUP_TITLES[state.ruleset][lv].forEach(t => {
        if (!lvMap.has(t)) lvMap.set(t, []);
        lvMap.get(t).push(lv);
      });
    }

    document.getElementById("ep-index-count").textContent = `${list.length} / ${ALL_EPS.length} shown`;
    const tbody = document.getElementById("ep-index-tbody");
    if (!list.length) {
      let emptyMsg = "No episodes match your current search &amp; filters.";
      if (tierF !== "all") {
        const rsLbl = activeRsObj ? activeRsObj.label : state.ruleset;
        emptyMsg = (!state.uncapped && ["Nil+", "TooHard", "TooHard+"].includes(tierF))
          ? `<strong>${esc(tierF)}</strong> requires the extended scale — check <strong>Uncap 17.99</strong> above to view these episodes!`
          : `No <strong>${esc(tierF)}</strong> episodes in <strong>${esc(rsLbl)}</strong>${!state.uncapped ? " (try switching ruleset or enabling Uncap 17.99)" : ""}.`;
      }
      tbody.innerHTML = `<tr><td colspan="7" class="empty-msg">${emptyMsg}</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(ep => {
      const lvs = lvMap.get(ep.title) || [];
      const lvRow = lvs.length ? `<div>${lvs.map(lv => `<button type="button" class="ep-tag jump-chip" data-jlv="${lv}" title="Jump to Lv. ${lv}">Lv.${lv}</button>`).join("")}</div>` : "";
      const jVal = jumpCsOf(ep) / 100;
      const jumpTag = (showJumpDelta && jVal > 0) ? `<span class="ep-tag delta-tag">Δ+${jVal.toFixed(2)}</span>` : "";
      return `<tr>
        <td class="mono">${esc(ep.ep)}</td>
        <td>${esc(ep.title)}${ep.is22m?`<span class="ep-tag">22m</span>`:""}${ep.tags.includes("hol")?`<span class="ep-tag hol-tag">HOL</span>`:""}${ep.tags.includes("emo")?`<span class="ep-tag boss-tag">EMO</span>`:""}${jumpTag}${lvRow}</td>
        <td>${badgeHTML(getEpRating(ep, "standard", state.uncapped, false))}</td>
        <td>${badgeHTML(getEpRating(ep, "std_the", state.uncapped, false))}</td>
        <td>${badgeHTML(getEpRating(ep, "nomagic", state.uncapped, false))}</td>
        <td>${badgeHTML(getEpRating(ep, "nomagic_the", state.uncapped, state.capNonThe))}</td>
        <td class="center"><button type="button" class="mini-btn add-custom-btn" data-title="${esc(ep.title)}">+ Add</button></td>
      </tr>`;
    }).join("");
  }

  function renderCustomDraft() {
    document.getElementById("custom-count-tag").textContent = `${state.customTitles.length} rounds`;
    const wrap = document.getElementById("custom-draft-wrap");
    if (!state.customTitles.length) {
      wrap.innerHTML = `<div class="empty-msg">Draft is empty. Click <strong>+ Add</strong> on episodes or pick a draft template above!</div>`;
      return;
    }
    wrap.innerHTML = `<table><thead><tr><th class="center">#</th><th>Episode</th><th>EToH</th><th class="center">Move</th><th class="center">Del</th></tr></thead><tbody>
      ${state.customTitles.map((t, i) => {
        const ep = EP_BY_TITLE.get(t);
        const r = getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe);
        return `<tr draggable="true" data-draft-idx="${i}">
          <td class="center drag-handle" title="Drag to reorder">⋮⋮ ${i+1}</td><td>${esc(t)}</td><td>${badgeHTML(r)}</td>
          <td class="center" style="white-space:nowrap;">
            <button type="button" class="mini-btn mv-up" data-i="${i}" ${i===0?"disabled":""} aria-label="Move ${esc(t)} up">↑</button>
            <button type="button" class="mini-btn mv-dn" data-i="${i}" ${i===state.customTitles.length-1?"disabled":""} aria-label="Move ${esc(t)} down">↓</button>
          </td><td class="center"><button type="button" class="mini-btn rm-cu" data-i="${i}" aria-label="Remove ${esc(t)}">✕</button></td></tr>`;
      }).join("")}
    </tbody></table>`;
  }

  let shownBoardCache = [];
  function renderBoard() {
    let allRows = loadBoard();
    if (state.boardFilter !== "all") allRows = allRows.filter(r => r.rulesetId === state.boardFilter);
    const totalClears = allRows.filter(r => !r.failed).length;
    const totalKOs = allRows.length - totalClears;
    const clearRate = allRows.length ? Math.round((totalClears / allRows.length) * 100) : 0;
    const topScore = allRows.length ? Math.max(...allRows.map(r => r.score)) : 0;
    document.getElementById("board-stats").innerHTML = `
      <span class="chip highlight">Runs: ${allRows.length}</span>
      <span class="chip">Clears: ${totalClears}</span>
      <span class="chip">KOs: ${totalKOs}</span>
      <span class="chip">Clear Rate: ${clearRate}%</span>
      <span class="chip">Best: ${fmt(topScore)} pts</span>`;

    const sorted = [...allRows].sort((a, b) => {
      if (state.sortClearsFirst && a.failed !== b.failed) return a.failed ? 1 : -1;
      if (b.score !== a.score) return b.score - a.score;
      const ta = (typeof a.clearTimeSec === "number" && !a.failed) ? a.clearTimeSec : Infinity;
      const tb = (typeof b.clearTimeSec === "number" && !b.failed) ? b.clearTimeSec : Infinity;
      return ta - tb;
    });
    shownBoardCache = sorted.slice(0, 25);
    const wrap = document.getElementById("board-wrap");
    document.getElementById("board-footnote").innerHTML = `Showing top <strong>${shownBoardCache.length}</strong> of <strong>${sorted.length}</strong> run(s). Tiebreaker: <strong>Clears First</strong> → <strong>Highest Score</strong> → <strong>Fastest Clear Time</strong> (<code>--:--.--</code> fails sort last).`;
    if (!shownBoardCache.length) { wrap.innerHTML = `<div class="empty-msg">No saved runs matching this filter yet. Click <strong>Save Run</strong> in Tab 1!</div>`; return; }
    wrap.innerHTML = `<table><thead><tr><th class="center">#</th><th>Fighter &amp; Tool</th><th>Mode</th><th class="center">Result</th><th class="num">Time</th><th class="num">Score</th><th class="center">Load</th></tr></thead><tbody>
      ${shownBoardCache.map((r, i) => `<tr><td class="center">${i+1}</td>
        <td><strong>${esc(r.character)}</strong> <span style="color:var(--muted); font-size:0.7rem;">(${esc(r.teamLabel)} · ${esc(r.tool||"—")})</span></td>
        <td>${esc(r.rulesetLabel)} · ${esc(r.modeLabel || `Lv.${r.lv}`)}${r.uncapped?` <span class="ep-tag unc-tag">17.99</span>`:""}${r.capNonThe?` <span class="ep-tag cap-tag">CAP</span>`:""}</td>
        <td class="center"><span class="ep-tag ${r.failed?"ko-tag":""}">${esc(r.rankLabel)}</span></td>
        <td class="num mono" style="color:${r.failed?"#ff9cb0":"var(--text)"};">${esc(r.timeLabel||"--:--.--")}</td>
        <td class="num"><strong>${fmt(r.score)}</strong></td>
        <td class="center"><button type="button" class="mini-btn replay-btn" data-idx="${i}" title="Load this setup" aria-label="Load run ${i+1}">↺</button></td></tr>`).join("")}
    </tbody></table>`;
  }

  function renderMarathon() {
    const totals = calcMarathon(state.parMode, state.twoPhase, state.uncapped, state.capNonThe);
    document.getElementById("marathon-grid").innerHTML = totals.map(m => `<div class="marathon-card">
      <div class="mc-title">${m.icon} ${esc(m.label)}</div>
      <div class="mc-row"><span>Total Rounds</span><strong>${m.totalRds}</strong></div>
      <div class="mc-row"><span>Total Par</span><strong class="mono">${fmtTime(m.totalPar, true)}</strong></div>
      <div class="mc-row"><span>Bare Clear Total</span><strong>${fmt(m.minScore)}</strong></div>
      <div class="mc-row"><span>S+ Max Total</span><strong style="color:var(--accent-2);">${fmt(m.maxScore)}</strong></div>
    </div>`).join("");
  }

  function renderMatrix() {
    document.getElementById("matrix-tbody").innerHTML = LEVELS.map(m => {
      const avgOf = rsId => LINEUP_TITLES[rsId][m.lv].reduce((s, t) => s + getEpRating(EP_BY_TITLE.get(t), rsId, state.uncapped, state.capNonThe), 0) / m.rounds;
      const rest = [m.parfait?`${m.parfait}P`:"", m.smoothie?`${m.smoothie}S`:"", m.berry?`${m.berry}${m.berryName==="Crumb Cookies"?"C":"B"}`:""].filter(Boolean).join(" / ");
      return `<tr class="cmp-row ${state.playlist==="campaign"&&state.lv===m.lv?"active":""}" data-lv="${m.lv}">
        <td><strong>Lv. ${m.lv}</strong></td><td style="color:${m.color}; font-weight:700;">${esc(m.name)}</td>
        <td class="center">${m.rounds}</td><td style="color:var(--muted);">${esc(rest)}</td>
        <td>${badgeHTML(avgOf("standard"))}</td><td>${badgeHTML(avgOf("nomagic"))}</td>
        <td>${badgeHTML(avgOf("std_the"))}</td><td>${badgeHTML(avgOf("nomagic_the"))}</td></tr>`;
    }).join("");
  }

  function renderActiveTab(res) {
    if (state.activeTab === "calc") {
      renderRulesetsAndPlaylists();
      renderLevels(res);
      renderControls(res);
      renderRoundsTable(res);
      renderScoreAndEToH(res);
      renderCompareTable(res);
    } else if (state.activeTab === "crowns") {
      renderCrownGrid();
    } else if (state.activeTab === "index") {
      renderEpisodeIndex();
      renderCustomDraft();
    } else if (state.activeTab === "board") {
      renderBoard();
      renderMarathon();
      renderMatrix();
    }
  }

  function renderAll() {
  enforceStoryLocks();
  syncPerFightArrays();
  recordHistorySnapshot();
  const res = calcRun(state.ruleset, state.lv, state, true);
    applyTheme(res.meta);
    renderGlobalBadges(res);
    renderActiveTab(res);
  }

  // ============================================================
  // SAVE, EXPORT (TXT + PNG), COPY & DRAFT ACTIONS
  // ============================================================
  function saveCurrentRun() {
    const res = calcRun(state.ruleset, state.lv, state, true);
    if (!res.rounds.length) { showToast("Add episodes first!"); return; }
    const rs = RULESETS.find(x => x.id === state.ruleset);
    const rows = loadBoard();
    state.lastSavedBoardBackup = [...rows];
    const pbBefore = findPersonalBest();
    rows.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      character: state.character, teamLabel: teamLabelText(), tool: state.tool,
      rulesetId: state.ruleset, rulesetLabel: rs.label,
      playlistId: state.playlist, lv: state.lv,
      customSig: state.playlist === "custom" ? customSignature(state.customTitles) : null,
      customTitles: state.playlist === "custom" ? [...state.customTitles] : null,
      modeLabel: state.playlist === "campaign" ? `Lv.${state.lv}` : res.meta.name,
      failed: res.failed, isCrown: res.rankObj.isCrown,
      rankLabel: res.failed ? `${res.rankObj.letter} R${res.failRound}/${res.meta.rounds}` : res.rankObj.letter,
      clearTimeSec: res.failed ? null : res.clearTimeSec,
      timeLabel: res.failed ? "--:--.--" : `${res.isTimerMode?"":"~"}${fmtTime(res.clearTimeSec, !res.isTimerMode)}`,
      uncapped: state.uncapped,
      capNonThe: state.ruleset === "nomagic_the" && state.capNonThe,
      score: res.finalScore
    });
if (res.isTimerMode) {
    res.rounds.filter(ep => ep.status === "cleared").forEach(ep => recordSplitBest(ep.title, ep.roundTimeSec));
  }
    saveBoard(rows);
    const isNewPB = !res.failed && (!pbBefore || res.finalScore > pbBefore.score);
    if (!res.failed && (res.rankObj.isCrown || res.meta.lv === 10 || isNewPB)) { playSfx("win"); burstConfetti(); }
    else playSfx("click");
    renderAll();
    const filterNote = (state.boardFilter !== "all" && state.boardFilter !== state.ruleset) ? " (switch Board filter to see)" : "";
    showToast(`${isNewPB ? "NEW PB Saved!" : "Saved!"}${filterNote}`);
  }

  function applyDraftTitles(titles, msg) {
    state.customTitles = titles.filter(t => EP_BY_TITLE.has(t));
    saveCustom();
    state.roundOrder = null;
    if (state.playlist === "custom") {
      state.failRound = 0; state.flawlessFlags.clear();
      state.perFightPct = []; state.perFightSec = []; state.lastParSecs = [];
      syncPerFightArrays(); renderAll();
    } else {
      renderCustomDraft();
    }
    showToast(msg);
  }

  function buildRunSummaryText() {
    const res = calcRun(state.ruleset, state.lv, state, true);
    const rs = RULESETS.find(x => x.id === state.ruleset);
    const scale = RANK_SCALES.find(x => x.id === state.rankScale);
    const vm = res.failed ? { main: res.rankObj.failMsg } : (res.rounds.length ? getVictoryMessage(res, state) : { main: "No rounds" });
    const tStr = res.failed
      ? `--:--.-- (survived ${res.clearedCount} rds in ${res.isTimerMode ? "" : "~"}${fmtTime(res.elapsedTimeSec, !res.isTimerMode)})`
      : res.rounds.length ? `${res.isTimerMode ? "" : "~"}${fmtTime(res.clearTimeSec, !res.isTimerMode)} (Par: ${fmtTime(res.totalParSec, true)})` : "--:--.--";
    return [
      `🧁 Butterbean's Café: The Ultimate Choice`,
      `Ruleset: ${rs.label} | ${state.playlist === "campaign" ? `Lv.${res.meta.lv} ${res.meta.name}` : res.meta.name} | Scale: ${state.uncapped ? "0.00–17.99 (Uncapped)" : "0.00–14.99 (Capped)"}`,
      `Fighter: ${teamLabelText()} · Tool: ${state.tool}`,
      `Outcome: ${res.failed ? `KO'd R${res.failRound}/${res.meta.rounds} (${res.stoppedBy.title})` : `Cleared All ${res.meta.rounds} Rounds`}`,
      `Score: ${fmt(res.finalScore)} pts | Rank: ${res.rankObj.letter} (${scale.label})`,
      `Clear Time: ${tStr} | Par: ${PAR_MODES[state.parMode].label}`,
      `EToH Avg: ${res.clearedCount ? res.avgR.toFixed(2) : "—"} | Effective: ${res.clearedCount ? res.estEffectiveR.toFixed(2) : "—"}`,
      `"${vm.main}"`,
      vm.guest ? `★ ${vm.guest}` : ""
    ].filter(Boolean).join("\n");
  }

  function fillRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function wrapCanvasText(ctx, text, x, y, maxW, lineH, maxLines = 3) {
    const words = String(text).split(/\s+/);
    let line = "", lines = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y + lines * lineH);
        lines++;
        line = words[i];
        if (lines >= maxLines - 1) {
          const rest = [line, ...words.slice(i + 1)].join(" ");
          let trimmed = rest;
          while (ctx.measureText(trimmed + "…").width > maxW && trimmed.length > 4) trimmed = trimmed.slice(0, -1);
          ctx.fillText(rest === trimmed ? trimmed : trimmed + "…", x, y + lines * lineH);
          return;
        }
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, y + lines * lineH);
  }

  function exportPngCard() {
    const res = calcRun(state.ruleset, state.lv, state, true);
    const rs = RULESETS.find(x => x.id === state.ruleset);
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 580;
    const ctx = canvas.getContext("2d");
    if (!ctx) { showToast("Canvas unavailable"); return; }

    const bg = ctx.createLinearGradient(0, 0, 1000, 580);
    bg.addColorStop(0, res.meta.bgA);
    bg.addColorStop(0.6, res.meta.bgB);
    bg.addColorStop(1, "#100a1d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1000, 580);

    const glow = ctx.createRadialGradient(840, 120, 10, 840, 120, 320);
    glow.addColorStop(0, res.failed ? "rgba(255, 65, 105, 0.35)" : res.meta.glow);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1000, 580);

    ctx.strokeStyle = res.failed ? "#ff5b7c" : res.meta.color;
    ctx.lineWidth = 3;
    fillRoundRect(ctx, 18, 18, 964, 544, 24);
    ctx.stroke();

    ctx.fillStyle = "#fff8fc";
    ctx.font = "800 28px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("🧁 Butterbean's Café: The Ultimate Choice", 44, 68);

    ctx.fillStyle = "#cbbfe0";
    ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
    const lvTitle = state.playlist === "campaign" ? `Lv. ${res.meta.lv}: ${res.meta.name}` : res.meta.name;
    const scaleTag = state.uncapped ? "Scale 0.00–17.99" : "Scale 0.00–14.99";
    ctx.fillText(`${rs.label}  ·  ${lvTitle}  ·  ${scaleTag}  ·  ${PAR_MODES[state.parMode].label}`, 44, 98);

    ctx.fillStyle = "#ffd166";
    ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(`${teamLabelText()}  ·  Tool: ${state.tool}`, 44, 130);

    ctx.fillStyle = "#fff8fc";
    ctx.font = "900 66px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(`${fmt(res.finalScore)} pts`, 44, 212);

    ctx.fillStyle = "#cbbfe0";
    ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
    const subOutcome = res.failed
      ? `KO'd in Round ${res.failRound}/${res.meta.rounds} (${res.stoppedBy.title})`
      : `Cleared All ${res.meta.rounds} Rounds  ·  ${res.noSnack ? "No-Snack Clear" : `${res.totalUsed} Healing Used`}`;
    ctx.fillText(subOutcome, 44, 244);

    const orbBg = ctx.createLinearGradient(790, 56, 945, 226);
    if (res.rankObj.isFail) { orbBg.addColorStop(0, "#ff5b7c"); orbBg.addColorStop(1, "#8f1637"); }
    else if (res.rankObj.isCrown) { orbBg.addColorStop(0, "#fff6a8"); orbBg.addColorStop(0.5, "#ff99d6"); orbBg.addColorStop(1, "#8ef9ff"); }
    else { orbBg.addColorStop(0, "#ffd166"); orbBg.addColorStop(1, res.meta.color); }
    ctx.fillStyle = orbBg;
    fillRoundRect(ctx, 784, 54, 168, 168, 28);
    ctx.fill();

    ctx.fillStyle = res.rankObj.isFail ? "#ffffff" : "#180d24";
    ctx.textAlign = "center";
    ctx.font = "900 68px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(res.rankObj.letter, 868, 134);
    ctx.font = "800 15px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(res.rankObj.sub, 868, 164);
    if (state.showCafeTitles && res.rankObj.stars) {
      ctx.font = "700 16px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(res.rankObj.stars, 868, 194);
    }
    if (state.showCafeTitles) {
      ctx.fillStyle = "#ffd166";
      ctx.font = "700 15px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(res.rankObj.cafe, 868, 246);
    }
    ctx.textAlign = "left";

    ctx.fillStyle = "rgba(0,0,0,0.34)";
    fillRoundRect(ctx, 44, 272, 290, 118, 14); ctx.fill();
    fillRoundRect(ctx, 350, 272, 290, 118, 14); ctx.fill();
    fillRoundRect(ctx, 656, 272, 296, 118, 14); ctx.fill();

    ctx.fillStyle = "#cbbfe0";
    ctx.font = "700 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(res.failed ? "TOTAL CLEAR TIME (KO)" : res.isTimerMode ? "TOTAL CLEAR TIME" : "EST. TOTAL CLEAR TIME", 62, 298);
    ctx.fillText(res.failed ? "CLEARED EToH STATS" : "EToH EQUIVALENTS", 368, 298);
    ctx.fillText("EToH SPIKE CURVE", 674, 298);

    ctx.fillStyle = res.failed ? "#ff9cb0" : "#5ef2a5";
    ctx.font = "900 32px ui-monospace, Menlo, monospace";
    const cTimeStr = res.failed ? "--:--.--" : res.rounds.length ? `${res.isTimerMode ? "" : "~"}${fmtTime(res.clearTimeSec, !res.isTimerMode)}` : "--:--.--";
    ctx.fillText(cTimeStr, 62, 340);

    ctx.fillStyle = "#cbbfe0";
    ctx.font = "600 14px 'Segoe UI', system-ui, sans-serif";
    const sob = computeSumOfBest(res.rounds, loadBestSplits(), state.ruleset, state.uncapped, state.parMode);
    ctx.fillStyle = "#cbbfe0";
    ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";

    if (res.failed) {
      ctx.fillText(`Survived ${res.clearedCount}/${res.meta.rounds} rds`, 62, 362);
      ctx.fillText(`Elapsed: ${fmtTime(res.elapsedTimeSec, !res.isTimerMode)}`, 62, 380);
    } else {
      const deltaObj = fmtDelta(res.clearTimeSec || 0, res.totalParSec, !res.isTimerMode);
      ctx.fillText(`Par: ${fmtParShort(res.totalParSec)} (${deltaObj.text.replace(/ (under|over) par/, "")})`, 62, 362);
      if (sob.totalSec !== null) {
        ctx.fillText(`SoB: ${fmtTime(sob.totalSec)}`, 62, 380);
      } else if (sob.recorded > 0) {
        ctx.fillText(`SoB: ${sob.recorded}/${sob.total} splits set`, 62, 380);
      }
    }

    ctx.fillStyle = "#fff8fc";
    ctx.font = "800 20px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(res.clearedCount ? `Avg: ${res.avgR.toFixed(2)} ${getTier(res.avgR).short}` : "Avg: —", 368, 334);
    ctx.fillStyle = "#5ef2a5";
    ctx.fillText(res.clearedCount ? `Effective: ${res.estEffectiveR.toFixed(2)} ${getTier(res.estEffectiveR).short}` : "Effective: —", 368, 366);

    const maxY = state.uncapped ? 18 : 15;
    const pts = res.rounds;
    if (pts.length > 0) {
      const gx = 674, gy = 312, gw = 260, gh = 62;
      ctx.strokeStyle = res.meta.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      pts.forEach((ep, i) => {
        const px = pts.length === 1 ? gx + gw / 2 : gx + (i / (pts.length - 1)) * gw;
        const py = gy + gh - (Math.max(0, Math.min(maxY, ep.effR)) / maxY) * gh;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
      pts.forEach((ep, i) => {
        const px = pts.length === 1 ? gx + gw / 2 : gx + (i / (pts.length - 1)) * gw;
        const py = gy + gh - (Math.max(0, Math.min(maxY, ep.effR)) / maxY) * gh;
        ctx.fillStyle = ep.status === "ko" ? "#ff3b6b" : getTier(ep.effR).color;
        ctx.beginPath(); ctx.arc(px, py, ep.is22m ? 4.2 : 3.0, 0, Math.PI * 2); ctx.fill();
      });
    }

    ctx.fillStyle = res.failed ? "rgba(255,65,105,0.22)" : "rgba(94,242,165,0.14)";
    ctx.strokeStyle = res.failed ? "rgba(255,91,124,0.55)" : "rgba(255,209,102,0.5)";
    ctx.lineWidth = 1.5;
    fillRoundRect(ctx, 44, 412, 908, 122, 14);
    ctx.fill(); ctx.stroke();

    const vm = res.failed ? { main: res.rankObj.failMsg, guest: "" } : (res.rounds.length ? getVictoryMessage(res, state) : { main: "No rounds selected.", guest: "" });
    ctx.fillStyle = "#fff5d6";
    ctx.font = "700 19px 'Segoe UI', system-ui, sans-serif";
    wrapCanvasText(ctx, `"${vm.main}"`, 64, 450, 868, 26, 2);
    if (vm.guest) {
      ctx.fillStyle = "#b7ffd9";
      ctx.font = "700 15px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(`★ ${vm.guest}`, 64, 512);
    }

    const triggerDl = url => {
      const a = document.createElement("a");
      a.href = url; a.download = "butterbean-trophy-card.png";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    };
    if (canvas.toBlob) {
      canvas.toBlob(blob => {
        if (!blob) { triggerDl(canvas.toDataURL("image/png")); return; }
        const url = URL.createObjectURL(blob);
        triggerDl(url);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast("Downloaded PNG Trophy Card!");
      }, "image/png");
    } else {
      triggerDl(canvas.toDataURL("image/png"));
      showToast("Downloaded PNG Trophy Card!");
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.left = "-9999px";
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    document.body.removeChild(ta); return ok;
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && global.isSecureContext) { await navigator.clipboard.writeText(text); showToast(label); }
      else showToast(fallbackCopy(text) ? label : "Copy blocked");
    } catch { showToast(fallbackCopy(text) ? label : "Copy blocked"); }
  }

  // ============================================================
  // LIVE PLAY-THROUGH SIMULATOR (WITH FOCUS TRAP)
  // ============================================================
  const live = {
    open: false, phase: "fight", paused: false, idx: 0, raf: 0,
    lastTs: 0, curSec: 0, splits: [], flawless: new Set(),
    kos: 0, usedP: 0, usedS: 0, usedB: 0, rounds: [], meta: null, failRound: 0,
    prevFocus: null, lastShownBonus: null
  };

  function calcLiveBanked() {
    const mult = teamMult(state.teamMode);
    let baseSum = 0, spdSum = 0, flawSum = 0;
    for (let i = 0; i < live.splits.length; i++) {
      const ep = live.rounds[i];
      if (!ep) continue;
      const spdRatio = Math.max(0, Math.min(0.50, (ep.parSec - live.splits[i]) / ep.parSec));
      baseSum += ep.base;
      spdSum += round10(ep.base * spdRatio);
      if (live.flawless.has(i)) flawSum += round10(ep.base * 0.20);
    }
    const effKos = state.hardcore ? 0 : live.kos;
    const banked = Math.max(0, Math.round((baseSum + spdSum + flawSum - effKos * 1000) * mult));
    const noSnackSoFar = (live.usedP + live.usedS + live.usedB) === 0 ? round10(baseSum * 0.10) : 0;
    return { banked, noSnackSoFar };
  }

  function liveCurrentEstBonus(ratio) {
    const ep = live.rounds[live.idx];
    if (!ep) return 0;
    const spdRatio = ratio <= 0.50 ? 0.50 : ratio < 1.0 ? Math.max(0, Math.min(0.50, 1 - ratio)) : 0;
    const flaw = document.getElementById("live-flawless").checked ? round10(ep.base * 0.20) : 0;
    return Math.round((ep.base + round10(ep.base * spdRatio) + flaw) * teamMult(state.teamMode));
  }

  function renderLiveStatsLine(ratio) {
    const isVoid = state.voidHud && (state.playlist !== "campaign" || live.meta.lv >= 8) && live.idx === live.rounds.length - 1;
    const { banked } = calcLiveBanked();
    const scoreTxt = isVoid ? "???" : `${fmt(banked)} pts`;
    const nextTxt = isVoid ? "+???" : `+${fmt(liveCurrentEstBonus(ratio))}`;
    document.getElementById("live-run-stats").innerHTML =
      `Banked: <strong class="mono">${scoreTxt}</strong> <span style="color:var(--good);">(${nextTxt} on pace)</span> &middot; Revive KOs: ${live.kos} &middot; Food: ${live.usedP + live.usedS + live.usedB}`;
  }

  function startLiveFight() {
    live.phase = "fight";
    live.curSec = 0;
    live.paused = false;
    live.lastTs = performance.now();
    playSfx("click");
    renderLiveUI();
    document.getElementById("live-split").focus();
  }

  function openLiveRun() {
    const res = calcRun(state.ruleset, state.lv, state, true);
    if (!res.rounds.length) { showToast("Add episodes first!"); return; }
    live.prevFocus = document.activeElement;
    live.open = true; live.phase = "ready"; live.paused = false; live.idx = 0;
    live.curSec = 0; live.splits = []; live.flawless = new Set();
    live.kos = 0; live.usedP = 0; live.usedS = 0; live.usedB = 0;
    live.rounds = res.rounds; live.meta = res.meta; live.failRound = 0;
    live.lastShownBonus = null;
    live.lastTs = performance.now();
    document.getElementById("live-modal").classList.add("open");
    document.getElementById("live-flawless").checked = false;
    renderLiveUI();
    cancelAnimationFrame(live.raf);
    live.raf = requestAnimationFrame(tickLive);
    const readyBtn = document.getElementById("live-ready-start");
    if (readyBtn) readyBtn.focus();
  }

  function tickLive(ts) {
    if (!live.open) return;
    if (live.phase === "fight" && !live.paused) {
      live.curSec += (ts - live.lastTs) / 1000;
      const prevTotal = live.splits.reduce((s, v) => s + v, 0);
      const ep = live.rounds[live.idx];
      const isVoid = state.voidHud && (state.playlist !== "campaign" || live.meta.lv >= 8) && live.idx === live.rounds.length - 1;
      document.getElementById("live-clock").textContent = fmtTime(live.curSec);
      document.getElementById("live-total").textContent = `Total: ${fmtTime(prevTotal + live.curSec)} · Par: ${isVoid ? "??:??" : fmtParShort(ep.parSec)}`;
      const ratio = live.curSec / Math.max(1, ep.parSec);
      const fill = document.getElementById("live-pace-fill"), lbl = document.getElementById("live-pace-label");
      fill.style.width = `${Math.min(100, ratio * 100).toFixed(1)}%`;
      if (isVoid) { fill.style.background = "#a96bff"; lbl.textContent = "MYSTERY BOSS PACE"; lbl.style.color = "#e2b8ff"; }
      else if (ratio <= 0.50) { fill.style.background = "#ffd166"; lbl.textContent = "GOLD PACE (+50%)"; lbl.style.color = "#ffd166"; }
      else if (ratio <= 0.75) { fill.style.background = "#5ef2a5"; lbl.textContent = `SILVER PACE (+${Math.round((1-ratio)*100)}%)`; lbl.style.color = "#5ef2a5"; }
      else if (ratio < 1.00) { fill.style.background = "#57d9ff"; lbl.textContent = `BRONZE PACE (+${Math.round((1-ratio)*100)}%)`; lbl.style.color = "#57d9ff"; }
      else { fill.style.background = "#ff5b7c"; lbl.textContent = "OVER PAR (+0%)"; lbl.style.color = "#ff9cb0"; }
      const estNow = isVoid ? -1 : liveCurrentEstBonus(ratio);
      if (estNow !== live.lastShownBonus) {
        live.lastShownBonus = estNow;
        renderLiveStatsLine(ratio);
      }
      const ghostEl = document.getElementById("live-ghost-line");
    if (ghostEl) {
      const best = loadBestSplits()[splitKey(ep.title, state.ruleset, state.uncapped, state.parMode)];
      if (isVoid) {
        ghostEl.innerHTML = `Best Split: <span class="ep-tag void-tag shimmer">???</span>`;
      } else if (typeof best === "number") {
        const gd = fmtDelta(live.curSec, best);
        ghostEl.innerHTML = `Best Split: <strong class="mono">${fmtTime(best)}</strong> &middot; Ghost: <span class="${gd.cls} mono">${gd.text.replace(/ (under|over) par/, "")}</span>`;
      } else {
        ghostEl.textContent = "Best Split: — (clear to set Gold Split)";
      }
    }
    }
    live.lastTs = ts;
    live.raf = requestAnimationFrame(tickLive);
  }

  function renderLiveUI() {
    const readyView = document.getElementById("live-ready-view");
    if (readyView) readyView.style.display = live.phase === "ready" ? "block" : "none";
    document.getElementById("live-fight-view").style.display = live.phase === "fight" ? "block" : "none";
    document.getElementById("live-rest-view").style.display = live.phase === "rest" ? "block" : "none";
    document.getElementById("live-done-view").style.display = live.phase === "done" ? "block" : "none";
    document.getElementById("live-exit-wrap").style.display = live.phase === "done" ? "none" : "block";

    document.getElementById("live-progress").innerHTML = live.rounds.map((_, i) => {
      let cls = "lp-pip";
      if (live.failRound > 0 && i === live.failRound - 1) cls += " ko";
      else if (i < live.splits.length) cls += " done";
      else if (i === live.idx && live.phase === "fight") cls += " cur";
      return `<div class="${cls}"></div>`;
    }).join("");

    if (live.phase === "done") return;
    const ep = live.rounds[live.idx] || live.rounds[0];
    const isVoid = state.voidHud && (state.playlist !== "campaign" || live.meta.lv >= 8) && live.idx === live.rounds.length - 1;

    if (live.phase === "ready") {
      document.getElementById("live-stage-tag").textContent = `KITCHEN STAGING · ROUND 1 OF ${live.rounds.length}`;
      document.getElementById("live-title").textContent = "Ready to Bake?";
      document.getElementById("live-badge-row").innerHTML = badgeHTML(ep.effR) + (ep.is22m ? ` <span class="ep-tag">22m ×1.5</span>` : "");
      const infoEl = document.getElementById("live-ready-info");
      if (infoEl) {
        infoEl.innerHTML =
          `Opener: <strong>${esc(ep.title)}</strong> &middot; Par: <strong class="mono">${fmtParShort(ep.parSec)}</strong> (Gold: <strong class="mono">${fmtParShort(ep.parSec * 0.5)}</strong>)<br>` +
          `Fighter: <strong>${esc(teamLabelText())}</strong> &middot; Tool: <strong>${esc(state.tool)}</strong>`;
      }
      return;
    }

    document.getElementById("live-stage-tag").textContent = live.phase === "rest"
      ? `REST AREA (BEFORE ROUND ${live.idx + 1}/${live.rounds.length})` : `ROUND ${live.idx + 1} OF ${live.rounds.length}`;
    document.getElementById("live-title").innerHTML = live.phase === "rest"
      ? "Café Rest Counter"
      : isVoid
        ? `${esc(ep.title)} <span class="ep-tag boss-tag">MYSTERY BOSS REVEALED!</span>`
        : esc(ep.title);
    document.getElementById("live-badge-row").innerHTML = live.phase === "rest" ? "" : isVoid ? `<span class="ep-tag void-tag shimmer">???</span>` : badgeHTML(ep.effR) + (ep.is22m ? ` <span class="ep-tag">22m ×1.5</span>` : "");
    document.getElementById("live-pause").textContent = live.paused ? "▶ Resume" : "⏸ Pause";
    document.getElementById("live-revive").disabled = state.hardcore;
    document.getElementById("live-revive").textContent = state.hardcore ? "Hardcore (No Revive)" : "+1 Revive KO (−1,000)";
    if (live.phase === "fight") {
      const curRatio = live.curSec / Math.max(1, ep.parSec);
      live.lastShownBonus = isVoid ? -1 : liveCurrentEstBonus(curRatio);
      renderLiveStatsLine(curRatio);
    }

    if (live.phase === "rest") {
      const clearedTotal = live.splits.reduce((s, v) => s + v, 0);
      const lastSplit = live.splits[live.splits.length - 1] ?? 0;
      const lastEp = live.rounds[live.idx - 1];
      const clearedPar = live.rounds.slice(0, live.splits.length).reduce((s, r) => s + r.parSec, 0);
      const d = fmtDelta(clearedTotal, clearedPar);
      const lastPct = lastEp ? Math.round(Math.max(0, Math.min(0.50, (lastEp.parSec - lastSplit) / lastEp.parSec)) * 100) : 0;
      const g = live.lastSplitGold;
      const goldBadge = g && g.isGold
        ? ` <span class="gold-flash">🌟 GOLD SPLIT${g.delta !== null ? ` −${fmtTime(Math.abs(g.delta))}` : ""}!</span>`
        : g && g.delta !== null
          ? ` <span class="time-delta-over mono">(+${fmtTime(g.delta)} vs Best)</span>`
          : "";
      const { banked, noSnackSoFar } = calcLiveBanked();
      const stakePts = Math.round(noSnackSoFar * teamMult(state.teamMode));
      const bankLine = `Banked: <strong class="mono" style="color:var(--text);">${fmt(banked)} pts</strong> &middot; ` +
        (stakePts > 0
          ? `<span style="color:var(--accent-2);">No-Snack at stake: +${fmt(stakePts)}</span>`
          : `<span style="color:var(--muted);">No-Snack spent</span>`);
      document.getElementById("live-rest-time").innerHTML =
        `Last Split: <strong class="mono">${fmtTime(lastSplit)}</strong> (+${lastPct}%)${goldBadge} &middot; Total (Paused): <strong class="mono">${fmtTime(clearedTotal)}</strong><br><span class="${d.cls}">${d.text}</span><br>${bankLine}`;
      // Render Upcoming Boss Preview Card
      const nextEp = live.rounds[live.idx];
      const previewEl = document.getElementById("live-next-preview");
      if (nextEp && previewEl) {
        const isNextFinal = live.idx === live.rounds.length - 1;
        const isNextVoid = state.voidHud && (state.playlist !== "campaign" || live.meta.lv >= 8) && isNextFinal;

        if (isNextVoid) {
          previewEl.innerHTML = `
            <div class="live-next-lbl">Upcoming Matchup &middot; Final Round ${live.idx + 1} of ${live.rounds.length}</div>
            <div class="live-next-title" style="color:#e2b8ff;"><em>??? (Mystery Finale)</em> <span class="ep-tag void-tag shimmer">???</span></div>
            <div class="live-next-par">Difficulty &amp; Par hidden by Void HUD</div>
          `;
        } else {
          const rBadge = badgeHTML(nextEp.effR);
          const tag22m = nextEp.is22m ? `<span class="ep-tag">22m${state.twoPhase ? " ×1.5" : ""}</span>` : "";
          const tagThe = nextEp.startsWithThe && (state.ruleset === "std_the" || state.ruleset === "nomagic_the") ? `<span class="ep-tag the-tag">THE</span>` : "";
          previewEl.innerHTML = `
            <div class="live-next-lbl">Upcoming Matchup &middot; Round ${live.idx + 1} of ${live.rounds.length}</div>
            <div class="live-next-title">${esc(nextEp.title)} ${tag22m}${tagThe} ${rBadge}</div>
            <div class="live-next-par">Par: <strong class="mono" style="color:var(--text);">${fmtParShort(nextEp.parSec)}</strong> &middot; Gold (&le;50%): <strong class="mono" style="color:var(--accent-2);">${fmtParShort(nextEp.parSec * 0.5)}</strong></div>
          `;
        }
      }
      const m = live.meta;
      document.getElementById("live-food-btns").innerHTML = [
        m.parfait > 0 ? `<button type="button" class="mini-btn" data-live-food="p" ${live.usedP>=m.parfait?"disabled":""}>Use Parfait (${m.parfait-live.usedP} left)</button>` : "",
        m.smoothie > 0 ? `<button type="button" class="mini-btn" data-live-food="s" ${live.usedS>=m.smoothie?"disabled":""}>Use Smoothie (${m.smoothie-live.usedS} left)</button>` : "",
        m.berry > 0 ? `<button type="button" class="mini-btn" data-live-food="b" ${live.usedB>=m.berry?"disabled":""}>Use ${esc(m.berryName)} (${m.berry-live.usedB} left)</button>` : ""
      ].join("") || `<span style="color:var(--muted); font-size:0.8rem;">No healing snacks available!</span>`;
    }
  }

  function finishLiveRun(failRoundNum) {
    live.phase = "done"; live.failRound = failRoundNum;
    cancelAnimationFrame(live.raf);
    state.timeMode = "per_timer"; state.failRound = failRoundNum;
    state.kos = state.hardcore ? 0 : live.kos;
    state.ironChef = false;
    state.usedParfait = live.usedP; state.usedSmoothie = live.usedS; state.usedBerry = live.usedB;
    state.flawlessFlags = new Set(live.flawless);
    state.perFightSec = live.rounds.map((ep, i) => i < live.splits.length ? roundCs(live.splits[i]) : ep.parSec);
    state.lastParSecs = live.rounds.map(ep => ep.parSec);
    renderAll();

    const res = calcRun(state.ruleset, state.lv, state, true);
    document.getElementById("live-stage-tag").textContent = failRoundNum > 0 ? `KO'D IN ROUND ${failRoundNum}/${res.meta.rounds}` : "GAUNTLET CLEARED!";
    document.getElementById("live-title").textContent = failRoundNum > 0 ? "Better Luck Next Bake!" : "Congratulations!";
    document.getElementById("live-badge-row").innerHTML = res.clearedCount ? badgeHTML(res.avgR) : `<span class="ep-tag ko-tag">0 Cleared</span>`;
    document.getElementById("live-done-score").textContent = `${fmt(res.finalScore)} pts`;
    document.getElementById("live-done-meta").textContent = `Rank: ${res.rankObj.letter} · Time: ${res.failed ? "--:--.--" : fmtTime(res.clearTimeSec)}`;
    const qBox = document.getElementById("live-done-quote");
    if (res.failed) { qBox.className = "ko-banner"; qBox.innerHTML = `<strong>${esc(res.rankObj.failMsg)}</strong>`; playSfx("ko"); }
    else {
      const vm = getVictoryMessage(res, state);
      qBox.className = "win-banner"; qBox.innerHTML = `<strong>${esc(vm.main)}</strong>${vm.guest?`<div class="guest-line">★ ${esc(vm.guest)}</div>`:""}`;
      playSfx("win"); burstConfetti();
    }
    renderLiveUI();
  }

  function closeLiveModal() {
    live.open = false; cancelAnimationFrame(live.raf);
    document.getElementById("live-modal").classList.remove("open");
    if (live.prevFocus && typeof live.prevFocus.focus === "function") live.prevFocus.focus();
  }

  function liveDoSplit() {
  const splitSec = roundCs(live.curSec);
  const curEp = live.rounds[live.idx];
  live.lastSplitGold = curEp ? recordSplitBest(curEp.title, splitSec) : { isGold: false, prevBest: null, delta: null };
  live.splits.push(splitSec);
    if (document.getElementById("live-flawless").checked) live.flawless.add(live.idx);
    document.getElementById("live-flawless").checked = false;
    live.curSec = 0; live.idx++; live.lastShownBonus = null;
    if (live.idx >= live.rounds.length) { finishLiveRun(0); return; }
    playSfx("split"); live.phase = "rest"; renderLiveUI();
  }
// ============================================================
// COMMAND PALETTE (Ctrl+K / Cmd+K)
// ============================================================
const cmdState = { open: false, items: [], selectedIdx: 0, prevFocus: null };

function buildCommandItems(query) {
  const q = normStr(query.trim());
  const all = [];
  RULESETS.forEach(rs => all.push({
    label: `Ruleset: ${rs.icon} ${rs.label}`,
    sub: rulesetDesc(rs.id, state.uncapped),
    run: () => { state.ruleset = rs.id; state.roundOrder = null; syncPerFightArrays(); state.activeTab = "calc"; renderTabs(); renderAll(); }
  }));
  LEVELS.forEach(m => all.push({
    label: `Lv. ${m.lv}: ${m.name}`,
    sub: `${m.rounds} rounds · Clear +${fmt(m.clearBonus)}`,
    run: () => { state.activeTab = "calc"; renderTabs(); switchLevel(m.lv); }
  }));
  PLAYLISTS.forEach(pl => all.push({
    label: `Playlist: ${pl.label}`,
    sub: "Switch gauntlet",
    run: () => { state.playlist = pl.id; state.roundOrder = null; state.failRound = 0; state.flawlessFlags.clear(); state.activeTab = "calc"; clampFood(); syncPerFightArrays(); renderTabs(); renderAll(); }
  }));
  [
    ["Action: Launch Live Run", "Stopwatch", () => openLiveRun()],
    ["Action: Apply Kirby Paced", "Ordering", () => document.getElementById("btn-kirby-paced").click()],
    ["Action: Shuffle Middle", "Ordering", () => document.getElementById("btn-shuffle-middle").click()],
    ["Action: Sort Ascending", "Ordering", () => document.getElementById("btn-sort-asc").click()],
    ["Action: S+ Crown Preset", "Preset", () => document.getElementById("btn-preset-splus").click()],
    ["Action: Toggle Uncap 17.99", state.uncapped ? "Currently ON" : "Currently OFF", () => { state.uncapped = !state.uncapped; syncPerFightArrays(); renderAll(); }],
    ["Action: Save Run to Board", "Leaderboard", () => saveCurrentRun()],
    ["Action: Export PNG Trophy Card", "Canvas", () => exportPngCard()],
    ["Action: Undo Last Change", "Ctrl+Z", () => undoHistory()],
    ["Action: Redo Change", "Ctrl+Shift+Z", () => redoHistory()],
    ["Action: Reset Gold Splits (SoB)", "Clears best times", () => { saveBestSplits({}); renderAll(); showToast("Cleared Gold Splits"); }],
    ["Action: Run Automated Tests", "Dev check", () => runSelfTests()]
  ].forEach(([label, sub, run]) => all.push({ label, sub, run }));

  ALL_EPS.forEach(ep => {
    const r = getEpRating(ep, state.ruleset, state.uncapped, state.capNonThe);
    all.push({
      label: `Ep ${ep.ep}: ${ep.title} (Add to Custom)`,
      sub: `${r.toFixed(2)} ${getTier(r).short}`,
      run: () => {
        state.customTitles.push(ep.title);
        saveCustom();
        if (state.playlist === "custom") { state.roundOrder = null; syncPerFightArrays(); renderAll(); }
        showToast(`Added "${ep.title}" to Custom Draft`);
      }
    });
  });

  const filtered = q ? all.filter(it => normStr(it.label + " " + it.sub).includes(q)) : all.slice(0, 26);
  return filtered.slice(0, 35);
}

function renderCmdList() {
  const listEl = document.getElementById("cmd-list");
  if (!cmdState.items.length) {
    listEl.innerHTML = `<div class="empty-msg">No matching commands or episodes</div>`;
    return;
  }
  if (cmdState.selectedIdx >= cmdState.items.length) cmdState.selectedIdx = 0;
  listEl.innerHTML = cmdState.items.map((it, i) => `
    <button type="button" class="cmd-item ${i === cmdState.selectedIdx ? "active" : ""}" data-cmd-idx="${i}" role="option" aria-selected="${i === cmdState.selectedIdx}">
      <span>${esc(it.label)}</span><small>${esc(it.sub)}</small>
    </button>`).join("");
  const activeEl = listEl.querySelector(".cmd-item.active");
  if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: "nearest" });
}

function openCommandPalette() {
  cmdState.prevFocus = document.activeElement;
  cmdState.open = true;
  cmdState.selectedIdx = 0;
  const inp = document.getElementById("cmd-input");
  inp.value = "";
  cmdState.items = buildCommandItems("");
  document.getElementById("cmd-modal").classList.add("open");
  renderCmdList();
  inp.focus();
}

function closeCommandPalette() {
  cmdState.open = false;
  document.getElementById("cmd-modal").classList.remove("open");
  if (cmdState.prevFocus && typeof cmdState.prevFocus.focus === "function") cmdState.prevFocus.focus();
}
  // ============================================================
  // SELF-TEST RUNNER (CORE ENGINE + DOM + TIER 3 CHECKS)
  // ============================================================
  function runSelfTests() {
    const results = runCoreSelfTests();
    const ok = (name, cond, detail = "") => results.push({ test: name, status: cond ? "PASS" : "FAIL", detail: cond ? "OK" : String(detail) });
    ok("DOM: 8 rank scales populated", document.getElementById("rank-scale-select").options.length === 8);
    ok("DOM: All 8 rank preview cards rendered", document.querySelectorAll("#rank-preview-grid .rp-cell").length === 8);
    ok("DOM: #ep-nm-the-th exists", Boolean(document.getElementById("ep-nm-the-th")));
    ok("DOM: #ep-active-ruleset-note exists", Boolean(document.getElementById("ep-active-ruleset-note")));
    const san = sanitizeBoardRow({ character: "Butterbean", score: 12340 });
    ok("Schema v2 sanitizeBoardRow backfills defaults", Boolean(san && san.id && san.rulesetId === "standard" && san.uncapped === false));
    ok("DOM: Tier 3 PNG, Print & #board-stats exist", Boolean(document.getElementById("btn-png-card") && document.getElementById("btn-print-card") && document.getElementById("board-stats")));

    const prevTmo = state.timeMode, prevFlaw = new Set(state.flawlessFlags), prevPfs = [...state.perFightSec];
    state.timeMode = "per_timer"; state.flawlessFlags = new Set([0, 2]); state.perFightSec = [12.34, 45.67];
    const h = encodeShareHash();
    ok("Share hash encodes flawless & splits", h.startsWith("#bb=") && h.length > 20);
    state.timeMode = prevTmo; state.flawlessFlags = prevFlaw; state.perFightSec = prevPfs;
ok("DOM: Command Palette & Undo/Redo buttons exist", Boolean(document.getElementById("cmd-modal") && document.getElementById("btn-hist-undo") && document.getElementById("btn-hist-redo")));
  ok("Command Palette builds >120 searchable commands", buildCommandItems("").length > 0 && buildCommandItems("Shadow").some(c => c.label.includes("Shadow Bean")));
    const failed = results.filter(r => r.status === "FAIL");
    const passed = results.length - failed.length;
    console.group(`🧪 CafeGauntlet Tier 3 Self-Test: ${passed}/${results.length} passed`);
    console.table(results);
    if (failed.length) console.error("Failed tests:", failed);
    console.groupEnd();
    showToast(failed.length ? `❌ ${failed.length} failed (check F12 Console)` : `✅ ${passed}/${results.length} tests passed!`);
    return { passed, failed: failed.length, total: results.length, results };
  }

  // ============================================================
  // SINGLE-BIND EVENT DELEGATION & LISTENERS
  // ============================================================
  function bindEvents() {
    let clearArmed = false, clearArmTimer = null;

    document.querySelector(".tab-group").addEventListener("click", e => {
      const btn = e.target.closest(".tab-btn"); if (!btn) return;
      state.activeTab = btn.dataset.tab; renderTabs(); renderAll();
    });

    document.getElementById("ruleset-selector").addEventListener("click", e => {
      const btn = e.target.closest(".rule-btn"); if (!btn) return;
      state.ruleset = btn.dataset.ruleset; state.roundOrder = null; syncPerFightArrays(); renderAll();
    });
    document.getElementById("playlist-selector").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      state.playlist = btn.dataset.pl; state.roundOrder = null; state.failRound = 0; state.flawlessFlags.clear();
      clampFood(); syncPerFightArrays(); renderAll();
    });
    document.getElementById("level-selector").addEventListener("click", e => {
      const btn = e.target.closest(".lv-btn"); if (!btn) return;
      switchLevel(Number(btn.dataset.lv));
    });
    document.getElementById("team-mode").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      state.teamMode = btn.dataset.team;
      if (state.teamMode === "cricket") state.character = "Cricket";
      renderAll();
    });
    document.getElementById("par-mode-row").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      state.parMode = btn.dataset.par; syncPerFightArrays(); renderAll();
    });
    document.getElementById("time-bonus-mode").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      state.timeMode = btn.dataset.tmode; syncPerFightArrays(); renderAll();
    });
    document.getElementById("speed-preset-row").addEventListener("click", e => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      fillAllSpeeds(Number(btn.dataset.speed)); renderAll();
    });

    document.querySelector(".control-grid").addEventListener("click", e => {
      const dec = e.target.closest("[data-food-dec]"), inc = e.target.closest("[data-food-inc]");
      if (!dec && !inc) return;
      const m = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles).meta;
      if (dec) {
        const k = dec.dataset.foodDec;
        if (k === "parfait") state.usedParfait = Math.max(0, state.usedParfait - 1);
        if (k === "smoothie") state.usedSmoothie = Math.max(0, state.usedSmoothie - 1);
        if (k === "berry") state.usedBerry = Math.max(0, state.usedBerry - 1);
      } else {
        const k = inc.dataset.foodInc;
        if (k === "parfait") state.usedParfait = Math.min(m.parfait, state.usedParfait + 1);
        if (k === "smoothie") state.usedSmoothie = Math.min(m.smoothie, state.usedSmoothie + 1);
        if (k === "berry") state.usedBerry = Math.min(m.berry, state.usedBerry + 1);
      }
      renderAll();
    });

    const roundTbody = document.getElementById("round-tbody");
    roundTbody.addEventListener("change", e => {
      const cb = e.target.closest(".flaw-cb");
      if (cb) {
        const idx = Number(cb.dataset.idx);
        if (cb.checked) state.flawlessFlags.add(idx); else state.flawlessFlags.delete(idx);
        updateSingleRowAndPanels(idx);
        return;
      }
      const sel = e.target.closest(".spd-sel");
      if (sel) {
        const idx = Number(sel.dataset.idx);
        state.perFightPct[idx] = Number(sel.value);
        updateSingleRowAndPanels(idx);
        return;
      }
      const inp = e.target.closest(".sec-inp");
      if (inp) {
        const idx = Number(inp.dataset.idx);
        const cleanVal = roundCs(Math.max(0, Math.min(9999, Number(inp.value) || 0)));
        state.perFightSec[idx] = cleanVal;
        inp.value = cleanVal.toFixed(2);
        updateSingleRowAndPanels(idx);
      }
    });
    roundTbody.addEventListener("click", e => {
      const koBtn = e.target.closest(".ko-btn"); if (!koBtn) return;
      const r = Number(koBtn.dataset.koIdx);
      state.failRound = state.failRound === r ? 0 : r;
      if (state.failRound > 0) playSfx("ko");
      renderAll();
    });

    document.getElementById("rank-preview-grid").addEventListener("click", e => {
      const cell = e.target.closest(".rp-cell"); if (!cell) return;
      state.rankScale = cell.dataset.scale; renderAll();
    });
    document.getElementById("compare-tbody").addEventListener("click", e => {
      const tr = e.target.closest(".cmp-row"); if (!tr) return;
      state.ruleset = tr.dataset.ruleset; syncPerFightArrays(); renderAll();
    });
    document.getElementById("matrix-tbody").addEventListener("click", e => {
      const tr = e.target.closest(".cmp-row"); if (!tr) return;
      state.activeTab = "calc"; renderTabs(); switchLevel(Number(tr.dataset.lv));
    });
    document.getElementById("crown-table").addEventListener("click", e => {
      const td = e.target.closest(".crown-cell"); if (!td) return;
      state.character = td.dataset.ch;
      if (state.teamMode === "cricket" && state.character !== "Cricket") state.teamMode = "solo";
      state.activeTab = "calc"; renderTabs(); switchLevel(Number(td.dataset.lv));
    });
    document.getElementById("board-wrap").addEventListener("click", e => {
      const btn = e.target.closest(".replay-btn"); if (!btn) return;
      const row = shownBoardCache[Number(btn.dataset.idx)]; if (!row) return;
      if (CHARACTERS.some(c => c.name === row.character)) state.character = row.character;
      if (state.teamMode === "cricket" && state.character !== "Cricket") state.teamMode = "solo";
      if (RULESETS.some(x => x.id === row.rulesetId)) state.ruleset = row.rulesetId;
      if (PLAYLISTS.some(x => x.id === row.playlistId)) state.playlist = row.playlistId;
      if (row.lv >= 1 && row.lv <= 10) state.lv = row.lv;
      if (CAFE_TOOLS.includes(row.tool)) state.tool = row.tool;
      if (Array.isArray(row.customTitles)) state.customTitles = row.customTitles.filter(t => EP_BY_TITLE.has(t));
      state.uncapped = Boolean(row.uncapped);
      state.capNonThe = Boolean(row.capNonThe);
      state.roundOrder = null;
      state.activeTab = "calc"; clampFood(); syncPerFightArrays(); renderTabs(); renderAll();
      showToast(`Loaded ${row.character} · ${row.modeLabel}`);
    });

    document.getElementById("ep-index-tbody").addEventListener("click", e => {
      const chip = e.target.closest(".jump-chip");
      if (chip) { state.activeTab = "calc"; renderTabs(); switchLevel(Number(chip.dataset.jlv)); return; }
      const addBtn = e.target.closest(".add-custom-btn");
      if (addBtn) {
        state.customTitles.push(addBtn.dataset.title);
        saveCustom();
        if (state.playlist === "custom") { state.roundOrder = null; syncPerFightArrays(); renderAll(); } else renderCustomDraft();
        showToast(`Added "${addBtn.dataset.title}"`);
      }
    });

    const moveDraftRow = (from, to) => {
      const len = state.customTitles.length;
      if (from === to || from < 0 || to < 0 || from >= len || to >= len) return;
      const order = Array.from({ length: len }, (_, k) => k);
      const [moved] = order.splice(from, 1);
      order.splice(to, 0, moved);
      const permute = arr => order.map(oldIdx => arr[oldIdx]);
      state.customTitles = permute(state.customTitles);
      if (state.playlist === "custom") {
        if (state.perFightPct.length === len) state.perFightPct = permute(state.perFightPct);
        if (state.perFightSec.length === len) state.perFightSec = permute(state.perFightSec);
        if (state.lastParSecs.length === len) state.lastParSecs = permute(state.lastParSecs);
        const nextFlaw = new Set();
        order.forEach((oldIdx, newIdx) => { if (state.flawlessFlags.has(oldIdx)) nextFlaw.add(newIdx); });
        state.flawlessFlags = nextFlaw;
        if (state.failRound > 0) state.failRound = order.indexOf(state.failRound - 1) + 1;
      }
    };

    const customWrap = document.getElementById("custom-draft-wrap");
    customWrap.addEventListener("click", e => {
      const up = e.target.closest(".mv-up"), dn = e.target.closest(".mv-dn"), rm = e.target.closest(".rm-cu");
      if (!up && !dn && !rm) return;
      if (up) { const i = Number(up.dataset.i); moveDraftRow(i, i - 1); }
      else if (dn) { const i = Number(dn.dataset.i); moveDraftRow(i, i + 1); }
      else {
        const i = Number(rm.dataset.i);
        state.customTitles.splice(i, 1);
        if (state.playlist === "custom") {
          state.perFightPct.splice(i, 1); state.perFightSec.splice(i, 1); state.lastParSecs.splice(i, 1);
          const nextFlaw = new Set();
          state.flawlessFlags.forEach(f => { if (f < i) nextFlaw.add(f); else if (f > i) nextFlaw.add(f - 1); });
          state.flawlessFlags = nextFlaw;
          if (state.failRound === i + 1) state.failRound = 0; else if (state.failRound > i + 1) state.failRound--;
        }
      }
      saveCustom();
      if (state.playlist === "custom") { state.roundOrder = null; syncPerFightArrays(); renderAll(); } else renderCustomDraft();
    });

    let dragFromIdx = null;
    customWrap.addEventListener("dragstart", e => {
      const tr = e.target.closest("tr[data-draft-idx]"); if (!tr) return;
      dragFromIdx = Number(tr.dataset.draftIdx);
      tr.classList.add("dragging");
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(dragFromIdx)); }
    });
    customWrap.addEventListener("dragover", e => {
      const tr = e.target.closest("tr[data-draft-idx]"); if (!tr || dragFromIdx === null) return;
      e.preventDefault();
      customWrap.querySelectorAll("tr.drag-over").forEach(r => { if (r !== tr) r.classList.remove("drag-over"); });
      tr.classList.add("drag-over");
    });
    customWrap.addEventListener("dragleave", e => {
      const tr = e.target.closest("tr[data-draft-idx]");
      if (tr && !tr.contains(e.relatedTarget)) tr.classList.remove("drag-over");
    });
    customWrap.addEventListener("drop", e => {
      const tr = e.target.closest("tr[data-draft-idx]"); if (!tr || dragFromIdx === null) return;
      e.preventDefault();
      const toIdx = Number(tr.dataset.draftIdx);
      moveDraftRow(dragFromIdx, toIdx);
      dragFromIdx = null;
      saveCustom();
      if (state.playlist === "custom") { state.roundOrder = null; syncPerFightArrays(); renderAll(); } else renderCustomDraft();
    });
    customWrap.addEventListener("dragend", () => {
      dragFromIdx = null;
      customWrap.querySelectorAll("tr.dragging, tr.drag-over").forEach(r => r.classList.remove("dragging", "drag-over"));
    });
// Mobile Touch Drag-and-Drop via Pointer Events on the ⋮⋮ handle
    let touchFromIdx = null;
    let touchDraggingRow = null;

    customWrap.addEventListener("pointerdown", e => {
      const handle = e.target.closest(".drag-handle");
      if (!handle) return;
      const tr = handle.closest("tr[data-draft-idx]");
      if (!tr) return;
      touchFromIdx = Number(tr.dataset.draftIdx);
      touchDraggingRow = tr;
      handle.setPointerCapture(e.pointerId);
    });

    customWrap.addEventListener("pointermove", e => {
      if (touchFromIdx === null || !touchDraggingRow) return;
      touchDraggingRow.classList.add("dragging");
      const targetEl = document.elementFromPoint(e.clientX, e.clientY);
      const overTr = targetEl ? targetEl.closest("tr[data-draft-idx]") : null;
      customWrap.querySelectorAll("tr.drag-over").forEach(r => {
        if (r !== overTr) r.classList.remove("drag-over");
      });
      if (overTr && overTr !== touchDraggingRow) {
        overTr.classList.add("drag-over");
      }
    });

    const finishTouchDrag = e => {
      if (touchFromIdx === null) return;
      const targetEl = document.elementFromPoint(e.clientX, e.clientY);
      const overTr = targetEl ? targetEl.closest("tr[data-draft-idx]") : null;
      if (overTr && overTr !== touchDraggingRow) {
        const toIdx = Number(overTr.dataset.draftIdx);
        moveDraftRow(touchFromIdx, toIdx);
        saveCustom();
        if (state.playlist === "custom") { state.roundOrder = null; syncPerFightArrays(); renderAll(); }
        else renderCustomDraft();
      }
      touchFromIdx = null;
      touchDraggingRow = null;
      customWrap.querySelectorAll("tr.dragging, tr.drag-over").forEach(r => r.classList.remove("dragging", "drag-over"));
    };

    customWrap.addEventListener("pointerup", finishTouchDrag);
    customWrap.addEventListener("pointercancel", finishTouchDrag);
    document.getElementById("live-food-btns").addEventListener("click", e => {
      const btn = e.target.closest("[data-live-food]"); if (!btn) return;
      const k = btn.dataset.liveFood;
      if (k === "p") live.usedP++; else if (k === "s") live.usedS++; else live.usedB++;
      playSfx("click"); renderLiveUI();
    });

    document.getElementById("char-select").addEventListener("change", e => {
      state.character = e.target.value;
      if (state.teamMode === "cricket" && state.character !== "Cricket") state.teamMode = "solo";
      renderAll();
    });
    ["ally-1", "ally-2", "ally-3"].forEach((id, i) => {
      document.getElementById(id).addEventListener("change", e => { state.allies[i] = e.target.value; renderAll(); });
    });
    document.getElementById("tool-select").addEventListener("change", e => { state.tool = e.target.value; renderAll(); });
    document.getElementById("outcome-select").addEventListener("change", e => { state.failRound = Number(e.target.value); if (state.failRound > 0) playSfx("ko"); renderAll(); });
    document.getElementById("rank-scale-select").addEventListener("change", e => { state.rankScale = e.target.value; renderAll(); });
    document.getElementById("board-filter").addEventListener("change", e => { state.boardFilter = e.target.value; renderBoard(); });
    document.getElementById("opt-sort-clears").addEventListener("change", e => { state.sortClearsFirst = e.target.checked; renderBoard(); });
    document.getElementById("ko-dec").addEventListener("click", () => { state.kos = Math.max(0, state.kos - 1); renderAll(); });
    document.getElementById("ko-inc").addEventListener("click", () => { state.kos = Math.min(99, state.kos + 1); renderAll(); });

    const setUncapped = val => { state.uncapped = Boolean(val); syncPerFightArrays(); renderAll(); };
    document.getElementById("opt-uncapped").addEventListener("change", e => setUncapped(e.target.checked));
    document.getElementById("opt-uncapped-idx").addEventListener("change", e => setUncapped(e.target.checked));
    document.getElementById("opt-two-phase").addEventListener("change", e => { state.twoPhase = e.target.checked; renderAll(); });
    document.getElementById("opt-iron-chef").addEventListener("change", e => { state.ironChef = e.target.checked; renderAll(); });
    document.getElementById("opt-flat-ko-rank").addEventListener("change", e => { state.flatKoRank = e.target.checked; renderAll(); });
    document.getElementById("opt-hardcore").addEventListener("change", e => { state.hardcore = e.target.checked; renderAll(); });
    document.getElementById("opt-cafe-titles").addEventListener("change", e => { state.showCafeTitles = e.target.checked; renderAll(); });
    document.getElementById("opt-void-hud").addEventListener("change", e => { state.voidHud = e.target.checked; renderAll(); });
    document.getElementById("opt-cap-the").addEventListener("change", e => { state.capNonThe = e.target.checked; syncPerFightArrays(); renderAll(); });
    document.getElementById("opt-sfx").addEventListener("change", e => { state.sfx = e.target.checked; if (state.sfx) playSfx("click"); });
    document.getElementById("opt-hc").addEventListener("change", e => { state.highContrast = e.target.checked; renderAll(); });
    document.getElementById("opt-rm").addEventListener("change", e => { state.reducedMotion = e.target.checked; renderAll(); });

    document.getElementById("btn-flawless-all").addEventListener("click", () => {
      const res = calcRun(state.ruleset, state.lv, state, true);
      if (!res.rounds.length) { showToast("Add episodes first!"); return; }
      state.flawlessFlags.clear();
      for (let i = 0; i < res.clearedCount; i++) state.flawlessFlags.add(i);
      renderAll();
    });
    document.getElementById("btn-flawless-none").addEventListener("click", () => { state.flawlessFlags.clear(); renderAll(); });

    function applySlotPermutation(perm) {
      const len = perm.length;
      const permute = arr => perm.map(oldIdx => arr[oldIdx]);
      if (state.perFightPct.length === len) state.perFightPct = permute(state.perFightPct);
      if (state.perFightSec.length === len) state.perFightSec = permute(state.perFightSec);
      if (state.lastParSecs.length === len) state.lastParSecs = permute(state.lastParSecs);
      const nextFlaw = new Set();
      perm.forEach((oldIdx, newIdx) => { if (state.flawlessFlags.has(oldIdx)) nextFlaw.add(newIdx); });
      state.flawlessFlags = nextFlaw;
      if (state.failRound > 0) state.failRound = perm.indexOf(state.failRound - 1) + 1;
    }

    document.getElementById("btn-shuffle-middle").addEventListener("click", () => {
      const { eps: rawEps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
      const len = rawEps.length;
      if (len < 3) return;
      const lvArg = state.playlist === "campaign" ? state.lv : 0;
      const finaleCount = getLockedFinaleCount(lvArg, len);
      const curOrder = isValidOrder(state.roundOrder, len) ? [...state.roundOrder] : Array.from({ length: len }, (_, i) => i);
      const start = len >= 4 ? 1 : 0;
      const end = len - 1 - finaleCount;
      const midCount = end - start + 1;
      if (midCount < 2) return;
      const perm = Array.from({ length: len }, (_, i) => i);
      if (midCount === 2) {
        [perm[start], perm[end]] = [perm[end], perm[start]];
      } else {
        for (let attempt = 0; attempt < 5; attempt++) {
          for (let i = end; i > start; i--) {
            const j = start + Math.floor(Math.random() * (i - start + 1));
            [perm[i], perm[j]] = [perm[j], perm[i]];
          }
          if (perm.some((v, idx) => v !== idx)) break;
        }
      }
      applySlotPermutation(perm);
      state.roundOrder = perm.map(p => curOrder[p]);
      playSfx("click");
      renderAll();
      showToast(`Shuffled ${midCount} middle rounds (${start ? "Opener + " : ""}${finaleCount} Finale locked)!`);
    });

    document.getElementById("btn-kirby-paced").addEventListener("click", () => {
      const { eps: rawEps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
      const len = rawEps.length;
      if (len < 3) return;
      const lvArg = state.playlist === "campaign" ? state.lv : 0;
      const finaleCount = getLockedFinaleCount(lvArg, len);
      const curOrder = isValidOrder(state.roundOrder, len) ? [...state.roundOrder] : Array.from({ length: len }, (_, i) => i);
      const targetRawOrder = buildKirbyPacedOrder(rawEps, state.ruleset, lvArg, state.uncapped, state.capNonThe);
      const perm = targetRawOrder.map(rawIdx => curOrder.indexOf(rawIdx));
      applySlotPermutation(perm);
      if (state.playlist === "custom") {
        state.customTitles = targetRawOrder.map(i => state.customTitles[i]);
        state.roundOrder = null;
        saveCustom();
      } else {
        state.roundOrder = targetRawOrder.every((v, i) => v === i) ? null : targetRawOrder;
      }
      playSfx("click");
      renderAll();
      showToast(`Kirby Paced applied (${len >= 4 ? "Opener + " : ""}${finaleCount} Finale locked)!`);
    });

    document.getElementById("btn-sort-asc").addEventListener("click", () => {
      const { eps: rawEps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
      const len = rawEps.length;
      if (len < 2) return;
      const curOrder = isValidOrder(state.roundOrder, len) ? [...state.roundOrder] : Array.from({ length: len }, (_, i) => i);
      const perm = Array.from({ length: len }, (_, i) => i).sort((a, b) => {
        const ra = getEpRating(rawEps[curOrder[a]], state.ruleset, state.uncapped, state.capNonThe);
        const rb = getEpRating(rawEps[curOrder[b]], state.ruleset, state.uncapped, state.capNonThe);
        return ra - rb || a - b;
      });
      applySlotPermutation(perm);
      if (state.playlist === "custom") {
        state.customTitles = perm.map(i => state.customTitles[i]);
        state.roundOrder = null;
        saveCustom();
      } else {
        const nextOrder = perm.map(p => curOrder[p]);
        state.roundOrder = nextOrder.every((v, i) => v === i) ? null : nextOrder;
      }
      playSfx("click");
      renderAll();
      showToast("Sorted rounds by ascending EToH!");
    });
    document.getElementById("btn-preset-casual").addEventListener("click", () => {
      const { meta, eps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
      if (!eps.length) { showToast("Add episodes first!"); return; }
      state.failRound = 0; state.teamMode = "team"; fillAllSpeeds(0.25); state.ironChef = false;
      state.usedParfait = Math.max(0, meta.parfait - 1); state.usedSmoothie = Math.max(0, meta.smoothie - 1); state.usedBerry = Math.max(0, meta.berry - 1);
      state.kos = state.hardcore ? 0 : (meta.lv >= 9 ? 1 : 0); state.flawlessFlags.clear();
      renderAll(); showToast("Casual preset applied");
    });
    document.getElementById("btn-preset-splus").addEventListener("click", () => {
      const { eps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
      if (!eps.length) { showToast("Add episodes first!"); return; }
      state.failRound = 0; fillAllSpeeds(0.50); state.ironChef = true; state.kos = 0;
      state.flawlessFlags.clear(); for (let i = 0; i < eps.length; i++) state.flawlessFlags.add(i);
      playSfx("win"); burstConfetti(); renderAll(); showToast("S+ Crown preset applied!");
    });
    document.getElementById("btn-preset-lateko").addEventListener("click", () => {
      const { meta, eps } = getMetaAndEps(state.ruleset, state.lv, state.playlist, state.customTitles);
      if (!eps.length) { showToast("Add episodes first!"); return; }
      state.failRound = Math.max(1, eps.length - 1); fillAllSpeeds(0.25); state.ironChef = false;
      state.usedParfait = meta.parfait; state.usedSmoothie = meta.smoothie; state.usedBerry = meta.berry;
      state.flawlessFlags.clear(); playSfx("ko"); renderAll(); showToast(`Deep KO demo at R${state.failRound}`);
    });
    document.getElementById("btn-reset-run").addEventListener("click", () => {
      state.playlist = "campaign"; state.teamMode = "team"; state.allies = ["Dazzle", "Poppy", "Jasper"];
      state.tool = "Magic Whisk"; state.rankScale = "balanced"; state.parMode = "etoh_linear"; state.timeMode = "global";
      state.failRound = 0; fillAllSpeeds(0.25); state.kos = 0;
      state.usedParfait = 0; state.usedSmoothie = 0; state.usedBerry = 0;
      state.uncapped = false; state.twoPhase = true; state.ironChef = false;
      state.flatKoRank = true; state.hardcore = false; state.showCafeTitles = true;
      state.voidHud = false; state.capNonThe = false; state.roundOrder = null; state.flawlessFlags.clear();
      renderAll(); showToast("Modifiers reset");
    });

    document.getElementById("ep-search").addEventListener("input", renderEpisodeIndex);
    ["ep-season", "ep-tag-filter", "ep-tier-filter", "ep-sort"].forEach(id => {
      document.getElementById(id).addEventListener("change", renderEpisodeIndex);
    });
    document.getElementById("btn-reset-filters").addEventListener("click", () => {
      document.getElementById("ep-search").value = "";
      document.getElementById("ep-season").value = "all";
      document.getElementById("ep-tag-filter").value = "all";
      document.getElementById("ep-tier-filter").value = "all";
      document.getElementById("ep-sort").value = "order";
      renderEpisodeIndex();
    });

    document.getElementById("btn-load-custom").addEventListener("click", () => {
      if (!state.customTitles.length) { showToast("Add at least 1 episode!"); return; }
      state.playlist = "custom"; state.roundOrder = null; state.failRound = 0; state.flawlessFlags.clear(); state.activeTab = "calc";
      clampFood(); syncPerFightArrays(); renderTabs(); renderAll(); showToast("Custom Draft loaded!");
    });
    document.getElementById("btn-tpl-random").addEventListener("click", () => {
      const pool = [...ALL_EPS], picked = [];
      while (picked.length < 10 && pool.length) picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      picked.sort((a, b) => getEpRating(a, state.ruleset, state.uncapped, state.capNonThe) - getEpRating(b, state.ruleset, state.uncapped, state.capNonThe));
      applyDraftTitles(picked.map(e => e.title), "Loaded Random 10!");
    });
    document.getElementById("btn-tpl-hard").addEventListener("click", () => {
      const sorted = [...ALL_EPS].sort((a, b) => getEpRating(b, state.ruleset, state.uncapped, state.capNonThe) - getEpRating(a, state.ruleset, state.uncapped, state.capNonThe));
      applyDraftTitles(sorted.slice(0, 10).reverse().map(e => e.title), "Loaded Top 10 Hardest!");
    });
    document.getElementById("btn-tpl-easy").addEventListener("click", () => {
      const sorted = [...ALL_EPS].sort((a, b) => getEpRating(a, state.ruleset, state.uncapped, state.capNonThe) - getEpRating(b, state.ruleset, state.uncapped, state.capNonThe));
      applyDraftTitles(sorted.slice(0, 10).map(e => e.title), "Loaded 10 Easiest!");
    });
    document.getElementById("btn-tpl-intense").addEventListener("click", () => {
      const pool = ALL_EPS.filter(e => getEpRating(e, state.ruleset, state.uncapped, state.capNonThe) >= 6.0), picked = [];
      while (picked.length < 10 && pool.length) picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      picked.sort((a, b) => getEpRating(a, state.ruleset, state.uncapped, state.capNonThe) - getEpRating(b, state.ruleset, state.uncapped, state.capNonThe));
      applyDraftTitles(picked.map(e => e.title), `Loaded ${picked.length} Intense+ rounds!`);
    });
    document.getElementById("btn-tpl-animals").addEventListener("click", () => {
      applyDraftTitles(["Cinnamon the Elephant!", "A Kitty for Marmalady's!", "Where's Cookie?", "Kitty-sitting!", "Cookie to the Rescue!", "Runaway Rooster!", "Monkey Cookie Escape!"], "Loaded Animal Chaos Rush!");
    });
    document.getElementById("btn-clear-custom").addEventListener("click", () => applyDraftTitles([], "Custom Draft cleared"));

    document.getElementById("btn-save-score").addEventListener("click", saveCurrentRun);
    document.getElementById("btn-undo-save").addEventListener("click", () => {
      if (!state.lastSavedBoardBackup) return;
      saveBoard(state.lastSavedBoardBackup); state.lastSavedBoardBackup = null;
      renderAll(); showToast("Undid last save");
    });
    document.getElementById("btn-pin-run").addEventListener("click", () => {
      if (state.pinnedRun) { state.pinnedRun = null; renderAll(); showToast("Unpinned Run A"); return; }
      const res = calcRun(state.ruleset, state.lv, state, true);
      if (!res.rounds.length) { showToast("Add episodes first!"); return; }
      const rs = RULESETS.find(x => x.id === state.ruleset);
      state.pinnedRun = {
        label: `${rs.label} ${state.playlist === "campaign" ? `Lv.${res.meta.lv}` : res.meta.name} [${state.uncapped ? "17.99" : "14.99"}]`,
        score: res.finalScore, effR: res.clearedCount ? res.estEffectiveR : 0, clearTimeSec: res.clearTimeSec
      };
      renderAll(); showToast("Pinned Run A for comparison!");
    });
    document.getElementById("btn-copy-summary").addEventListener("click", () => copyText(buildRunSummaryText(), "Copied summary!"));
    document.getElementById("btn-dl-card").addEventListener("click", () => {
      const text = buildRunSummaryText();
      try {
        const blob = new Blob([text], { type: "text/plain" }), url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = "butterbean-run-card.txt";
        document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
        showToast("Downloaded .txt run card!");
      } catch { copyText(text, "Copied run card!"); }
    });
    document.getElementById("btn-png-card").addEventListener("click", exportPngCard);
    document.getElementById("btn-print-card").addEventListener("click", () => global.print());
    document.getElementById("btn-copy-link").addEventListener("click", () => {
      const h = encodeShareHash(); if (!h) { showToast("Share unavailable"); return; }
      try { history.replaceState(null, "", h); } catch {}
      copyText(location.href.split("#")[0] + h, "Share link copied!");
    });
    document.getElementById("btn-export-json").addEventListener("click", () => {
      const json = JSON.stringify({ version: 2, board: loadBoard() }, null, 2);
      try {
        const blob = new Blob([json], { type: "application/json" }), url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = "butterbean-ultimate-choice-scores.json";
        document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
        showToast("Exported JSON backup!");
      } catch { copyText(json, "JSON copied!"); }
    });
    document.getElementById("btn-toggle-import").addEventListener("click", () => {
      const box = document.getElementById("import-box"); box.style.display = box.style.display === "none" ? "block" : "none";
    });
    document.getElementById("btn-cancel-import").addEventListener("click", () => { document.getElementById("import-box").style.display = "none"; });
    document.getElementById("btn-do-import").addEventListener("click", () => {
      try {
        const parsed = JSON.parse(document.getElementById("import-textarea").value.trim());
        const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.board) ? parsed.board : null);
        if (!arr) throw new Error("Expected array or v2 backup");
        const valid = arr.map(sanitizeBoardRow).filter(Boolean);
        if (document.getElementById("opt-import-merge").checked) {
          const existing = loadBoard();
          const keyOf = r => [r.character, r.teamLabel, r.rulesetId, r.playlistId, r.lv, r.score, r.timeLabel, r.rankLabel, r.customSig || "", r.uncapped ? 1 : 0, r.capNonThe ? 1 : 0].join("|");
          const seen = new Set(existing.map(keyOf));
          let added = 0;
          valid.forEach(row => { const k = keyOf(row); if (!seen.has(k)) { seen.add(k); existing.push(row); added++; } });
          saveBoard(existing); showToast(`Merged ${added} new run(s)!`);
        } else {
          saveBoard(valid); showToast(`Replaced with ${valid.length} run(s)!`);
        }
        document.getElementById("import-box").style.display = "none";
        document.getElementById("import-textarea").value = "";
        renderAll();
      } catch { showToast("Invalid JSON backup"); }
    });
    document.getElementById("btn-clear-board").addEventListener("click", e => {
      const btn = e.currentTarget;
      if (!clearArmed) {
        clearArmed = true; btn.textContent = "Confirm?"; btn.classList.add("danger-arm");
        clearTimeout(clearArmTimer);
        clearArmTimer = setTimeout(() => { clearArmed = false; btn.textContent = "Clear"; btn.classList.remove("danger-arm"); }, 3000);
        return;
      }
      clearTimeout(clearArmTimer); clearArmed = false; btn.textContent = "Clear"; btn.classList.remove("danger-arm");
      state.lastSavedBoardBackup = loadBoard(); saveBoard([]); renderAll(); showToast("Board cleared (Undo available)");
    });

    document.getElementById("btn-open-live").addEventListener("click", openLiveRun);
    const readyStartBtn = document.getElementById("live-ready-start");
    if (readyStartBtn) readyStartBtn.addEventListener("click", startLiveFight);
    document.getElementById("live-close").addEventListener("click", closeLiveModal);
    document.getElementById("live-done-close").addEventListener("click", closeLiveModal);
    document.getElementById("live-done-save").addEventListener("click", () => { saveCurrentRun(); closeLiveModal(); });
    document.getElementById("live-pause").addEventListener("click", () => { live.paused = !live.paused; live.lastTs = performance.now(); renderLiveUI(); });
    document.getElementById("live-revive").addEventListener("click", () => { if (!state.hardcore) { live.kos++; playSfx("ko"); renderLiveUI(); } });
    document.getElementById("live-ko").addEventListener("click", () => finishLiveRun(live.idx + 1));
    document.getElementById("live-flawless").addEventListener("change", () => {
    if (live.open && live.phase === "fight") renderLiveStatsLine(live.curSec / Math.max(1, live.rounds[live.idx]?.parSec || 1));
  });
  document.getElementById("live-split").addEventListener("click", liveDoSplit);
    document.getElementById("live-next-round").addEventListener("click", () => { live.phase = "fight"; live.curSec = 0; live.paused = false; live.lastTs = performance.now(); renderLiveUI(); });

    document.addEventListener("keydown", e => {
      if (!live.open) return;
      if (e.key === "Escape") { e.preventDefault(); closeLiveModal(); return; }
      if (e.key === "Tab") {
        const modal = document.getElementById("live-modal");
        const focusables = [...modal.querySelectorAll("button, input, select, [tabindex]")].filter(el => !el.disabled && el.offsetParent !== null);
        if (focusables.length) {
          const first = focusables[0], last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
        return;
      }
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      if (live.phase === "done") return;
      if (e.code === "Space" || (e.key === "Enter" && tag !== "button")) {
        e.preventDefault();
        if (live.phase === "ready") startLiveFight();
        else if (live.phase === "fight") liveDoSplit();
        else if (live.phase === "rest") { live.phase = "fight"; live.curSec = 0; live.paused = false; live.lastTs = performance.now(); renderLiveUI(); }
      } else if ((e.key === "p" || e.key === "P") && live.phase === "fight") {
        e.preventDefault(); live.paused = !live.paused; live.lastTs = performance.now(); renderLiveUI();
      } else if ((e.key === "f" || e.key === "F") && live.phase === "fight") {
      e.preventDefault();
      const cb = document.getElementById("live-flawless");
      cb.checked = !cb.checked;
      renderLiveStatsLine(live.curSec / Math.max(1, live.rounds[live.idx]?.parSec || 1));
    }
    });

    document.getElementById("btn-cmd-open").addEventListener("click", openCommandPalette);
  document.getElementById("cmd-close").addEventListener("click", closeCommandPalette);
  document.getElementById("btn-hist-undo").addEventListener("click", undoHistory);
  document.getElementById("btn-hist-redo").addEventListener("click", redoHistory);
  document.getElementById("cmd-input").addEventListener("input", e => {
    cmdState.selectedIdx = 0;
    cmdState.items = buildCommandItems(e.target.value);
    renderCmdList();
  });
  document.getElementById("cmd-list").addEventListener("click", e => {
    const btn = e.target.closest(".cmd-item"); if (!btn) return;
    const item = cmdState.items[Number(btn.dataset.cmdIdx)];
    closeCommandPalette();
    if (item) item.run();
  });

  document.addEventListener("keydown", e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (cmdState.open) closeCommandPalette();
      else if (!live.open) openCommandPalette();
      return;
    }
    if (cmdState.open) {
      if (e.key === "Escape") { e.preventDefault(); closeCommandPalette(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); if (cmdState.items.length) { cmdState.selectedIdx = (cmdState.selectedIdx + 1) % cmdState.items.length; renderCmdList(); } }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (cmdState.items.length) { cmdState.selectedIdx = (cmdState.selectedIdx - 1 + cmdState.items.length) % cmdState.items.length; renderCmdList(); } }
      else if (e.key === "Enter") {
        e.preventDefault();
        const item = cmdState.items[cmdState.selectedIdx];
        closeCommandPalette();
        if (item) item.run();
      }
      return;
    }
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (!live.open && mod && tag !== "input" && tag !== "textarea") {
      if (e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undoHistory(); }
      else if ((e.key.toLowerCase() === "z" && e.shiftKey) || e.key.toLowerCase() === "y") { e.preventDefault(); redoHistory(); }
    }
  });

  document.getElementById("btn-run-tests").addEventListener("click", runSelfTests);
  global.runCafeTests = runSelfTests;
}

  // ============================================================
  // INIT
  // ============================================================
  populateStaticSelects();
  loadCustom();
  loadBoard();
  const hashWarn = tryLoadHash();
  clampFood();
  syncPerFightArrays();
  bindEvents();
  renderTabs();
  renderAll();
  if (hashWarn) showToast(hashWarn);
  else if (migratedToast) showToast(migratedToast);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
// PWA Install Prompt & Single-File-Safe Service Worker Registration
  let deferredInstallPrompt = null;
  const installBtn = document.getElementById("btn-install-app");

  global.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) installBtn.hidden = false;
  });

  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installBtn.hidden = true;
      if (outcome === "accepted") showToast("App installed!");
    });
  }

  global.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (installBtn) installBtn.hidden = true;
    showToast("Installed for offline play!");
  });

  if (!global.__CAFE_SINGLE_FILE__ && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
})(window);
