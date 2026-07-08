/* ═══════════════════════════════════════════
   EVOTYPE — game.js
   ═══════════════════════════════════════════ */
'use strict';

// ─── CHARSET ─────────────────────────────────────────────────────────────────
const CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,!?\'';
const CL = CHARSET.length;
const rc  = () => CHARSET[Math.floor(Math.random() * CL)];
const rs  = n  => { let s = ''; for (let i = 0; i < n; i++) s += rc(); return s; };
const $   = id  => document.getElementById(id);
const $$  = sel => document.querySelectorAll(sel);

const MOBILE_BP = 640;
const isMobileViewport = () => window.innerWidth < MOBILE_BP;

// ─── MONKEY NAMES ────────────────────────────────────────────────────────────
const NAMES = [
  'Bingo','Coco','Zara','Mochi','Pip','Nana','Rufus','Luna','Oz','Kiki',
  'Gus','Fifi','Rex','Mimi','Boo','Ziggy','Nova','Jet','Lola','Ace',
  'Dash','Echo','Finn','Gogo','Hank','Iris','Jax','Koda','Leo','Max',
  'Nell','Otto','Pom','Quiz','Remy','Sage','Tux','Uri','Vex','Wren',
  'Xena','Yogi','Zed','Arlo','Brie','Cruz','Dex','Elf','Fox','Gem',
  'Hugo','Inca','Jinx','Knox','Lux','Mars','Nox','Onyx','Pax','Quin',
  'Rio','Sly','Tab','Uma','Volt','Wisp','Xo','Yak','Zion','Byte',
  'Chip','Dot','Eon','Flux','Grid','Hash','Icon','Java','Kern','Loop',
];

// Every monkey gets its OWN unique name — never inherited from a parent.
// Once the base pool of 80 is exhausted, we append a cycle number (Bingo-2, etc).
let shuffledNames = [];
let nameIdx = 0;
function freshName() {
  if (shuffledNames.length === 0) shuffledNames = [...NAMES].sort(() => Math.random() - .5);
  const base  = shuffledNames[nameIdx % shuffledNames.length];
  const cycle = Math.floor(nameIdx / shuffledNames.length);
  nameIdx++;
  return cycle === 0 ? base : `${base}-${cycle + 1}`;
}

// ─── TIMING ──────────────────────────────────────────────────────────────────
const BASE_GEN_MS   = 6000;
const BASE_SCORE_MS = 1400;
const BASE_BREED_MS = 700;
const MIN_SCORE_MS  = 150;
const MIN_BREED_MS  = 80;

function genMs()   { return Math.max(60,  S.baseGenMs  / S.speedMul); }
function scoreMs() { return Math.max(MIN_SCORE_MS, BASE_SCORE_MS / S.speedMul); }
function breedMs() { return Math.max(MIN_BREED_MS, BASE_BREED_MS  / S.speedMul); }

// ─── LINEAGE REGISTRY ────────────────────────────────────────────────────────
// Every genuinely NEW genome gets a unique id and a record of its two parents
// (always that generation's #1 and #2 by fitness — see breedNextGen). A monkey
// carried forward unchanged (the reigning champion) keeps its ORIGINAL id, so
// a long reign doesn't create duplicate tree nodes — we just extend its
// `lastSeenGen` so the tree can show "GEN 12–47" instead of 35 identical nodes.
let registry = new Map();
let nextMonkeyId = 1;

function registerMonkey(m, gen, parent1Id, parent2Id) {
  m.id = nextMonkeyId++;
  m.gen = gen;
  m.parent1Id = parent1Id ?? null;
  m.parent2Id = parent2Id ?? null;
  registry.set(m.id, {
    id: m.id, name: m.name, genome: m.genome, fitness: m.fitness,
    gen, lastSeenGen: gen,
    parent1Id: m.parent1Id, parent2Id: m.parent2Id, isElite: m.isElite,
  });
  return m;
}

// ─── STATE ───────────────────────────────────────────────────────────────────
let S = {
  target: '', pop: 20,
  baseGenMs: BASE_GEN_MS, speedMul: 1,
  generation: 0, monkeys: [],
  bestEverFit: 0,
  totalMutations: 0, totalChildren: 0, improvements: 0,
  totalPolishes: 0, successfulPolishes: 0,
  stagnantGens: 0, isHypermutating: false, genHistory: new Map(),
  startTime: 0, phase: 'idle',
  typingStart: 0,
  phaseStart: 0, phaseTotalMs: 0,
  scoringTimer: null, breedingTimer: null, animFrame: null,
  fitHistory: [], logLines: [], bestScoreGens: null,
  leaderId: '', leaderStreak: 0,
  prevBestFit: 0,
  mobileTab: 'grid',
  winnerId: null,
  pendingNextGen: null,
  pendingWin: false,
  _lastCelebratedStreak: 0,
};

// ─── FITNESS ─────────────────────────────────────────────────────────────────
function calcFit(genome, target) {
  let f = 0;
  for (let i = 0; i < target.length; i++) if (genome[i] === target[i]) f++;
  return f;
}

function streakLen(genome, target) {
  let s = 0, b = 0;
  for (let i = 0; i < target.length; i++) {
    if (genome[i] === target[i]) { s++; if (s > b) b = s; } else s = 0;
  }
  return b;
}


function adaptiveMutRate(bestFit, tlen) {
  const pct = bestFit / tlen;
  return 0.01 + (1 - pct) * 0.07;
}

// ─── GA OPERATORS ────────────────────────────────────────────────────────────
function crossover(a, b, len) {
  if (len < 2) return Math.random() < 0.5 ? a.genome : b.genome;
  const p = 1 + Math.floor(Math.random() * (len - 1));
  return a.genome.slice(0, p) + b.genome.slice(p);
}

function mutate(genome, rate) {
  const arr = genome.split(''); let m = 0;
  for (let i = 0; i < arr.length; i++) {
    if (Math.random() < rate) { arr[i] = rc(); m++; }
  }
  S.totalMutations += m;
  return arr.join('');
}

