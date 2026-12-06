(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Minesweeper = isNode ? require('./minesweeper.js') : root.Minesweeper;
  if (!Minesweeper) throw new Error('game-state.js: load minesweeper.js before game-state.js');
  const HIDDEN = 0, OPEN = 1, FLAG = 2, BOOM = 3;
  const LOCK_MS = 10000;
  // solo: a mine ends the board (a shield can undo that once); match: a mine locks input for LOCK_MS
  const SOLO_RULES = { lockMs: 0, loseOnMine: true };
  const MATCH_RULES = { lockMs: LOCK_MS, loseOnMine: false };

  // a board nobody has tapped yet: same shape, no mines decided
  const blank = (cols, rows) => ({ cols, rows, mines: null, cells: new Array(cols * rows).fill(HIDDEN), total: 0, finishedAt: null, failedAt: null, lockedUntil: 0 });

  function create(board, startedAt, rules = SOLO_RULES) {
    const { cols, rows } = board;
    const mines = board.mines.split('').map(Number);
    const total = mines.reduce((a, b) => a + b, 0);
    const s = {
      cols, rows, mines, num: Minesweeper.counts(cols, rows, mines), total, safeTotal: cols * rows - total,
      cells: new Array(cols * rows).fill(HIDDEN), opened: 0,
      mistakes: 0, lockedUntil: 0, startedAt, finishedAt: null, failedAt: null, boomAt: null,
      rules, helped: false, shieldUsed: false,
    };
    return reveal(s, [board.start], startedAt);
  }

  const isLocked = (s, now) => now < s.lockedUntil;
  const lockRemainingMs = (s, now) => Math.max(0, s.lockedUntil - now);
  const isFailed = s => s.failedAt !== null;
  const blocked = (s, now) => !s.mines || s.finishedAt !== null || isFailed(s) || isLocked(s, now);
  const elapsedSeconds = (s, now) => Math.floor(((s.finishedAt ?? s.failedAt ?? now) - s.startedAt) / 1000);
  const progress = s => (s.safeTotal ? Math.floor((100 * s.opened) / s.safeTotal) : 0);
  const isComplete = s => !!s.mines && s.opened === s.safeTotal;
  const minesLeft = s => s.total - s.cells.reduce((k, v) => k + (v === FLAG || v === BOOM ? 1 : 0), 0);

  // opens the given hidden cells (zeros spread); the first mine met is handled by the rules
  function reveal(s, list, now) {
    const cells = s.cells.slice();
    const { nb } = Minesweeper.geometry(s.cols, s.rows);
    let opened = s.opened, extra = {};
    for (const idx of list) {
      if (cells[idx] !== HIDDEN) continue;
      if (s.mines[idx]) {
        cells[idx] = BOOM;
        extra = s.rules.loseOnMine
          ? { failedAt: now, boomAt: idx }
          : { mistakes: s.mistakes + 1, lockedUntil: now + s.rules.lockMs, boomAt: idx };
        break;
      }
      const stack = [idx];
      while (stack.length) {
        const i = stack.pop();
        if (cells[i] !== HIDDEN) continue;
        cells[i] = OPEN;
        opened++;
        if (s.num[i] === 0) for (const j of nb[i]) if (cells[j] === HIDDEN) stack.push(j);
      }
    }
    const done = opened === s.safeTotal && !extra.failedAt;
    return { ...s, ...extra, cells, opened, finishedAt: done ? now : s.finishedAt };
  }

  function openCell(s, idx, now) {
    if (blocked(s, now) || s.cells[idx] !== HIDDEN) return s;
    return reveal(s, [idx], now);
  }

  function toggleFlag(s, idx, now) {
    const v = s.cells[idx];
    if (blocked(s, now) || (v !== HIDDEN && v !== FLAG)) return s;
    const cells = s.cells.slice();
    cells[idx] = v === HIDDEN ? FLAG : HIDDEN;
    return { ...s, cells };
  }

  // a number whose flags (and stepped mines) already match it opens the rest of its neighbours
  function chord(s, idx, now) {
    if (blocked(s, now) || s.cells[idx] !== OPEN || s.num[idx] === 0) return s;
    const around = Minesweeper.geometry(s.cols, s.rows).nb[idx];
    const marked = around.filter(j => s.cells[j] === FLAG || s.cells[j] === BOOM).length;
    if (marked !== s.num[idx]) return s;
    const hidden = around.filter(j => s.cells[j] === HIDDEN);
    return hidden.length ? reveal(s, hidden, now) : s;
  }

  // gesture -> what it does; tap on a number chords, long press does the other mode
  function actionFor(mode, v, gesture) {
    if (v === OPEN) return gesture === 'right' ? null : 'chord';
    if (v === BOOM) return null;
    if (gesture === 'right') return 'flag';
    if (gesture === 'middle') return null;
    const primary = gesture === 'long' ? (mode === 'flag' ? 'open' : 'flag') : mode === 'flag' ? 'flag' : 'open';
    return primary === 'open' && v === FLAG ? null : primary;
  }

  function act(s, idx, action, now) {
    if (action === 'open') return openCell(s, idx, now);
    if (action === 'flag') return toggleFlag(s, idx, now);
    if (action === 'chord') return chord(s, idx, now);
    return s;
  }

  // after stepping on a mine (solo): carry on once, the time spent deciding does not count
  function useShield(s, now) {
    if (!isFailed(s) || s.shieldUsed || s.finishedAt !== null) return s;
    return { ...s, failedAt: null, startedAt: s.startedAt + (now - s.failedAt), shieldUsed: true, helped: true, mistakes: s.mistakes + 1 };
  }

  // the next sure move from what is on screen (open numbers and stepped mines, never the player's flags):
  // open a safe cell, or else flag a sure mine. Returns s when there is nothing to do.
  function hint(s, now) {
    if (blocked(s, now)) return s;
    const { U, OPEN: K_OPEN, MINE } = Minesweeper.KNOW;
    const know = s.cells.map(v => (v === OPEN ? K_OPEN : v === BOOM ? MINE : U));
    for (;;) {
      const r = Minesweeper.runSolver({ cols: s.cols, rows: s.rows, num: s.num, total: s.total }, null, Minesweeper.TIERS.GLOBAL, { know, oneWave: true });
      if (!r.first) return s;
      const safe = r.first.safe.filter(j => s.cells[j] !== OPEN);
      if (safe.length) {
        const pick = safe.find(j => s.cells[j] === HIDDEN) ?? safe[0];
        const cells = s.cells.slice();
        cells[pick] = HIDDEN;
        return { ...reveal({ ...s, cells }, [pick], now), helped: true, hinted: pick };
      }
      const fresh = r.first.mine.filter(j => s.cells[j] === HIDDEN);
      if (fresh.length) {
        const cells = s.cells.slice();
        cells[fresh[0]] = FLAG;
        return { ...s, cells, helped: true, hinted: fresh[0] };
      }
      for (const j of r.first.mine) know[j] = MINE;
    }
  }

  const api = {
    HIDDEN, OPEN, FLAG, BOOM, LOCK_MS, SOLO_RULES, MATCH_RULES,
    blank, create, openCell, toggleFlag, chord, actionFor, act, useShield, hint,
    isFailed, isBlocked: blocked, isLocked, lockRemainingMs, progress, isComplete, minesLeft, elapsedSeconds,
  };
  if (isNode) module.exports = api;
  else root.MinesweeperGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
