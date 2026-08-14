/* ============================================================================
   GUESS THE SONG — Game Engine
   Modes: audio / video / pictures  •  Tiers: easy / medium / hard
   100 progressive levels per (mode × tier). 6 options per level, 3 lives.
   Auth + progress: localStorage-backed; drop-in Firebase in future/firebase.
   ========================================================================== */

"use strict";

/* ------------------------------ Constants ------------------------------ */
const LEVELS = 100;
const OPTIONS = 6;
const LIVES = 3;
const LETTERS = ["A", "B", "C", "D", "E", "F"];
const LS_ACCOUNTS = "gtsg_accounts";
const LS_SESSION = "gtsg_session";
const MODES = ["audio", "video", "pictures"];
const TIERS = ["easy", "medium", "hard"];

/* ------------------------------ Melodies ------------------------------- */
const MELODIES = {
  twinkle: "C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 " +
            "G3 C4 D4 E4 F4 G4 G4 A4 A4 A4 G4 A4 B4 C5",
  birthday: "G4 G4 A4 G4 C5 B4 * G4 G4 A4 G4 D5 C5 * " +
            "G4 G4 G5 E5 C5 B4 A4 F5 F5 E5 C5 D5 C5",
  jingle: "E4 E4 E4 * E4 E4 E4 * E4 G4 C4 D4 E4 * " +
          "F4 F4 F4 F4 F4 E4 E4 E4 E4 D4 D4 E4 D4 G4",
  london: "G4 G4 A4 G4 F4 F4 E4 * G4 G4 A4 G4 F4 F4 E4 * " +
          "A4 A4 B4 A4 G4 F4 G4 G4 E4",
  row: "C4 C4 C4 D4 E4 E4 * D4 E4 F4 G4 G4 C5 * " +
       "C4 G4 G4 G4 E4 E4 E4 * C4 C4 G4 G4 E4 E4 C4",
  mary: "E4 D4 C4 D4 E4 E4 E4 * D4 D4 D4 * E4 G4 G4 * " +
        "E4 D4 C4 D4 E4 E4 E4 E4 D4 D4 E4 D4 C4",
  ode: "E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 * " +
       "E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4",
  fur: "E5 D#5 E5 D#5 E5 B4 D5 C5 A4 * C4 E4 A4 B4 * E4 G#4 B4 C5 * " +
       "E5 D#5 E5 D#5 E5 B4 D5 C5 A4 * C4 E4 A4 B4 * E4 C5 B4 A4",
  canon: "F4 * G4 * A4 * F4 * C5 A4 * G4 * F4 * E4 * F4 * G4 * A4 G4 F4 D4",
};

