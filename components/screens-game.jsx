const GS_formatClock = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const GS_smallButton = {
  minHeight: 44, padding: '0 14px', borderRadius: 12, border: '1px solid var(--hairline)', background: 'var(--paper-warm)',
  color: 'var(--ink)', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 14, cursor: 'pointer',
  touchAction: 'manipulation', userSelect: 'none',
};

const GS_DONE = { finished: true, gaveup: true };
const GS_savedMatches = new Set();
const GS_store = (area, key, value) => {
  try {
    const s = window[area];
    if (value === undefined) return s.getItem(key);
    s.setItem(key, value);
  } catch (e) {}
  return null;
};

const GS_ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

function GS_Opponents({ players, userId, layout }) {
  const list = Object.entries(players || {}).filter(([uid, p]) => uid !== userId && p.displayName).sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0));
  if (list.length === 0) return null;
  const row = layout === 'row';
  return (
    <div data-opponents style={row
      ? { display: 'flex', gap: 6, overflowX: 'auto', flexShrink: 0 }
      : { display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto', flex: '0 1 auto', minHeight: 46 }}>
      {list.map(([uid, p]) => {
        const done = p.status === 'finished';
        const label = done ? '완료' : p.status === 'gaveup' ? '그만둠' : `${p.progress || 0}%`;
        return (
          <div key={uid} data-opponent style={{ flex: row ? '0 0 116px' : 'none', minWidth: 0, boxSizing: 'border-box', padding: '4px 8px', borderRadius: 10, border: '1px solid var(--hairline)', background: 'var(--paper-warm)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 12, lineHeight: '16px' }}>
              <span style={{ ...GS_ellipsis, fontWeight: 600, color: 'var(--ink)' }}>{p.displayName}</span>
              <span style={{ flexShrink: 0, color: 'var(--ink-mute)', fontVariantNumeric: 'tabular-nums' }}>실수 {p.mistakes || 0}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--paper-dark)', overflow: 'hidden' }}>
                <div style={{ width: `${done ? 100 : p.progress || 0}%`, height: '100%', background: done ? 'var(--accent)' : 'var(--mark-light)' }} />
              </div>
              <span style={{ flexShrink: 0, fontSize: 12, lineHeight: '16px', fontWeight: 700, color: 'var(--ink-soft)', fontVariantNumeric: 'tabular-nums' }}>{label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function GameScreen({ puzzle: soloPuzzle, multi = null, onFinish, onQuit, breakpoint }) {
  const room = multi && multi.room;
  const puzzle = multi ? roomPuzzle(room.config) : soloPuzzle;
  const [cols, rows] = Minesweeper.DIMS[puzzle.size];
  const [game, setGame] = React.useState(() => MinesweeperGame.blank(cols, rows));
  const [making, setMaking] = React.useState(false);
  const [now, setNow] = React.useState(Date.now());
  const [pausedAt, setPausedAt] = React.useState(null);
  const [area, setArea] = React.useState({ width: 0, height: 0 });
  const boardAreaRef = React.useRef(null);
  const { isMobile, isShortScreen, isLandscape: horizontal, isWide } = breakpoint;
  const finishedRef = React.useRef(false);
  const [mode, setMode] = React.useState(() => (GS_store('sessionStorage', 'minesweeper-input-mode') === 'flag' ? 'flag' : 'open'));
  React.useEffect(() => { GS_store('sessionStorage', 'minesweeper-input-mode', mode); }, [mode]);
  const gameRef = React.useRef(game);
  gameRef.current = game;
  const mountedRef = React.useRef(true);
  React.useEffect(() => () => { mountedRef.current = false; }, []);
  const userId = multi && multi.userId;
  const chat = (multi && multi.chat) || [];
  const lastChatId = chat.length ? chat[chat.length - 1].id : null;
  const chatSide = !!multi && horizontal && isWide && !isShortScreen;
  const [chatOpen, setChatOpen] = React.useState(chatSide);
  const [seenChatId, setSeenChatId] = React.useState(lastChatId);
  const [gaveUp, setGaveUp] = React.useState(false);
  const [toast, setToast] = React.useState(null);
  const [spending, setSpending] = React.useState(false);
  const spendingRef = React.useRef(false);
  const [hinted, setHinted] = React.useState(null);
  const coins = useCoins();
  const sentRef = React.useRef({ progress: 0, mistakes: 0 });
  const prevPlayersRef = React.useRef(room ? room.players : null);
  const coinDetail = { size: puzzle.size, difficulty: puzzle.level };
  const started = !!game.mines;

  React.useEffect(() => {
    if (multi) setGame(MinesweeperGame.create(room.boardData, room.startTime - window.getServerTimeOffset(), MinesweeperGame.MATCH_RULES));
  }, []);

  // solo: the board is made around the first opened cell, so the first tap always opens space
  const firstOpen = idx => {
    if (making) return;
    setMaking(true);
    Minesweeper.generateAsync(puzzle.size, puzzle.level, idx).then(board => {
      if (!mountedRef.current) return;
      setGame(MinesweeperGame.create(board, Date.now(), MinesweeperGame.SOLO_RULES));
      setMaking(false);
    });
  };

  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  React.useEffect(() => {
    if (window.__minesweeperHarness) window.__state = game;
    if (!started || finishedRef.current || game.finishedAt === null) return;
    finishedRef.current = true;
    if (multi) {
      const finishTime = Math.floor((game.finishedAt + window.getServerTimeOffset() - room.startTime) / 1000);
      window.finishMultiPlayer(multi.roomId, userId, finishTime).catch(e => console.error('finish failed:', e));
      const key = multi.roomId + ':' + room.startTime;
      if (!GS_savedMatches.has(key)) {
        GS_savedMatches.add(key);
        window.saveMinesweeperRecord(puzzle, finishTime, false, GameRecords.historyEntry(game, puzzle, finishTime, false, Date.now()));
      }
      grantCoins(key, '완료', earnCoins(CoinRules.reward('minesweeper', coinDetail), 'minesweeper-match-clear'));
      grantCoins(key, '오늘의 첫 판', claimDailyCoins);
      return;
    }
    const time = MinesweeperGame.elapsedSeconds(game, game.finishedAt);
    onFinish && onFinish({ time, puzzle, helped: game.helped, entry: GameRecords.historyEntry(game, puzzle, time, game.helped, Date.now()) });
  }, [game]);

  const giveUpBoard = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const g = gameRef.current;
    onFinish && onFinish({ time: MinesweeperGame.elapsedSeconds(g, g.failedAt), puzzle, failed: true, helped: g.helped });
  };

  React.useEffect(() => {
    const el = boardAreaRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setArea({ width: Math.max(0, Math.floor(r.width)), height: Math.max(0, Math.floor(r.height)) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [horizontal, !!multi && (gaveUp || game.finishedAt !== null)]);

  React.useEffect(() => {
    if (!multi || !started || game.finishedAt !== null) return;
    const progress = MinesweeperGame.progress(game);
    if (progress === sentRef.current.progress && game.mistakes === sentRef.current.mistakes) return;
    sentRef.current = { progress, mistakes: game.mistakes };
    window.updateMultiProgress(multi.roomId, userId, progress, game.mistakes).catch(e => console.error('progress failed:', e));
  }, [game]);

  React.useEffect(() => {
    if (!multi) return;
    const check = () => {
      if (room.status === 'playing' && RoomRules.shouldFinishRoom(room.players, room.deadlineAt, Date.now() + window.getServerTimeOffset())) {
        window.finishRoom(multi.roomId).catch(() => {});
      }
    };
    check();
    const t = setInterval(check, 1000);
    return () => clearInterval(t);
  }, [room]);

  React.useEffect(() => {
    if (!multi) return;
    const prev = prevPlayersRef.current || {};
    const names = Object.entries(room.players || {})
      .filter(([uid, p]) => uid !== userId && p.status === 'finished' && (!prev[uid] || prev[uid].status !== 'finished'))
      .map(([, p]) => p.displayName);
    prevPlayersRef.current = room.players;
    if (names.length) setToast(names.join(', ') + ' 완료');
  }, [room]);

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const chatShown = !!multi && chatOpen;
  React.useEffect(() => { if (chatShown) setSeenChatId(lastChatId); }, [chatShown, lastChatId]);

  const myStatus = multi && room.players && room.players[userId] ? room.players[userId].status : null;
  const watching = !!multi && (GS_DONE[myStatus] || gaveUp || game.finishedAt !== null);
  const chatCoversBoard = chatShown && !chatSide;
  const failed = MinesweeperGame.isFailed(game);
  const active = pausedAt === null && !watching && !chatCoversBoard && game.finishedAt === null && !failed && !spending && !making;
  const activeRef = React.useRef(active);
  activeRef.current = active;
  const modeRef = React.useRef(mode);
  modeRef.current = mode;

  const act = React.useCallback((idx, gesture) => {
    if (!activeRef.current) return;
    const s = gameRef.current;
    const action = MinesweeperGame.actionFor(modeRef.current, s.cells[idx], gesture);
    if (!s.mines) { if (gesture === 'tap' || gesture === 'long') firstOpen(idx); return; }
    if (!action) return;
    setHinted(null);
    setGame(cur => MinesweeperGame.act(cur, idx, action, Date.now()));
  }, []);

  const buyHelp = async (item, apply) => {
    if (multi || spendingRef.current) return;
    spendingRef.current = true;
    setSpending(true);
    const price = CoinRules.price('minesweeper', item);
    try {
      const { value: paid, ok } = await coinStatus(Coins.spend(price, 'minesweeper-' + item));
      if (!paid) {
        if (!ok && mountedRef.current) setToast('코인을 쓰지 못했어요. 잠시 후 다시 해 주세요.');
        return;
      }
      const cur = gameRef.current;
      const next = mountedRef.current ? apply(cur, Date.now()) : cur;
      if (next === cur) Coins.earn(price, 'refund');
      else {
        setGame(next);
        if (next.hinted !== undefined) setHinted(next.hinted);
      }
    } finally {
      spendingRef.current = false;
      if (mountedRef.current) setSpending(false);
    }
  };

  React.useEffect(() => {
    const onKey = e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.code !== 'KeyF' && e.code !== 'Space')) return;
      const el = e.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (!activeRef.current) return;
      e.preventDefault();
      setMode(m => (m === 'open' ? 'flag' : 'open'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pause = () => {
    if (!active || !started) return;
    setPausedAt(Date.now());
  };
  const resume = () => {
    const d = Date.now() - pausedAt;
    setGame(s => ({ ...s, startedAt: s.startedAt + d, lockedUntil: s.lockedUntil > pausedAt ? s.lockedUntil + d : s.lockedUntil }));
    setPausedAt(null);
  };
  const quit = () => {
    const ask = !multi ? '그만하고 나갈까요? 기록은 남지 않아요.' : watching ? '방에서 나갈까요?' : '방에서 나갈까요? 이번 판 순위에서 빠져요.';
    if (!window.confirm(ask)) return;
    onQuit && onQuit();
  };
  const giveUp = () => {
    if (!window.confirm('그만두고 순위를 볼까요?')) return;
    setGaveUp(true);
    window.giveUpMulti(multi.roomId, userId).catch(e => console.error('give up failed:', e));
  };

  const compact = isMobile || isShortScreen;
  const pad = compact ? 8 : 16;

  const elapsed = started ? Math.max(0, MinesweeperGame.elapsedSeconds(game, pausedAt ?? now)) : 0;
  const remaining = multi ? RoomRules.remainingSeconds(room.deadlineAt, window.getServerTimeOffset(), now) : null;
  const chatIndex = chat.findIndex(m => m.id === seenChatId);
  const unread = chatShown ? 0 : chat.slice(chatIndex + 1).filter(m => m.userId !== userId).length;
  const multiButton = { ...GS_smallButton, padding: '0 10px' };
  const hudButton = multi || compact ? multiButton : GS_smallButton;

  const chatPanel = style => (
    <RoomChat roomId={multi.roomId} userId={userId} displayName={multi.displayName} messages={chat}
      onClose={watching ? null : () => setChatOpen(false)} emptyText="게임 중에도 채팅할 수 있어요." style={style} />
  );
  const chatToggle = multi && !(chatSide && chatOpen) && (
    <button data-chat="toggle" style={{ ...multiButton, position: 'relative' }} onClick={() => setChatOpen(o => !o)}>
      채팅
      {unread > 0 && (
        <span data-chat="unread" style={{
          position: 'absolute', top: -6, right: -6, minWidth: 20, height: 20, padding: '0 5px', boxSizing: 'border-box', borderRadius: 10,
          background: 'var(--accent)', color: 'var(--paper)', fontSize: 12, lineHeight: '20px', textAlign: 'center',
        }}>{unread > 9 ? '9+' : unread}</span>
      )}
    </button>
  );
  const deadlineLine = remaining !== null && (
    <div data-hud="deadline" style={{ flexShrink: 0, fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 15, color: 'var(--danger)', fontVariantNumeric: 'tabular-nums' }}>
      남은 시간 {GS_formatClock(remaining)}
    </div>
  );
  const toastBox = toast && (
    <div data-toast style={{ position: 'absolute', left: 0, right: 0, top: pad + 52, zIndex: 20, display: 'flex', justifyContent: 'center', pointerEvents: 'none', padding: '0 16px' }}>
      <div style={{ ...GS_ellipsis, maxWidth: '100%', padding: '10px 16px', borderRadius: 12, background: 'var(--ink)', color: 'var(--paper)', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 15 }}>{toast}</div>
    </div>
  );

  if (watching) {
    const ranked = RoomRules.rankPlayers(room.players);
    const me = ranked.find(p => p.uid === userId);
    const mine = me && me.status === 'finished' ? `내 기록 ${GS_formatClock(me.finishTime)}` : '그만뒀어요';
    return (
      <div style={{ height: '100%', overflow: 'hidden', boxSizing: 'border-box', padding: pad, display: 'flex', flexDirection: horizontal ? 'row' : 'column', gap: pad, background: 'var(--paper)', position: 'relative', fontFamily: 'var(--font-body)' }}>
        {toastBox}
        <div style={{ flex: horizontal ? 1 : '1 1 55%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 560, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 20, color: 'var(--ink)' }}>실시간 순위</div>
              <div style={{ ...GS_ellipsis, fontSize: 14, color: 'var(--ink-mute)', fontVariantNumeric: 'tabular-nums' }}>{mine}</div>
            </div>
            <button style={multiButton} onClick={quit}>나가기</button>
          </div>
          {deadlineLine || <div style={{ flexShrink: 0, fontSize: 14, color: 'var(--ink-mute)' }}>다른 사람이 끝내길 기다리는 중</div>}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            <RoomStandings ranked={ranked} userId={userId} live />
          </div>
        </div>
        {chatPanel(horizontal ? { width: 'min(340px, 45%)', flexShrink: 0 } : { flex: '1 1 45%', width: '100%', maxWidth: 560, margin: '0 auto' })}
      </div>
    );
  }

  const left = started ? MinesweeperGame.minesLeft(game) : Minesweeper.mineCount(puzzle.size, puzzle.level);
  const topBar = (
    <div data-hud="bar" style={{ display: 'flex', alignItems: 'center', gap: multi || compact ? 6 : 8, flexWrap: 'wrap', flexShrink: 0 }}>
      <span data-hud="time" style={{ fontFamily: 'var(--font-num)', fontWeight: 700, fontSize: compact ? 21 : 28, color: 'var(--ink)', minWidth: multi || compact ? 0 : 64, fontVariantNumeric: 'tabular-nums' }}>{GS_formatClock(elapsed)}</span>
      <span data-hud="mines" title="남은 지뢰 (전체 지뢰 - 꽂은 깃발)" style={{ fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 15, color: 'var(--ink-soft)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        지뢰 {left}
      </span>
      {multi && game.mistakes > 0 && <span data-hud="mistakes" style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)' }}>실수 {game.mistakes}</span>}
      <span style={{ flex: 1 }} />
      {!multi && <CoinPill />}
      {!multi && <button style={hudButton} onClick={pause} disabled={pausedAt !== null || !started}>멈춤</button>}
      {chatToggle}
      {multi && <button style={multiButton} onClick={giveUp}>그만하기</button>}
      <button style={hudButton} onClick={quit}>나가기</button>
    </div>
  );

  const cover = (children, extra) => (
    <div data-cover style={{ position: 'absolute', inset: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, ...extra }}>
      <div style={{ width: 'min(320px, 100%)', boxSizing: 'border-box', background: 'var(--paper)', border: '2px solid var(--ink)', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 12, textAlign: 'center', fontFamily: 'var(--font-body)' }}>
        {children}
      </div>
    </div>
  );
  const shieldPrice = CoinRules.price('minesweeper', 'shield'), hintPrice = CoinRules.price('minesweeper', 'hint');
  const bigButton = { ...GS_smallButton, minHeight: 48, fontSize: 16 };
  const boomCover = !multi && failed && cover(
    <>
      <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 22, color: 'var(--danger)' }}>지뢰를 밟았어요</span>
      {!game.shieldUsed
        ? <span style={{ fontSize: 14, color: 'var(--ink-soft)', lineHeight: 1.5 }}>보호막을 쓰면 이 지뢰는 표시만 되고 계속할 수 있어요. 한 판에 한 번, 최고 기록에서는 빠져요.</span>
        : <span style={{ fontSize: 14, color: 'var(--ink-soft)' }}>보호막은 이미 썼어요.</span>}
      {!game.shieldUsed && (
        <button data-help="shield" disabled={spending || coins < shieldPrice} onClick={() => buyHelp('shield', (s, t) => MinesweeperGame.useShield(s, t))}
          style={{ ...bigButton, background: 'var(--accent)', color: 'var(--paper)', borderColor: 'var(--accent)', opacity: spending || coins < shieldPrice ? 0.45 : 1 }}>
          보호막 쓰고 계속 · {shieldPrice}코인
        </button>
      )}
      {!game.shieldUsed && coins < shieldPrice && <span style={{ fontSize: 13, color: 'var(--ink-mute)' }}>코인이 모자라요</span>}
      <button data-end onClick={giveUpBoard} style={bigButton}>결과 보기</button>
    </>,
    { alignItems: 'flex-end', paddingBottom: 24 },
  );
  const pausedCover = pausedAt !== null && cover(
    <>
      <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 22, color: 'var(--ink)' }}>멈췄어요</span>
      <button style={{ ...bigButton, background: 'var(--mark)', color: 'var(--paper)', borderColor: 'var(--mark)' }} onClick={resume}>계속하기</button>
    </>,
    { background: 'var(--paper-warm)' },
  );
  const firstTip = !started && !multi && (
    <div data-first style={{ position: 'absolute', left: 0, right: 0, top: 0, display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 4 }}>
      <span style={{ marginTop: 6, padding: '6px 12px', borderRadius: 999, background: 'var(--ink)', color: 'var(--paper)', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 14 }}>
        {making ? '판 만드는 중' : '아무 칸이나 눌러 시작해요'}
      </span>
    </div>
  );

  const boardArea = (
    <div ref={boardAreaRef} style={{ position: 'relative', flex: horizontal ? '0 1 760px' : 1, alignSelf: 'stretch', minWidth: 0, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: horizontal ? 'flex-end' : 'center', overflow: 'hidden' }}>
      {area.width > 0 && area.height > 0 && (
        <div style={{ visibility: pausedAt !== null ? 'hidden' : 'visible', padding: 3 }}>
          <MineBoard state={game} size={{ width: area.width - 8, height: area.height - 8 }} onAct={act} disabled={!active} reveal={game.finishedAt !== null} hinted={hinted} />
        </div>
      )}
      {firstTip}
      {boomCover}
      {pausedCover}
      {chatCoversBoard && chatPanel({ position: 'absolute', inset: 0, zIndex: 10 })}
    </div>
  );

  const helps = multi ? [] : [
    { id: 'hint', label: `힌트 ${hintPrice}`, title: '지금 보이는 숫자로 확실한 칸 하나를 열거나 깃발을 꽂아요', disabled: !active || !started || coins < hintPrice, onClick: () => buyHelp('hint', (s, t) => MinesweeperGame.hint(s, t)) },
  ];
  const tools = <MineTools state={game} now={pausedAt ?? now} mode={mode} onMode={setMode} helps={helps} disabled={pausedAt !== null || chatCoversBoard} />;

  return (
    <div style={{ height: '100%', overflow: 'hidden', boxSizing: 'border-box', padding: pad, display: 'flex', background: 'var(--paper)', position: 'relative' }}>
      {toastBox}
      {horizontal ? (
        <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: pad * 2 }}>
          {boardArea}
          <div style={{ width: multi ? 'min(340px, 40%)' : 'min(400px, 40%)', flexShrink: 0, alignSelf: multi ? 'stretch' : 'auto', minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: compact ? 10 : 20 }}>
            {topBar}
            {deadlineLine}
            {multi && <GS_Opponents players={room.players} userId={userId} layout="list" />}
            {tools}
          </div>
          {chatSide && chatOpen && chatPanel({ width: 300, flexShrink: 0, height: 'min(640px, 100%)' })}
        </div>
      ) : (
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: compact ? 8 : 16, margin: '0 auto', maxWidth: 640 }}>
          {topBar}
          {deadlineLine}
          {multi && <GS_Opponents players={room.players} userId={userId} layout="row" />}
          {boardArea}
          {tools}
        </div>
      )}
    </div>
  );
}

Object.assign(window, { GameScreen, formatClock: GS_formatClock });
