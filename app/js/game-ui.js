// The games on screen: choosing a game (with a contact, a group, or alone on this device), the invitation, the
// group's waiting room, the game window (which can be made small while chatting), the boards, the end of a round
// (a card with an effect for the winner and another for the others), and talking while playing (a call, voice
// messages, quick reactions). Everything is built with DOM calls; nothing that comes from another device is ever
// turned into markup: their moves only go through the rules, their names only through textContent.
// The window is redrawn with morph() (ui.js): only what changed is touched, so nothing blinks between moves.
import { GAMES, MULTI, LEGACY, ODD_MOTIFS, ODD_TARGET_PTS } from './game-rules.js';
import { EMOTES } from './games.js';
import { LEVELS } from './game-ai.js';
import { CARDS } from './cards.js';

const NS = 'http://www.w3.org/2000/svg';
const ODD_MS = { easy: 12000, medium: 14000, hard: 16000 };
const REVEAL_MS = 1600;
// "odd one out" (1.2) is still played when a device invites to it, but is no longer offered: matching cards took its place
const ORDER = ['ttt', 'c4', 'dots', 'mem', 'rev', 'man', 'dama', 'chess'];
const MEM_SHOW = 1300;      // how long a pair that does not match stays face up
// the options each game offers, with their labels; the first value of each is the default
const OPTS = {
  ttt: { key: 'size', vals: [3, 4, 5], label: v => `${v}×${v}` },
  c4: { key: 'size', vals: [7, 8, 9], label: v => `${v}×${v - 1}` },
  dots: { key: 'size', vals: [4, 3, 5], label: v => `${v}×${v}` },
  rev: { key: 'size', vals: [8, 6, 10], label: v => `${v}×${v}` },
  man: { key: 'seeds', vals: [4, 3, 5, 6], label: (v, T) => T.seeds(v) },
  dama: { key: 'size', vals: [8, 10], label: v => `${v}×${v}` },
  mem: { key: 'size', vals: [8, 12, 18], label: v => ({ 8: '4×4', 12: '4×6', 18: '6×6' })[v] },
  odd: { key: 'diff', vals: ['medium', 'easy', 'hard'], label: (v, T) => T.diffs[v] },
};