const NOTE_RE = /^([A-G])([#b]?)(\d)/;
const NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function parseNote(n) {
  const m = NOTE_RE.exec(n || "");
  if (!m) return null;
  let pc = Number(m[3]) * 12 + 12 + NOTE_PC[m[1]];
  if (m[2] === "#") pc += 1;
  if (m[2] === "b") pc -= 1;
  return 440 * Math.pow(2, (pc - 69) / 12);
}

function melodyFreqs(song, secs) {
  const series = (MELODIES[song.melody] || MELODIES.twinkle).trim().split(/\s+/);
  const freqs = series.map(parseNote).filter(Boolean);
  const count = Math.max(1, Math.round(secs * 1.7));
  return freqs.slice(0, count);
}

/* ------------------------- Web Audio playback --------------------------- */
let ACTX = null;
function ctx() {
  if (!ACTX) ACTX = new (window.AudioContext || window.webkitAudioContext)();
  if (ACTX.state === "suspended") ACTX.resume();
  return ACTX;
}

function playMelody(song, secs, onDone) {
  const freqs = melodyFreqs(song, secs);
  if (!freqs.length) { if (onDone) onDone(); return 0; }
  const c = ctx();
  const t0 = c.currentTime + 0.03;
  const step = 0.32;
  freqs.forEach((f, i) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "triangle";
    osc.frequency.value = f;
    const at = t0 + i * step;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    osc.connect(gain); gain.connect(c.destination);
    osc.start(at); osc.stop(at + 0.32);
  });
  const totalMs = Math.min(freqs.length * step * 1000 + 300, 60000);
  if (onDone) setTimeout(onDone, totalMs);
  return totalMs;
}

/* --- Real audio files (assets/audio/<language>/<id>.mp3) ------------------ */
// Drop <song-id>.mp3 into assets/audio/<language>/ and the game picks it up
// automatically. An explicit song.audio field in songs.json overrides it.
function audioFile(song) {
  return song.audio || ("assets/audio/" + String(song.language || "").toLowerCase() + "/" + song.id + ".mp3");
}

const AUDIO_KNOWN = {};
function checkAudio(song, cb) {
  const path = audioFile(song);
  if (path in AUDIO_KNOWN) { cb(AUDIO_KNOWN[path]); return; }
  if (typeof Audio === "undefined") { AUDIO_KNOWN[path] = false; cb(false); return; }
  const a = new Audio();
  a.preload = "auto";
  let settled = false;
  const set = (ok) => { if (settled) return; settled = true; AUDIO_KNOWN[path] = ok; cb(ok); };
  a.addEventListener("canplay", () => set(true), { once: true });
  a.addEventListener("error", () => set(false), { once: true });
  a.src = path;
}

/* Play a real audio file (MP3) for the clip duration. Falls back to the
   synthesized melody if the file is missing or fails to load. */
function playRealAudio(song, secs, onDone) {
  const player = el("audio-player");
  if (!player || !song.audio) { if (onDone) onDone(); return 0; }
  player.src = song.audio;
  player.currentTime = 0;
  let fired = false;
  const fall = () => { if (fired) return; fired = true; return playMelody(song, secs, onDone); };
  const p = player.play();
  if (p && p.catch) p.catch(fall);
  player.onerror = fall;
  const ms = Math.min(Math.round(secs * 1000), 60000);
  if (onDone) setTimeout(() => { if (!fired) { fired = true; onDone(); } }, ms);
  return ms;
}

/* Play the clip for a song: real file preferred, synthesized melody fallback. */
function playClip(song, secs, onDone) {
  return playRealAudio(Object.assign({}, song, { audio: audioFile(song) }), secs, onDone);
}

/* Best available source for a clip: local audio file → YouTube → melody. */
function playBest(song, secs, onDone) {
  checkAudio(song, (has) => {
    if (has) return playClip(song, secs, onDone);
    if (isYtSong(song)) return playYtAudio(song, secs, onDone);
    return playMelody(song, secs, onDone);
  });
}

function stopRealAudio() {
  const player = el("audio-player");
  if (player) { player.pause(); player.currentTime = 0; }
}

/* ----------------------------------------------------------------------------
   YOUTUBE EMBED SUPPORT
   Instead of downloaded files, songs can carry a "youtube" field = video ID.
   The game plays just the first `secs` via YouTube's official IFrame API.
   Needs internet while playing. Embeddable videos only (most songs are).
--------------------------------------------------------------------------- */
let YT_API_READY = false;
let YT_QUEUE = [];   // {mode:"audio"|"video", container, song, secs, onDone}
let _ytCounter = 0;

function ensureYtApi() {
  if (window.YT && window.YT.Player) { YT_API_READY = true; return true; }
  if (document.getElementById("yt-api")) return false; // already loading
  const tag = document.createElement("script");
  tag.id = "yt-api";
  tag.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);
  return false;
}

window.onYouTubeIframeAPIReady = function () {
  YT_API_READY = true;
  YT_QUEUE.slice().forEach(item => buildYtPlayer(item));
  YT_QUEUE.length = 0;
};

function buildYtPlayer(item) {
  if (!window.YT || !window.YT.Player) return;
  item.container.innerHTML = "";
  const id = "yt-" + (++_ytCounter);
  const holder = document.createElement("div"); holder.id = id;
  item.container.appendChild(holder);
  const isAudio = item.mode === "audio";
  const player = new YT.Player(id, {
    height: isAudio ? "50" : "200",
    width: "100%",
    videoId: item.youtubeId,
    host: "https://www.youtube.com",
    playerVars: {
      autoplay: 0,
      controls: isAudio ? 0 : 1,
      rel: 0,
      modestbranding: 1,
      playsinline: 1
    },
    events: {
      onReady: (ev) => {
        const p = ev.target;
        p.cueVideoById({ videoId: item.youtubeId, startSeconds: 0 });
        p.playVideo();
        const ms = Math.min(Math.round(item.secs * 1000), 60000);
        setTimeout(() => {
          try { p.pauseVideo(); p.seekTo(0, true); } catch (e) {}
          if (item.onDone) item.onDone();
        }, ms);
      }
    }
  });
}

function isYtSong(song) { return !!song.youtubeId; }

/* Audio-mode YouTube: tiny hidden player so only sound is heard. */
function playYtAudio(song, secs, onDone) {
  const b = el("yt-hidden");
  if (!b) return 0;
  if (window.YT && window.YT.Player) buildYtPlayer({ mode: "audio", container: b, youtubeId: song.youtubeId, secs, onDone });
  else YT_QUEUE.push({ mode: "audio", container: b, youtubeId: song.youtubeId, secs, onDone });
  ensureYtApi();
  return Math.round(secs * 1000);
}

/* playOne YouTube: (container inside stage for video, hidden player for audio). */
function buildYtInto(container, mode, song, secs, onDone) {
  if (window.YT && window.YT.Player) buildYtPlayer({ mode, container, youtubeId: song.youtubeId, secs, onDone });
  else YT_QUEUE.push({ mode, container, youtubeId: song.youtubeId, secs, onDone });
  ensureYtApi();
  return Math.round(secs * 1000);
}