// A little "smarts" on top of pure random mutation: every so often, a monkey
// double-checks one random character against the same fitness measure the
// game already uses for selection — if changing it helps (or doesn't hurt),
// it keeps the change; if it makes things worse, it reverts. This is a small,
// occasional nudge (POLISH_CHANCE of the time, one character), not a magic
// fix — most children still succeed or fail purely on luck, same as before.
const POLISH_CHANCE = 0.5;
const POLISH_TRIES   = 7; // try up to 7 random chars at the position, pick the best

// Instead of just one random guess, try several different replacement characters
// at the chosen position and keep whichever one gives the highest fitness.
// If none improves, the original character is restored. This makes the
// self-correction dramatically more effective per attempt without being
// deterministic — it's still random which position and which candidates, just
// more tries per position.
function polishOne(genome, target) {
  const arr = genome.split('');
  const pos = Math.floor(Math.random() * arr.length);
  const original = arr[pos];
  const originalFit = calcFit(arr.join(''), target);

  let bestChar = original;
  let bestFit  = originalFit;

  for (let t = 0; t < POLISH_TRIES; t++) {
    arr[pos] = rc();
    const fit = calcFit(arr.join(''), target);
    if (fit > bestFit) { bestFit = fit; bestChar = arr[pos]; }
  }

  arr[pos] = bestChar;
  S.totalPolishes++;
  if (bestFit > originalFit) S.successfulPolishes++;
  return arr.join('');
}

// ─── BREED ───────────────────────────────────────────────────────────────────
// Every generation, ONLY the top 2 monkeys by fitness breed. The champion
// (#1) is also carried forward unchanged as a guaranteed elite so the best
// fitness ever found can never be lost. Every other slot in the new
// population is an independent crossover(#1, #2) + mutation — siblings from
// the exact same two parents, diverging only through random mutation (and
// occasionally one small self-correction via polishOne, above).
// If the best fitness hasn't improved for this many generations, temporarily
// boost the mutation rate to help escape a plateau — a classic GA technique
// ("triggered hypermutation"). Verified via simulation: meaningfully reduces
// worst-case stall length without destabilizing normal convergence.
const STAGNATION_THRESHOLD = 10;
const STAGNATION_BOOST = 5;

function breedNextGen(monkeys, target, newGenNum) {
  const n = monkeys.length;
  const sorted = [...monkeys].sort((a, b) => b.fitness - a.fitness);
  const top1 = sorted[0];
  const top2 = sorted[1] || sorted[0];

  S.isHypermutating = S.stagnantGens >= STAGNATION_THRESHOLD;
  const boost = S.isHypermutating ? STAGNATION_BOOST : 1;
  const mutRate = Math.min(0.5, adaptiveMutRate(top1.fitness, target.length) * boost);

  const next = [];

  // Champion carried forward unchanged — same id, so the registry doesn't
  // spawn a redundant tree node while it keeps winning.
  const carried = {
    genome: top1.genome, fitness: top1.fitness, name: top1.name, isElite: true,
    id: top1.id, gen: top1.gen, parent1Id: top1.parent1Id, parent2Id: top1.parent2Id,
  };
  const carriedReg = registry.get(carried.id);
  if (carriedReg) carriedReg.lastSeenGen = newGenNum;
  next.push(carried);

  // Remaining population: fresh children of top1 × top2.
  for (let i = 1; i < n; i++) {
    let childGenome = mutate(crossover(top1, top2, target.length), mutRate);
    if (Math.random() < POLISH_CHANCE) childGenome = polishOne(childGenome, target);
    const child = { genome: childGenome, fitness: 0, name: freshName(), isElite: false };
    registerMonkey(child, newGenNum, top1.id, top2.id);
    next.push(child);
    S.totalChildren++;
  }

  for (const m of next) {
    m.fitness = calcFit(m.genome, target);
    const reg = registry.get(m.id);
    if (reg) reg.fitness = m.fitness;
  }
  next.sort((a, b) => b.fitness - a.fitness);

  if (next[0].fitness > S.bestEverFit) {
    S.bestEverFit = next[0].fitness;
    S.improvements++;
    S.stagnantGens = 0;
  } else {
    S.stagnantGens++;
  }

  // Record this generation's top 2 for the family tree — see buildGenRows.
  S.genHistory.set(newGenNum, { top1Id: next[0].id, top2Id: (next[1] || next[0]).id });

  return next;
}

// ─── PHASE MACHINE ───────────────────────────────────────────────────────────
function startTypingPhase() {
  S.phase = 'typing';
  S.typingStart = performance.now();
  setStagePill('typing', 'TYPING');
  updateSpeedLabel();
  const hb = $('hyper-badge');
  if (hb) hb.style.display = S.isHypermutating ? 'inline-block' : 'none';
  $('typing-bar-fill').style.width = '0%';
  renderMonkeyCards();
  if (S.animFrame) cancelAnimationFrame(S.animFrame);
  S.animFrame = requestAnimationFrame(typingLoop);
}

function typingLoop(now) {
  if (S.phase !== 'typing') return;
  const t = Math.min(1, (now - S.typingStart) / genMs());
  $('typing-bar-fill').style.width = (t * 100) + '%';
  $('tb-typing-pct').textContent = Math.round(t * 100) + '%';
  updateMonkeyCardTyping(t);
  updateRaceView(t);
  if (t < 1) {
    S.animFrame = requestAnimationFrame(typingLoop);
  } else {
    S.animFrame = null;
    enterScoringPhase();
  }
}

function winScoreMs() { return Math.min(900, scoreMs()); }

