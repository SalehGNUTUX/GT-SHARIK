// The games on screen: choosing a game, the invitation, the game window (which can be made small while chatting),
// and the six boards. Everything is built with DOM calls; nothing that comes from the other device is ever
// turned into markup: their moves only go through the rules, their name only through textContent.
import { GAMES, C4, ODD_MOTIFS, ODD_TARGET_PTS } from './game-rules.js';

const NS = 'http://www.w3.org/2000/svg';
const ODD_MS = { easy: 12000, medium: 14000, hard: 16000 };
const REVEAL_MS = 1600;

const TX = {
  ar: {
    games: 'ألعاب', play: 'العب', pickGame: 'اختر لعبة', pickHint: n => `ترسل دعوة إلى «${n}»؛ تبدأ اللعبة حين يقبل.`,
    names: { ttt: 'دائرة وعلامة', c4: 'أربعة على التوالي', dots: 'مربعات النقاط', dama: 'الدامة', chess: 'الشطرنج', odd: 'جِد المختلف' },
    descs: { ttt: 'ثلاثة في خط واحد', c4: 'أسقط قرصك وصُفّ أربعة', dots: 'صِل النقاط وأغلق المربعات', dama: 'تحرّك قُطرياً واقفز لتأسر', chess: 'كِش مات يفوز', odd: `أيّ الصور لا تشبه أخواتها؟ أول من يبلغ ${ODD_TARGET_PTS}` },
    size: 'حجم اللوحة', diff: 'الصعوبة', diffs: { easy: 'سهل', medium: 'متوسط', hard: 'صعب' },
    waiting: n => `بانتظار ردّ «${n}»…`, invites: (n, g) => `«${n}» يدعوك إلى لعب «${g}»`, starting: 'تبدأ اللعبة…',
    accept: 'العب', decline: 'لا، شكراً', cancel: 'إلغاء الدعوة', resign: 'استسلام', again: 'جولة أخرى', waitAgain: n => `بانتظار «${n}»…`,
    theyWant: n => `«${n}» يريد جولة أخرى`, leave: 'خروج', minimize: 'تصغير', confirmLeave: 'الخروج من اللعبة؟', confirmResign: 'الاستسلام في هذه الجولة؟',
    round: r => `الجولة ${r}`, roundsWon: n => `الجولات: ${n}`, points: 'النقاط في هذه الجولة', yourTurn: 'دورك', theirTurn: n => `دور «${n}»`, you: 'أنت',
    won: 'فزت بهذه الجولة!', lost: n => `فاز «${n}» بهذه الجولة`, draw: 'تعادل',
    why: { resign: 'بالاستسلام', mate: 'كِش مات', stalemate: 'لا حركة للملك (جمود)', repeat: 'تكرّر الوضع ثلاث مرات', fifty: '50 حركة بلا أسر', material: 'لا قطع تكفي للفوز' },
    check: 'كِش!', chain: 'تابع القفز بالقرص نفسه', promote: 'رقِّ البيدق إلى:', pieces: { q: 'وزير', r: 'قلعة', b: 'فيل', n: 'حصان' }, back: 'رجوع',
    oddFind: 'اضغط الصورة المختلفة', oddTimeout: 'انتهى الوقت', oddHit: n => `أصاب ${n}`, oddMiss: n => `أخطأ ${n}`, oddWas: w => `المختلفة: ${w}`,
    oddWhy: { color: 'لونها مختلف', shape: 'شكلها مختلف', flip: 'مقلوبة إلى الجهة الأخرى',
      miss: { fish: 'بلا عين', house: 'بلا نافذة', tree: 'بلا جذع', bug: 'بلا قرنَي استشعار', flower: 'بلا وسط', balloon: 'بلا لمعة' },
      count: { fish: 'عدد خطوطها مختلف', tree: 'عدد ثمارها مختلف', bug: 'عدد نقاطها مختلف', flower: 'عدد بتلاتها مختلف' } },
    ended: { declined: n => `اعتذر «${n}» عن اللعب`, busy: n => `«${n}» في لعبة أخرى الآن`, noanswer: n => `لم يردّ «${n}» على الدعوة`,
      left: n => `خرج «${n}» من اللعبة`, error: 'توقفت اللعبة: وصلت حركة غير صحيحة', missed: n => `ألغى «${n}» الدعوة` },
    offline: 'الطرف الآخر غير متصل الآن', busyMe: 'أنهِ اللعبة الحالية أولاً', groupNo: 'الألعاب متاحة في المحادثات الفردية',
    notifInvite: n => `«${n}» يدعوك إلى لعبة`, logTitle: g => `لعبة: ${g}`, logScore: (a, b, n) => `النتيجة ${a} – ${b}`,
    logRounds: r => r === 1 ? 'جولة واحدة' : r === 2 ? 'جولتان' : `${r} جولات`, noRounds: 'لم تكتمل جولة',
  },
  en: {
    games: 'Games', play: 'Play', pickGame: 'Pick a game', pickHint: n => `An invitation goes to “${n}”; the game starts when they accept.`,
    names: { ttt: 'Tic-tac-toe', c4: 'Four in a row', dots: 'Dots and boxes', dama: 'Checkers', chess: 'Chess', odd: 'Odd one out' },
    descs: { ttt: 'Three in a line', c4: 'Drop your disc, line up four', dots: 'Join the dots, close the boxes', dama: 'Move diagonally, jump to capture', chess: 'Checkmate wins', odd: `Which picture is not like the others? First to ${ODD_TARGET_PTS}` },
    size: 'Board size', diff: 'Difficulty', diffs: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    waiting: n => `Waiting for “${n}”…`, invites: (n, g) => `“${n}” invites you to play “${g}”`, starting: 'Starting…',
    accept: 'Play', decline: 'No, thanks', cancel: 'Cancel invitation', resign: 'Resign', again: 'Another round', waitAgain: n => `Waiting for “${n}”…`,
    theyWant: n => `“${n}” wants another round`, leave: 'Leave', minimize: 'Minimize', confirmLeave: 'Leave the game?', confirmResign: 'Resign this round?',
    round: r => `Round ${r}`, roundsWon: n => `Rounds: ${n}`, points: 'Points this round', yourTurn: 'Your turn', theirTurn: n => `${n}’s turn`, you: 'You',
    won: 'You won this round!', lost: n => `${n} won this round`, draw: 'Draw',
    why: { resign: 'by resignation', mate: 'checkmate', stalemate: 'stalemate', repeat: 'same position three times', fifty: '50 moves without a capture', material: 'not enough pieces to win' },
    check: 'Check!', chain: 'Keep jumping with the same piece', promote: 'Promote the pawn to:', pieces: { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }, back: 'Back',
    oddFind: 'Tap the picture that is different', oddTimeout: 'Time is up', oddHit: n => `${n} got it`, oddMiss: n => `${n} missed`, oddWas: w => `The odd one: ${w}`,
    oddWhy: { color: 'its colour', shape: 'its shape', flip: 'it is flipped',
      miss: { fish: 'no eye', house: 'no window', tree: 'no trunk', bug: 'no feelers', flower: 'no centre', balloon: 'no shine' },
      count: { fish: 'a different number of stripes', tree: 'a different number of fruit', bug: 'a different number of spots', flower: 'a different number of petals' } },
    ended: { declined: n => `${n} declined`, busy: n => `${n} is in another game`, noanswer: n => `${n} did not answer`,
      left: n => `${n} left the game`, error: 'The game stopped: a wrong move arrived', missed: n => `${n} cancelled the invitation` },
    offline: 'They are not connected right now', busyMe: 'Finish the current game first', groupNo: 'Games are for one-to-one chats',
    notifInvite: n => `${n} invites you to a game`, logTitle: g => `Game: ${g}`, logScore: (a, b) => `Score ${a} – ${b}`,
    logRounds: r => r === 1 ? 'one round' : `${r} rounds`, noRounds: 'no round finished',
  },
};

