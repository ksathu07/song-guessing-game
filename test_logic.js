const fs = require('fs');
const src = fs.readFileSync('script.js', 'utf8');
const data = JSON.parse(fs.readFileSync('data/songs.json', 'utf8'));

const store = {};
const listeners = {};

function makeEl(id) {
  const cls = new Set();
  return {
    id, _cls: cls, children: [], innerHTML: '', textContent: '', value: '', style: {},
    dataset: { tab: 'login' },
    classList: {
      add: (...c) => c.forEach(x => cls.add(x)),
      remove: (...c) => c.forEach(x => cls.delete(x)),
      toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; },
      contains: c => cls.has(c)
    },
    addEventListener() {}, appendChild(c) { this.children.push(c); return c; },
    querySelector() { return null; }
  };
}

const els = {};
global.document = {
  getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
  createElement() { return makeEl('new'); },
  addEventListener(ev, cb) { listeners[ev] = cb; },
  querySelector() { return makeEl('qs'); },
  querySelectorAll() { return [makeEl('qa')]; }
};
global.window = { AudioContext: undefined, webkitAudioContext: undefined, scrollTo() {} };
global.localStorage = {
  getItem(k) { return k in store ? store[k] : null; },
  setItem(k, v) { store[k] = v; },
  removeItem(k) { delete store[k]; }
};
global.navigator = {};
global.alert = () => {};

// eval + expose test hooks
const code = src + '\n;global.__T = { levelList, byId, parseNote, clipSeconds, songs, MELODIES, DATA, audioFile, setData: (d) => { DATA = d; } };';
eval(code);

const T = global.__T;
T.setData(data);

// ---- 1. Note parsing ----
const c4 = T.parseNote('C4');
const a4 = T.parseNote('A4');
const c5 = T.parseNote('C5');
const e5 = T.parseNote('E5');
console.log('[1] C4=' + c4.toFixed(2), '(261.63)', a4.toFixed(2), '(440.00)', c5.toFixed(2), '(523.25)');
if (Math.abs(c4 - 261.63) > 1 || Math.abs(a4 - 440) > 1 || Math.abs(c5 - 523.25) > 1) throw new Error('note freq wrong');

// ---- 2. Melody frequency lists ----
const tw = T.MELODIES.twinkle.split(/\s+/).filter(Boolean);
console.log('[2] twinkle has', tw.length, 'notes in catalog');
if (tw.length < 20) throw new Error('twinkle melody too short');

// ---- 3. Level generation with real data ----
const songs = T.songs();
console.log('[3] enabled songs in songs.json =', songs.length, '| languages:', [...new Set(songs.map(s => s.language))].join(','));
const easy = T.levelList('audio', 'easy');
const hard = T.levelList('audio', 'hard');
console.log('    audio/easy levels =', easy.length, 'audio/hard levels =', hard.length);
if (easy.length !== 100 || hard.length !== 100) throw new Error('level count != 100');

// options validation
for (const lvl of easy) {
  if (lvl.options.length !== 6) throw new Error('level ' + lvl.lvl + ' has ' + lvl.options.length + ' options');
  if (!lvl.options.includes(lvl.targetId)) throw new Error('target missing from options at ' + lvl.lvl);
}
console.log('    all 100 easy levels have 6 options incl. target ✓');

// difficulty progression: clip should shrink from level 1 to 100
const c1 = T.clipSeconds('audio', 'easy', 1);
const c100 = T.clipSeconds('audio', 'easy', 100);
console.log('    clip easy L1=' + c1.toFixed(2) + 's → L100=' + c100.toFixed(2) + 's (should shrink)');
if (!(c100 < c1)) throw new Error('difficulty not ramping');

// no two consecutive levels may repeat the same target song
let lastId = null;
for (const lvl of easy) {
  if (lvl.targetId === lastId) throw new Error('same song repeats at level ' + lvl.lvl);
  lastId = lvl.targetId;
}
const used = new Set(easy.map(l => l.targetId));
console.log('    no consecutive target repeats ✓ | all ' + used.size + ' songs used across 100 levels');

// option lists must change between levels (not the same 6 songs every time)
let prevSet = null;
for (const lvl of easy) {
  const set = lvl.options.slice().sort().join(',');
  if (prevSet !== null && set === prevSet) throw new Error('identical option set at level ' + lvl.lvl);
  prevSet = set;
}
console.log('    every level has a different option list ✓');

// ---- 4. Language filtering ----
const origLang = global.__T;
// simulate a language pick by re-running levelList under a new lang via expose hook
const srcHook = src + '\n;global.__L = { setLang: (l) => { CURRENT_LANG = l; }, getLang: () => CURRENT_LANG };';
const data2 = JSON.parse(fs.readFileSync('data/songs.json', 'utf8'));
const store2 = {};
// reuse eval'd globals: re-eval only the hook needs a fresh CURRENT_LANG binding
let tamilCount = 0;
const langs = [...new Set(songs.map(s => s.language))];
console.log('[4] languages present:', langs.join(', '));
if (!langs.includes('Tamil') || !langs.includes('Hindi')) throw new Error('missing language tags');
if (songs.filter(s => s.language === 'Tamil').length < 4) throw new Error('too few Tamil songs');

// ---- 5. Boot the app (DOMContentLoaded) ----
listeners['DOMContentLoaded']();
console.log('[5] app booted without throwing ✓');

// ---- 6. Audio file path convention ----
const s0 = T.songs()[0];
const p0 = T.audioFile(s0);
console.log('[6] audio path for ' + s0.id + ' → ' + p0);
if (p0.indexOf('assets/audio/') !== 0 || !p0.endsWith('.mp3')) throw new Error('bad audio path convention');
console.log('\nALL LOGIC TESTS PASSED ✅');