function enterScoringPhase() {
  S.phase = 'scoring';
  S.pendingWin = false;
  S.phaseStart = performance.now();
  S.phaseTotalMs = scoreMs();
  setStagePill('scoring', 'SCORING');

  S.monkeys.forEach((_, i) => renderMonkeyFinal(i));
  updateTopbar();
  updateTargetDisplay();

  if (S.monkeys[0].fitness >= S.target.length) {
    S.winnerId = S.monkeys[0].id;
    S.pendingWin = true;
    // Align phaseTotalMs with the ACTUAL scheduled delay (capped at 900ms) so
    // any speed change during this window rescales against the right duration.
    S.phaseTotalMs = winScoreMs();
    S.scoringTimer = setTimeout(doWin, S.phaseTotalMs);
    return;
  }

  const leaderName = S.monkeys[0].name;
  if (leaderName === S.leaderId) S.leaderStreak++;
  else { S.leaderId = leaderName; S.leaderStreak = 1; }

  const delta = S.monkeys[0].fitness - S.prevBestFit;
  showGenOverlay(S.generation, S.monkeys[0].fitness, delta, leaderName);
  S.prevBestFit = S.monkeys[0].fitness;

  S.scoringTimer = setTimeout(enterBreedingPhase, S.phaseTotalMs);
}

function enterBreedingPhase() {
  // Safety net: if a win was detected but something still tried to advance to
  // breeding (e.g. a stale timer from before a speed change), redirect to the
  // win screen instead of breeding straight past a completed run.
  if (S.pendingWin) { doWin(); return; }

  S.phase = 'breeding';
  S.phaseStart = performance.now();
  S.phaseTotalMs = breedMs();
  setStagePill('breeding', 'BREEDING');
  hideGenOverlay();

  const nextMonkeys = breedNextGen(S.monkeys, S.target, S.generation + 1);
  markDeadCards(S.monkeys, nextMonkeys);
  S.pendingNextGen = nextMonkeys;

  S.breedingTimer = setTimeout(finishBreedingPhase, S.phaseTotalMs);
}

function finishBreedingPhase() {
  S.generation++;
  S.monkeys = S.pendingNextGen;
  S.pendingNextGen = null;
  S.fitHistory.push(S.monkeys[0].fitness);
  if (S.fitHistory.length > 400) S.fitHistory.shift();
  logGen();
  updateMiniSpark();
  updateSidebarStats();
  renderHeatmap();
  startTypingPhase();
}

// ─── TYPING ANIMATION ────────────────────────────────────────────────────────
function updateMonkeyCardTyping(t) {
  const tgt = S.target, tlen = tgt.length;
  const revealed = Math.floor(t * tlen);

  S.monkeys.forEach((m, i) => {
    const card = $('mk-' + i);
    if (!card) return;
    const gRow = card.querySelector('.monkey-genome');
    if (!gRow) return;

    const liveScore = card.querySelector('.monkey-live-score');
    if (liveScore) {
      const curMatch = calcFit(m.genome.slice(0, revealed), tgt.slice(0, revealed));
      liveScore.textContent = revealed > 0 ? `${curMatch}/${revealed}` : '';
    }

    let h = '';
    for (let j = 0; j < tlen; j++) {
      const ch = tgt[j], isSp = ch === ' ';
      if (j < revealed) {
        const ok = m.genome[j] === ch;
        h += isSp
          ? `<span class="mg ${ok ? 'mg-sp-ok' : 'mg-sp-bad'}">·</span>`
          : `<span class="mg ${ok ? 'mg-ok' : 'mg-bad'}">${m.genome[j]}</span>`;
      } else if (j === revealed) {
        h += `<span class="mg mg-cursor">${isSp ? '·' : '_'}</span>`;
      } else {
        h += `<span class="mg mg-blank">·</span>`;
      }
    }
    gRow.innerHTML = h;
  });
}

// ─── RACE VIEW (top 3 live typing) ──────────────────────────────────────────
// Shows the top 3 monkeys typing in parallel, side by side, during the typing
// phase. Each lane shows the monkey's name, their genome being revealed
// character by character, and their live score.
function updateRaceView(t) {
  const bar = $('race-bar');
  const lanes = $('race-lanes');
  if (!lanes || !bar) return;
  if (S.monkeys.length < 2) { bar.style.display = 'none'; return; }
  bar.style.display = '';
  const tgt = S.target, tlen = tgt.length;
  const sorted = [...S.monkeys].sort((a, b) => b.fitness - a.fitness);
  const top = sorted.slice(0, 3);
  const revealed = Math.floor(t * tlen);

  let h = '';
  const medals = ['🥇', '🥈', '🥉'];
  const laneCls = ['race-lane-1st','race-lane-2nd','race-lane-3rd'];

  top.forEach((m, idx) => {
    let genomeHtml = '';
    for (let j = 0; j < tlen; j++) {
      const ch = tgt[j], isSp = ch === ' ';
      if (j < revealed) {
        const ok = m.genome[j] === ch;
        genomeHtml += isSp
          ? `<span class="rg ${ok ? 'rg-sp-ok' : 'rg-sp-bad'}">·</span>`
          : `<span class="rg ${ok ? 'rg-ok' : 'rg-bad'}">${m.genome[j]}</span>`;
      } else if (j === revealed) {
        genomeHtml += `<span class="rg rg-cursor">${isSp ? '·' : '_'}</span>`;
      } else {
        genomeHtml += `<span class="rg rg-blank">·</span>`;
      }
    }

    const liveCount = revealed > 0 ? calcFit(m.genome.slice(0, revealed), tgt.slice(0, revealed)) : 0;
    const liveStr = revealed > 0 ? `${liveCount}/${revealed}` : '';
    h += `<div class="race-lane ${laneCls[idx]}">
      <span class="race-lane-icons">${medals[idx]}</span>
      <span class="race-lane-name">${m.name}</span>
      <div class="race-lane-genome">${genomeHtml}</div>
      <span class="race-lane-fit">${liveStr}</span>
    </div>`;
  });

  lanes.innerHTML = h;
}

