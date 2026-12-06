(function (root) {
  // size step -> [cols, rows]; all fit a 360px phone with cells >= 18px
  const DIMS = { 1: [9, 9], 2: [10, 13], 3: [12, 18], 4: [16, 24] };
  const SIZE_STEPS = [1, 2, 3, 4];
  const SIZE_LABELS = { 1: '9×9', 2: '10×13', 3: '12×18', 4: '16×24' };
  const LEVELS = [1, 2, 3, 4, 5];
  const LEVEL_LABELS = { 1: '아주 쉬움', 2: '쉬움', 3: '보통', 4: '어려움', 5: '아주 어려움' };
  const BASIC = 1, OVERLAP = 2, GLOBAL = 3;
  // tier: strongest technique allowed; clear: empty radius around the start; minOverlap: overlap steps the board must need
  const CONFIG = {
    1: { density: 0.11, tier: BASIC, clear: 2, minOverlap: 0 },
    2: { density: 0.14, tier: BASIC, clear: 1, minOverlap: 0 },
    3: { density: 0.16, tier: OVERLAP, clear: 1, minOverlap: 2 },
    4: { density: 0.18, tier: OVERLAP, clear: 1, minOverlap: 6 },
    5: { density: 0.20, tier: GLOBAL, clear: 1, minOverlap: 10 },
  };
  const MIN_OVERLAP_SCALE = { 1: 0.5, 2: 0.75, 3: 1, 4: 1.5 };

  const geoCache = {};
  function geometry(cols, rows) {
    const key = cols + 'x' + rows;
    if (geoCache[key]) return geoCache[key];
    const N = cols * rows, nb = [];
    for (let i = 0; i < N; i++) {
      const r = Math.floor(i / cols), c = i % cols, list = [];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) list.push(rr * cols + cc);
      }
      nb.push(list);
    }
    return (geoCache[key] = { cols, rows, N, nb });
  }

  function counts(cols, rows, mines) {
    const { N, nb } = geometry(cols, rows);
    const out = new Array(N);
    for (let i = 0; i < N; i++) { let k = 0; for (const j of nb[i]) k += mines[j]; out[i] = k; }
    return out;
  }

  const mineCount = (step, level) => { const [c, r] = DIMS[step]; return Math.round(c * r * CONFIG[level].density); };
  const chebyshev = (cols, a, b) => Math.max(Math.abs(Math.floor(a / cols) - Math.floor(b / cols)), Math.abs((a % cols) - (b % cols)));

  // --- logical solver ------------------------------------------------------
  // state per cell: 0 unknown, 1 open, 2 known mine. The solver only looks at numbers of open cells.
  const U = 0, OPEN = 1, MINE = 2;

  function openFrom(st, idx) {
    const stack = [idx];
    while (stack.length) {
      const i = stack.pop();
      if (st.know[i] !== U) continue;
      st.know[i] = OPEN;
      st.opened++;
      if (st.num[i] === 0) for (const j of st.geo.nb[i]) if (st.know[j] === U) stack.push(j);
    }
  }

  // constraints of open numbers that still touch unknown cells: { at, cells, m }
  function constraints(st) {
    const out = [];
    const { nb, N } = st.geo;
    for (let i = 0; i < N; i++) {
      if (st.know[i] !== OPEN) continue;
      const cells = [];
      let m = st.num[i];
      for (const j of nb[i]) { if (st.know[j] === U) cells.push(j); else if (st.know[j] === MINE) m--; }
      if (cells.length) out.push({ at: i, cells, m });
    }
    return out;
  }

  function basicPass(cs, safe, mine) {
    for (const c of cs) {
      if (c.m === 0) for (const j of c.cells) safe.add(j);
      else if (c.m === c.cells.length) for (const j of c.cells) mine.add(j);
    }
  }

  // two numbers that share unknown cells: bound the mines in the shared part, then each side's private part
  function overlapPass(st, cs, safe, mine) {
    const byAt = new Map(cs.map(c => [c.at, c]));
    const { cols } = st.geo;
    for (const a of cs) {
      const ar = Math.floor(a.at / cols), ac = a.at % cols;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        if (!dr && !dc) continue;
        const r = ar + dr, c = ac + dc;
        if (r < 0 || c < 0 || r >= st.geo.rows || c >= cols) continue;
        const b = byAt.get(r * cols + c);
        if (!b) continue;
        const bSet = new Set(b.cells);
        const shared = a.cells.filter(j => bSet.has(j));
        if (!shared.length) continue;
        const aOnly = a.cells.filter(j => !bSet.has(j));
        const bOnly = b.cells.filter(j => !shared.includes(j));
        const lo = Math.max(0, a.m - aOnly.length, b.m - bOnly.length);
        const hi = Math.min(shared.length, a.m, b.m);
        if (aOnly.length) {
          if (a.m - lo === 0) for (const j of aOnly) safe.add(j);
          else if (a.m - hi === aOnly.length) for (const j of aOnly) mine.add(j);
        }
        if (bOnly.length) {
          if (b.m - lo === 0) for (const j of bOnly) safe.add(j);
          else if (b.m - hi === bOnly.length) for (const j of bOnly) mine.add(j);
        }
        if (lo === hi && (lo === 0 || lo === shared.length)) for (const j of shared) (lo === 0 ? safe : mine).add(j);
      }
    }
  }

  // total mine count: disjoint numbers hold exactly their mines, the rest of the board holds what is left
  function globalPass(st, cs, safe, mine) {
    const unknown = [];
    for (let i = 0; i < st.geo.N; i++) if (st.know[i] === U) unknown.push(i);
    const left = st.total - st.mines;
    if (left === 0) { for (const j of unknown) safe.add(j); return; }
    if (left === unknown.length) { for (const j of unknown) mine.add(j); return; }
    const used = new Set();
    let packed = 0;
    for (const c of cs.slice().sort((x, y) => x.cells.length - y.cells.length)) {
      if (c.cells.some(j => used.has(j))) continue;
      for (const j of c.cells) used.add(j);
      packed += c.m;
    }
    const rest = unknown.filter(j => !used.has(j));
    if (!rest.length) return;
    if (packed === left) for (const j of rest) safe.add(j);
    else if (left - packed === rest.length) for (const j of rest) mine.add(j);
  }

  // know: optional starting knowledge (array of U/OPEN/MINE) instead of opening `start`.
  // oneWave: stop after the first wave that found something. Returns stats and final knowledge.
  function runSolver({ cols, rows, num, total }, start, tier = GLOBAL, opts = {}) {
    const geo = geometry(cols, rows);
    const st = { geo, num, total, know: opts.know ? opts.know.slice() : new Array(geo.N).fill(U), opened: 0, mines: 0 };
    for (const v of st.know) { if (v === OPEN) st.opened++; else if (v === MINE) st.mines++; }
    if (start != null && st.know[start] === U) openFrom(st, start);
    const stats = { basic: 0, overlap: 0, global: 0, waves: 0, stuck: false };
    const safeTotal = geo.N - total;
    let first = null;
    while (st.opened < safeTotal) {
      const cs = constraints(st);
      const safe = new Set(), mine = new Set();
      let kind = 'basic';
      basicPass(cs, safe, mine);
      if (!safe.size && !mine.size && tier >= OVERLAP) { kind = 'overlap'; overlapPass(st, cs, safe, mine); }
      if (!safe.size && !mine.size && tier >= GLOBAL) { kind = 'global'; globalPass(st, cs, safe, mine); }
      if (!safe.size && !mine.size) { stats.stuck = true; break; }
      stats.waves++;
      stats[kind] += safe.size + mine.size;
      if (opts.oneWave) { first = { safe: [...safe], mine: [...mine], kind }; break; }
      for (const j of mine) if (st.know[j] === U) { st.know[j] = MINE; st.mines++; }
      for (const j of safe) openFrom(st, j);
    }
    return { solved: st.opened >= safeTotal, stats, know: st.know, first };
  }

  function solve(cols, rows, mines, start, tier = GLOBAL) {
    const num = counts(cols, rows, mines);
    if (mines[start]) return { solved: false, stats: { stuck: true }, know: null };
    return runSolver({ cols, rows, num, total: mines.reduce((s, v) => s + v, 0) }, start, tier);
  }

  // --- generator ------------------------------------------------------------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

  const MAX_REPAIRS = 400;

  function* steps(step, level, start, rng) {
    const [cols, rows] = DIMS[step], cfg = CONFIG[level], geo = geometry(cols, rows);
    const total = mineCount(step, level);
    const minOverlap = Math.round(cfg.minOverlap * MIN_OVERLAP_SCALE[step]);
    const free = new Array(geo.N).fill(false);
    for (let i = 0; i < geo.N; i++) free[i] = chebyshev(cols, i, start) <= cfg.clear;
    const spots = [];
    for (let i = 0; i < geo.N; i++) if (!free[i]) spots.push(i);
    for (let attempt = 0; ; attempt++) {
      const mines = new Array(geo.N).fill(0);
      const pool = spots.slice();
      for (let k = 0; k < total; k++) {
        const at = Math.floor(rng() * pool.length);
        mines[pool[at]] = 1;
        pool[at] = pool[pool.length - 1];
        pool.pop();
      }
      for (let repair = 0; repair < MAX_REPAIRS; repair++) {
        const res = solve(cols, rows, mines, start, cfg.tier);
        yield;
        if (res.solved) {
          if (res.stats.overlap >= minOverlap) return { step, level, cols, rows, mines: mines.join(''), start, stats: res.stats, attempts: attempt + 1, repairs: repair };
          break;
        }
        // move one undecided frontier mine into a cell nothing points at yet
        const know = res.know;
        const touched = new Array(geo.N).fill(false);
        for (let i = 0; i < geo.N; i++) if (know[i] === OPEN) for (const j of geo.nb[i]) touched[j] = true;
        const frontier = [], inner = [];
        for (let i = 0; i < geo.N; i++) {
          if (know[i] !== U) continue;
          if (touched[i]) { if (mines[i]) frontier.push(i); } else if (!mines[i] && !free[i]) inner.push(i);
        }
        if (!frontier.length || !inner.length) break;
        mines[pick(frontier, rng)] = 0;
        mines[pick(inner, rng)] = 1;
      }
    }
  }

  function generate(step, level, start, rng = Math.random) {
    const it = steps(step, level, start, rng);
    for (;;) { const s = it.next(); if (s.done) return s.value; }
  }

  function generateAsync(step, level, start, rng = Math.random, sliceMs = 12) {
    return new Promise((resolve, reject) => {
      const it = steps(step, level, start, rng);
      const run = () => {
        try {
          const until = Date.now() + sliceMs;
          for (;;) {
            const s = it.next();
            if (s.done) return resolve(s.value);
            if (Date.now() >= until) return setTimeout(run, 0);
          }
        } catch (e) { reject(e); }
      };
      setTimeout(run, 0);
    });
  }

  // a centre-ish start cell for rooms, so everyone begins from the same opening
  function roomStart(step, rng = Math.random) {
    const [cols, rows] = DIMS[step];
    const r = 2 + Math.floor(rng() * (rows - 4)), c = 2 + Math.floor(rng() * (cols - 4));
    return r * cols + c;
  }

  // shape check for boards that arrive from the room database
  function validBoard(b) {
    if (!b || !SIZE_STEPS.includes(b.step) || !LEVELS.includes(b.level)) return false;
    const [cols, rows] = DIMS[b.step];
    if (b.cols !== cols || b.rows !== rows || typeof b.mines !== 'string' || b.mines.length !== cols * rows || !/^[01]+$/.test(b.mines)) return false;
    if (!Number.isInteger(b.start) || b.start < 0 || b.start >= cols * rows || b.mines[b.start] === '1') return false;
    return true;
  }

  const api = {
    DIMS, SIZE_STEPS, SIZE_LABELS, LEVELS, LEVEL_LABELS, CONFIG, TIERS: { BASIC, OVERLAP, GLOBAL }, KNOW: { U, OPEN, MINE },
    geometry, counts, mineCount, runSolver, solve, generate, generateAsync, roomStart, validBoard, mulberry32,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Minesweeper = api;
})(typeof window !== 'undefined' ? window : globalThis);