const TX = {
  ar: {
    games: 'ألعاب', play: 'العب', pickGame: 'اختر لعبة', pickHint: n => `ترسل دعوة إلى «${n}»؛ تبدأ اللعبة حين يقبل.`,
    pickGroupHint: n => `ترسل دعوة إلى أعضاء «${n}» المتصلين. ألعاب الجميع يلعبها كل من ينضم بالدور؛ وألعاب الاثنين يلعبها اثنان والبقية يشاهدون، والفائز يبقى ويدخل التالي.`,
    names: { ttt: 'دائرة وعلامة', c4: 'أربعة على التوالي', dots: 'مربعات النقاط', dama: 'الدامة', chess: 'الشطرنج', odd: 'جِد المختلف', rev: 'قلب الأقراص', man: 'المنقلة', mem: 'البطاقات المتطابقة' },
    descs: { ttt: 'ثلاثة في خط (أو أربعة في اللوحات الكبيرة)', c4: 'أسقط قرصك وصُفّ أربعة', dots: 'صِل النقاط وأغلق المربعات', dama: 'تحرّك قُطرياً واقفز لتأسر', chess: 'كِش مات يفوز', odd: `أيّ الصور لا تشبه أخواتها؟ أول من يبلغ ${ODD_TARGET_PTS}`,
      rev: 'حاصر أقراص خصمك فتنقلب إلى لونك', man: 'وزّع البذور واجمع أكثرها في مخزنك', mem: 'اقلب بطاقتين وتذكّر مكانها؛ من يجد أزواجاً أكثر يفوز' },
    multi: 'للجميع', pair: 'لاثنين', size: 'الحجم', diff: 'الصعوبة', diffs: { easy: 'سهل', medium: 'متوسط', hard: 'صعب' }, seeds: n => `${n} بذور`,
    needUpdate: 'يحتاج إصداراً أحدث من «شارك» عند الطرف الآخر',
    alone: 'العب على هذا الجهاز', aloneHint: 'ضد الجهاز، أو مع شخص بجانبك تتبادلان الدور.', vsAi: 'ضد الجهاز', twoHere: 'شخصان هنا', level: 'المستوى',
    levels: { easy: 'سهل', medium: 'متوسط', hard: 'صعب', pro: 'محترف' }, computer: 'الجهاز', guest: 'الضيف', thinking: 'يفكّر…',
    waiting: n => `بانتظار ردّ «${n}»…`, invites: (n, g) => `«${n}» يدعوك إلى لعب «${g}»`, starting: 'تبدأ اللعبة…',
    ginvites: (n, g, grp) => `«${n}» يدعو أعضاء «${grp}» إلى لعب «${g}»`, lobby: 'غرفة الانتظار', joined: 'انضمّ', noReply: 'لم يردّ بعد', declined: 'اعتذر', start: 'ابدأ اللعب',
    waitHost: n => `انضممت. بانتظار أن يبدأ «${n}» اللعبة…`, needTwo: 'تبدأ اللعبة حين ينضمّ لاعب واحد على الأقل',
    accept: 'العب', join: 'انضمّ', decline: 'لا، شكراً', cancel: 'إلغاء الدعوة', resign: 'استسلام', again: 'جولة أخرى', next: 'الجولة التالية', waitAgain: n => `بانتظار «${n}»…`, waitHostNext: n => `بانتظار «${n}» ليبدأ الجولة التالية`,
    theyWant: n => `«${n}» يريد جولة أخرى`, leave: 'خروج', minimize: 'تصغير', confirmLeave: 'الخروج من اللعبة؟', confirmResign: 'الاستسلام في هذه الجولة؟',
    round: r => `الجولة ${r}`, roundsWon: n => `الجولات: ${n}`, points: 'النقاط في هذه الجولة', yourTurn: 'دورك', theirTurn: n => `دور «${n}»`, you: 'أنت',
    won: 'فزت بهذه الجولة!', lost: n => `فاز «${n}» بهذه الجولة`, wonBy: n => `فاز «${n}»!`, draw: 'تعادل', void: 'توقفت الجولة: خرج أحد اللاعبين',
    cardWin: 'فزت!', cardLose: 'خسرت هذه الجولة', cardDraw: 'تعادل', cardLoseHint: 'لا بأس، الجولة القادمة لك!', cardClose: 'إغلاق (تبقى في اللعبة)',
    watching: 'تشاهد هذه الجولة', watchers: 'ينتظرون دورهم', queueNote: 'الفائز يبقى، ويدخل التالي في الدور',
    pass: n => `لا حركة لـ«${n}»، فيلعب الآخر مرة أخرى`,
    why: { resign: 'بالاستسلام', mate: 'كِش مات', stalemate: 'لا حركة للملك (جمود)', repeat: 'تكرّر الوضع ثلاث مرات', fifty: '50 حركة بلا أسر', material: 'لا قطع تكفي للفوز', left: 'خرج لاعب' },
    check: 'كِش!', chain: 'تابع القفز بالقرص نفسه', promote: 'رقِّ البيدق إلى:', pieces: { q: 'وزير', r: 'قلعة', b: 'فيل', n: 'حصان' }, back: 'رجوع',
    oddFind: 'اضغط الصورة المختلفة', oddTimeout: 'انتهى الوقت', oddHit: n => `أصاب ${n}`, oddMiss: n => `أخطأ ${n}`, oddWas: w => `المختلفة: ${w}`,
    oddWhy: { color: 'لونها مختلف', shape: 'شكلها مختلف', flip: 'مقلوبة إلى الجهة الأخرى',
      miss: { fish: 'بلا عين', house: 'بلا نافذة', tree: 'بلا جذع', bug: 'بلا قرنَي استشعار', flower: 'بلا وسط', balloon: 'بلا لمعة' },
      count: { fish: 'عدد خطوطها مختلف', tree: 'عدد ثمارها مختلف', bug: 'عدد نقاطها مختلف', flower: 'عدد بتلاتها مختلف' } },
    ended: { declined: n => `اعتذر «${n}» عن اللعب`, busy: n => `«${n}» في لعبة أخرى الآن`, noanswer: n => `لم يردّ «${n}» على الدعوة`,
      left: n => `خرج «${n}» من اللعبة`, error: 'توقفت اللعبة: وصلت حركة غير صحيحة', missed: n => `ألغى «${n}» الدعوة`,
      hostleft: n => `خرج «${n}» صاحب اللعبة، فانتهت`, alone: 'انتهت اللعبة: لم يبقَ لاعب آخر', full: 'اكتمل عدد اللاعبين' },
    gone: n => `خرج «${n}» من اللعبة`,
    offline: 'الطرف الآخر غير متصل الآن', busyMe: 'أنهِ اللعبة الحالية أولاً', noneOnline: 'لا أحد من أعضاء المجموعة متصل الآن',
    notifInvite: n => `«${n}» يدعوك إلى لعبة`, logTitle: g => `لعبة: ${g}`, logScore: (a, b) => `النتيجة ${a} – ${b}`, logPlayers: n => `${n} لاعبين`,
    logRounds: r => r === 1 ? 'جولة واحدة' : r === 2 ? 'جولتان' : `${r} جولات`, noRounds: 'لم تكتمل جولة',
    call: 'مكالمة صوتية أثناء اللعب', voice: 'رسالة صوتية', voiceStop: 'أرسل الرسالة الصوتية', voiceFrom: n => `رسالة صوتية من «${n}»`, emote: 'تفاعل سريع', recording: 'يسجّل…',
  },
  en: {
    games: 'Games', play: 'Play', pickGame: 'Pick a game', pickHint: n => `An invitation goes to “${n}”; the game starts when they accept.`,
    pickGroupHint: n => `An invitation goes to the members of “${n}” who are online. Games for everyone are played in turn by all who join; two-player games are played two at a time while the others watch: the winner stays and the next one comes in.`,
    names: { ttt: 'Tic-tac-toe', c4: 'Four in a row', dots: 'Dots and boxes', dama: 'Checkers', chess: 'Chess', odd: 'Odd one out', rev: 'Reversi', man: 'Mancala', mem: 'Matching cards' },
    descs: { ttt: 'Three in a line (four on the big boards)', c4: 'Drop your disc, line up four', dots: 'Join the dots, close the boxes', dama: 'Move diagonally, jump to capture', chess: 'Checkmate wins', odd: `Which picture is not like the others? First to ${ODD_TARGET_PTS}`,
      rev: 'Trap the other’s discs to turn them your colour', man: 'Sow the seeds, gather the most in your store', mem: 'Turn two cards, remember where they are; most pairs wins' },
    multi: 'Everyone', pair: 'Two', size: 'Size', diff: 'Difficulty', diffs: { easy: 'Easy', medium: 'Medium', hard: 'Hard' }, seeds: n => `${n} seeds`,
    needUpdate: 'Needs a newer Sharik on their side',
    alone: 'Play on this device', aloneHint: 'Against the computer, or with someone next to you, taking turns.', vsAi: 'Computer', twoHere: 'Two here', level: 'Level',
    levels: { easy: 'Easy', medium: 'Medium', hard: 'Hard', pro: 'Pro' }, computer: 'Computer', guest: 'Guest', thinking: 'Thinking…',
    waiting: n => `Waiting for “${n}”…`, invites: (n, g) => `“${n}” invites you to play “${g}”`, starting: 'Starting…',
    ginvites: (n, g, grp) => `“${n}” invites the members of “${grp}” to play “${g}”`, lobby: 'Waiting room', joined: 'joined', noReply: 'no answer yet', declined: 'declined', start: 'Start the game',
    waitHost: n => `You joined. Waiting for “${n}” to start…`, needTwo: 'The game starts once at least one player has joined',
    accept: 'Play', join: 'Join', decline: 'No, thanks', cancel: 'Cancel invitation', resign: 'Resign', again: 'Another round', next: 'Next round', waitAgain: n => `Waiting for “${n}”…`, waitHostNext: n => `Waiting for “${n}” to start the next round`,
    theyWant: n => `“${n}” wants another round`, leave: 'Leave', minimize: 'Minimize', confirmLeave: 'Leave the game?', confirmResign: 'Resign this round?',
    round: r => `Round ${r}`, roundsWon: n => `Rounds: ${n}`, points: 'Points this round', yourTurn: 'Your turn', theirTurn: n => `${n}’s turn`, you: 'You',
    won: 'You won this round!', lost: n => `${n} won this round`, wonBy: n => `${n} wins!`, draw: 'Draw', void: 'The round stopped: a player left',
    cardWin: 'You win!', cardLose: 'You lost this round', cardDraw: 'Draw', cardLoseHint: 'Never mind, the next one is yours!', cardClose: 'Close (you stay in the game)',
    watching: 'You are watching this round', watchers: 'Waiting for their turn', queueNote: 'The winner stays, the next one comes in',
    pass: n => `${n} has no move: the other plays again`,
    why: { resign: 'by resignation', mate: 'checkmate', stalemate: 'stalemate', repeat: 'same position three times', fifty: '50 moves without a capture', material: 'not enough pieces to win', left: 'a player left' },
    check: 'Check!', chain: 'Keep jumping with the same piece', promote: 'Promote the pawn to:', pieces: { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }, back: 'Back',
    oddFind: 'Tap the picture that is different', oddTimeout: 'Time is up', oddHit: n => `${n} got it`, oddMiss: n => `${n} missed`, oddWas: w => `The odd one: ${w}`,
    oddWhy: { color: 'its colour', shape: 'its shape', flip: 'it is flipped',
      miss: { fish: 'no eye', house: 'no window', tree: 'no trunk', bug: 'no feelers', flower: 'no centre', balloon: 'no shine' },
      count: { fish: 'a different number of stripes', tree: 'a different number of fruit', bug: 'a different number of spots', flower: 'a different number of petals' } },
    ended: { declined: n => `${n} declined`, busy: n => `${n} is in another game`, noanswer: n => `${n} did not answer`,
      left: n => `${n} left the game`, error: 'The game stopped: a wrong move arrived', missed: n => `${n} cancelled the invitation`,
      hostleft: n => `${n}, who started the game, left: it is over`, alone: 'The game is over: no other player is left', full: 'The game is full' },
    gone: n => `${n} left the game`,
    offline: 'They are not connected right now', busyMe: 'Finish the current game first', noneOnline: 'No member of the group is online right now',
    notifInvite: n => `${n} invites you to a game`, logTitle: g => `Game: ${g}`, logScore: (a, b) => `Score ${a} – ${b}`, logPlayers: n => `${n} players`,
    logRounds: r => r === 1 ? 'one round' : `${r} rounds`, noRounds: 'no round finished',
    call: 'Voice call while playing', voice: 'Voice message', voiceStop: 'Send the voice message', voiceFrom: n => `Voice message from ${n}`, emote: 'Quick reaction', recording: 'Recording…',
  },
};