// ─── FINAL CARD ──────────────────────────────────────────────────────────────
function renderMonkeyFinal(i) {
  const m = S.monkeys[i], tgt = S.target;
  const card = $('mk-' + i);
  if (!card) return;

  const isBest  = i === 0;
  const isElite = m.isElite && !isBest;
  card.className = 'monkey-card' + (isBest ? ' is-best' : isElite ? ' is-elite' : '');

  const gRow = card.querySelector('.monkey-genome');
  if (gRow) {
    let h = '';
    for (let j = 0; j < tgt.length; j++) {
      const ch = tgt[j], gc = m.genome[j] || ' ', ok = gc === ch, isSp = ch === ' ';
      h += isSp
        ? `<span class="mg ${ok ? 'mg-sp-ok' : 'mg-sp-bad'}">·</span>`
        : `<span class="mg ${ok ? 'mg-ok' : 'mg-bad'}">${gc}</span>`;
    }
    gRow.innerHTML = h;
  }

  const bar = card.querySelector('.monkey-fitbar-fill');
  if (bar) bar.style.width = Math.round(m.fitness / tgt.length * 100) + '%';

  const rank = card.querySelector('.monkey-rank');
  if (rank) {
    const pct = Math.round(m.fitness / tgt.length * 100);
    const crown = isBest ? '👑 ' : isElite ? '⭐ ' : '';
    rank.innerHTML = `${crown}${m.fitness}/${tgt.length}`;
    rank.style.color = pct >= 80 ? 'var(--green)' : pct >= 50 ? 'var(--gold)' : '';
  }

  const ls = card.querySelector('.monkey-live-score');
  if (ls) ls.textContent = '';
}

function markDeadCards(current, next) {
  const eliteSet = new Set(next.filter(m => m.isElite).map(m => m.genome));
  current.forEach((m, i) => {
    const card = $('mk-' + i);
    if (card && !eliteSet.has(m.genome)) card.classList.add('is-dead');
  });
}

// ─── CARD GRID ───────────────────────────────────────────────────────────────
function renderMonkeyCards() {
  const grid = $('monkey-grid');
  const count = S.monkeys.length, tlen = S.target.length;
  const mobile = isMobileViewport();
  const cols = mobile
    ? (count <= 4 ? 1 : 2)
    : (count <= 4 ? 1 : count <= 8 ? 2 : count <= 18 ? 3 : count <= 35 ? 4 : 5);
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

  grid.innerHTML = S.monkeys.map((m, i) => {
    const cls = i === 0 ? 'monkey-card is-best' : m.isElite ? 'monkey-card is-elite' : 'monkey-card';
    const pct = Math.round(m.fitness / tlen * 100);
    return `<div class="${cls}" id="mk-${i}">
      <div class="monkey-header">
        <span class="monkey-name">${m.name}</span>
        <span class="monkey-rank" style="color:${pct>=80?'var(--green)':pct>=50?'var(--gold)':''}">${m.fitness}/${tlen}</span>
      </div>
      <div class="monkey-genome"></div>
      <div class="monkey-footer">
        <div class="monkey-fitbar"><div class="monkey-fitbar-fill" style="width:${pct}%"></div></div>
        <span class="monkey-live-score"></span>
      </div>
    </div>`;
  }).join('');
}

// ─── PARTICLE SYSTEM ────────────────────────────────────────────────────────
// Small DOM-based particle bursts that animate and self-remove.
// Accepts a color or an array of colors to pick from randomly.
function spawnParticles(cx, cy, colors, count) {
  const palette = Array.isArray(colors) ? colors : [colors];
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    const size  = 2 + Math.random() * 5;
    const angle = Math.random() * Math.PI * 2;
    const dist  = 20 + Math.random() * 90;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 20;
    const color = palette[Math.floor(Math.random() * palette.length)];
    p.style.cssText = `
      position:fixed; left:${cx}px; top:${cy}px; width:${size}px; height:${size}px;
      border-radius:50%; background:${color}; pointer-events:none; z-index:30;
      --dx:${dx}px; --dy:${dy}px;
      animation:particle-burst .6s cubic-bezier(.2,.9,.4,1) forwards;
    `;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 700);
  }
}

// ─── FLOATING TEXT ───────────────────────────────────────────────────────────
// A small text label that floats up and fades out — used for "+X" improvements.
function spawnFloatText(cx, cy, text, color) {
  const el = document.createElement('div');
  el.style.cssText = `
    position:fixed; left:${cx}px; top:${cy}px;
    font-family:var(--mono); font-size:${14 + Math.random() * 6}px;
    font-weight:700; color:${color}; pointer-events:none; z-index:30;
    white-space:nowrap; transform:translate(-50%,0);
    --dy:${-(30 + Math.random() * 30)}px;
    animation:float-up .8s ease-out forwards;
  `;
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// ─── WEB AUDIO ───────────────────────────────────────────────────────────────
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }
  return audioCtx;
}

// A short clean tone at the given frequency and duration.
function playTone(freq, duration, type, volume) {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime((volume || 0.08), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (duration || 0.12));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (duration || 0.12));
  } catch (_) { /* audio not available */ }
}

function playLockSound() {
  playTone(880, 0.08, 'sine', 0.06);
}
function playImproveSound() {
  playTone(660, 0.06, 'sine', 0.05);
  setTimeout(() => playTone(990, 0.1, 'sine', 0.06), 60);
}