export function initGameUi(x) {
  const { core, games, h, icon, avatar, toast, sounds, native, getLang, clear } = x;
  const T = () => TX[getLang()] || TX.ar;
  const $ = s => document.querySelector(s);
  const ui = { min: false, sel: -1, promo: null, key: '', odd: null, tick: null };
  const name = id => core.displayName(id);

  games.on('state', () => render());
  games.on('invite', s => {
    ui.min = false;
    const who = name(s.peer);
    if (document.hidden || !document.hasFocus()) native.attention(T().notifInvite(who), T().names[s.g]);
    sounds.play('msg');
  });
  games.on('ended', s => {
    const f = T().ended[s.reason];
    if (f) toast(typeof f === 'function' ? f(name(s.peer)) : f);
    ui.min = false; ui.promo = null; ui.sel = -1;
  });

  // ---------------------------------------------------------------- choosing a game
  function pick(id, dialog, closeDialog) {
    if (id.startsWith('g:')) { toast(T().groupNo); return; }
    if (games.s) { if (games.s.peer === id) { ui.min = false; render(); } else toast(T().busyMe); return; }
    if (!core.isOnline(id)) { toast(T().offline); return; }
    const opt = { dots: { size: 4 }, odd: { diff: 'medium' } };
    const seg = (g, key, vals, label) => h('div', { class: 'gseg', role: 'group', 'aria-label': label },
      vals.map(([v, txt]) => h('button', { class: 'gopt' + (opt[g][key] === v ? ' on' : ''), type: 'button', 'aria-pressed': String(opt[g][key] === v),
        onclick: e => { e.stopPropagation(); opt[g][key] = v; e.currentTarget.parentNode.querySelectorAll('button').forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); } }, txt)));
    const tiles = Object.keys(GAMES).map(g => h('div', { class: 'gtile', id: 'gpick-' + g },
      h('button', { class: 'gmain', type: 'button', onclick: async () => {
        const r = await games.invite(id, g, opt[g] || {});
        closeDialog();
        if (r === 'offline') toast(T().offline); else if (r === 'busy') toast(T().busyMe);
      } }, gameIcon(g), h('span', { class: 'gt' }, h('b', { text: T().names[g] }), h('small', { text: T().descs[g] }))),
      g === 'dots' ? seg('dots', 'size', [[3, '3×3'], [4, '4×4'], [5, '5×5']], T().size) : null,
      g === 'odd' ? seg('odd', 'diff', [['easy', T().diffs.easy], ['medium', T().diffs.medium], ['hard', T().diffs.hard]], T().diff) : null));
    dialog('games', T().pickGame, [h('p', { class: 'muted', text: T().pickHint(name(id)) }), h('div', { class: 'gtiles' }, tiles)]);
  }

  // ---------------------------------------------------------------- the window
  function render() {
    const el = $('#game'); if (!el) return;
    const s = games.s;
    clearInterval(ui.tick); ui.tick = null;
    if (!s) { clear(el); return; }
    const key = s.gid + '/' + s.round + '/' + (s.st ? s.st.n : '-');
    if (key !== ui.key) { ui.key = key; ui.sel = -1; ui.promo = null; }
    const them = name(s.peer), T_ = T();
    if (ui.min && s.step === 'playing') {
      const mine = games.myTurn();
      clear(el).append(h('button', { class: 'gamepill' + (mine ? ' mine' : ''), id: 'gamepill', onclick: () => { ui.min = false; render(); } },
        gameIcon(s.g), h('span', { text: T_.names[s.g] + ' · ' + statusText(s) })));
      if (s.g === 'odd') oddClock(s);
      return;
    }
    const head = h('header', {}, gameIcon(s.g), h('b', { text: T_.names[s.g] + optLabel(s) }),
      s.step === 'playing' ? h('span', { class: 'rd', text: T_.round(s.round) }) : null,
      s.step === 'playing' ? h('button', { class: 'iconbtn', id: 'gamemin', title: T_.minimize, 'aria-label': T_.minimize, onclick: () => { ui.min = true; render(); } }, icon('minus')) : null,
      h('button', { class: 'iconbtn', id: 'gameclose', title: T_.leave, 'aria-label': T_.leave, onclick: () => {
        if (s.step === 'invited') games.decline();
        else if (s.step !== 'playing' || confirm(T_.confirmLeave)) games.leave();
      } }, icon('close')));
    const body = h('div', { class: 'gbody' });
    const foot = h('footer', {});
    if (s.step === 'inviting') {
      body.append(h('div', { class: 'gwait' }, avatar(s.peer, 'xl'), h('p', { text: T_.waiting(them) }), h('i', { class: 'spinner' })));
      foot.append(h('button', { class: 'btn', id: 'gamecancel', onclick: () => games.leave() }, T_.cancel));
    } else if (s.step === 'invited') {
      body.append(h('div', { class: 'gwait' }, avatar(s.peer, 'xl'), h('p', { text: T_.invites(them, T_.names[s.g]) + optLabel(s) }), gameIcon(s.g, 'big')));
      foot.append(h('button', { class: 'btn', id: 'gamedecline', onclick: () => games.decline() }, T_.decline),
        h('button', { class: 'btn primary', id: 'gameaccept', onclick: () => games.accept() }, icon('gamepad'), T_.accept));
    } else if (s.step === 'starting') {
      body.append(h('div', { class: 'gwait' }, h('i', { class: 'spinner' }), h('p', { text: T_.starting })));
    } else {
      body.append(players(s), h('div', { class: 'gstatus' + (s.st.over ? ' end' : games.myTurn() ? ' mine' : ''), id: 'gamestatus', text: statusText(s) }), board(s));
      if (!s.st.over) foot.append(h('button', { class: 'btn danger', id: 'gameresign', onclick: () => { if (confirm(T_.confirmResign)) games.resign(); } }, icon('flag'), T_.resign));
      else {
        if (s.wantThem && !s.wantMe) body.append(h('p', { class: 'gnote', text: T_.theyWant(them) }));
        foot.append(h('button', { class: 'btn', onclick: () => games.leave() }, icon('leave'), T_.leave),
          h('button', { class: 'btn primary', id: 'gameagain', disabled: s.wantMe, onclick: () => games.again() }, icon('refresh'), s.wantMe ? T_.waitAgain(them) : T_.again));
      }
    }
    clear(el).append(h('div', { class: 'gamewin', role: 'dialog', 'aria-label': T_.names[s.g] }, head, body, foot));
    if (s.step === 'playing' && s.g === 'odd') oddClock(s);
  }

  function optLabel(s) { return s.g === 'dots' ? ` · ${s.o.size}×${s.o.size}` : s.g === 'odd' ? ' · ' + T().diffs[s.o.diff] : ''; }

  function statusText(s) {
    const T_ = T(), st = s.st, them = name(s.peer);
    if (st.over) {
      const r = s.result || { winner: st.winner, why: st.why };
      const why = T_.why[r.why] ? ' — ' + T_.why[r.why] : '';
      return (r.winner === -1 ? T_.draw : r.winner === s.me ? T_.won : T_.lost(them)) + why;
    }
    let txt = st.turn === s.me ? T_.yourTurn : T_.theirTurn(them);
    if (s.g === 'chess' && st.check) txt = T_.check + ' ' + txt;
    if (s.g === 'dama' && st.chain >= 0 && st.turn === s.me) txt += ' — ' + T_.chain;
    if (s.g === 'odd' && st.turn === s.me) txt += ' — ' + T_.oddFind;
    return txt;
  }

  function players(s) {
    const T_ = T(), st = s.st;
    const one = (who, idx) => {
      const pts = s.g === 'dots' || s.g === 'odd' ? st.pts[idx] : null;
      const mark = s.g === 'chess' ? h('i', { class: 'gmark ' + (GAMES.chess.sideOf(st, idx) === 0 ? 'white' : 'black') }) : h('i', { class: 'gmark ' + (idx === s.me ? 'pa' : 'pb') });
      return h('div', { class: 'gpl' + (!st.over && st.turn === idx ? ' turn' : '') + (idx === s.me ? ' me' : '') },
        // the big number: points in this round (dots, odd one out) or rounds won; the rounds won are then in small
        avatar(who, 'sm'), h('div', { class: 'gn' }, h('b', { text: idx === s.me ? T_.you : name(who) }), h('span', {}, mark, pts !== null ? T_.roundsWon(s.score[idx]) : null)),
        h('span', { class: 'gscore', title: pts !== null ? T_.points : T_.roundsWon(s.score[idx]), text: String(pts !== null ? pts : s.score[idx]) }));
    };
    return h('div', { class: 'gplayers' }, one(core.myId, s.me), h('span', { class: 'gvs', text: '–' }), one(s.peer, 1 - s.me));
  }

  // ---------------------------------------------------------------- boards
  function board(s) {
    const wrap = h('div', { class: 'gboard g-' + s.g, id: 'gameboard' });
    const mine = idx => idx === s.me ? 'pa' : 'pb';
    const st = s.st, canPlay = games.myTurn();
    const send = mv => games.play(mv);
    if (s.g === 'ttt') {
      wrap.append(...st.b.map((v, i) => h('button', { class: 'cell' + (st.line && st.line.includes(i) ? ' win' : '') + (st.last === i ? ' last' : ''), 'data-i': i, disabled: !canPlay || v !== -1, 'aria-label': String(i + 1),
        onclick: () => send({ i }) }, v === -1 ? null : xo(v === 0 ? 'x' : 'o', mine(v)))));
    } else if (s.g === 'c4') {
      for (let r = 0; r < C4.H; r++) for (let c = 0; c < C4.W; c++) {
        const i = r * C4.W + c, v = st.b[i];
        wrap.append(h('button', { class: 'cell' + (st.line && st.line.includes(i) ? ' win' : '') + (st.last === i ? ' last' : ''), 'data-c': c, disabled: !canPlay || st.b[c] !== -1, 'aria-label': String(c + 1),
          onclick: () => send({ c }) }, h('i', { class: 'disc' + (v === -1 ? '' : ' ' + mine(v)) })));
      }
    } else if (s.g === 'dots') wrap.append(dotsBoard(s, canPlay, send, mine));
    else if (s.g === 'dama') wrap.append(...gridBoard(s, canPlay, send, mine));
    else if (s.g === 'chess') wrap.append(...gridBoard(s, canPlay, send, mine));
    else if (s.g === 'odd') wrap.append(...oddBoard(s, canPlay, send));
    return wrap;
  }

  function xo(k, cls) {
    const s = svg('0 0 40 40', cls);
    if (k === 'x') { s.append(el('path', { d: 'M9 9 L31 31 M31 9 L9 31', 'stroke-width': 6, 'stroke-linecap': 'round', fill: 'none', class: 'stroke' })); }
    else s.append(el('circle', { cx: 20, cy: 20, r: 12, 'stroke-width': 6, fill: 'none', class: 'stroke' }));
    return s;
  }

  function dotsBoard(s, canPlay, send, mine) {
    const st = s.st, N = st.N, G = 10, M = 4, W = N * G + 2 * M;
    const root = svg(`0 0 ${W} ${W}`, 'dots');
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const o = st.own[r * N + c];
      if (o !== -1) root.append(el('rect', { x: M + c * G + 1, y: M + r * G + 1, width: G - 2, height: G - 2, rx: 1.5, class: 'box ' + mine(o) }));
    }
    const line = (k, r, c) => {
      const v = (k === 'h' ? st.H : st.V)[r][c];
      const x1 = M + c * G, y1 = M + r * G, x2 = k === 'h' ? x1 + G : x1, y2 = k === 'h' ? y1 : y1 + G;
      const last = st.last && st.last.k === k && st.last.r === r && st.last.c === c;
      if (v !== -1) { root.append(el('line', { x1, y1, x2, y2, class: 'ln ' + mine(v) + (last ? ' last' : '') })); return; }
      root.append(el('line', { x1, y1, x2, y2, class: 'ln free' }));
      if (canPlay) {
        const hit = el('rect', { x: k === 'h' ? x1 + 1 : x1 - 2.5, y: k === 'h' ? y1 - 2.5 : y1 + 1, width: k === 'h' ? G - 2 : 5, height: k === 'h' ? 5 : G - 2, rx: 1, class: 'hit', 'data-k': k, 'data-r': r, 'data-c': c, tabindex: 0, role: 'button' });
        hit.addEventListener('click', () => send({ k, r, c }));
        hit.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); send({ k, r, c }); } });
        root.append(hit);
      }
    };
    for (let r = 0; r <= N; r++) for (let c = 0; c < N; c++) line('h', r, c);
    for (let r = 0; r < N; r++) for (let c = 0; c <= N; c++) line('v', r, c);
    for (let r = 0; r <= N; r++) for (let c = 0; c <= N; c++) root.append(el('circle', { cx: M + c * G, cy: M + r * G, r: 1.3, class: 'dot' }));
    return root;
  }

  // checkers and chess: 8×8, seen from this player's side
  function gridBoard(s, canPlay, send, mine) {
    const st = s.st, chess = s.g === 'chess', R = GAMES[s.g];
    const flip = chess ? R.sideOf(st, s.me) === 1 : s.me === 1;
    let sel = ui.sel;
    if (!chess && st.chain >= 0 && canPlay) sel = st.chain;
    const targets = canPlay && sel >= 0 ? R.targets(st, sel).map(x => x.t) : [];
    const kingInCheck = chess && st.check ? st.b.findIndex(p => p && p.t === 'k' && p.p === st.side) : -1;
    const cells = [];
    for (let k = 0; k < 64; k++) {
      const i = flip ? 63 - k : k, r = Math.floor(i / 8), c = i % 8, pc = st.b[i];
      const dark = (r + c) % 2 === 1;
      const lastSq = st.last && (st.last.f === i || st.last.t === i);
      const b = h('button', { class: 'sq' + (dark ? ' dk' : ' lt') + (i === sel ? ' sel' : '') + (targets.includes(i) ? ' tg' : '') + (lastSq ? ' last' : '') + (i === kingInCheck ? ' chk' : ''),
        'data-i': i, 'aria-label': 'abcdefgh'[c] + (8 - r), disabled: !canPlay });
      if (pc) b.append(chess ? chessPiece(pc) : h('i', { class: 'disc ' + mine(pc.p) + (pc.k ? ' king' : '') }));
      b.addEventListener('click', () => {
        if (targets.includes(i)) {
          if (chess && st.b[sel].t === 'p' && (r === 0 || r === 7)) { ui.promo = { f: sel, t: i }; render(); return; }
          send({ f: sel, t: i }); return;
        }
        if (!chess && st.chain >= 0) return;
        const own = pc && (chess ? pc.p === st.side : pc.p === s.me);
        ui.sel = own && R.targets(st, i).length ? (ui.sel === i ? -1 : i) : -1;
        render();
      });
      cells.push(b);
    }
    if (ui.promo && chess) {
      const side = st.side, T_ = T();
      cells.push(h('div', { class: 'promo', role: 'dialog', 'aria-label': T_.promote }, h('b', { text: T_.promote }),
        h('div', {}, ['q', 'r', 'b', 'n'].map(p => h('button', { class: 'sq lt', title: T_.pieces[p], 'aria-label': T_.pieces[p], onclick: () => { const m = { ...ui.promo, pr: p }; ui.promo = null; send(m); } }, chessPiece({ p: side, t: p })))),
        h('button', { class: 'btn', onclick: () => { ui.promo = null; render(); } }, T_.back)));
    }
    return cells;
  }

  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  function chessPiece(pc) { return h('span', { class: 'pc ' + (pc.p === 0 ? 'white' : 'black'), text: GLYPH[pc.t] + '︎' }); }

  // ---------------------------------------------------------------- odd one out
  function oddState(s) {
    const st = s.st, key = s.gid + '/' + s.round + '/' + st.n;
    if (!ui.odd || ui.odd.key !== key) {
      const reveal = st.last ? Date.now() + REVEAL_MS : Date.now();
      ui.odd = { key, revealUntil: reveal, deadline: reveal + ODD_MS[s.o.diff], sent: false };
    }
    return ui.odd;
  }
  function oddBoard(s, canPlay, send) {
    const st = s.st, o = oddState(s), T_ = T(), showLast = st.last && Date.now() < o.revealUntil;
    const q = showLast ? st.last.q : st.q;
    const cols = Math.sqrt(q.n);
    const grid = h('div', { class: 'oddgrid c' + cols, id: 'oddgrid' });
    for (let i = 0; i < q.n; i++) {
      const cls = showLast ? (i === st.last.at ? ' ok' : i === st.last.i ? ' bad' : '') : '';
      grid.append(h('button', { class: 'oddcell' + cls, 'data-i': i, disabled: showLast || !canPlay, 'aria-label': String(i + 1), onclick: () => { if (!o.sent) { o.sent = true; send({ i }); } } },
        motif(i === q.at ? q.odd : q.base)));
    }
    const out = [];
    if (showLast) {
      const who = st.last.p === s.me ? T_.you : name(s.peer);
      const why = oddWhy(st.last.q);
      out.push(h('div', { class: 'oddnote ' + (st.last.hit ? 'ok' : 'bad'), text: (st.last.i === -1 ? T_.oddTimeout : st.last.hit ? T_.oddHit(who) : T_.oddMiss(who)) + ' — ' + T_.oddWas(why) }));
    } else out.push(h('div', { class: 'oddbar' }, h('i', { id: 'oddbar' })));
    out.push(grid);
    return out;
  }
  function oddWhy(q) {
    const W = T().oddWhy, id = ODD_MOTIFS[q.base.m].id;
    return q.kind === 'miss' ? W.miss[id] : q.kind === 'count' ? W.count[id] : W[q.kind];
  }
  // the clock: redraws after the last picture has been shown, and on this player's turn sends "time is up"
  function oddClock(s) {
    const o = oddState(s);
    let revealed = Date.now() >= o.revealUntil;
    ui.tick = setInterval(() => {
      if (games.s !== s || s.st.over) { clearInterval(ui.tick); return; }
      const now = Date.now();
      if (!revealed && now >= o.revealUntil) { revealed = true; render(); return; }
      const bar = document.getElementById('oddbar');
      if (bar) bar.style.width = Math.max(0, (o.deadline - now) / ODD_MS[s.o.diff] * 100) + '%';
      if (now >= o.deadline && !o.sent && games.myTurn()) { o.sent = true; games.play({ i: -1 }); }
    }, 100);
  }

  // The pictures are those of Mishkat (GT-MISHKATKIDS, same author), drawn here with DOM calls.
  const PAL = ['#E07A5F', '#6FB3D6', '#7BB661', '#F4C95D', '#C9A0DC', '#F28FB1'], INK = '#3A3A3A';
  const DRAW = {
    fish: (c, n, miss) => [['ellipse', { cx: 17, cy: 20, rx: 13, ry: 9, fill: c }], ['polygon', { points: '28,20 38,11 38,29', fill: c }],
      ...Array.from({ length: n }, (_, i) => ['line', { x1: 20 + i * 3.5, y1: 13, x2: 20 + i * 3.5, y2: 27, stroke: INK, 'stroke-width': 1.4, opacity: .55 }]),
      ...(miss ? [] : [['circle', { cx: 10, cy: 18, r: 2.6, fill: '#fff' }], ['circle', { cx: 9.4, cy: 18, r: 1.3, fill: INK }]])],
    house: (c, n, miss) => [['rect', { x: 7, y: 18, width: 26, height: 17, fill: c }], ['polygon', { points: '4,19 20,5 36,19', fill: '#9B4E3C' }], ['rect', { x: 10, y: 24, width: 7, height: 11, fill: '#6B4A2A' }],
      ...(miss ? [] : [['rect', { x: 22, y: 22, width: 8, height: 7, fill: '#CFEAF7', stroke: INK, 'stroke-width': 1 }]])],
    tree: (c, n, miss) => [...(miss ? [] : [['rect', { x: 17.5, y: 24, width: 5, height: 13, fill: '#8B5A2B' }]]), ['circle', { cx: 20, cy: 16, r: 12, fill: c }],
      ...[[13, 12], [11, 20], [17, 7], [16, 17]].slice(0, n).map(([x, y]) => ['circle', { cx: x, cy: y, r: 2.3, fill: '#D63B3B' }])],
    bug: (c, n, miss) => [...(miss ? [] : [['path', { d: 'M17 8 L13 2 M23 8 L27 2', stroke: INK, 'stroke-width': 1.6, fill: 'none' }]]), ['circle', { cx: 20, cy: 10, r: 5, fill: INK }], ['circle', { cx: 20, cy: 23, r: 13, fill: c }],
      ['line', { x1: 20, y1: 11, x2: 20, y2: 36, stroke: INK, 'stroke-width': 1.4 }], ...[[14, 19], [26, 19], [14, 28], [26, 28]].slice(0, n).map(([x, y]) => ['circle', { cx: x, cy: y, r: 2.6, fill: INK }])],
    flower: (c, n, miss) => [...Array.from({ length: n }, (_, i) => { const a = (i * 360 / n - 90) * Math.PI / 180; return ['circle', { cx: (20 + 10 * Math.cos(a)).toFixed(1), cy: (20 + 10 * Math.sin(a)).toFixed(1), r: 6.5, fill: c }]; }),
      ...(miss ? [] : [['circle', { cx: 20, cy: 20, r: 5.5, fill: '#F4A93D', stroke: INK, 'stroke-width': .8 }]])],
    balloon: (c, n, miss) => [['path', { d: 'M20 30 Q24 34 19 37 Q15 39 20 40', stroke: INK, 'stroke-width': 1.1, fill: 'none' }], ['ellipse', { cx: 20, cy: 16, rx: 11, ry: 13, fill: c }], ['polygon', { points: '18,29 22,29 20,31', fill: c }],
      ...(miss ? [] : [['ellipse', { cx: 15, cy: 10, rx: 2.6, ry: 4, fill: '#fff', opacity: .75, transform: 'rotate(-25 15 10)' }]])],
  };
  function motif(p) {
    const m = ODD_MOTIFS[p.m], n = m.cnt ? m.cnt[p.cnt] : 0;
    const root = svg('0 0 40 40', ''), g = el('g', p.flip ? { transform: 'translate(40 0) scale(-1 1)' } : {});
    for (const [tag, a] of DRAW[m.id](PAL[p.c], n, p.miss)) g.append(el(tag, a));
    root.append(g);
    return root;
  }

  // ---------------------------------------------------------------- small helpers
  function svg(vb, cls) { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', vb); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); return s; }
  function el(tag, a) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; }
  function gameIcon(g, cls = '') {
    const s = svg('0 0 40 40', 'gicon ' + cls);
    const add = (tag, a) => s.append(el(tag, a));
    if (g === 'ttt') { add('path', { d: 'M14 4V36M26 4V36M4 14H36M4 26H36', class: 'stroke thin' }); add('path', { d: 'M6 6L12 12M12 6L6 12', class: 'stroke pa' }); add('circle', { cx: 20, cy: 20, r: 3.5, class: 'stroke pb' }); add('path', { d: 'M28 28L34 34M34 28L28 34', class: 'stroke pa' }); }
    else if (g === 'c4') { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) add('circle', { cx: 9 + c * 11, cy: 9 + r * 11, r: 4.5, class: r === 2 || (r === 1 && c === 1) ? (c === 1 ? 'pa' : 'pb') : 'empty' }); }
    else if (g === 'dots') { add('rect', { x: 8, y: 8, width: 12, height: 12, class: 'pa soft' }); add('path', { d: 'M8 8H20V20H8Z M20 8H32 M32 20V32', class: 'stroke thin' }); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) add('circle', { cx: 8 + c * 12, cy: 8 + r * 12, r: 2.4, class: 'ink' }); }
    else if (g === 'dama') { add('circle', { cx: 14, cy: 24, r: 9, class: 'pb' }); add('circle', { cx: 26, cy: 16, r: 9, class: 'pa' }); }
    else if (g === 'chess') { const t = el('text', { x: 20, y: 31, 'text-anchor': 'middle', 'font-size': 30, class: 'ink' }); t.textContent = '♞︎'; s.append(t); }
    else if (g === 'odd') { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) add('circle', { cx: 9 + c * 11, cy: 9 + r * 11, r: 4.2, class: r === 1 && c === 2 ? 'pb' : 'pa' }); }
    return s;
  }

  /** The Back key (Android) and Escape: make the game small rather than leaving it. */
  function back() {
    const s = games.s;
    if (!s || ui.min) return false;
    if (ui.promo) { ui.promo = null; render(); return true; }
    if (s.step === 'playing') { ui.min = true; render(); return true; }
    return false;
  }

  // ---------------------------------------------------------------- in the chat
  function logRow(m) {
    const g = m.game || {}, T_ = T(), sc = g.score || [0, 0];
    const res = sc[0] > sc[1] ? 'won' : sc[0] < sc[1] ? 'lost' : 'even';
    return h('div', { class: 'callrow gamerow ' + res },
      h('div', { class: 'ci' }, gameIcon(Object.hasOwn(GAMES, g.g) ? g.g : 'ttt')),
      h('div', {}, h('b', { text: T_.logTitle(T_.names[g.g] || '?') }),
        h('span', { text: g.rounds ? T_.logScore(sc[0], sc[1]) + ' · ' + T_.logRounds(g.rounds) : T_.noRounds })));
  }
  function logLabel(m) { const g = m.game || {}, T_ = T(); return T_.logTitle(T_.names[g.g] || '?'); }

  return { pick, render, back, logRow, logLabel, title: () => T().games };
}
