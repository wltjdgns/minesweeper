const MB_noSelect = { touchAction: 'manipulation', userSelect: 'none', WebkitUserSelect: 'none', WebkitTapHighlightColor: 'transparent' };
const MB_LONG_MS = 380, MB_MOVE_PX = 10;
const MB_holdCss = '@keyframes MB_hold{from{transform:scale(.2);opacity:0}to{transform:scale(1);opacity:.45}}';

function MineIcon({ color = 'var(--mine)', size = '62%' }) {
  return (
    <svg viewBox="0 0 20 20" style={{ width: size, height: size, pointerEvents: 'none' }} aria-hidden="true">
      <path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2.2 2.2M13.8 13.8L16 16M4 16l2.2-2.2M13.8 6.2L16 4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="10" cy="10" r="5.6" fill={color} />
      <circle cx="8" cy="8" r="1.5" fill="var(--open)" opacity="0.8" />
    </svg>
  );
}

function FlagIcon({ size = '62%' }) {
  return (
    <svg viewBox="0 0 20 20" style={{ width: size, height: size, pointerEvents: 'none' }} aria-hidden="true">
      <path d="M6 2.5v14" stroke="var(--ink)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M6.6 3l9 3.6-9 3.6z" fill="var(--flag)" />
      <path d="M3.5 17.2h7" stroke="var(--ink)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// one cell as it looks; reveal flags every mine once the board is won
function MB_Cell({ v, n, mine, cell, reveal, hinted, boom }) {
  const { HIDDEN, OPEN, FLAG, BOOM } = MinesweeperGame;
  const bevel = Math.max(1, Math.round(cell * 0.09));
  const base = { width: cell, height: cell, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' };
  if (v === OPEN) {
    return (
      <div data-v="open" data-n={n} style={{ ...base, background: 'var(--open)', boxShadow: 'inset -1px -1px 0 var(--grid)' }}>
        {n > 0 && <span style={{ fontFamily: 'var(--font-num)', fontWeight: 800, fontSize: Math.round(cell * 0.62), lineHeight: 1, color: `var(--n${n})` }}>{n}</span>}
        {hinted && <div style={{ position: 'absolute', inset: 1, borderRadius: 3, boxShadow: 'inset 0 0 0 2px var(--accent)' }} />}
      </div>
    );
  }
  if (v === BOOM) {
    return <div data-v="boom" style={{ ...base, background: 'var(--boom)', boxShadow: boom ? 'inset 0 0 0 2px var(--danger)' : 'inset -1px -1px 0 var(--grid)' }}><MineIcon /></div>;
  }
  const flagged = v === FLAG || (reveal && mine);
  return (
    <div data-v={v === FLAG ? 'flag' : 'hidden'} style={{
      ...base, background: 'var(--tile)', boxShadow: `inset ${bevel}px ${bevel}px 0 var(--tile-hi), inset -${bevel}px -${bevel}px 0 var(--tile-lo)`,
    }}>
      {flagged && <FlagIcon />}
      {hinted && <div style={{ position: 'absolute', inset: 1, borderRadius: 3, boxShadow: 'inset 0 0 0 2px var(--accent)' }} />}
    </div>
  );
}

const MineBoard = React.memo(function MineBoard({ state, size, onAct, disabled, reveal = false, hinted = null }) {
  const { cols, rows } = state;
  const cell = Math.max(12, Math.min(44, Math.floor(Math.min(size.width / cols, size.height / rows))));
  const pressRef = React.useRef(null);
  const [holding, setHolding] = React.useState(null);

  const cancel = () => {
    const p = pressRef.current;
    if (p) clearTimeout(p.timer);
    pressRef.current = null;
    setHolding(null);
  };
  React.useEffect(() => { if (disabled) cancel(); }, [disabled]);
  React.useEffect(() => cancel, []);

  const at = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < 0 || y < 0 || x >= cols * cell || y >= rows * cell) return null;
    return { x, y, idx: Math.floor(y / cell) * cols + Math.floor(x / cell) };
  };

  const down = e => {
    if (disabled || pressRef.current) return;
    const p = at(e);
    if (!p) return;
    e.preventDefault();
    if (e.button === 2) return onAct(p.idx, 'right');
    if (e.button === 1) return onAct(p.idx, 'middle');
    if (e.button !== 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    const press = { id: e.pointerId, idx: p.idx, x: p.x, y: p.y, done: false };
    press.timer = setTimeout(() => {
      press.done = true;
      setHolding(null);
      if (navigator.vibrate) navigator.vibrate(12);
      onAct(press.idx, 'long');
    }, MB_LONG_MS);
    pressRef.current = press;
    setHolding(p.idx);
  };
  const move = e => {
    const p = pressRef.current;
    if (!p || p.id !== e.pointerId || p.done) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (Math.hypot(e.clientX - r.left - p.x, e.clientY - r.top - p.y) > MB_MOVE_PX) cancel();
  };
  const up = e => {
    const p = pressRef.current;
    if (!p || p.id !== e.pointerId) return;
    const tap = !p.done && e.type === 'pointerup';
    cancel();
    if (tap) onAct(p.idx, 'tap');
  };

  return (
    <div data-board data-cols={cols} data-rows={rows} data-cell={cell} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onContextMenu={e => e.preventDefault()} onAuxClick={e => e.preventDefault()}
      style={{
        ...MB_noSelect, touchAction: 'none', position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cell}px)`,
        width: cols * cell, height: rows * cell, borderRadius: 6, overflow: 'hidden', boxShadow: '0 0 0 2px var(--tile-lo)', cursor: disabled ? 'default' : 'pointer',
      }}>
      <style>{MB_holdCss}</style>
      {state.cells.map((v, i) => (
        <MB_Cell key={i} v={v} n={state.num ? state.num[i] : 0} mine={state.mines ? state.mines[i] === 1 : false} cell={cell}
          reveal={reveal} hinted={hinted === i} boom={state.boomAt === i} />
      ))}
      {holding !== null && (
        <div data-hold style={{
          position: 'absolute', left: (holding % cols) * cell - cell * 0.3, top: Math.floor(holding / cols) * cell - cell * 0.3, width: cell * 1.6, height: cell * 1.6,
          borderRadius: '50%', background: 'var(--accent)', pointerEvents: 'none', animation: `MB_hold ${MB_LONG_MS - 100}ms linear 100ms both`,
        }} />
      )}
    </div>
  );
});

const MB_button = {
  ...MB_noSelect, minHeight: 48, borderRadius: 12, border: '1px solid var(--hairline)', background: 'var(--paper-warm)',
  color: 'var(--ink)', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 15, cursor: 'pointer', padding: '0 12px', minWidth: 0,
};
const MB_hintText = { flex: 1, minWidth: 0, fontFamily: 'var(--font-body)', fontSize: 13, lineHeight: 1.35, color: 'var(--ink-mute)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' };

function MB_ModeToggle({ mode, onMode }) {
  const seg = (m, label, icon) => {
    const on = mode === m;
    return (
      <button key={m} data-mode={m} aria-pressed={on} onClick={() => onMode(m)} style={{
        ...MB_noSelect, minHeight: 44, minWidth: 44, padding: '0 12px', display: 'flex', alignItems: 'center', gap: 6, border: 'none', borderRadius: 12,
        background: on ? 'var(--mark)' : 'transparent', color: on ? 'var(--paper)' : 'var(--ink-soft)',
        fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', cursor: 'pointer',
      }}>
        <span style={{ width: 18, height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</span>{label}
      </button>
    );
  };
  return (
    <div role="group" aria-label="누르면" data-mode-toggle style={{ display: 'flex', flexShrink: 0, borderRadius: 12, background: 'var(--paper-warm)', boxShadow: 'inset 0 0 0 1px var(--hairline)' }}>
      {seg('open', '열기', <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /></svg>)}
      {seg('flag', '깃발', <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 2v12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M5 2.5l8 3-8 3z" fill="currentColor" /></svg>)}
    </div>
  );
}

const MB_fine = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: fine)').matches;
const MB_hintFor = mode => (MB_fine
  ? '왼쪽 클릭 열기, 오른쪽 클릭 깃발. 숫자를 클릭하면 둘레를 한 번에 열어요. F 키로 모드 바꾸기'
  : mode === 'flag' ? '누르면 깃발, 길게 누르면 열기. 숫자를 누르면 둘레를 한 번에 열어요' : '누르면 열기, 길게 누르면 깃발. 숫자를 누르면 둘레를 한 번에 열어요');

function MineTools({ state, now, mode, onMode, helps = [], disabled }) {
  const locked = state.mines && MinesweeperGame.isLocked(state, now);
  const lockSec = Math.ceil(MinesweeperGame.lockRemainingMs(state, now) / 1000);
  return (
    <div style={{ position: 'relative', width: '100%', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <MB_ModeToggle mode={mode} onMode={onMode} />
        {helps.map(h => {
          const off = disabled || h.disabled;
          return (
            <button key={h.label} data-help={h.id} disabled={off} onClick={h.onClick} title={h.title}
              style={{ ...MB_button, minHeight: 44, flex: '0 1 auto', whiteSpace: 'nowrap', ...(off ? { opacity: 0.4, cursor: 'default' } : null) }}>
              {h.label}
            </button>
          );
        })}
      </div>
      <span data-hint style={MB_hintText}>{MB_hintFor(mode)}</span>
      {locked && (
        <div data-pad="lock" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 16, color: 'var(--danger)' }}>
          <span style={{ background: 'var(--paper)', border: '1px solid var(--danger)', borderRadius: 12, padding: '6px 12px' }}>지뢰! {lockSec}초 쉬어요</span>
        </div>
      )}
    </div>
  );
}

Object.assign(window, { MineBoard, MineTools, MineIcon, FlagIcon, MineCell: MB_Cell });