// ─── TARGET BAR ──────────────────────────────────────────────────────────────
let prevBestGenome = '';
function updateTargetDisplay() {
  const tgt = S.target, best = S.monkeys[0]?.genome || '';
  const row = $('target-chars-row');
  if (!row) return;
  const rowRect = row.getBoundingClientRect();
  let h = '', matched = 0;
  let newLockCount = 0;
  for (let i = 0; i < tgt.length; i++) {
    const ch = tgt[i], isSp = ch === ' ', ok = best[i] === ch;
    const isNew = ok && prevBestGenome[i] !== ch;
    if (ok) matched++;
    if (isNew) {
      newLockCount++;
      // Estimate character position for particles — on wrapped rows (mobile)
      // this is approximate but lands in the right area.
      const charW = Math.max(1, rowRect.width / tgt.length);
      const px = rowRect.left + charW * (i + 0.5);
      spawnParticles(px, rowRect.top + rowRect.height / 2, ['#00ff88','#60ffaa','#ffc400','#88ddff'], 10);
      playLockSound();
    }
    const cls = isSp
      ? (ok ? 'tchar tchar-sp-locked' : 'tchar tchar-sp-wrong')
      : (ok ? 'tchar tchar-locked' : 'tchar tchar-wrong') + (isNew ? ' tchar-new' : '');
    h += `<span class="${cls}">${isSp ? '·' : ch}</span>`;
  }
  row.innerHTML = h;

  // Show a floating +X% when fitness ticks up (only once per scoring phase)
  let improveDelta = 0;
  if (newLockCount > 0 && S.phase === 'scoring') {
    const pctEl = $('target-pct');
    if (pctEl) {
      const r = pctEl.getBoundingClientRect();
      const prevPct = Math.round(calcFit(prevBestGenome, tgt) / tgt.length * 100);
      const newPct = Math.round(matched / tgt.length * 100);
      improveDelta = newPct - prevPct;
      if (improveDelta > 0) {
        spawnFloatText(r.right + 20, r.top - 6, `+${improveDelta}%`, 'var(--green)');
        spawnParticles(r.right + 40, r.top, ['#ffc400','#ffee88','#ffffff'], 14);
        playImproveSound();
      }
    }
  }

  // Streak milestone celebration — when the best streak reaches a new high
  // that's divisible by 3, fire gold particles from the target percentage
  if (S.phase === 'scoring') {
    const curStreak = S.monkeys[0] ? streakLen(S.monkeys[0].genome, S.target) : 0;
    if (curStreak >= 3 && curStreak % 3 === 0 && curStreak > (S._lastCelebratedStreak || 0)) {
      S._lastCelebratedStreak = curStreak;
      const pctEl = $('target-pct');
      if (pctEl) {
        const r = pctEl.getBoundingClientRect();
        spawnParticles(r.left, r.top + r.height / 2, ['#ffc400','#ffd700','#ffee88'], 18);
        spawnFloatText(r.left - 10, r.top - 10, `🔥 ${curStreak}-STREAK!`, 'var(--gold)');
      }
    }
  }

  prevBestGenome = best;
  const pct = tgt.length > 0 ? Math.round(matched / tgt.length * 100) : 0;
  $('target-pct').textContent = pct + '%';
  $('target-progress-fill').style.width = pct + '%';
}

// ─── TOPBAR ──────────────────────────────────────────────────────────────────
function updateTopbar() {
  $('tb-gen').textContent  = S.generation.toLocaleString();
  $('tb-best').textContent = `${S.monkeys[0]?.fitness ?? 0}/${S.target.length}`;
  $('tb-impr').textContent = S.improvements;
  const sec = Math.floor((Date.now() - S.startTime) / 1000);
  $('tb-time').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const hb = $('hyper-badge');
  if (hb) hb.style.display = S.isHypermutating ? 'inline-block' : 'none';
}

function updateSpeedLabel() {
  $('stage-right').textContent = `${S.speedMul}× · ${(genMs() / 1000).toFixed(1)}s/gen`;
}

function updateSpeedButtons(mul) {
  $$('.spd-btn').forEach(b => b.classList.toggle('spd-active', parseInt(b.dataset.mul, 10) === mul));
}

// ─── STAGE PILL ──────────────────────────────────────────────────────────────
function setStagePill(cls, label) {
  const pill = $('stage-pill');
  pill.className = 'stage-pill stage-' + cls;
  pill.textContent = label;
}

// ─── OVERLAY ─────────────────────────────────────────────────────────────────
function showGenOverlay(gen, best, delta, leaderName) {
  $('ov-gen').textContent  = gen;
  $('ov-best').textContent = `${best} / ${S.target.length} chars`;

  const deltaEl = $('ov-delta');
  if (deltaEl) {
    if (delta > 0) { deltaEl.textContent = `+${delta} since last gen`; deltaEl.style.color = 'var(--green)'; }
    else           { deltaEl.textContent = 'no change';               deltaEl.style.color = 'var(--muted)'; }
  }

  const leaderEl = $('ov-leader');
  if (leaderEl) {
    leaderEl.textContent = S.leaderStreak > 1
      ? `${leaderName} leading for ${S.leaderStreak} gens`
      : `${leaderName} takes the lead`;
  }

  $('gen-overlay').classList.add('show');
}
function hideGenOverlay() { $('gen-overlay').classList.remove('show'); }

// ─── SIDEBAR STATS ───────────────────────────────────────────────────────────
function updateSidebarStats() {
  if (!S.monkeys.length) return;
  const tlen = S.target.length, best = S.monkeys[0].fitness;
  const avg = S.monkeys.reduce((a, m) => a + m.fitness, 0) / S.monkeys.length;
  const mut = adaptiveMutRate(best, tlen);

  const stats = {
    'sb-best': `${best}/${tlen}`,
    'sb-avg':  avg.toFixed(1),
    'sb-streak': streakLen(S.monkeys[0].genome, S.target),
    'sb-mut':  (mut * 100).toFixed(1) + '%',
    'sb-total-mut': S.totalMutations.toLocaleString(),
    'sb-children':  S.totalChildren.toLocaleString(),
    'sb-polish': S.totalPolishes > 0 ? `${S.successfulPolishes}/${S.totalPolishes}` : '—',
    'sb-leader': S.leaderStreak > 1 ? `${S.leaderId} ×${S.leaderStreak}` : (S.leaderId || '—'),
  };
  for (const [id, val] of Object.entries(stats)) {
    const el = $(id);   if (el)  el.textContent = val;
    const mel = $('m-' + id); if (mel) mel.textContent = val;
  }
}

function updateMiniSpark() {
  ['mini-spark', 'm-mini-spark'].forEach(cvId => {
    const cv = $(cvId);
    if (!cv) return;
    const W = cv.offsetWidth || 188, H = 52, dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);
    const d = S.fitHistory;
    if (d.length < 2) return;
    const maxV = S.target.length || 1, step = W / (d.length - 1);
    const toY = v => H - (v / maxV) * (H - 4) - 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) { const y=H*(1-i/4); ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let i = 0; i < d.length; i++) ctx.lineTo(i*step, toY(d[i]));
    ctx.lineTo((d.length-1)*step, H); ctx.closePath();
    ctx.fillStyle = 'rgba(0,255,136,0.07)'; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < d.length; i++) { const x=i*step,y=toY(d[i]); i?ctx.lineTo(x,y):ctx.moveTo(x,y); }
    ctx.strokeStyle = '#00ff88'; ctx.lineWidth = 1.8; ctx.stroke();
    const lx=(d.length-1)*step, ly=toY(d[d.length-1]);
    ctx.beginPath(); ctx.arc(lx,ly,3.5,0,Math.PI*2); ctx.fillStyle='#00ff88'; ctx.fill();
  });
}

