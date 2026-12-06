(function (root) {
  function merge(prev, time, helped = false) {
    const num = v => (Number.isFinite(v) ? v : 0);
    const p = prev || {};
    const best = Number.isFinite(p.bestTime) ? p.bestTime : null;
    return {
      playCount: num(p.playCount) + 1,
      bestTime: helped ? best : best === null ? time : Math.min(best, time),
      totalTime: num(p.totalTime) + time,
    };
  }

  // key "<size step>-<level>", e.g. "2-3"
  const recordKey = (size, level) => size + '-' + level;

  // mine layout as hex, four cells per digit, so a solved board stays a short string
  function packBits(bits) {
    let out = '';
    for (let i = 0; i < bits.length; i += 4) {
      let n = 0;
      for (let j = 0; j < 4; j++) if (+bits[i + j] === 1) n |= 8 >> j;
      out += n.toString(16);
    }
    return out;
  }
  const unpackBits = (hex, count) => Array.from({ length: count }, (_, i) => (parseInt(hex[i >> 2] || '0', 16) >> (3 - (i & 3))) & 1);

  const HISTORY_CAP = 50;
  // one solved board: enough to draw it again, newest first, capped so the user document stays small
  function historyEntry(game, puzzle, time, helped, at) {
    return { at, size: puzzle.size, level: puzzle.level, time, helped: !!helped, cols: game.cols, rows: game.rows, mines: packBits(game.mines) };
  }
  const addHistory = (list, entry) => [entry, ...(Array.isArray(list) ? list : [])].slice(0, HISTORY_CAP);

  const api = { merge, recordKey, packBits, unpackBits, historyEntry, addHistory, HISTORY_CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameRecords = api;
})(typeof window !== 'undefined' ? window : globalThis);