/* Video mode: visible YouTube player created into the given container. */
function playYtVideo(song, secs, container, onDone) {
  return buildYtInto(container, "video", song, secs, onDone);
}

/* ------------------------------ Data layer ------------------------------ */
let DATA = null;
const FALLBACK_CATALOG = [
  { id: "kolaveri",     title: "Why This Kolaveri Di",   artist: "Dhanush & Anirudh", movie: "3",                      language: "Tamil",   youtubeId: "YR12Z8f1Dh8",  difficulty: 1, enabled: true, emoji: ["🌙", "🗣️", "🎸", "😤"] },
  { id: "rowdy-baby",   title: "Rowdy Baby",              artist: "Dhanush, Dhee",     movie: "Maari 2",                language: "Tamil",   youtubeId: "x6Q7c9RyMzk",  difficulty: 1, enabled: true, emoji: ["👶", "🎤", "💃", "🔥"] },
  { id: "tum-hi-ho",    title: "Tum Hi Ho",               artist: "Arijit Singh",      movie: "Aashiqui 2",             language: "Hindi",   youtubeId: "WWZxDA81JFk",  difficulty: 1, enabled: true, emoji: ["🌹", "💞", "❤️", "🌙"] },
  { id: "naatu-naatu",  title: "Naatu Naatu",             artist: "Sipligunj & Bhairava", movie: "RRR",               language: "Telugu",  youtubeId: "4_eEgJhsBMo",  difficulty: 1, enabled: true, emoji: ["🕺", "💃", "🏆", "🥁"] },
  { id: "shape-of-you", title: "Shape of You",            artist: "Ed Sheeran",       movie: "Hollywood Single",       language: "English",  youtubeId: "JGwWNGJdvx8",  difficulty: 1, enabled: true, emoji: ["🏋️", "🍸", "💞", "🕺"] },
];

async function loadData() {
  try {
    const r = await fetch("data/songs.json");
    if (r.ok) { DATA = await r.json(); return; }
    throw new Error("http " + r.status);
  } catch (e) {
    console.warn("Using embedded catalog instead of data/songs.json: ", e.message);
    DATA = { config: defaultConfig(), catalog: FALLBACK_CATALOG };
  }
  if (!DATA.config) DATA.config = defaultConfig();
}

function defaultConfig() {
  return {
    levelCount: LEVELS, optionsPerLevel: OPTIONS,
    modes: {
      audio: { label: "AUDIO", icon: "🎧",
        difficulty: {
          easy:   { clipStart: 7, clipEnd: 5, desc: "Hear a long-ish clip" },
          medium: { clipStart: 4, clipEnd: 3, desc: "Hear a short clip" },
          hard:   { clipStart: 2, clipEnd: 1.2, desc: "Hear a sliver of the song" } } },
      video: { label: "VIDEO", icon: "📺",
        difficulty: {
          easy:   { clipStart: 6, clipEnd: 4, desc: "Watch a 5-6s clip" },
          medium: { clipStart: 3, clipEnd: 2, desc: "Watch a 2-3s clip" },
          hard:   { clipStart: 1.8, clipEnd: 1, desc: "Catch a 1-2s flash" } } },
      pictures: { label: "PICTURES", icon: "🖼️",
        difficulty: {
          easy:   { clipStart: 5, clipEnd: 4, count: 5, desc: "Study 5 lyric pictures" },
          medium: { clipStart: 4, clipEnd: 3, count: 4, desc: "Study 4 lyric pictures" },
          hard:   { clipStart: 3, clipEnd: 2, count: 3, desc: "Study 3 lyric pictures" } } }
    }
  };
}

function modes() { return (DATA && DATA.config) ? DATA.config.modes : defaultConfig().modes; }
function songs() { return ((DATA && DATA.catalog) || []).filter(s => s.enabled); }
function byId(id) { return songs().find(s => s.id === id); }
function languages() {
  const seen = [];
  songs().forEach(s => { if (s.language && !seen.includes(s.language)) seen.push(s.language); });
  return seen;
}
function poolSongs(lang) {
  if (!lang || lang === "all") return songs();
  return songs().filter(s => s.language === lang);
}
function tierConf(mode, tier) {
  const d = modes()[mode] && modes()[mode].difficulty;
  return d ? d[tier] : { clipStart: 4, clipEnd: 3, count: 4, desc: "" };
}

/* ------------------------------ Store / Auth ---------------------------- */
let SESSION = null;
let PROGRESS = null;

function freshProgress() {
  return {
    stats: { done: 0, found: 0, streak: 0 },
    m: { audio: { easy: 0, medium: 0, hard: 0 },
         video: { easy: 0, medium: 0, hard: 0 },
         pictures: { easy: 0, medium: 0, hard: 0 } }
  };
}