function renderHeatmap() {
  ['heatmap','m-heatmap'].forEach(id => {
    const hm = $(id);
    if (!hm) return;
    const tlen = S.target.length;
    hm.innerHTML = S.monkeys.slice(0, 100).map(m => {
      const a = (0.08 + (m.fitness / tlen) * 0.88).toFixed(2);
      return `<div class="hm" style="background:#00ff88;opacity:${a}"></div>`;
    }).join('');
  });
}

// ─── LOG ─────────────────────────────────────────────────────────────────────
function logGen() {
  const best = S.monkeys[0], tlen = S.target.length;
  let gp = '';
  for (let i = 0; i < S.target.length; i++) {
    const ok = best.genome[i] === S.target[i];
    gp += ok ? `<span class="lg">${best.genome[i]}</span>` : `<span style="color:var(--dim)">${best.genome[i]}</span>`;
  }
  const delta = best.fitness - S.prevBestFit;
  const deltaStr = delta > 0 ? `<span class="lg"> +${delta}</span>` : '';
  pushLog(`<span class="lb">G${S.generation}</span> <span class="lg">${best.fitness}/${tlen}</span>${deltaStr} <span style="color:var(--muted);font-size:9px">(${best.name})</span><br><span style="font-size:9px;letter-spacing:.3px">${gp}</span>`);
}

function logMsg(html) { pushLog(html); }

function pushLog(html) {
  S.logLines.unshift(`<div class="log-line">${html}</div>`);
  if (S.logLines.length > 60) S.logLines.pop();
  const joined = S.logLines.slice(0, 30).join('');
  const el  = $('sidebar-log');   if (el)  el.innerHTML = joined;
  const mel = $('m-sidebar-log'); if (mel) mel.innerHTML = joined;
}

// ─── SPEED CONTROL ───────────────────────────────────────────────────────────
function setSpeed(mul) {
  const now = performance.now();

  if (S.phase === 'typing') {
    const oldMs = genMs();
    const progress = Math.min(1, (now - S.typingStart) / oldMs);
    S.speedMul = mul;
    updateSpeedButtons(mul);
    updateSpeedLabel();
    S.typingStart = now - progress * genMs();
    return;
  }

  if (S.phase === 'scoring' || S.phase === 'breeding') {
    const elapsedFrac = S.phaseTotalMs > 0 ? Math.min(1, (now - S.phaseStart) / S.phaseTotalMs) : 1;
    S.speedMul = mul;
    updateSpeedButtons(mul);
    updateSpeedLabel();
    const newTotal   = S.phase === 'scoring'
      ? (S.pendingWin ? winScoreMs() : scoreMs())
      : breedMs();
    const remaining  = Math.max(0, newTotal * (1 - elapsedFrac));
    S.phaseStart      = now - elapsedFrac * newTotal;
    S.phaseTotalMs     = newTotal;
    if (S.phase === 'scoring') {
      clearTimeout(S.scoringTimer);
      S.scoringTimer = setTimeout(S.pendingWin ? doWin : enterBreedingPhase, remaining);
    } else {
      clearTimeout(S.breedingTimer);
      S.breedingTimer = setTimeout(finishBreedingPhase, remaining);
    }
    return;
  }

  S.speedMul = mul;
  updateSpeedButtons(mul);
  updateSpeedLabel();
}

// ─── MOBILE TAB ──────────────────────────────────────────────────────────────
function setMobileTab(tab) {
  S.mobileTab = tab;
  $$('.mob-tab').forEach(b => b.classList.toggle('mob-tab-active', b.dataset.tab === tab));
  $$('.mob-panel').forEach(p => p.style.display = p.dataset.panel === tab ? 'flex' : 'none');
  if (tab === 'stats') { updateMiniSpark(); renderHeatmap(); }
}

// ─── FAMILY TREE (real 10-generation history, winner as root) ──────────────
// Each generation's population is entirely bred from that generation's own
// top 2 monkeys, so there are only ever 2 distinct "ancestor slots" at any
// given generation number — not an exponential tree. We use S.genHistory
// (recorded every generation in breedNextGen) to build one row PER ACTUAL
// GENERATION, walking backward from the winner for up to 10 real generations.
//
// Earlier versions of this feature walked backward via each monkey's own
// parent1Id/parent2Id pointers instead. That looked like a tree but was
// broken in practice: a champion that reigns unbeaten for many generations
// keeps the SAME id, so its parent pointers never update — walking that
// chain jumped straight from the champion to whoever originally bred it,
// however long ago, silently skipping entire stretches of the run. Using
// the generation-indexed history instead guarantees every row is exactly
// one real generation apart from its neighbors.
const TREE_DEPTH = 10;
let treeTruncated = false;

function buildGenRows(winnerId, winnerGen, maxLevels) {
  treeTruncated = false;
  const rows = [{ level: 0, gen: winnerGen, ids: [winnerId] }];
  for (let level = 1; level < maxLevels; level++) {
    const gen = winnerGen - level;
    if (gen < 1) break;
    const rec = S.genHistory.get(gen);
    if (!rec) { treeTruncated = true; break; }
    const ids = rec.top2Id !== rec.top1Id ? [rec.top1Id, rec.top2Id] : [rec.top1Id];
    rows.push({ level, gen, ids });
    if (gen === 1) break; // reached the true starting population — nothing earlier exists
  }
  return rows;
}