export function initGameUi(x) {
  const { core, games, h, icon, avatar, toast, sounds, native, getLang, clear, show, S, startCall, startGroupCall } = x;   // x.inCall: a call is going on
  const T = () => TX[getLang()] || TX.ar;
  const $ = s => document.querySelector(s);
  const ui = { min: false, sel: -1, promo: null, key: '', odd: null, tick: null, cardOff: '', fxKey: '', emo: false, rec: null, voices: [] };

  games.on('state', () => render());
  games.on('invite', s => {
    ui.min = false;
    const who = name(s.kind === 'group' ? s.host : s.peer);
    if (document.hidden || !document.hasFocus()) native.attention(T().notifInvite(who), T().names[s.g]);
    sounds.play('msg');
  });
  games.on('ended', s => {
    const f = T().ended[s.reason];
    const who = s.kind === 'group' ? s.host : s.peer;
    if (f && s.kind !== 'local') toast(typeof f === 'function' ? f(name(who)) : f);
    ui.min = false; ui.promo = null; ui.sel = -1; ui.emo = false; ui.voices = [];
    if (ui.rec) stopVoice(false);
  });
  games.on('gone', ({ id }) => toast(T().gone(name(id))));
  games.on('emote', ({ from, e }) => floatEmote(from, e));

  // ---------------------------------------------------------------- names and faces
  function name(id) {
    if (id === 'ai') return T().computer;
    if (id === 'guest') return T().guest;
    if (id === core.myId) return core.profile.name;
    return core.displayName(id);
  }
  function label(s, id) {                    // "You" for this device, except two people sharing it
    if (id === core.myId && !(s.kind === 'local' && !s.ai)) return T().you;
    return name(id);
  }
  function face(id, cls) {
    if (id === 'ai' || id === 'guest') return h('div', { class: 'av ' + cls + ' botav' }, icon(id === 'ai' ? 'robot' : 'user'));
    return avatar(id, cls);
  }
  const chatOf = s => s.kind === 'peer' ? s.peer : s.kind === 'group' ? s.grp : null;

  // ---------------------------------------------------------------- choosing a game
  function optRow(g, opt, T_, allowed) {
    const o = OPTS[g]; if (!o) return null;
    return h('div', { class: 'gseg', role: 'group', 'aria-label': o.key === 'diff' ? T_.diff : T_.size },
      o.vals.map(v => {
        const ok = !allowed || allowed(g, { [o.key]: v });
        return h('button', { class: 'gopt' + (opt[g][o.key] === v ? ' on' : ''), type: 'button', disabled: !ok, title: ok ? null : T_.needUpdate, 'aria-pressed': String(opt[g][o.key] === v),
          onclick: e => { e.stopPropagation(); opt[g][o.key] = v; e.currentTarget.parentNode.querySelectorAll('button').forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); } }, o.label(v, T_));
      }));
  }
  function defaults() { const o = {}; for (const g of ORDER) o[g] = OPTS[g] ? { [OPTS[g].key]: OPTS[g].vals[0] } : {}; return o; }
  function tile(g, opt, T_, onPlay, opts = {}) {
    const blocked = opts.allowed && !opts.allowed(g, opt[g]);
    return h('div', { class: 'gtile' + (blocked ? ' off' : ''), id: 'gpick-' + g },
      h('button', { class: 'gmain', type: 'button', disabled: blocked, onclick: () => onPlay(g) }, gameIcon(g),
        h('span', { class: 'gt' }, h('b', {}, T_.names[g], opts.group ? h('em', { class: 'gtag', text: MULTI.has(g) ? T_.multi : T_.pair }) : null),
          h('small', { text: blocked ? T_.needUpdate : T_.descs[g] }))),
      optRow(g, opt, T_, opts.allowed));
  }

  function pick(id, dialog, closeDialog) {
    const T_ = T();
    if (games.s) { if (chatOf(games.s) === id) { ui.min = false; render(); } else toast(T_.busyMe); return; }
    const opt = defaults();
    if (id.startsWith('g:')) {
      const grp = core.groups.get(id);
      if (!grp) return;
      const tiles = ORDER.map(g => tile(g, opt, T_, async gg => {
        const r = await games.inviteGroup(id, gg, opt[gg]);
        closeDialog();
        if (r === 'offline') toast(T_.noneOnline); else if (r === 'busy') toast(T_.busyMe);
      }, { group: true }));
      dialog('games', T_.pickGame, [h('p', { class: 'muted', text: T_.pickGroupHint(grp.name) }), h('div', { class: 'gtiles' }, tiles)]);
      return;
    }
    if (!core.isOnline(id)) { toast(T_.offline); return; }
    // a device that has not said it knows the new games and sizes (version 1.2) is offered only what it knows
    const modern = !!core.peerApp(id);
    const allowed = modern ? null : (g, o) => !!LEGACY[g] && LEGACY[g](GAMES[g].options(o));
    const tiles = ORDER.map(g => tile(g, opt, T_, async gg => {
      const r = await games.invite(id, gg, opt[gg]);
      closeDialog();
      if (r === 'offline') toast(T_.offline); else if (r === 'busy') toast(T_.busyMe);
    }, { allowed }));
    dialog('games', T_.pickGame, [h('p', { class: 'muted', text: T_.pickHint(name(id)) }), h('div', { class: 'gtiles' }, tiles)]);
  }

  /** From the home screen: against the computer, or two people on this device. */
  function pickLocal(dialog, closeDialog) {
    const T_ = T();
    if (games.s) { ui.min = false; render(); return; }
    const opt = defaults();
    let mode = localStorage.getItem('sharik.localMode') === 'two' ? 'two' : 'ai';
    let level = LEVELS.includes(localStorage.getItem('sharik.aiLevel')) ? localStorage.getItem('sharik.aiLevel') : 'medium';
    const seg = (vals, cur, set, id) => h('div', { class: 'seg', id }, vals.map(([v, txt, ic]) => h('button', { class: 'btn' + (cur() === v ? ' on' : ''), type: 'button', onclick: e => { set(v); e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); draw(); } }, ic ? icon(ic) : null, txt)));
    const levelBox = h('div', { class: 'section' });
    const draw = () => {
      clear(levelBox);
      if (mode === 'ai') levelBox.append(h('b', { text: T_.level }), seg(LEVELS.map(l => [l, T_.levels[l]]), () => level, v => { level = v; localStorage.setItem('sharik.aiLevel', v); }, 'ailevel'));
    };
    draw();
    const tiles = ORDER.map(g => tile(g, opt, T_, gg => {
      closeDialog();
      if (games.startLocal(gg, opt[gg], mode === 'ai' ? level : null) !== 'ok') toast(T_.busyMe);
    }));
    dialog('games', T_.alone, [h('p', { class: 'muted', text: T_.aloneHint }),
      h('div', { class: 'section' }, seg([['ai', T_.vsAi, 'robot'], ['two', T_.twoHere, 'users']], () => mode, v => { mode = v; localStorage.setItem('sharik.localMode', v); }, 'localmode')),
      levelBox, h('div', { class: 'gtiles' }, tiles)]);
  }

  // ---------------------------------------------------------------- the window
  function render() {
    const el = $('#game'); if (!el) return;
    const s = games.s;
    clearInterval(ui.tick); ui.tick = null;
    if (!s) { clear(el); return; }
    const key = s.gid + '/' + s.round + '/' + (s.st ? s.st.n : '-');
    if (key !== ui.key) { ui.key = key; ui.sel = -1; ui.promo = null; }
    const T_ = T();
    if (ui.min && s.step === 'playing') {
      const mine = games.myTurn();
      show(el, h('button', { class: 'gamepill' + (mine ? ' mine' : ''), id: 'gamepill', onclick: () => { ui.min = false; render(); } },
        gameIcon(s.g), h('span', { text: T_.names[s.g] + ' · ' + statusText(s) })));
      if (s.g === 'odd') oddClock(s);
      return;
    }
    const head = h('header', {}, gameIcon(s.g), h('b', { text: T_.names[s.g] + optLabel(s) }),
      s.step === 'playing' ? h('span', { class: 'rd', text: T_.round(s.round) }) : null,
      s.step === 'playing' ? h('button', { class: 'iconbtn', id: 'gamemin', title: T_.minimize, 'aria-label': T_.minimize, onclick: () => { ui.min = true; render(); } }, icon('minus')) : null,
      h('button', { class: 'iconbtn', id: 'gameclose', title: T_.leave, 'aria-label': T_.leave, onclick: () => {
        if (s.step === 'invited' || s.step === 'ginvited') games.decline();
        else if (s.step !== 'playing' || confirm(T_.confirmLeave)) games.leave();
      } }, icon('close')));
    const body = h('div', { class: 'gbody' });
    const foot = h('footer', {});
    let card = null;
    if (s.step === 'inviting') {
      body.append(h('div', { class: 'gwait' }, avatar(s.peer, 'xl'), h('p', { text: T_.waiting(name(s.peer)) }), h('i', { class: 'spinner' })));
      foot.append(h('button', { class: 'btn', id: 'gamecancel', onclick: () => games.leave() }, T_.cancel));
    } else if (s.step === 'invited') {
      body.append(h('div', { class: 'gwait' }, avatar(s.peer, 'xl'), h('p', { text: T_.invites(name(s.peer), T_.names[s.g]) + optLabel(s) }), gameIcon(s.g, 'big')));
      foot.append(h('button', { class: 'btn', id: 'gamedecline', onclick: () => games.decline() }, T_.decline),
        h('button', { class: 'btn primary', id: 'gameaccept', onclick: () => games.accept() }, icon('gamepad'), T_.accept));
    } else if (s.step === 'ginvited') {
      const grp = core.groups.get(s.grp);
      body.append(h('div', { class: 'gwait' }, avatar(s.grp, 'xl'), h('p', { text: T_.ginvites(name(s.host), T_.names[s.g], grp ? grp.name : '') + optLabel(s) }), gameIcon(s.g, 'big')));
      foot.append(h('button', { class: 'btn', id: 'gamedecline', onclick: () => games.decline() }, T_.decline),
        h('button', { class: 'btn primary', id: 'gameaccept', onclick: () => games.accept() }, icon('gamepad'), T_.join));
    } else if (s.step === 'lobby') {
      body.append(lobby(s), commBar(s));
      if (games.isHost(s)) {
        foot.append(h('button', { class: 'btn', id: 'gamecancel', onclick: () => games.leave() }, T_.cancel),
          h('button', { class: 'btn primary', id: 'gamestart', disabled: s.players.length < 2, onclick: () => games.gStart() }, icon('gamepad'), T_.start));
      } else foot.append(h('button', { class: 'btn', onclick: () => games.leave() }, icon('leave'), T_.leave));
    } else if (s.step === 'starting') {
      body.append(h('div', { class: 'gwait' }, h('i', { class: 'spinner' }), h('p', { text: T_.starting })));
    } else {
      const seat = games.mySeat(s);
      body.append(players(s), h('div', { class: 'gstatus' + (s.st.over ? ' end' : games.myTurn() ? ' mine' : ''), id: 'gamestatus', text: statusText(s) }));
      if (s.kind === 'group' && seat < 0 && !s.st.over) body.append(h('p', { class: 'gnote', text: T_.watching }));
      body.append(board(s), commBar(s));
      if (!s.st.over) { if (seat >= 0 || s.kind === 'local') foot.append(h('button', { class: 'btn danger', id: 'gameresign', onclick: () => { if (confirm(T_.confirmResign)) games.resign(); } }, icon('flag'), T_.resign)); }
      else {
        if (s.wantThem && !s.wantMe) body.append(h('p', { class: 'gnote', text: T_.theyWant(name(s.peer)) }));
        foot.append(h('button', { class: 'btn', id: 'gameleave', onclick: () => games.leave() }, icon('leave'), T_.leave), againButton(s, 'gameagain'));
        const ck = s.gid + '/' + s.round;
        if (ui.cardOff !== ck) card = resultCard(s, ck);
        if (ui.fxKey !== ck) { ui.fxKey = ck; fxSound(outcome(s)); }
      }
    }
    const fx = s.step === 'playing' && s.st.over && card ? outcome(s) : '';
    show(el, h('div', { class: 'gamewin' + (fx ? ' fx-' + fx : ''), role: 'dialog', 'aria-label': T_.names[s.g] }, head, body, foot, card));
    if (s.step === 'playing' && s.g === 'odd') oddClock(s);
  }

  function againButton(s, id) {
    const T_ = T();
    if (s.kind === 'group') {
      if (games.isHost(s)) return h('button', { class: 'btn primary', id, onclick: () => games.again() }, icon('refresh'), T_.next);
      return h('button', { class: 'btn primary', id, disabled: true }, T_.waitHostNext(name(s.host)));
    }
    return h('button', { class: 'btn primary', id, disabled: s.wantMe, onclick: () => games.again() }, icon('refresh'), s.wantMe ? T_.waitAgain(name(s.peer)) : T_.again);
  }

  function optLabel(s) {
    const o = OPTS[s.g]; if (!o) return '';
    const v = s.o[o.key];
    if (v === o.vals[0] && s.g !== 'odd' && s.g !== 'dots') return '';
    return ' · \u2066' + o.label(v, T()) + '\u2069';      // isolated left-to-right: 7×6 stays 7×6 in Arabic
  }

  // ---------------------------------------------------------------- the group's waiting room
  function lobby(s) {
    const T_ = T(), host = games.isHost(s);
    const rows = s.players.map(id => h('div', { class: 'lrow' }, avatar(id, 'sm'), h('b', { text: label(s, id) }), h('span', { class: 'ok', text: id === s.host ? '★' : T_.joined })));
    if (host) for (const id of s.invited || []) if (!s.players.includes(id)) rows.push(h('div', { class: 'lrow dim' }, avatar(id, 'sm'), h('b', { text: name(id) }), h('span', { text: (s.declined || []).includes(id) ? T_.declined : T_.noReply })));
    return h('div', { class: 'globby' }, gameIcon(s.g, 'big'), h('b', { text: T_.lobby }),
      h('p', { class: 'muted', text: host ? T_.needTwo : T_.waitHost(name(s.host)) }),
      MULTI.has(s.g) ? null : h('p', { class: 'hint', text: T_.queueNote }),
      h('div', { class: 'lrows' }, rows));
  }

  // ---------------------------------------------------------------- status and players
  function statusText(s) {
    const T_ = T(), st = s.st;
    if (st.over) {
      const r = s.result || { winner: st.winner, why: st.why };
      if (r.winner === -2) return T_.void;
      const why = T_.why[r.why] ? ' — ' + T_.why[r.why] : '';
      if (r.winner === -1) return T_.draw + why;
      const wid = games.seatId(s, r.winner), seat = games.mySeat(s);
      if (s.kind === 'local' && !s.ai) return T_.wonBy(name(wid)) + why;
      return (r.winner === seat ? T_.won : T_.lost(name(wid))) + why;
    }
    const turnId = games.seatId(s, st.turn);
    let txt = games.myTurn() && !(s.kind === 'local' && !s.ai) ? T_.yourTurn : T_.theirTurn(name(turnId));
    if (s.kind === 'local' && s.ai && st.turn === 1) txt = T_.computer + ' — ' + T_.thinking;
    if (s.g === 'chess' && st.check) txt = T_.check + ' ' + txt;
    if (s.g === 'dama' && st.chain >= 0 && games.myTurn()) txt += ' — ' + T_.chain;
    if (s.g === 'odd' && games.myTurn()) txt += ' — ' + T_.oddFind;
    if (s.g === 'rev' && st.pass >= 0) txt = T_.pass(name(games.seatId(s, st.pass))) + ' · ' + txt;
    return txt;
  }

  const POINTS = new Set(['dots', 'odd', 'rev', 'man', 'mem']);
  function mark(s, seat) {
    if (s.g === 'chess') return h('i', { class: 'gmark ' + (GAMES.chess.sideOf(s.st, seat) === 0 ? 'white' : 'black') });
    return h('i', { class: 'gmark p' + seat });
  }
  function players(s) {
    const T_ = T(), st = s.st, pts = POINTS.has(s.g);
    if (s.kind === 'group' && (s.players.length > 2 || MULTI.has(s.g))) {
      // every player: a chip with the rounds won; the ones at the table this round with their colour (and points)
      const chips = s.players.map((id, i) => {
        if (s.gone.includes(i)) return null;
        const seat = s.seats.indexOf(i);
        return h('div', { class: 'gchip' + (seat >= 0 ? ' seat' : ' wait') + (seat >= 0 && !st.over && st.turn === seat ? ' turn' : '') + (id === core.myId ? ' me' : '') },
          avatar(id, 'sm'), h('div', { class: 'gn' }, h('b', { text: label(s, id) }), h('span', {}, seat >= 0 ? mark(s, seat) : null, T_.roundsWon(s.score[i]))),
          seat >= 0 && pts ? h('span', { class: 'gscore', title: T_.points, text: String(st.pts[seat]) }) : null);
      });
      const wait = MULTI.has(s.g) ? null : h('p', { class: 'hint', text: T_.watchers + ': ' + (s.queue || []).slice(2).map(i => label(s, s.players[i])).join('، ') });
      return h('div', { class: 'gchips' }, chips, wait && (s.queue || []).length > 2 ? wait : null);
    }
    const one = seat => {
      const id = games.seatId(s, seat);
      return h('div', { class: 'gpl' + (!st.over && st.turn === seat ? ' turn' : '') + (id === core.myId ? ' me' : '') },
        // the big number: points in this round, or rounds won; the rounds won are then in small
        face(id, 'sm'), h('div', { class: 'gn' }, h('b', { text: label(s, id) }), h('span', {}, mark(s, seat), pts ? T_.roundsWon(s.score[s.seats[seat]]) : null)),
        h('span', { class: 'gscore', title: pts ? T_.points : T_.roundsWon(s.score[s.seats[seat]]), text: String(pts ? st.pts[seat] : s.score[s.seats[seat]]) }));
    };
    const me = Math.max(0, games.mySeat(s));
    return h('div', { class: 'gplayers' }, one(s.kind === 'local' && !s.ai ? 0 : me), h('span', { class: 'gvs', text: '–' }), one(s.kind === 'local' && !s.ai ? 1 : 1 - me));
  }

  // ---------------------------------------------------------------- the end of a round
  /** 'win' (this device won, or someone won on a shared device), 'lose', 'draw' or 'none' (the round stopped). */
  function outcome(s) {
    const w = s.result ? s.result.winner : s.st.winner;
    if (w === -2) return 'none';
    if (w === -1) return 'draw';
    if (s.kind === 'local' && !s.ai) return 'win';
    return w === games.mySeat(s) ? 'win' : games.mySeat(s) >= 0 ? 'lose' : 'watch';
  }
  function resultCard(s, ck) {
    const T_ = T(), out = outcome(s), r = s.result || { winner: s.st.winner, why: s.st.why };
    const wid = r.winner >= 0 ? games.seatId(s, r.winner) : null;
    const title = out === 'win' ? (s.kind === 'local' && !s.ai ? T_.wonBy(name(wid)) : T_.cardWin) : out === 'lose' ? T_.cardLose : out === 'draw' ? T_.cardDraw : out === 'watch' ? T_.wonBy(name(wid)) : T_.void;
    const big = out === 'win' || out === 'watch' ? '🏆' : out === 'lose' ? '😔' : out === 'draw' ? '🤝' : '⏸️';
    const scoreLine = s.players.length === 2 || s.kind !== 'group'
      ? `${label(s, games.seatId(s, 0))} ${s.score[s.seats[0]]} – ${s.score[s.seats[1]]} ${label(s, games.seatId(s, 1))}`
      : s.players.map((id, i) => s.gone.includes(i) ? null : `${label(s, id)}: ${s.score[i]}`).filter(Boolean).join(' · ');
    const kids = [
      h('button', { class: 'iconbtn rclose', id: 'cardclose', title: T_.cardClose, 'aria-label': T_.cardClose, onclick: () => { ui.cardOff = ck; render(); } }, icon('close')),
      h('div', { class: 'rbig', 'aria-hidden': 'true', text: big }),
      h('b', { class: 'rtitle', text: title }),
      r.why && T_.why[r.why] ? h('span', { class: 'rwhy', text: T_.why[r.why] }) : null,
      out === 'lose' ? h('span', { class: 'rwhy', text: T_.cardLoseHint }) : null,
      h('span', { class: 'rscore', dir: 'auto', text: scoreLine }),
      h('div', { class: 'racts' }, h('button', { class: 'btn', onclick: () => games.leave() }, icon('leave'), T_.leave), againButton(s, 'cardagain')),
    ];
    const layer = out === 'win' || out === 'watch' ? confetti(ck) : out === 'lose' ? rain(ck) : null;
    return h('div', { class: 'rcard-wrap ' + out }, layer, h('div', { class: 'rcard', role: 'alertdialog', 'aria-label': title }, kids));
  }
  // the pieces of the effects come from the round's key, so redrawing gives the same picture (nothing jumps)
  function seeded(key) { let x = 0; for (const c of key) x = (x * 31 + c.charCodeAt(0)) >>> 0; return () => { x = (x * 1103515245 + 12345) >>> 0; return (x >>> 8) / 16777216; }; }
  function confetti(key) {
    const R = seeded(key), cols = ['#38bdf8', '#fbbf24', '#22c55e', '#f472b6', '#a78bfa', '#fb923c'];
    return h('div', { class: 'fxlayer confetti', 'aria-hidden': 'true' }, Array.from({ length: 42 }, () => h('i', { css: {
      '--x': (R() * 100).toFixed(1) + '%', '--d': (R() * 0.9).toFixed(2) + 's', '--t': (2.2 + R() * 1.6).toFixed(2) + 's', '--r': Math.round(R() * 720 - 360) + 'deg', '--c': cols[Math.floor(R() * cols.length)], '--w': (6 + R() * 6).toFixed(0) + 'px' } })));
  }
  function rain(key) {
    const R = seeded(key);
    return h('div', { class: 'fxlayer rain', 'aria-hidden': 'true' }, Array.from({ length: 26 }, () => h('i', { css: { '--x': (R() * 100).toFixed(1) + '%', '--d': (R() * 1.4).toFixed(2) + 's', '--t': (1.1 + R() * 0.8).toFixed(2) + 's' } })));
  }
  // a short tune: rising for a win, falling for a loss (made here, no sound file)
  function fxSound(out) {
    if (out !== 'win' && out !== 'lose' && out !== 'draw') return;
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const notes = out === 'win' ? [523, 659, 784, 1047] : out === 'lose' ? [392, 330, 262] : [440, 440];
      notes.forEach((f, i) => {
        const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + i * 0.14;
        o.type = out === 'win' ? 'triangle' : 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
        o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.32);
      });
      setTimeout(() => ac.close(), 1500);
    } catch (e) {}
  }

  // ---------------------------------------------------------------- talking while playing
  function commBar(s) {
    if (s.kind === 'local') return null;
    const T_ = T(), chat = chatOf(s);
    const bar = h('div', { class: 'gcomm' },
      x.inCall && x.inCall() ? null : h('button', { class: 'iconbtn', id: 'gcall', title: T_.call, 'aria-label': T_.call, onclick: () => s.kind === 'peer' ? startCall(chat, false) : startGroupCall(chat) }, icon('phone')),
      h('button', { class: 'iconbtn' + (ui.rec ? ' rec' : ''), id: 'gvoice', title: ui.rec ? T_.voiceStop : T_.voice, 'aria-label': ui.rec ? T_.voiceStop : T_.voice, onclick: () => ui.rec ? stopVoice(true) : startVoice(chat) }, icon(ui.rec ? 'send' : 'mic')),
      ui.rec ? h('span', { class: 'grec' }, h('i', { class: 'dot' }), T_.recording) : null,
      h('button', { class: 'iconbtn' + (ui.emo ? ' on' : ''), id: 'gemo', title: T_.emote, 'aria-label': T_.emote, onclick: () => { ui.emo = !ui.emo; render(); } }, icon('smile')));
    const out = [bar];
    if (ui.emo) out.push(h('div', { class: 'gemos', role: 'group', 'aria-label': T_.emote }, EMOTES.map((e, i) => h('button', { type: 'button', 'data-e': i, onclick: () => { games.emote(i); ui.emo = false; render(); } }, e))));
    for (const m of ui.voices) out.push(h('button', { class: 'gvoicein' + (m.playing ? ' on' : ''), onclick: () => playVoice(m) }, icon(m.playing ? 'pause' : 'play'), h('span', { text: T_.voiceFrom(name(m.from)) })));
    return h('div', { class: 'gcommwrap' }, out);
  }
  async function startVoice(chat) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { toast('🎤 ✗'); return; }
    const mime = window.MediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : {});
    const parts = [];
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    ui.rec = { rec, stream, parts, chat, started: Date.now(), limit: setTimeout(() => stopVoice(true), 3 * 60000) };
    rec.start(250);
    render();
  }
  function stopVoice(send) {
    const r = ui.rec; if (!r) return;
    ui.rec = null; clearTimeout(r.limit);
    r.rec.onstop = () => {
      r.stream.getTracks().forEach(x => x.stop());
      const dur = Math.round((Date.now() - r.started) / 1000);
      if (send && dur >= 1) core.sendFile(r.chat, new Blob(r.parts, { type: 'audio/webm' }), 'voice', `voice-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`, { dur });
    };
    r.rec.stop();
    render();
  }
  /** A voice message arrived in the chat of the game being played: it can be heard without leaving the game. */
  function voiceIn(m) {
    const s = games.s;
    if (!s || m.kind !== 'voice' || m.from === core.myId || chatOf(s) !== m.chat || ui.voices.some(v => v.id === m.id)) return;
    ui.voices = [...ui.voices.slice(-2), { id: m.id, from: m.from, playing: false }];
    render();
  }
  async function playVoice(v) {
    if (ui.audio) { ui.audio.pause(); ui.audio = null; }
    if (v.playing) { v.playing = false; render(); return; }
    const b = await S.blobs.get(v.id); if (!b) return;
    const url = URL.createObjectURL(b), a = new Audio(url);
    ui.audio = a; v.playing = true; render();
    a.onended = a.onerror = () => { URL.revokeObjectURL(url); ui.voices = ui.voices.filter(x => x !== v); if (ui.audio === a) ui.audio = null; core.markRead(chatOf(games.s || {}) || v.chat); render(); };
    a.play().catch(() => {});
  }
  /** A quick reaction: big in the middle of the screen for two seconds. */
  function floatEmote(from, e) {
    const el = h('div', { class: 'emofloat', 'aria-live': 'polite' }, h('span', { class: 'e', text: EMOTES[e] }), h('span', { class: 'who', text: from === core.myId ? T().you : name(from) }));
    document.body.append(el);
    setTimeout(() => el.remove(), 2100);
  }

  // ---------------------------------------------------------------- boards
  function board(s) {
    const st = s.st, canPlay = games.myTurn();
    const send = mv => games.play(mv);
    const p = v => 'p' + v;                     // a colour belongs to the seat: the same on every device
    if (s.g === 'ttt') {
      const N = st.N || 3;
      return h('div', { class: 'gboard g-ttt n' + N, id: 'gameboard', css: { '--n': N } }, st.b.map((v, i) => h('button', { class: 'cell' + (st.line && st.line.includes(i) ? ' win' : '') + (st.last === i ? ' last' : ''), 'data-i': i, disabled: !canPlay || v !== -1, 'aria-label': String(i + 1),
        onclick: () => send({ i }) }, v === -1 ? null : xo(v === 0 ? 'x' : 'o', p(v)))));
    }
    if (s.g === 'c4') {
      const W = st.W || 7, H = st.H || 6, cells = [];
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
        const i = r * W + c, v = st.b[i];
        cells.push(h('button', { class: 'cell' + (st.line && st.line.includes(i) ? ' win' : '') + (st.last === i ? ' last' : ''), 'data-c': c, disabled: !canPlay || st.b[c] !== -1, 'aria-label': String(c + 1),
          onclick: () => send({ c }) }, h('i', { class: 'disc' + (v === -1 ? '' : ' ' + p(v)) })));
      }
      return h('div', { class: 'gboard g-c4', id: 'gameboard', css: { '--w': W, '--h': H } }, cells);
    }
    if (s.g === 'dots') return h('div', { class: 'gboard g-dots', id: 'gameboard' }, dotsBoard(s, canPlay, send, p));
    if (s.g === 'dama' || s.g === 'chess') return h('div', { class: 'gboard g-' + s.g, id: 'gameboard', css: { '--n': st.N || 8 } }, gridBoard(s, canPlay, send, p));
    if (s.g === 'rev') return h('div', { class: 'gboard g-rev', id: 'gameboard', css: { '--n': st.N } }, revBoard(s, canPlay, send, p));
    if (s.g === 'man') return h('div', { class: 'gboard g-man', id: 'gameboard' }, manBoard(s, canPlay, send));
    if (s.g === 'odd') return h('div', { class: 'gboard g-odd', id: 'gameboard' }, oddBoard(s, canPlay, send));
    if (s.g === 'mem') return h('div', { class: 'gboard g-mem c' + (st.cards.length === 16 ? 4 : 6), id: 'gameboard' }, memBoard(s, canPlay, send));
    return h('div', {});
  }

  function xo(k, cls) {
    const s = svg('0 0 40 40', cls);
    if (k === 'x') { s.append(el('path', { d: 'M9 9 L31 31 M31 9 L9 31', 'stroke-width': 6, 'stroke-linecap': 'round', fill: 'none', class: 'stroke' })); }
    else s.append(el('circle', { cx: 20, cy: 20, r: 12, 'stroke-width': 6, fill: 'none', class: 'stroke' }));
    return s;
  }

  function dotsBoard(s, canPlay, send, p) {
    const st = s.st, N = st.N, G = 10, M = 4, W = N * G + 2 * M;
    const root = svg(`0 0 ${W} ${W}`, 'dots');
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const o = st.own[r * N + c];
      if (o !== -1) root.append(el('rect', { x: M + c * G + 1, y: M + r * G + 1, width: G - 2, height: G - 2, rx: 1.5, class: 'box ' + p(o) }));
    }
    const line = (k, r, c) => {
      const v = (k === 'h' ? st.H : st.V)[r][c];
      const x1 = M + c * G, y1 = M + r * G, x2 = k === 'h' ? x1 + G : x1, y2 = k === 'h' ? y1 : y1 + G;
      const last = st.last && st.last.k === k && st.last.r === r && st.last.c === c;
      if (v !== -1) { root.append(el('line', { x1, y1, x2, y2, class: 'ln ' + p(v) + (last ? ' last' : '') })); return; }
      root.append(el('line', { x1, y1, x2, y2, class: 'ln free' }));
      if (canPlay) {
        const hit = el('rect', { x: k === 'h' ? x1 + 1 : x1 - 2.5, y: k === 'h' ? y1 - 2.5 : y1 + 1, width: k === 'h' ? G - 2 : 5, height: k === 'h' ? 5 : G - 2, rx: 1, class: 'hit', 'data-k': k, 'data-r': r, 'data-c': c, tabindex: 0, role: 'button' });
        x.listen(hit, 'click', () => send({ k, r, c }));
        x.listen(hit, 'keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); send({ k, r, c }); } });
        root.append(hit);
      }
    };
    for (let r = 0; r <= N; r++) for (let c = 0; c < N; c++) line('h', r, c);
    for (let r = 0; r < N; r++) for (let c = 0; c <= N; c++) line('v', r, c);
    for (let r = 0; r <= N; r++) for (let c = 0; c <= N; c++) root.append(el('circle', { cx: M + c * G, cy: M + r * G, r: 1.3, class: 'dot' }));
    return root;
  }

  // checkers and chess: seen from this player's side (people sharing a device, or watching: from seat 0's side)
  function gridBoard(s, canPlay, send, p) {
    const st = s.st, chess = s.g === 'chess', R = GAMES[s.g], N = st.N || 8;
    const seat = s.kind === 'local' && !s.ai ? 0 : games.mySeat(s);
    const flip = seat < 0 ? false : chess ? R.sideOf(st, seat) === 1 : seat === 1;
    let sel = ui.sel;
    if (!chess && st.chain >= 0 && canPlay) sel = st.chain;
    const targets = canPlay && sel >= 0 ? R.targets(st, sel).map(t => t.t) : [];
    const kingInCheck = chess && st.check ? st.b.findIndex(pc => pc && pc.t === 'k' && pc.p === st.side) : -1;
    const cells = [];
    for (let k = 0; k < N * N; k++) {
      const i = flip ? N * N - 1 - k : k, r = Math.floor(i / N), c = i % N, pc = st.b[i];
      const dark = (r + c) % 2 === 1;
      const lastSq = st.last && (st.last.f === i || st.last.t === i);
      cells.push(h('button', { class: 'sq' + (dark ? ' dk' : ' lt') + (i === sel ? ' sel' : '') + (targets.includes(i) ? ' tg' : '') + (lastSq ? ' last' : '') + (i === kingInCheck ? ' chk' : ''),
        'data-i': i, 'aria-label': 'abcdefghij'[c] + (N - r), disabled: !canPlay, onclick: () => {
          if (targets.includes(i)) {
            if (chess && st.b[sel].t === 'p' && (r === 0 || r === 7)) { ui.promo = { f: sel, t: i }; render(); return; }
            send({ f: sel, t: i }); return;
          }
          if (!chess && st.chain >= 0) return;
          const own = pc && (chess ? pc.p === st.side : pc.p === st.turn);
          ui.sel = own && R.targets(st, i).length ? (ui.sel === i ? -1 : i) : -1;
          render();
        } }, pc ? (chess ? chessPiece(pc) : h('i', { class: 'disc ' + p(pc.p) + (pc.k ? ' king' : '') })) : null));
    }
    if (ui.promo && chess) {
      const side = st.side, T_ = T();
      cells.push(h('div', { class: 'promo', role: 'dialog', 'aria-label': T_.promote }, h('b', { text: T_.promote }),
        h('div', {}, ['q', 'r', 'b', 'n'].map(q => h('button', { class: 'sq lt', title: T_.pieces[q], 'aria-label': T_.pieces[q], onclick: () => { const m = { ...ui.promo, pr: q }; ui.promo = null; send(m); } }, chessPiece({ p: side, t: q })))),
        h('button', { class: 'btn', onclick: () => { ui.promo = null; render(); } }, T_.back)));
    }
    return cells;
  }

  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  function chessPiece(pc) { return h('span', { class: 'pc ' + (pc.p === 0 ? 'white' : 'black'), text: GLYPH[pc.t] + '︎' }); }

  // reversi: the squares where the player to move may play are marked
  function revBoard(s, canPlay, send, p) {
    const st = s.st, hints = canPlay ? new Set(GAMES.rev.moves(st)) : new Set(), flipped = new Set(st.flipped || []);
    return st.b.map((v, i) => h('button', { class: 'rsq' + (hints.has(i) ? ' tg' : '') + (st.last === i ? ' last' : ''), 'data-i': i, disabled: !hints.has(i), 'aria-label': String(i + 1), onclick: () => send({ i }) },
      v === -1 ? null : h('i', { class: 'disc ' + p(v) + (flipped.has(i) ? ' flip' : '') })));
  }

  // mancala: this player's pits along the bottom, from left to right, its store on the right
  function manBoard(s, canPlay, send) {
    const st = s.st, b = st.b, me = s.kind === 'local' && !s.ai ? st.turn : Math.max(0, games.mySeat(s)), foe = 1 - me;
    const store = q => q === 0 ? 6 : 13;
    const pitEl = (q, i) => {
      const at = GAMES.man.pit(q, i), n = b[at], mine = q === me;
      const can = canPlay && mine && n > 0;
      return h('button', { class: 'pit p' + q + (st.last && st.last.t === at ? ' last' : '') + (st.last && st.last.f === at ? ' from' : '') + (st.last && st.last.cap === at ? ' cap' : ''), 'data-pit': i, 'data-q': q, disabled: !can,
        'aria-label': String(n), onclick: () => send({ i }) }, seedsOf(n), h('b', { text: String(n) }));
    };
    const top = [5, 4, 3, 2, 1, 0].map(i => pitEl(foe, i)), bottom = [0, 1, 2, 3, 4, 5].map(i => pitEl(me, i));
    return [h('div', { class: 'store p' + foe }, seedsOf(b[store(foe)]), h('b', { text: String(b[store(foe)]) })),
      h('div', { class: 'pits' }, h('div', { class: 'prow' }, top), h('div', { class: 'prow' }, bottom)),
      h('div', { class: 'store p' + me }, seedsOf(b[store(me)]), h('b', { text: String(b[store(me)]) }))];
  }
  function seedsOf(n) { return h('span', { class: 'seeds' }, Array.from({ length: Math.min(n, 12) }, () => h('i'))); }

  // ---------------------------------------------------------------- matching cards
  // A pair that does not match stays face up a moment for everyone, then turns back; nobody can tap meanwhile.
  function memBoard(s, canPlay, send) {
    const st = s.st, key = s.gid + '/' + s.round + '/' + st.n, last = st.last;
    if (ui.memKey !== key) {
      ui.memKey = key;
      ui.memUntil = last && last.b >= 0 && !last.match ? Date.now() + MEM_SHOW : 0;
      clearTimeout(ui.memTimer);
      if (ui.memUntil) ui.memTimer = setTimeout(render, MEM_SHOW + 30);
    }
    const showing = Date.now() < ui.memUntil;
    return st.cards.map((pic, i) => {
      const up = st.found[i] !== -1 || st.open.includes(i) || (showing && (i === last.a || i === last.b));
      const cls = 'mcard' + (up ? ' up' : '') + (st.found[i] !== -1 ? ' found p' + st.found[i] : '') + (showing && (i === last.a || i === last.b) ? ' miss' : '')
        + (last && last.match && (i === last.a || i === last.b) ? ' got' : '');
      return h('button', { class: cls, 'data-i': i, disabled: !canPlay || showing || up, 'aria-label': up ? CARDS[pic][0] : String(i + 1), onclick: () => send({ i }) },
        h('span', { class: 'mback' }, cardBack()), h('span', { class: 'mface', css: { '--c1': CARDS[pic][4], '--c2': CARDS[pic][5] } }, cardPic(pic)));
    });
  }
  function cardPic(k) { const [, w, hh, d] = CARDS[k]; const s = svg(`0 0 ${w} ${hh}`, 'mpic'); s.append(el('path', { d })); return s; }
  function cardBack() {
    const s = svg('0 0 40 40', 'mpat');
    s.append(el('rect', { x: 4, y: 4, width: 32, height: 32, rx: 6, class: 'mframe' }));
    s.append(el('path', { d: 'M20 9 L31 20 L20 31 L9 20 Z', class: 'mdiamond' }));
    s.append(el('circle', { cx: 20, cy: 20, r: 3.5, class: 'mdot' }));
    return s;
  }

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
      const pid = games.seatId(s, st.last.p), who = label(s, pid);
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
    else if (g === 'rev') { add('rect', { x: 3, y: 3, width: 34, height: 34, rx: 5, class: 'pa soft' }); [[14, 14, 'pa'], [26, 14, 'pb'], [14, 26, 'pb'], [26, 26, 'pa']].forEach(([cx, cy, c]) => add('circle', { cx, cy, r: 5.5, class: c })); }
    else if (g === 'mem') { add('rect', { x: 4, y: 6, width: 15, height: 21, rx: 3, class: 'pa' }); add('rect', { x: 21, y: 13, width: 15, height: 21, rx: 3, class: 'pb' }); add('path', { d: 'M28.5 19 l2 4 4 .6 -3 2.8 .8 4 -3.8-2 -3.8 2 .8-4 -3-2.8 4-.6z', class: 'ink' }); }
    else if (g === 'man') { add('rect', { x: 2, y: 10, width: 36, height: 20, rx: 10, class: 'pb soft' }); for (let c = 0; c < 3; c++) for (let r = 0; r < 2; r++) add('circle', { cx: 12 + c * 8, cy: 16 + r * 8, r: 3, class: 'pa' }); add('circle', { cx: 5.5, cy: 20, r: 2.6, class: 'pb' }); add('circle', { cx: 34.5, cy: 20, r: 2.6, class: 'pb' }); }
    return s;
  }

  /** The Back key (Android) and Escape: close the card or make the game small rather than leaving it. */
  function back() {
    const s = games.s;
    if (!s || ui.min) return false;
    if (ui.promo) { ui.promo = null; render(); return true; }
    if (ui.emo) { ui.emo = false; render(); return true; }
    if (s.step === 'playing' && s.st.over && ui.cardOff !== s.gid + '/' + s.round) { ui.cardOff = s.gid + '/' + s.round; render(); return true; }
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
        h('span', { text: g.rounds ? T_.logScore(sc[0], sc[1]) + ' · ' + T_.logRounds(g.rounds) + (g.players > 2 ? ' · ' + T_.logPlayers(g.players) : '') : T_.noRounds })));
  }
  function logLabel(m) { const g = m.game || {}, T_ = T(); return T_.logTitle(T_.names[g.g] || '?'); }

  return { pick, pickLocal, render, back, logRow, logLabel, voiceIn, title: () => T().games };
}