function loadAccounts() { try { return JSON.parse(localStorage.getItem(LS_ACCOUNTS)) || {}; } catch (e) { return {}; } }
function saveAccounts(a) { localStorage.setItem(LS_ACCOUNTS, JSON.stringify(a)); }

function loadSession() {
  try { SESSION = JSON.parse(localStorage.getItem(LS_SESSION)); } catch (e) { SESSION = null; }
  if (SESSION && SESSION.name) {
    const accounts = loadAccounts();
    PROGRESS = (accounts[SESSION.name] && accounts[SESSION.name].progress) || freshProgress();
  } else { SESSION = null; PROGRESS = freshProgress(); }
}

function commitProgress() {
  if (!SESSION || !SESSION.name) return;
  const accounts = loadAccounts();
  if (!accounts[SESSION.name]) accounts[SESSION.name] = {};
  accounts[SESSION.name].progress = PROGRESS;
  saveAccounts(accounts);
}

function saveSession() {
  if (SESSION && SESSION.name) localStorage.setItem(LS_SESSION, JSON.stringify(SESSION));
}

/* ------------------------------- Utils ---------------------------------- */
function el(id) { return document.getElementById(id); }
function $qa(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
function $q(sel, root) { return (root || document).querySelector(sel); }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function esc(s) { const d = document.createElement("div"); d.textContent = String(s); return d.innerHTML; }
function lerp(a, b, t) { return a + (b - a) * t; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/* ----------------------------- Level generator --------------------------- */
const LEVEL_CACHE = {};

// Order songs easiest → hardest. Use the optional "difficulty" hint (1=easy … 5=hard)
// from songs.json; default 3.
function difficultyRank(s) { return s.difficulty != null ? s.difficulty : 3; }

function levelList(mode, tier) {
  const key = mode + ":" + tier + ":" + CURRENT_LANG;
  if (LEVEL_CACHE[key]) return LEVEL_CACHE[key];
  const pool = poolSongs(CURRENT_LANG).slice().sort((a, b) => difficultyRank(a) - difficultyRank(b));
  const targets = targetSequence(pool);
  const out = [];
  let prevOptions = [];
  for (let lvl = 1; lvl <= LEVELS; lvl++) {
    const t = (lvl - 1) / (LEVELS - 1);
    const target = targets[lvl - 1];
    const options = shuffle([target, ...pickDistractors(target, pool, t, prevOptions)]).map(s => s.id);
    out.push({ lvl, t, targetId: target.id, options });
    prevOptions = options;
  }
  LEVEL_CACHE[key] = out;
  return out;
}

// Build LEVELS targets by cycling the catalog as a FRESH shuffled pass each
// time, so the set never repeats in the same order and the same song is never
// the answer two levels in a row.
function targetSequence(pool) {
  const seq = [];
  let prev = null;
  while (seq.length < LEVELS) {
    let pass = shuffle(pool);
    if (pool.length > 1 && pass[0] === prev) {
      const cut = pass.findIndex(s => s !== prev);
      pass = pass.slice(cut).concat(pass.slice(0, cut));
    }
    seq.push(...pass);
    prev = pass[pass.length - 1];
  }
  return seq.slice(0, LEVELS);
}

function pickDistractors(target, pool, t, prevOptions) {
  const others = pool.filter(s => s.id !== target.id);
  const same = others.filter(s => s.language === target.language);
  let cand = same.length >= OPTIONS - 1 ? same : others;
  // Prefer distractors that were NOT in the previous level's options, so the
  // answer list keeps changing between levels.
  if (prevOptions && prevOptions.length) {
    const fresh = cand.filter(s => !prevOptions.includes(s.id));
    if (fresh.length >= OPTIONS - 1) cand = fresh;
  }
  cand = shuffle(cand);
  if (cand.length < OPTIONS - 1) {
    for (const s of others) if (!cand.includes(s)) cand.push(s);
  }
  return cand.slice(0, OPTIONS - 1);
}

function clipSeconds(mode, tier, lvl) {
  const c = tierConf(mode, tier);
  const t = (lvl - 1) / (LEVELS - 1);
  return clamp(lerp(c.clipStart, c.clipEnd, t), 1, 12);
}

/* ------------------------------ Navigation ------------------------------- */
let CURRENT_MODE = "audio";
let CURRENT_TIER = "easy";
let CURRENT_LANG = "all";
let GAME = null;

function show(name) {
  $qa(".screen").forEach(s => s.classList.add("hidden"));
  el(name).classList.remove("hidden");
  window.scrollTo(0, 0);
}

function doneFor(mode, tier) {
  if (!PROGRESS.m || !PROGRESS.m[mode]) return 0;
  return PROGRESS.m[mode][tier] || 0;
}
function totalDone() {
  let t = 0;
  MODES.forEach(m => TIERS.forEach(tr => t += doneFor(m, tr)));
  return t;
}

function rankFor(done) {
  if (done >= 600) return "Legend 👑";
  if (done >= 400) return "Veteran 🎖️";
  if (done >= 250) return "Pro 🏆";
  if (done >= 120) return "Skilled 🎯";
  if (done >= 40)  return "Amateur 🎓";
  return "Rookie 🐣";
}

/* ----------------------------- Home screen ------------------------------- */
function enterHome() {
  el("player-welcome").textContent = SESSION ? SESSION.name : "Guest";
  el("player-badge").textContent = rankFor(totalDone());
  el("stat-total").textContent = PROGRESS.stats.done;
  el("stat-title").textContent = PROGRESS.stats.found;
  el("stat-streak").textContent = PROGRESS.stats.streak;

  MODES.forEach(m => {
    const d = TIERS.reduce((a, t) => a + doneFor(m, t), 0);
    el("lv-" + m).textContent = d + " / " + (LEVELS * 3);
  });
  renderHomeBars();
  show("screen-home");
}

function renderHomeBars() {
  const wrap = el("home-progress"); wrap.innerHTML = "";
  MODES.forEach(m => {
    const total = LEVELS * 3;
    let d = 0; TIERS.forEach(t => d += doneFor(m, t));
    const row = document.createElement("div"); row.className = "progress-row";
    row.innerHTML = `<span class="hp-label">${modes()[m].icon} ${modes()[m].label}</span>
      <div class="hp-track"><div class="hp-fill" style="width:${(d/total*100).toFixed(1)}%"></div></div>
      <span class="hp-val">${d}/${total}</span>`;
    wrap.appendChild(row);
  });
}

/* ----------------------------- Levels screen ----------------------------- */
function renderLangTabs() {
  const wrap = el("lang-tabs");
  if (!wrap) return;
  wrap.innerHTML = "";
  const all = ["all", ...languages()];
  all.forEach(lang => {
    const chip = document.createElement("button");
    chip.className = "lang-tab" + (lang === CURRENT_LANG ? " active" : "");
    chip.dataset.lang = lang;
    chip.textContent = lang === "all" ? "🌐 All" : lang;
    chip.addEventListener("click", () => {
      CURRENT_LANG = lang;
      renderLangTabs();
      renderLevelGrid();
      const count = poolSongs(CURRENT_LANG).length;
      const desc = el("tier-desc");
      if (desc) desc.textContent = call(CURRENT_TIER) + " — " + tierConf(CURRENT_MODE, CURRENT_TIER).desc + " · " + count + " song" + (count === 1 ? "" : "s");
    });
    wrap.appendChild(chip);
  });
}

function enterLevels(mode, tier) {
  CURRENT_MODE = mode; CURRENT_TIER = tier;
  el("levels-title").textContent = "LEVELS · " + modes()[mode].label;
  const done = doneFor(mode, tier);
  el("levels-progress").textContent = done + " / " + LEVELS;
  const count = poolSongs(CURRENT_LANG).length;
  el("tier-desc").textContent = call(tier) + " — " + tierConf(mode, tier).desc + " · " + count + " song" + (count === 1 ? "" : "s");

  $qa(".tier-tab").forEach(t => t.classList.toggle("active", t.dataset.tier === tier));

  renderLangTabs();
  renderLevelGrid();
  show("screen-levels");
}

function renderLevelGrid() {
  const grid = el("level-grid"); grid.innerHTML = "";
  const done = doneFor(CURRENT_MODE, CURRENT_TIER);
  for (let lvl = 1; lvl <= LEVELS; lvl++) {
    const chip = document.createElement("button");
    chip.className = "level-chip";
    chip.textContent = lvl;
    if (lvl < done) chip.classList.add("done");
    else if (lvl === done) chip.classList.add("current", "unlocked");
    else if (lvl === done + 1) chip.classList.add("unlocked");
    else chip.classList.add("locked");
    if (lvl === done || lvl === done + 1) {
      chip.addEventListener("click", () => startGame(lvl));
    }
    grid.appendChild(chip);
  }
}

function call(tier) { return tier.charAt(0).toUpperCase() + tier.slice(1); }

/* ------------------------------ Game start -------------------------------- */
function startGame(lvl) {
  const list = levelList(CURRENT_MODE, CURRENT_TIER);
  const level = list[lvl - 1];
  if (!level) return alert("Add more songs to data/songs.json to play.");
  GAME = {
    mode: CURRENT_MODE, tier: CURRENT_TIER, lvl,
    level, targetId: level.targetId, options: level.options,
    lives: LIVES, selected: null, answered: false, won: false, eliminated: []
  };
  el("game-heading").textContent = (modes()[GAME.mode].icon + " " + modes()[GAME.mode].label + " · LEVEL " + lvl);
  el("game-tier-label").textContent = call(GAME.tier);
  renderStage();
  renderLives();
  renderOptions();
  el("btn-submit").classList.add("hidden");
  show("screen-game");
}

/* ------------------------------- Stages ----------------------------------- */
function renderStage() {
  const stage = el("game-stage"); stage.innerHTML = "";
  if (GAME.mode === "audio") renderAudioStage(stage);
  else if (GAME.mode === "video") renderVideoStage(stage);
  else renderPicturesStage(stage);
}

function renderAudioStage(stage) {
  const title = document.createElement("div"); title.className = "game-stage-title"; title.textContent = "🎧 LISTEN";
  stage.appendChild(title);
  const song = byId(GAME.targetId);
  checkAudio(song, (has) => {
    if (!has) return;
    const real = document.createElement("div"); real.className = "real-badge"; real.textContent = "▶ real audio";
    stage.appendChild(real);
  });
  if (!song.audio && isYtSong(song)) {
    const real = document.createElement("div"); real.className = "real-badge"; real.textContent = "▶ via YouTube";
    stage.appendChild(real);
  }
  const visual = document.createElement("div"); visual.className = "audio-visualizer";
  for (let i = 0; i < 22; i++) {
    const b = document.createElement("div"); b.className = "av-bar";
    b.style.height = (15 + ((i * 53) % 80)) + "%";
    b.style.animationDelay = (i * 0.08) + "s";
    visual.appendChild(b);
  }
  stage.appendChild(visual);
  stage.appendChild(makeReplay());
  const meta = document.createElement("div"); meta.className = "clip-meta";
  meta.textContent = "Tap ▶ for a " + clipSeconds(GAME.mode, GAME.tier, GAME.lvl).toFixed(1) + "s clip · " + call(GAME.tier);
  stage.appendChild(meta);
}

function makeReplay() {
  const btn = document.createElement("button"); btn.className = "replay-btn"; btn.id = "btn-replay"; btn.textContent = "▶";
  btn.addEventListener("click", () => {
    if (GAME.answered) return;
    stopRealAudio();
    const secs = clipSeconds(GAME.mode, GAME.tier, GAME.lvl);
    btn.textContent = "…";
    const song = byId(GAME.targetId);
    const done = () => { btn.textContent = "↻"; };
    playBest(song, secs, done);
  });
  return btn;
}

function renderVideoStage(stage) {
  const title = document.createElement("div"); title.className = "game-stage-title"; title.textContent = "📺 RECORDING";
  stage.appendChild(title);
  const song = byId(GAME.targetId);
  const frame = document.createElement("div"); frame.className = "video-frame";
  let ytBox = null;
  if (isYtSong(song)) {
    ytBox = document.createElement("div"); ytBox.className = "yt-video";
    frame.innerHTML = '<div class="yt-placeholder">▶ YouTube clip — press play</div>';
    frame.appendChild(ytBox);
  } else if (song.video) {
    const v = document.createElement("video"); v.src = song.video; v.controls = false; v.id = "clip-video";
    v.preload = "metadata"; v.playsInline = true; frame.appendChild(v);
  } else {
    const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
    frame.appendChild(canvas);
  }
  stage.appendChild(frame);
  const btn = makeReplay();
  btn.addEventListener("click", () => {
    if (GAME.answered) return;
    stopRealAudio();
    btn.textContent = "⏳";
    const secs = clipSeconds(GAME.mode, GAME.tier, GAME.lvl);
    const finish = () => { btn.textContent = "↻"; };
    if (isYtSong(song)) {
      playYtVideo(song, secs, ytBox, finish);
    } else if (el("clip-video")) {
      const v = el("clip-video");
      v.currentTime = 0; v.muted = true; v.play().catch(() => {});
      setTimeout(() => { v.pause(); finish(); }, Math.min(secs * 1000, 40000));
      playClip(byId(GAME.targetId), secs, finish);
    } else if ((byId(GAME.targetId) || {}).audio) {
      playClip(byId(GAME.targetId), secs, finish);
    } else {
      runVisualizer(canvas, secs, finish);
      playClip(byId(GAME.targetId), secs);
    }
  });
  stage.appendChild(btn);
  const meta = document.createElement("div"); meta.className = "clip-meta";
  const source = isYtSong(song) ? "" : song.video ? "" : " (Add a youtubeId to the song or drop assets/video/*.mp4 for real clips.)";
  meta.textContent = "Watch + listen " + clipSeconds(GAME.mode, GAME.tier, GAME.lvl).toFixed(1) + "s." + source;
  stage.appendChild(meta);
}

function runVisualizer(canvas, secs, onDone) {
  const c2d = canvas.getContext("2d");
  const t0 = performance.now();
  function frame(now) {
    const t = (now - t0) / 1000;
    c2d.fillStyle = "#0b0e14"; c2d.fillRect(0, 0, canvas.width, canvas.height);
    const bars = 30;
    for (let i = 0; i < bars; i++) {
      const h = 6 + Math.abs(Math.sin(t * 5 + i * 0.7)) * (canvas.height * 0.85);
      c2d.fillStyle = "hsla(" + ((150 + i * 9 + t * 50) % 360) + ",80%,55%,.85)";
      c2d.fillRect(i * (canvas.width / bars), canvas.height - h, canvas.width / bars - 3, h);
    }
    if (t < secs) requestAnimationFrame(frame);
    else if (onDone) onDone();
  }
  requestAnimationFrame(frame);
}

function renderPicturesStage(stage) {
  const title = document.createElement("div"); title.className = "game-stage-title"; title.textContent = "🖼️ DECODE";
  stage.appendChild(title);
  const song = byId(GAME.targetId);
  const cnf = tierConf(GAME.mode, GAME.tier);
  const pics = (song.images && song.images.length ? song.images : (song.emoji || ["🎵"])).slice(0, Math.max(1, cnf.count || 4));

  const grid = document.createElement("div"); grid.className = "picture-grid";
  pics.forEach((p, i) => {
    const cell = document.createElement("div"); cell.className = "pic-cell";
    if (p.startsWith("data:") || p.startsWith("assets/") || /\.(png|jpe?g|webp|gif)$/i.test(p)) {
      const img = document.createElement("img"); img.src = p; img.alt = "pic"; img.className = "pic-img";
      cell.appendChild(img);
    } else {
      cell.textContent = p;
    }
    grid.appendChild(cell);
  });
  stage.appendChild(grid);

  const hold = document.createElement("div"); hold.className = "picture-stage-cover";
  stage.appendChild(hold);

  const btn = document.createElement("button"); btn.className = "replay-btn"; btn.textContent = "👁️"; btn.id = "btn-replay";
  const cells = $qa(".pic-cell", grid);
  btn.addEventListener("click", () => {
    if (GAME.answered) return;
    btn.textContent = "…";
    let i = 0;
    const int = setInterval(() => {
      if (GAME.answered) { clearInterval(int); return; }
      if (i < cells.length) { cells[i].classList.add("lit"); i++; }
      else { clearInterval(int); btn.textContent = "👁️"; }
    }, 700);
  });
  stage.appendChild(btn);

  const meta = document.createElement("div"); meta.className = "clip-meta";
  meta.textContent = "Tap 👁️ to reveal " + pics.length + " lyric pictures. Guess the song!";
  stage.appendChild(meta);
}

/* ----------------------------- Lives / options ---------------------------- */
function renderLives() {
  const row = el("lives-row"); row.innerHTML = "";
  for (let i = 0; i < LIVES; i++) {
    const l = document.createElement("span");
    l.className = "life" + (i >= GAME.lives ? " lost" : "");
    l.textContent = "❤️";
    row.appendChild(l);
  }
}

function renderOptions() {
  const grid = el("options-grid"); grid.innerHTML = "";
  GAME.options.forEach((id, i) => {
    const s = byId(id); if (!s) return;
    const b = document.createElement("button"); b.className = "option-btn"; b.dataset.id = id;
    b.innerHTML = `<span class="opt-letter">${LETTERS[i]}</span>
      <span><span class="opt-title">${esc(s.title)}</span><br><span class="opt-artist">${esc(s.artist)}</span></span>`;
    b.addEventListener("click", () => selectOption(id));
    if (GAME.selected === id) b.classList.add("selected");
    if (GAME.answered && GAME.won) {
      if (id === GAME.targetId) b.classList.add("correct");
      else if (GAME.selected === id) b.classList.add("wrong");
    }
    if (!GAME.won) {
      // never reveal the correct one; only dim eliminated/wrong picks
      if ((GAME.eliminated || []).includes(id) || (GAME.answered && GAME.selected === id)) {
        b.classList.add("wrong");
      }
    }
    grid.appendChild(b);
  });
}

function selectOption(id) {
  if (GAME.answered) return;
  const picked = $q('.option-btn[data-id="' + id + '"]');
  if (picked && picked.classList.contains("wrong")) return; // already eliminated
  GAME.selected = id;
  el("btn-submit").classList.remove("hidden");
  renderOptions();
}

/* ------------------------------- Gameplay --------------------------------- */
function submitAnswer() {
  if (GAME.answered || !GAME.selected) return;
  GAME.answered = true;
  GAME.won = GAME.selected === GAME.targetId;
  renderOptions();
  if (GAME.won) {
    onWin();
  } else {
    GAME.lives--;
    renderLives();
    // eliminate the wrong pick so it can't be re-chosen
    GAME.eliminated = GAME.eliminated || [];
    GAME.eliminated.push(GAME.selected);
    if (GAME.lives <= 0) {
      onLose();
    } else {
      // lives left: clear selection and let them try again — answer stays secret
      setTimeout(() => {
        GAME.answered = false;
        GAME.selected = null;
        el("btn-submit").classList.add("hidden");
        renderOptions();
        announce("Wrong! " + GAME.lives + (GAME.lives === 1 ? " heart left." : " hearts left."));
      }, 500);
    }
  }
}

function onWin() {
  const cur = doneFor(GAME.mode, GAME.tier);
  const added = Math.max(0, GAME.lvl - cur);
  PROGRESS.m[GAME.mode][GAME.tier] = Math.max(cur, GAME.lvl);
  PROGRESS.stats.done += added;
  PROGRESS.stats.found += 1;
  PROGRESS.stats.streak += 1;
  commitProgress();
  openResult(true);
}

function onLose() {
  PROGRESS.stats.streak = 0;
  commitProgress();
  openResult(false);
}

function openResult(won) {
  const song = byId(GAME.targetId);
  if (won) {
    el("result-title").textContent = "CORRECT! 🎉";
    el("result-subtitle").textContent = "You nailed it:";
    el("result-song-title").textContent = song.title;
    el("result-artist-name").textContent = song.artist;
    el("result-song-lang").textContent = song.language;
  } else {
    // LOSE: never reveal the answer
    el("result-title").textContent = "OUT OF LIVES 💔";
    el("result-subtitle").textContent = "Better luck next time! The answer stays secret — try the level again.";
    el("result-song-title").textContent = "???";
    el("result-artist-name").textContent = "";
    el("result-song-lang").textContent = "";
  }
  el("btn-next-level").classList.toggle("hidden", !won);
  el("btn-retry-level").classList.toggle("hidden", won);
  el("result-modal").classList.remove("hidden");
}

function announce(msg) {
  const meta = $q(".clip-meta", el("game-stage"));
  if (meta) meta.textContent = msg;
}

function closeResult() { el("result-modal").classList.add("hidden"); }
function nextLevel() { closeResult(); if (GAME.lvl + 1 <= LEVELS) startGame(GAME.lvl + 1); }
function retryLevel() { closeResult(); startGame(GAME.lvl); }

/* ------------------------------- Auth UI ---------------------------------- */
function setupAuth() {
  $qa(".auth-tab").forEach(tab => tab.addEventListener("click", () => {
    $qa(".auth-tab").forEach(t => t.classList.remove("active"));
    tab.classList.add("active");
  }));
  el("form-login").addEventListener("submit", e => {
    e.preventDefault();
    const name = el("auth-name").value.trim().toLowerCase();
    const pass = el("auth-pass").value;
    const tab = $q(".auth-tab.active").dataset.tab;
    const accounts = loadAccounts();
    const err = el("auth-error");
    if (!name || pass.length < 6) { err.textContent = "Name needed and password 6+ characters."; err.classList.remove("hidden"); return; }
    if (tab === "register") {
      if (accounts[name]) { err.textContent = "Name taken — log in instead."; err.classList.remove("hidden"); return; }
      accounts[name] = { password: pass, progress: freshProgress() };
      saveAccounts(accounts);
    } else {
      if (!accounts[name] || accounts[name].password !== pass) { err.textContent = "Wrong name or password."; err.classList.remove("hidden"); return; }
      PROGRESS = accounts[name].progress;
    }
    err.classList.add("hidden");
    SESSION = { name };
    saveSession();
    el("auth-name").value = ""; el("auth-pass").value = "";
    enterHome();
  });
}

function logout() {
  localStorage.removeItem(LS_SESSION);
  SESSION = null; PROGRESS = freshProgress();
  show("screen-login");
}

/* ------------------------------- Nav wiring -------------------------------- */
function wireNav() {
  el("btn-logout").addEventListener("click", logout);
  el("btn-help").addEventListener("click", () => el("help-modal").classList.remove("hidden"));
  el("btn-close-help").addEventListener("click", () => el("help-modal").classList.add("hidden"));
  el("btn-close-result").addEventListener("click", closeResult);
  el("btn-next-level").addEventListener("click", nextLevel);
  el("btn-retry-level").addEventListener("click", retryLevel);
  el("btn-submit").addEventListener("click", submitAnswer);
  el("btn-back-home").addEventListener("click", enterHome);
  el("btn-back-levels").addEventListener("click", () => enterLevels(CURRENT_MODE, CURRENT_TIER));

  $qa(".mode-card").forEach(card => card.addEventListener("click", () => enterLevels(card.dataset.mode, "easy")));
  $qa(".tier-tab").forEach(tab => tab.addEventListener("click", () => enterLevels(CURRENT_MODE, tab.dataset.tier)));
}

/* --------------------------------- Boot ------------------------------------ */
document.addEventListener("DOMContentLoaded", async () => {
  await loadData();
  loadSession();
  setupAuth();
  wireNav();
  if (SESSION && SESSION.name) enterHome(); else show("screen-login");
});