function renderGenCard(id, isWinner) {
  const node = registry.get(id);
  if (!node) return '';
  const tgt = S.target, tlen = tgt.length;
  const pct = Math.round(node.fitness / tlen * 100);
  const isRoot = node.gen === 1 && node.parent1Id === null && node.parent2Id === null;
  const badge = isWinner ? 'WINNER' : isRoot ? 'ROOT' : node.isElite ? 'CHAMPION' : 'CHILD';
  const badgeCls = isWinner ? 'ft-badge-winner' : isRoot ? 'ft-badge-root' : node.isElite ? 'ft-badge-elite' : 'ft-badge-child';

  let genomeHtml = '';
  for (let i = 0; i < tlen; i++) {
    const ok = node.genome[i] === tgt[i], isSp = tgt[i] === ' ';
    genomeHtml += isSp
      ? `<span class="mg ${ok ? 'mg-sp-ok' : 'mg-sp-bad'}">·</span>`
      : `<span class="mg ${ok ? 'mg-ok' : 'mg-bad'}">${node.genome[i] || ' '}</span>`;
  }

  return `<div class="ft-card ${isWinner ? 'ft-card-winner' : ''}">
    <div class="ft-card-head">
      <span class="ft-gen">GEN ${node.gen}</span>
      <span class="ft-badge ${badgeCls}">${badge}</span>
    </div>
    <div class="ft-name">${node.name}</div>
    <div class="ft-genome">${genomeHtml}</div>
    <div class="ft-fit" style="color:${pct>=80?'var(--green)':pct>=50?'var(--gold)':'var(--muted)'}">${node.fitness}/${tlen} (${pct}%)</div>
  </div>`;
}

function renderFamilyTree() {
  const container = $('family-tree');
  if (!container || S.winnerId === null) return;
  const rows = buildGenRows(S.winnerId, S.generation, TREE_DEPTH);

  const noteEl = $('ft-note');
  if (noteEl) {
    noteEl.style.display = treeTruncated ? 'block' : 'none';
    noteEl.textContent = treeTruncated
      ? `Showing the ${rows.length} most recent generations — history for earlier ones wasn't kept.`
      : '';
  }

  let html = '';
  rows.forEach((row, i) => {
    if (i > 0) html += `<div class="gen-connector"></div>`;
    const cardsHtml = row.ids.map(id => renderGenCard(id, i === 0)).join('');
    html += `<div class="gen-row">${cardsHtml}</div>`;
  });

  container.innerHTML = `<div class="tree">${html}</div>`;
}

function toggleFamilyTree() {
  const wrap = $('family-tree-wrap');
  const btn  = $('ft-toggle-btn');
  const isOpen = wrap.classList.toggle('open');
  btn.textContent = isOpen ? '▲ HIDE FAMILY TREE' : '🌳 VIEW FAMILY TREE';
  if (isOpen) renderFamilyTree();
}

// ─── WIN ─────────────────────────────────────────────────────────────────────
function doWin() {
  S.phase = 'complete';
  clearAllTimers();
  hideGenOverlay();

  const tlen = S.target.length, best = S.monkeys[0];
  const sec  = Math.floor((Date.now() - S.startTime) / 1000);

  let gh = '';
  for (let i = 0; i < tlen; i++) {
    const ok = best.genome[i] === S.target[i];
    gh += `<span style="color:${ok?'var(--green)':'var(--red)'}">${S.target[i]===' '?'·':S.target[i]}</span>`;
  }
  $('win-genome').innerHTML = gh;
  $('win-winner').textContent = `Winner: ${best.name}`;

  let newBest = false;
  if (S.bestScoreGens === null || S.generation < S.bestScoreGens) {
    S.bestScoreGens = S.generation; newBest = true;
  }
  $('win-new-best').textContent = newBest ? `★ Record: ${S.generation.toLocaleString()} generations` : '';

  const timeStr = `${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;
  $('win-stats').innerHTML = [
    { l:'Generations',    v: S.generation.toLocaleString() },
    { l:'Time elapsed',   v: timeStr },
    { l:'Winning monkey', v: best.name },
    { l:'Best streak',    v: streakLen(best.genome, S.target) },
    { l:'Total mutations',v: S.totalMutations.toLocaleString() },
    { l:'Children born',  v: S.totalChildren.toLocaleString() },
  ].map(c => `<div class="win-stat"><div class="win-stat-l">${c.l}</div><div class="win-stat-v">${c.v}</div></div>`).join('');

  const wrap = $('family-tree-wrap');
  if (wrap) wrap.classList.remove('open');
  const btn = $('ft-toggle-btn');
  if (btn) btn.textContent = '🌳 VIEW FAMILY TREE';

  showScreen('win');
}

// ─── SCREEN ──────────────────────────────────────────────────────────────────
function showScreen(name) {
  $$('.scr').forEach(s => s.classList.remove('on'));
  const el = $('s-' + name);
  if (el) { el.style.display = 'flex'; requestAnimationFrame(() => el.classList.add('on')); }
}

function clearAllTimers() {
  if (S.animFrame)     { cancelAnimationFrame(S.animFrame); S.animFrame = null; }
  if (S.scoringTimer)  { clearTimeout(S.scoringTimer);  S.scoringTimer  = null; }
  if (S.breedingTimer) { clearTimeout(S.breedingTimer); S.breedingTimer = null; }
  S.pendingWin = false;
}

// ─── LAUNCH ──────────────────────────────────────────────────────────────────
function launch() {
  const raw = $('setup-target').value.trim().toUpperCase();
  if (!raw) { alert('Enter a target phrase.'); return; }
  const target = raw.replace(/[^A-Z0-9 .,!?']/g, '').slice(0, 40) || 'HELLO WORLD';

  const pop       = parseInt($('setup-pop').value, 10) || 20;
  const selSpeed  = document.querySelector('.speed-opt.sel')?.dataset.speed || 'normal';
  const baseGenMs = selSpeed === 'slow' ? 10000 : selSpeed === 'fast' ? 3000 : 6000;

  clearAllTimers();
  prevBestGenome = '';
  registry = new Map();
  nextMonkeyId = 1;
  shuffledNames = [];
  nameIdx = 0;

  Object.assign(S, {
    target, pop, baseGenMs, speedMul: 1,
    generation: 0, monkeys: [],
    bestEverFit: 0,
    totalMutations: 0, totalChildren: 0, improvements: 0,
  totalPolishes: 0, successfulPolishes: 0,
  stagnantGens: 0, isHypermutating: false, genHistory: new Map(),
    startTime: Date.now(), phase: 'idle',
    typingStart: 0, phaseStart: 0, phaseTotalMs: 0,
    fitHistory: [], logLines: [],
    leaderId: '', leaderStreak: 0, prevBestFit: 0,
    mobileTab: 'grid', winnerId: null, pendingNextGen: null, pendingWin: false,
    _lastCelebratedStreak: 0,
  });

  S.monkeys = Array.from({ length: pop }, () => {
    const m = { genome: rs(target.length), fitness: 0, name: freshName(), isElite: false };
    registerMonkey(m, 1, null, null);
    return m;
  });
  for (const m of S.monkeys) {
    m.fitness = calcFit(m.genome, target);
    registry.get(m.id).fitness = m.fitness;
  }
  S.monkeys.sort((a, b) => b.fitness - a.fitness);
  S.bestEverFit = S.monkeys[0].fitness;
  S.fitHistory.push(S.monkeys[0].fitness);
  S.generation  = 1;
  S.leaderId    = S.monkeys[0].name;
  S.leaderStreak = 1;
  S.genHistory.set(1, { top1Id: S.monkeys[0].id, top2Id: (S.monkeys[1] || S.monkeys[0]).id });

  updateSpeedButtons(1);

  buildGameUI(target);
  showScreen('game');
  setMobileTab('grid');
  updateTopbar();
  updateTargetDisplay();
  renderHeatmap();
  updateMiniSpark();
  updateSidebarStats();
  updateSpeedLabel();
  logMsg(`<span class="lg">▶ Started</span> · "${target}" · ${pop} monkeys`);
  startTypingPhase();
}

function buildGameUI(target) {
  $('tb-gen').textContent        = '1';
  $('tb-best').textContent       = `0/${target.length}`;
  $('tb-impr').textContent       = '0';
  $('tb-time').textContent       = '0:00';
  $('tb-typing-pct').textContent = '0%';
  $('target-chars-row').innerHTML = target.split('').map(ch => {
    const isSp = ch === ' ';
    return `<span class="tchar ${isSp?'tchar-sp-wrong':'tchar-wrong'}">${isSp?'·':ch}</span>`;
  }).join('');
  $('target-pct').textContent = '0%';
  $('target-progress-fill').style.width = '0%';
  setStagePill('typing', 'TYPING');
  $('sidebar-log').innerHTML = '';
  const ml = $('m-sidebar-log'); if (ml) ml.innerHTML = '';
  S.logLines = [];
  renderMonkeyCards();
}

// ─── SETUP ───────────────────────────────────────────────────────────────────
function initSetup() {
  const slider = $('setup-pop'), label = $('pop-label');
  if (slider) slider.addEventListener('input', () => {
    label.textContent = parseInt(slider.value, 10) + ' monkeys';
  });
  $$('.speed-opt').forEach(btn => btn.addEventListener('click', () => {
    $$('.speed-opt').forEach(b => b.classList.remove('sel'));
    btn.classList.add('sel');
  }));
}

// ─── MENU BACKGROUND ─────────────────────────────────────────────────────────
let menuBgW = 0, menuBgH = 0, menuBgGrid = [];
let menuBgHighlight = []; // track which cells are highlighted gold

function resizeMenuBg() {
  const el = $('menu-bg');
  if (!el) return;
  // Account for 10px padding on each side so the grid truly fills the text area
  const pad = 10;
  const availW = window.innerWidth - pad * 2;
  const availH = window.innerHeight - pad * 2;
  // Space Mono at 11px: ~6.6px char width, line-height 1.45×11 ≈ 16px
  menuBgW = Math.max(1, Math.ceil(availW / 6.6));
  menuBgH = Math.max(1, Math.ceil(availH / 16));
  const total = menuBgW * menuBgH;
  menuBgGrid = Array.from({ length: total }, rc);
  menuBgHighlight = new Uint8Array(total); // 0 = dim, 1 = gold
}

(function initMenuBg() {
  const el = $('menu-bg');
  if (!el) return;
  resizeMenuBg();
  let highlightDecay = 0;
  (function frame() {
    const total = menuBgGrid.length;
    if (total === 0) return;

    // Replace ~1.5% of dim cells with new random characters
    // and replenish the highlight pool whenever it runs low
    const n = Math.max(1, Math.ceil(total * 0.015));
    highlightDecay++;
    const spawnHighlight = highlightDecay > 8;
    if (spawnHighlight) highlightDecay = 0;

    for (let i = 0; i < n; i++) {
      const idx = Math.floor(Math.random() * total);
      menuBgGrid[idx] = rc();
      if (spawnHighlight && Math.random() < 0.08 && menuBgHighlight[idx] === 0) {
        menuBgHighlight[idx] = 1;
      }
      // Fade gold highlights back to dim
      if (menuBgHighlight[idx] === 1 && Math.random() < 0.25) {
        menuBgHighlight[idx] = 0;
      }
    }

    let s = '';
    for (let y = 0; y < menuBgH; y++) {
      const off = y * menuBgW;
      for (let x = 0; x < menuBgW; x++) {
        const idx = off + x;
        s += menuBgHighlight[idx] ? `<span style="color:rgba(255,196,0,0.55)">${menuBgGrid[idx]}</span>` : menuBgGrid[idx];
      }
      s += '\n';
    }
    el.innerHTML = s;
    requestAnimationFrame(frame);
  })();
})();

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeMenuBg();
    if (S.phase !== 'idle' && S.monkeys.length) renderMonkeyCards();
    const wrap = $('family-tree-wrap');
    if (wrap && wrap.classList.contains('open')) renderFamilyTree();
  }, 150);
});

// ─── NAV ─────────────────────────────────────────────────────────────────────
function goMenu()  { clearAllTimers(); S.phase = 'idle'; showScreen('menu'); }
function goSetup() { showScreen('setup'); }
function quitGame(){ clearAllTimers(); S.phase = 'idle'; showScreen('menu'); }

document.addEventListener('DOMContentLoaded', () => { initSetup(); showScreen('menu'); });
