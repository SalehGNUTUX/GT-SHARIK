// The games on screen: choosing a game (with a contact, a group, or alone on this device), the invitation, the
// group's waiting room, the game window (which can be made small while chatting), the boards, the end of a round
// (a card with an effect for the winner and another for the others), and talking while playing (a call, voice
// messages, quick reactions). Everything is built with DOM calls; nothing that comes from another device is ever
// turned into markup: their moves only go through the rules, their names only through textContent.
// The window is redrawn with morph() (ui.js): only what changed is touched, so nothing blinks between moves.
import { GAMES, MULTI, ODD_MOTIFS, ODD_TARGET_PTS } from './game-rules.js';
import { EMOTES } from './games.js';
import { LEVELS } from './game-ai.js';
import { CARDS } from './cards.js';
import { poolView, FELT, FRAME, CUE } from './pool-ui.js';
import { gameWindow } from './game-win.js';
import { t } from './i18n.js';
import { sendDirect } from './voice.js';
import { Recording, drafts } from './voice-rec.js';
import { FELTS, FRAMES, CLOCKS, CUES } from './pool.js';

const NS = 'http://www.w3.org/2000/svg';
const ODD_MS = { easy: 12000, medium: 14000, hard: 16000 };
const REVEAL_MS = 1600;
const INVITE_MS = 60000;    // how long an invitation's pop-up stays (as the invitation itself)
// "odd one out" (1.2) is still played when a device invites to it, but is no longer offered: matching cards took its place
const ORDER = ['ttt', 'c4', 'gmk', 'dots', 'mem', 'rev', 'man', 'mor', 'dama', 'chess', 'pool'];
const BETA = new Set([]);       // still being polished: marked so on its tile and in its window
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
  gmk: { key: 'size', vals: [15, 13], label: v => `${v}×${v}` },
  pool: { key: 'style', vals: ['us', 'uk'], label: (v, T) => T.poolStyles[v] },
  odd: { key: 'diff', vals: ['medium', 'easy', 'hard'], label: (v, T) => T.diffs[v] },
};

const TX = {
  ar: {
    games: 'ألعاب', play: 'العب', pickGame: 'اختر لعبة', pickHint: n => `ترسل دعوة إلى «${n}»؛ تبدأ اللعبة حين يقبل.`,
    pickGroupHint: n => `ترسل دعوة إلى أعضاء «${n}» المتصلين. ألعاب الجميع يلعبها كل من ينضم بالدور؛ وألعاب الاثنين يلعبها اثنان والبقية يشاهدون، والفائز يبقى ويدخل التالي.`,
    names: { ttt: 'دائرة وعلامة', c4: 'أربعة على التوالي', dots: 'مربعات النقاط', dama: 'الدامة', chess: 'الشطرنج', odd: 'جِد المختلف', rev: 'قلب الأقراص', man: 'المنقلة', mem: 'البطاقات المتطابقة', mor: 'الخربقة', gmk: 'خمسة في صف', pool: 'البلياردو' },
    descs: { ttt: 'ثلاثة في خط (أو أربعة في اللوحات الكبيرة)', c4: 'أسقط قرصك وصُفّ أربعة', dots: 'صِل النقاط وأغلق المربعات', dama: 'تحرّك قُطرياً واقفز لتأسر', chess: 'كِش مات يفوز', odd: `أيّ الصور لا تشبه أخواتها؟ أول من يبلغ ${ODD_TARGET_PTS}`,
      rev: 'حاصر أقراص خصمك فتنقلب إلى لونك', man: 'وزّع البذور واجمع أكثرها في مخزنك', mem: 'اقلب بطاقتين وتذكّر مكانها؛ من يجد أزواجاً أكثر يفوز',
      mor: 'صُفّ ثلاثاً فتُزيل قطعة من قطع خصمك', gmk: 'أول من يصفّ خمس حجارة في خط يفوز', pool: '8 كرات: أدخل مجموعتك ثم السوداء' },
    multi: 'للجميع', pair: 'لاثنين', size: 'الحجم', diff: 'الصعوبة', diffs: { easy: 'سهل', medium: 'متوسط', hard: 'صعب' }, seeds: n => `${n} بذور`,
    needUpdate: 'يحتاج إصداراً أحدث من «شارك» عند الطرف الآخر',
    alone: 'العب على هذا الجهاز', aloneHint: 'ضد الجهاز، أو مع شخص بجانبك تتبادلان الدور.', vsAi: 'ضد الجهاز', twoHere: 'شخصان هنا', level: 'المستوى',
    optsShow: 'الخيارات', optsHide: 'إخفاء الخيارات', beta: 'تجريبية', lookOf: { felt: 'القماش', frame: 'الإطار', cue: 'عصاك (تظهر لك وللخصم، وعصاه تبقى عادية)', clock: 'وقت كل ضربة', guide: 'مسارات الكرات', black: 'الكرة السوداء الأخيرة' }, blackAny: 'تفوز في أي جيب', blackCall: 'في الجيب المسمّى فقط', guideOn: 'ظاهرة', guideOff: 'مخفية (أصعب)', clockOpen: 'مفتوح', secs: n => `${n} ث`,
    felts: { green: 'أخضر البطولات', grass: 'أخضر عشبي', blue: 'أزرق', red: 'أحمر', wine: 'خمري', purple: 'بنفسجي', teal: 'فيروزي', tan: 'جملي', black: 'فحمي' },
    cues: { classic: 'كلاسيكية', ebony: 'أبنوس', royal: 'ملكية زرقاء', carbon: 'كربون', rose: 'خمرية', gold: 'سوداء ذهبية' },
    frames: { walnut: 'جوز داكن', oak: 'بلوط فاتح', mahogany: 'ماهوجني', black: 'أسود لامع', white: 'أبيض عصري' }, histTitle: 'سجل اللعب', histAll: 'سجل اللعب كله', histWith: n => `سجل اللعب مع «${n}»`, histNone: 'لم تُلعب أي جولة بعد.',
    histSum: (r, w, l, d) => `${r} جولة: فزت ${w}، خسرت ${l}، تعادل ${d}`, histW: n => `فوز ${n}`, histL: n => `خسارة ${n}`, histD: n => `تعادل ${n}`, histRounds: n => `${n} جولة`, histByGame: 'حسب اللعبة', histList: 'الجلسات بتاريخها', soundOff: 'إسكات أصوات اللعبة', soundOn: 'إعادة أصوات اللعبة', poolStyles: { us: 'كرات مرقّمة', uk: 'حمراء وصفراء' },
    levels: { easy: 'سهل', medium: 'متوسط', hard: 'صعب', pro: 'محترف' }, computer: 'الجهاز', guest: 'الضيف', thinking: 'يفكّر…',
    waiting: n => `بانتظار ردّ «${n}»…`, invites: (n, g) => `«${n}» يدعوك إلى لعب «${g}»`, starting: 'تبدأ اللعبة…',
    ginvites: (n, g, grp) => `«${n}» يدعو أعضاء «${grp}» إلى لعب «${g}»`, lobby: 'غرفة الانتظار', joined: 'انضمّ', noReply: 'لم يردّ بعد', declined: 'اعتذر', start: 'ابدأ اللعب',
    waitHost: n => `انضممت. بانتظار أن يبدأ «${n}» اللعبة…`, needTwo: 'تبدأ اللعبة حين ينضمّ لاعب واحد على الأقل',
    accept: 'العب', join: 'انضمّ', decline: 'لا، شكراً', cancel: 'إلغاء الدعوة', resign: 'استسلام', again: 'جولة أخرى', next: 'الجولة التالية', waitAgain: n => `بانتظار «${n}»…`, waitHostNext: n => `بانتظار «${n}» ليبدأ الجولة التالية`,
    theyWant: n => `«${n}» يريد جولة أخرى`, leave: 'خروج', minimize: 'تصغير', winFull: 'ملء النافذة', winFree: 'نافذة صغيرة تتحرك', chat: 'الدردشة', chatHide: 'إخفاء الدردشة', chatSay: 'اكتب رسالة', send: 'إرسال', chatEmpty: 'لا رسائل بعد', more: 'المزيد', turn: 'قلب الشاشة', turnBack: 'إرجاع الشاشة', confirmLeave: 'الخروج من اللعبة؟', confirmResign: 'الاستسلام في هذه الجولة؟',
    round: r => `الجولة ${r}`, roundsWon: n => `الجولات: ${n}`, points: 'النقاط في هذه الجولة', yourTurn: 'دورك', theirTurn: n => `دور «${n}»`, you: 'أنت',
    won: 'فزت بهذه الجولة!', lost: n => `فاز «${n}» بهذه الجولة`, wonBy: n => `فاز «${n}»!`, draw: 'تعادل', void: 'توقفت الجولة: خرج أحد اللاعبين',
    cardWin: 'فزت!', cardLose: 'خسرت هذه الجولة', cardDraw: 'تعادل', cardLoseHint: 'لا بأس، الجولة القادمة لك!', cardClose: 'إغلاق (تبقى في اللعبة)',
    watching: 'تشاهد هذه الجولة', lateNote: w => `${w} يلعبان الآن. يمكنك المشاهدة، واحجز دورك لتلعب الجولة التالية ضد الفائز.`, watchingAll: 'تشاهد اللعبة',
    joinSide: 'العب في فريق', sideHint: 'في فريق: يتناوب أعضاؤه على أدوار الفريق، من الجولة القادمة.', sideOf: (n, k) => `فريق ${n} (${k})`, onSide: n => `أنت في فريق ${n}: تلعبون بالتناوب، من الجولة القادمة`, leaveSide: 'اخرج من الفريق',
    bookJoin: 'انضم لاعباً إضافياً', bookSwap: 'مكان الخاسر', waitSwap: n => n ? `تنتظر مكان الخاسر، قبلك ${n}` : 'تدخل مكان صاحب أقل نقاط في نهاية الجولة', book: 'احجز دورك', unbook: 'ألغِ الحجز', booking: 'يُرسل الطلب…', place: n => n === 1 ? 'أنت التالي' : `دورك بعد ${n - 1}`, loadingGame: 'تُحمَّل اللعبة…', watchers: 'ينتظرون دورهم', queueNote: 'الفائز يبقى، ويدخل التالي في الدور',
    pass: n => `لا حركة لـ«${n}»، فيلعب الآخر مرة أخرى`,
    why: { away: 'لم يلعب الخصم في وقته (خرج أو انقطع)', resign: 'بالاستسلام', mate: 'كِش مات', stalemate: 'لا حركة للملك (جمود)', repeat: 'تكرّر الوضع ثلاث مرات', fifty: '50 حركة بلا أسر', material: 'لا قطع تكفي للفوز', left: 'خرج لاعب', few: 'بقيت له قطعتان فقط', blocked: 'لا تستطيع قطعه الحركة',
      eight: 'أدخل السوداء في الجيب المسمّى', eightfoul: 'سقطت السوداء مع خطأ', eightearly: 'سقطت السوداء قبل أوانها', eightwrong: 'سقطت السوداء في جيب غير المسمّى', long: 'طالت المباراة كثيراً' },
    check: 'كِش!', chain: 'تابع القفز بالقرص نفسه', promote: 'رقِّ البيدق إلى:', pieces: { q: 'وزير', r: 'قلعة', b: 'فيل', n: 'حصان' }, back: 'رجوع', close: 'إغلاق',
    oddFind: 'اضغط الصورة المختلفة', oddTimeout: 'انتهى الوقت', oddHit: n => `أصاب ${n}`, oddMiss: n => `أخطأ ${n}`, oddWas: w => `المختلفة: ${w}`,
    oddWhy: { color: 'لونها مختلف', shape: 'شكلها مختلف', flip: 'مقلوبة إلى الجهة الأخرى',
      miss: { fish: 'بلا عين', house: 'بلا نافذة', tree: 'بلا جذع', bug: 'بلا قرنَي استشعار', flower: 'بلا وسط', balloon: 'بلا لمعة' },
      count: { fish: 'عدد خطوطها مختلف', tree: 'عدد ثمارها مختلف', bug: 'عدد نقاطها مختلف', flower: 'عدد بتلاتها مختلف' } },
    ended: { declined: n => `اعتذر «${n}» عن اللعب`, busy: n => `«${n}» في لعبة أخرى الآن`, noanswer: n => `لم يردّ «${n}» على الدعوة`,
      left: n => `خرج «${n}» من اللعبة`, error: 'توقفت اللعبة: وصلت حركة غير صحيحة', missed: n => `ألغى «${n}» الدعوة`,
      hostleft: n => `خرج «${n}» صاحب اللعبة، فانتهت`, alone: 'انتهت اللعبة: لم يبقَ لاعب آخر', full: 'اكتمل عدد اللاعبين' },
    gone: n => `خرج «${n}» من اللعبة`,
    offline: 'الطرف الآخر غير متصل الآن', busyMe: 'أنهِ اللعبة الحالية أولاً', noneOnline: 'لا أحد من أعضاء المجموعة متصل الآن',
    stall: { off: n => `انقطع الاتصال بـ«${n}»، بانتظار عودته…`, away: n => `خرج «${n}» من التطبيق، بانتظار عودته…`, late: n => `انتهى وقت «${n}» ولم يلعب…` },
    claimIn: n => `يمكنك احتساب الجولة لك بعد ${n} ث`, claim: 'احتسب الجولة لي', claimOld: 'إصداره لا يدعم احتساب الجولة، يمكنك الانتظار أو الخروج',
    popPlay: 'العب', popLater: 'لاحقاً', popGame: 'دعوة لعب', popOpen: 'فتح',
    notifInvite: n => `«${n}» يدعوك إلى لعبة`, logTitle: g => `لعبة: ${g}`, logScore: (a, b) => `النتيجة ${a} – ${b}`, logPlayers: n => `${n} لاعبين`,
    logRounds: r => r === 1 ? 'جولة واحدة' : r === 2 ? 'جولتان' : `${r} جولات`, noRounds: 'لم تكتمل جولة',
    morPlace: n => `ضع قطعة (بقي ${n})`, morMove: 'حرّك قطعة إلى نقطة مجاورة فارغة', morFly: 'بقيت لك ثلاث قطع: تقفز إلى أي نقطة', morTake: 'طاحونة! اختر قطعة للخصم لتزيلها', inHand: 'في اليد',
    info: 'عن اللعبة وقواعدها', infoIdea: 'الفكرة', infoHow: 'طريقة اللعب', infoOpts: 'الخيارات', infoLevels: 'مستويات الجهاز', vsLevel: l => `ضد الجهاز: ${l}`, changeLevel: 'غيّر مستوى الجهاز',
    call: 'مكالمة صوتية أثناء اللعب', voice: 'رسالة صوتية', voiceStop: 'أرسل الرسالة الصوتية', voiceFrom: n => `رسالة صوتية من «${n}»`, emote: 'تفاعل سريع', recording: 'يسجّل…',
  },
  en: {
    games: 'Games', play: 'Play', pickGame: 'Pick a game', pickHint: n => `An invitation goes to “${n}”; the game starts when they accept.`,
    pickGroupHint: n => `An invitation goes to the members of “${n}” who are online. Games for everyone are played in turn by all who join; two-player games are played two at a time while the others watch: the winner stays and the next one comes in.`,
    names: { ttt: 'Tic-tac-toe', c4: 'Four in a row', dots: 'Dots and boxes', dama: 'Checkers', chess: 'Chess', odd: 'Odd one out', rev: 'Reversi', man: 'Mancala', mem: 'Matching cards', mor: 'Nine men’s morris', gmk: 'Five in a row', pool: 'Billiards' },
    descs: { ttt: 'Three in a line (four on the big boards)', c4: 'Drop your disc, line up four', dots: 'Join the dots, close the boxes', dama: 'Move diagonally, jump to capture', chess: 'Checkmate wins', odd: `Which picture is not like the others? First to ${ODD_TARGET_PTS}`,
      rev: 'Trap the other’s discs to turn them your colour', man: 'Sow the seeds, gather the most in your store', mem: 'Turn two cards, remember where they are; most pairs wins',
      mor: 'Line up three to take one of the other’s pieces', gmk: 'The first to line up five stones wins', pool: '8-ball: pot your group, then the 8' },
    multi: 'Everyone', pair: 'Two', size: 'Size', diff: 'Difficulty', diffs: { easy: 'Easy', medium: 'Medium', hard: 'Hard' }, seeds: n => `${n} seeds`,
    needUpdate: 'Needs a newer Sharik on their side',
    alone: 'Play on this device', aloneHint: 'Against the computer, or with someone next to you, taking turns.', vsAi: 'Computer', twoHere: 'Two here', level: 'Level',
    optsShow: 'Options', optsHide: 'Hide options', beta: 'Beta', lookOf: { felt: 'Cloth', frame: 'Frame', cue: 'Your cue (both see it; theirs stays classic)', clock: 'Time per shot', guide: 'Ball paths', black: 'The last black ball' }, blackAny: 'Wins in any pocket', blackCall: 'Only in the called pocket', guideOn: 'Shown', guideOff: 'Hidden (harder)', clockOpen: 'Open', secs: n => `${n} s`,
    felts: { green: 'Tournament green', grass: 'Grass green', blue: 'Blue', red: 'Red', wine: 'Wine', purple: 'Purple', teal: 'Teal', tan: 'Camel', black: 'Charcoal' },
    cues: { classic: 'Classic', ebony: 'Ebony', royal: 'Royal blue', carbon: 'Carbon', rose: 'Wine', gold: 'Black and gold' },
    frames: { walnut: 'Dark walnut', oak: 'Light oak', mahogany: 'Mahogany', black: 'Black gloss', white: 'Modern white' }, histTitle: 'Game history', histAll: 'All game history', histWith: n => `Game history with ${n}`, histNone: 'No round played yet.',
    histSum: (r, w, l, d) => `${r} rounds: won ${w}, lost ${l}, drawn ${d}`, histW: n => `${n} won`, histL: n => `${n} lost`, histD: n => `${n} drawn`, histRounds: n => n === 1 ? '1 round' : `${n} rounds`, histByGame: 'By game', histList: 'Sittings by date', soundOff: 'Mute game sounds', soundOn: 'Turn game sounds back on', poolStyles: { us: 'Numbered', uk: 'Reds & yellows' },
    levels: { easy: 'Easy', medium: 'Medium', hard: 'Hard', pro: 'Pro' }, computer: 'Computer', guest: 'Guest', thinking: 'Thinking…',
    waiting: n => `Waiting for “${n}”…`, invites: (n, g) => `“${n}” invites you to play “${g}”`, starting: 'Starting…',
    ginvites: (n, g, grp) => `“${n}” invites the members of “${grp}” to play “${g}”`, lobby: 'Waiting room', joined: 'joined', noReply: 'no answer yet', declined: 'declined', start: 'Start the game',
    waitHost: n => `You joined. Waiting for “${n}” to start…`, needTwo: 'The game starts once at least one player has joined',
    accept: 'Play', join: 'Join', decline: 'No, thanks', cancel: 'Cancel invitation', resign: 'Resign', again: 'Another round', next: 'Next round', waitAgain: n => `Waiting for “${n}”…`, waitHostNext: n => `Waiting for “${n}” to start the next round`,
    theyWant: n => `“${n}” wants another round`, leave: 'Leave', minimize: 'Minimize', winFull: 'Fill the window', winFree: 'A small window to move about', chat: 'Chat', chatHide: 'Hide the chat', chatSay: 'Type a message', send: 'Send', chatEmpty: 'No messages yet', more: 'More', turn: 'Turn the screen', turnBack: 'Turn the screen back', confirmLeave: 'Leave the game?', confirmResign: 'Resign this round?',
    round: r => `Round ${r}`, roundsWon: n => `Rounds: ${n}`, points: 'Points this round', yourTurn: 'Your turn', theirTurn: n => `${n}’s turn`, you: 'You',
    won: 'You won this round!', lost: n => `${n} won this round`, wonBy: n => `${n} wins!`, draw: 'Draw', void: 'The round stopped: a player left',
    cardWin: 'You win!', cardLose: 'You lost this round', cardDraw: 'Draw', cardLoseHint: 'Never mind, the next one is yours!', cardClose: 'Close (you stay in the game)',
    watching: 'You are watching this round', lateNote: w => `${w} are playing now. You can watch, and book your turn to play the next round against the winner.`, watchingAll: 'You are watching the game',
    joinSide: 'Play in a team', sideHint: 'In a team, its members take the team\'s turns one after another, from the next round.', sideOf: (n, k) => `${n}\'s team (${k})`, onSide: n => `You are in ${n}\'s team: you take turns, from the next round`, leaveSide: 'Leave the team',
    bookJoin: 'Join as one more player', bookSwap: 'Take the loser\'s place', waitSwap: n => n ? `Waiting for a loser\'s place, ${n} before you` : 'You take the place of the one with the fewest points when the round ends', book: 'Book your turn', unbook: 'Give back my turn', booking: 'Asking…', place: n => n === 1 ? 'You are next' : `Your turn after ${n - 1}`, loadingGame: 'Loading the game…', watchers: 'Waiting for their turn', queueNote: 'The winner stays, the next one comes in',
    pass: n => `${n} has no move: the other plays again`,
    why: { away: 'the other player did not play in time (left or cut off)', resign: 'by resignation', mate: 'checkmate', stalemate: 'stalemate', repeat: 'same position three times', fifty: '50 moves without a capture', material: 'not enough pieces to win', left: 'a player left', few: 'down to two pieces', blocked: 'none of their pieces can move',
      eight: 'the 8 in the called pocket', eightfoul: 'the 8 went in with a foul', eightearly: 'the 8 went in too early', eightwrong: 'the 8 went in another pocket than the one called', long: 'the game went on too long' },
    check: 'Check!', chain: 'Keep jumping with the same piece', promote: 'Promote the pawn to:', pieces: { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }, back: 'Back', close: 'Close',
    oddFind: 'Tap the picture that is different', oddTimeout: 'Time is up', oddHit: n => `${n} got it`, oddMiss: n => `${n} missed`, oddWas: w => `The odd one: ${w}`,
    oddWhy: { color: 'its colour', shape: 'its shape', flip: 'it is flipped',
      miss: { fish: 'no eye', house: 'no window', tree: 'no trunk', bug: 'no feelers', flower: 'no centre', balloon: 'no shine' },
      count: { fish: 'a different number of stripes', tree: 'a different number of fruit', bug: 'a different number of spots', flower: 'a different number of petals' } },
    ended: { declined: n => `${n} declined`, busy: n => `${n} is in another game`, noanswer: n => `${n} did not answer`,
      left: n => `${n} left the game`, error: 'The game stopped: a wrong move arrived', missed: n => `${n} cancelled the invitation`,
      hostleft: n => `${n}, who started the game, left: it is over`, alone: 'The game is over: no other player is left', full: 'The game is full' },
    gone: n => `${n} left the game`,
    offline: 'They are not connected right now', busyMe: 'Finish the current game first', noneOnline: 'No member of the group is online right now',
    stall: { off: n => `Lost touch with ${n}, waiting for them…`, away: n => `${n} left the app, waiting for them…`, late: n => `${n}'s time is up and they have not played…` },
    claimIn: n => `You can take the round in ${n} s`, claim: 'Take the round', claimOld: 'Their version cannot hand over the round; wait or leave',
    popPlay: 'Play', popLater: 'Later', popGame: 'Game invite', popOpen: 'Open',
    notifInvite: n => `${n} invites you to a game`, logTitle: g => `Game: ${g}`, logScore: (a, b) => `Score ${a} – ${b}`, logPlayers: n => `${n} players`,
    logRounds: r => r === 1 ? 'one round' : `${r} rounds`, noRounds: 'no round finished',
    morPlace: n => `Place a piece (${n} left)`, morMove: 'Move a piece to an empty point next to it', morFly: 'You have three pieces left: jump to any point', morTake: 'A mill! Pick one of the other’s pieces to remove', inHand: 'in hand',
    info: 'About this game and its rules', infoIdea: 'The idea', infoHow: 'How to play', infoOpts: 'Options', infoLevels: 'The computer’s levels', vsLevel: l => `Against the computer: ${l}`, changeLevel: 'Change the computer’s level',
    call: 'Voice call while playing', voice: 'Voice message', voiceStop: 'Send the voice message', voiceFrom: n => `Voice message from ${n}`, emote: 'Quick reaction', recording: 'Recording…',
  },
};

// What the "i" button shows for each game: the idea, how to play, the rules, the options and the levels.
// levels: what the computer does at each level (a game may say it its own way).
const INFO = {
  ar: {
    levels: { easy: 'ينظر خطوة أو اثنتين إلى الأمام ويخطئ كالمبتدئ: قد يفوّت تهديداً أو يختار مكاناً أضعف.', medium: 'ينظر أبعد ويرى أغلب التهديدات، ويخطئ أحياناً في تقدير الأفضل.',
      hard: 'يبحث بعمق ولا يلعب حركة يراها أسوأ؛ لا يخطئ عمداً.', pro: 'أعمق بحث وأطول تفكير (ثانيتان إلى ثلاث)؛ يصعب الفوز عليه.' },
    ttt: { idea: 'كل لاعب يضع علامته (✕ أو ◯) في مربع فارغ بالدور. أول من يصفّ علاماته في خط واحد يفوز.',
      how: ['اضغط مربعاً فارغاً لتضع علامتك فيه.', 'الخط أفقي أو عمودي أو قطري.', 'إذا امتلأت اللوحة بلا خط فهو تعادل.'],
      opts: '3×3: ثلاث في خط (اللعبة المعروفة). 4×4 و5×5: يلزم أربع في خط، فاللعب أطول وفيه حيل أكثر.' },
    c4: { idea: 'لوحة قائمة يسقط فيها القرص إلى أدنى مكان فارغ في العمود. أول من يصفّ أربعة أقراص متتالية يفوز.',
      how: ['اضغط أي خانة في عمود لتُسقط قرصك فيه.', 'الأربعة أفقية أو عمودية أو قطرية.', 'إذا امتلأت اللوحة بلا أربعة فهو تعادل.'],
      opts: '7×6 هي اللوحة المعروفة؛ 8×7 و9×8 أوسع ومبارياتها أطول.' },
    gmk: { idea: 'لعبة «غوموكو» اليابانية: يضع اللاعبان حجارتهما بالدور على تقاطعات الشبكة، وأول من يصفّ خمسة حجارة متتالية يفوز.',
      how: ['اضغط تقاطعاً فارغاً لتضع حجرك.', 'الخط أفقي أو عمودي أو قطري.', 'القاعدة الحرّة: خمسة أو أكثر في خط تفوز، ولا قيود أخرى على أي لاعب.', 'إذا امتلأت اللوحة بلا خط فهو تعادل.'],
      opts: '15×15 هي اللوحة المعتادة؛ 13×13 أصغر ومبارياتها أقصر.' },
    dots: { idea: 'شبكة من النقاط. كل لاعب يرسم خطاً بين نقطتين متجاورتين بالدور؛ من يرسم الضلع الرابع لمربع يأخذه.',
      how: ['اضغط بين نقطتين لترسم الخط.', 'إذا أغلقت مربعاً تأخذه وتلعب مرة أخرى.', 'حين تُرسم كل الخطوط يفوز صاحب المربعات الأكثر.', 'نصيحة: لا ترسم الضلع الثالث لمربع، فخصمك سيغلقه.'],
      opts: 'الحجم عدد المربعات: 3×3 أو 4×4 أو 5×5. يلعبها اثنان أو أكثر (في مجموعة).',
      levels: { easy: 'يأخذ المربعات غالباً لكنه يفوّت بعضها ويعطي مربعات بلا داعٍ أحياناً.', medium: 'يأخذ كل مربع يقدر عليه ولا يعطي مربعاً ما دام عنده خط آمن.', hard: 'حين تنفد الخطوط الآمنة يعطي أقصر سلسلة ممكنة.', pro: 'يحسب نهاية اللعبة حساباً كاملاً.' } },
    mem: { idea: 'بطاقات مقلوبة على وجهها، كل صورة على بطاقتين. اقلب بطاقتين في دورك: إن تطابقتا فهما لك وتلعب مرة أخرى، وإلا تعودان مقلوبتين.',
      how: ['اضغط بطاقة لتقلبها، ثم بطاقة أخرى.', 'تذكّر أماكن الصور التي رأيتها، لك ولخصمك.', 'حين تُكتشف كل الأزواج يفوز صاحب الأزواج الأكثر.'],
      opts: '4×4 (8 أزواج) أو 4×6 (12 زوجاً) أو 6×6 (18 زوجاً). يلعبها اثنان أو أكثر (في مجموعة).',
      levels: { easy: 'ذاكرته قصيرة: يتذكر بطاقات قليلة لوقت قصير وينسى كثيراً.', medium: 'يتذكر بعض ما رآه وينسى بعضه، ويخطئ أحياناً.', hard: 'ذاكرة جيدة وقلّما ينسى.', pro: 'لا ينسى شيئاً رآه. لا يعرف أبداً بطاقة لم تُقلب أمامه.' } },
    rev: { idea: 'ضع قرصك بحيث تحاصر صفاً من أقراص خصمك بين قرصك الجديد وقرص لك؛ فتنقلب كلها إلى لونك.',
      how: ['النقاط الصغيرة تدلّك على الأماكن المسموحة.', 'الحصار في أي اتجاه: أفقي أو عمودي أو قطري، وفي أكثر من اتجاه معاً.', 'من لا يجد حركة يتخطّى دوره.', 'حين لا يقدر أحد على اللعب يفوز صاحب الأقراص الأكثر.', 'نصيحة: الزوايا لا تنقلب أبداً.'],
      opts: '8×8 هي اللوحة المعروفة؛ 6×6 أقصر و10×10 أطول.' },
    man: { idea: 'لعبة البذور القديمة (كَلَه): لكل لاعب ست حفر ومخزن. الفائز من يجمع في مخزنه بذوراً أكثر.',
      how: ['اختر حفرة من حفرك (الصف السفلي): تُوزَّع بذورها واحدة واحدة عكس عقارب الساعة، مع مخزنك ودون مخزن خصمك.', 'إذا وقعت آخر بذرة في مخزنك تلعب مرة أخرى.', 'إذا وقعت آخر بذرة في حفرة فارغة لك وأمامها بذور، تأخذها مع بذرتك إلى مخزنك.', 'حين تفرغ حفر أحد الجانبين يأخذ كل لاعب ما بقي في جانبه، ويفوز صاحب المخزن الأكبر.'],
      opts: 'عدد البذور في كل حفرة عند البداية: 3 إلى 6.' },
    mor: { idea: 'لعبة «الخربقة» (الطاحونة، أو تسع قطع): لوحة من ثلاثة مربعات متداخلة. لكل لاعب تسع قطع. ثلاث قطع لك في خط واحد «طاحونة» تُزيل بها قطعة من قطع خصمك.',
      how: ['أولاً الوضع: يضع اللاعبان قطعهما بالدور في النقاط الفارغة حتى تنفد التسع.', 'ثم التحريك: تحرّك قطعة على الخط إلى نقطة مجاورة فارغة.', 'الطيران: من بقيت له ثلاث قطع فقط يقفز بأي قطعة إلى أي نقطة فارغة.', 'كلما صنعت طاحونة اختر قطعة لخصمك لتزيلها؛ لا تُزال قطعة من طاحونة إلا إذا كانت كل قطعه في طواحين.', 'يخسر من بقيت له قطعتان، أو من لا يستطيع تحريك أي قطعة.', 'التعادل: 50 حركة لكل لاعب بلا إزالة قطعة، أو تكرار الوضع نفسه ثلاث مرات.'] },
    dama: { idea: 'الدامة (الضامة): تتحرك القطع قُطرياً على المربعات الداكنة، وتقفز فوق قطعة الخصم لتأسرها.',
      how: ['اضغط قطعتك ثم المربع الذي تريد الانتقال إليه.', 'تتقدم القطعة العادية قُطرياً إلى الأمام خطوة، أو تقفز فوق قطعة خصم إلى مربع فارغ بعدها.', 'إن استطاعت القطعة نفسها القفز مرة أخرى فعليها أن تتابع.', 'القطعة التي تبلغ الصف الأخير تصير «ملكاً» يتحرك في الاتجاهات الأربعة.', 'الأسر ليس إجبارياً. يفوز من يأسر كل قطع خصمه أو يتركه بلا حركة؛ و80 حركة بلا أسر تعادل.'],
      opts: '8×8 (12 قطعة لكل لاعب) أو 10×10 (20 قطعة).' },
    chess: { idea: 'الشطرنج الكامل: الهدف أن تحاصر ملك خصمك بحيث لا يفلت (كِش مات).',
      how: ['اضغط قطعتك فتظهر المربعات التي تستطيع الذهاب إليها، ثم اضغط أحدها.', 'كل القواعد: التبييت، والأخذ بالمرور، وترقية البيدق إلى ما تختار.', 'التعادل: جمود الملك، أو 50 حركة بلا أسر ولا تحريك بيدق، أو تكرار الوضع ثلاث مرات، أو قطع لا تكفي للفوز.', 'من يبدأ الجولة يلعب بالأبيض.'],
      levels: { easy: 'ينظر حركتين فقط ولا يتابع تبادل القطع، فيخسر قطعاً كما يفعل المبتدئ.', medium: 'ثلاث حركات ويتابع التبادلات حتى آخرها، ويخطئ أحياناً.', hard: 'بحث عميق بتقنيات المحركات (جدول المواضع، وترتيب الحركات، وتمديد الكِش)؛ بلا أخطاء متعمدة.', pro: 'مثل الصعب مع تفكير أطول (نحو ثلاث ثوانٍ) فيرى أبعد؛ يتجنب التكرار حين يتقدم.' } },
    odd: { idea: 'شبكة صور متشابهة إلا واحدة. بالدور: اضغط الصورة المختلفة قبل أن ينتهي الوقت.',
      how: [`كل إصابة نقطة. أول من يبلغ ${ODD_TARGET_PTS} يفوز.`, 'الاختلاف قد يكون في اللون أو الشكل أو الاتجاه أو تفصيل ناقص أو عدد.'],
      opts: 'الصعوبة: سهل 3×3، متوسط 4×4، صعب 5×5.',
      levels: { easy: 'بطيء ويخطئ كثيراً.', medium: 'أسرع ويصيب غالباً.', hard: 'سريع وقلّما يخطئ.', pro: 'سريع جداً ويكاد لا يخطئ.' } },
    pool: { idea: 'بلياردو 8 كرات: 7 كرات كاملة اللون (1–7) و7 مخططة (9–15) والكرة السوداء. أدخِل كرات مجموعتك كلها ثم أدخِل السوداء في جيب تسمّيه.',
      how: ['صوّب بسحب إصبعك أو تحريك الفأرة على الطاولة؛ زرّا ‹ › للتدقيق، وعجلة الفأرة أيضاً.',
        'وجّه العصا بإصبعك من الأمام، أو أمسك العصا نفسها وأدرها، ثم اسحب للخلف واترك لتضرب (وادفع للأمام لتعود إلى التوجيه). ويمكنك أيضاً سحب شريط القوة ثم تركه، أو الضغط على «اضرب».',
        'لوحة الدوران: اضرب البيضاء أعلى لتتبع الكرة، أو أسفل لترجع، أو جانباً لتغيّر ارتدادها عن الحافة.',
        'الكسرة: تبدأ من خلف الخط، ويجب أن تُدخل كرة أو تصل أربع كرات إلى الحواف.',
        'الطاولة مفتوحة بعد الكسرة؛ أول كرة تُدخلها بلا خطأ تحدّد مجموعتك.',
        'تستمر في اللعب ما دمت تُدخل من مجموعتك بلا خطأ.',
        'الأخطاء: سقوط البيضاء، ألّا تلمس شيئاً، أن تلمس أولاً كرة ليست لك، ألّا تصل أي كرة إلى الحافة. بعد الخطأ يلعب الآخر ضربتين من حيث تقف البيضاء (وإن سقطت البيضاء يضعها خلف الخط)، ويحتفظ بالضربة الثانية ما دام يُدخل كراته. تظهر وسط الطاولة رسالة تشرح الخطأ وجزاءه.',
        'السوداء: حين تُنهي مجموعتك سمِّ جيبها (المس الجيب). إدخالها في الجيب المسمّى يُكسبك، وإدخالها قبل أوانها أو في جيب آخر أو مع خطأ يُخسرك. وإن سقطت في الكسرة أُعيدت إلى مكانها.'],
      opts: 'كرات مرقّمة (كاملة اللون 1–7 ومخططة 9–15) أو حمراء وصفراء كالطاولة الإنجليزية؛ القوانين نفسها. ويختار من يرسل الدعوة لون القماش (تسعة ألوان منها الأخضر العشبي) والإطار (خمسة)، فيرى الاثنان الطاولة نفسها، ويختار كذلك وقت كل ضربة: مفتوح، أو 15 أو 30 أو 60 ثانية تعدّ تنازلياً، وانتهاء الوقت خطأ جزاؤه ضربتان للآخر. ويختار أيضاً إظهار مسارات الكرات (أين تصطدم البيضاء وإلى أين تذهب الكرة) أو إخفاءها لتصعب اللعبة؛ ويبقى خط التصويب المتقطع. ويختار شكل عصاه (ستة أشكال)، وتبقى عصا الخصم كلاسيكية. وتُحفظ هذه الخيارات حتى تغيّرها.',
      levels: { easy: 'يختار ضربات سهلة ويرتجف تصويبه وقوته كثيراً.', medium: 'يصوّب جيداً ويخطئ أحياناً، ولا يفكّر في ما بعد الضربة.', hard: 'دقيق، ويفكّر أين تقف البيضاء بعد الضربة، ويلعب دفاعاً إن لم يجد ضربة.', pro: 'دقيق جداً، يخطط للضربة التالية ويترك لك أصعب وضع.' } },
  },
  en: {
    levels: { easy: 'Looks one or two moves ahead and makes a beginner’s mistakes: it may miss a threat or pick a weaker spot.', medium: 'Looks further and sees most threats, but now and then misjudges the best move.',
      hard: 'Searches deep and never plays a move it thinks is worse; no deliberate mistakes.', pro: 'The deepest search and the longest think (two to three seconds); hard to beat.' },
    ttt: { idea: 'Players take turns putting their mark (✕ or ◯) in an empty square. The first to fill a line with their marks wins.',
      how: ['Tap an empty square to put your mark there.', 'A line can go across, down or diagonally.', 'A full board with no line is a draw.'],
      opts: '3×3: three in a line (the classic). 4×4 and 5×5: four in a line are needed, for a longer game with more tricks.' },
    c4: { idea: 'An upright board: a disc falls to the lowest empty place in its column. The first to line up four discs wins.',
      how: ['Tap any place in a column to drop your disc into it.', 'Four across, down or diagonally.', 'A full board with no four is a draw.'],
      opts: '7×6 is the usual board; 8×7 and 9×8 are wider, for longer games.' },
    gmk: { idea: 'Gomoku, from Japan: players take turns placing stones on the crossings of the grid; the first to line up five stones wins.',
      how: ['Tap an empty crossing to place your stone.', 'Five across, down or diagonally.', 'Free-style rule: five or more in a line wins; there are no other restrictions on either player.', 'A full board with no line is a draw.'],
      opts: '15×15 is the usual board; 13×13 is smaller, for shorter games.' },
    dots: { idea: 'A grid of dots. Players take turns drawing a line between two neighbouring dots; whoever draws the fourth side of a box takes it.',
      how: ['Tap between two dots to draw the line.', 'Close a box: it is yours, and you play again.', 'When every line is drawn, the most boxes wins.', 'Tip: do not draw the third side of a box, the other will close it.'],
      opts: 'The size is in boxes: 3×3, 4×4 or 5×5. Two or more can play (in a group).',
      levels: { easy: 'Takes boxes most of the time, but misses some and gives some away for nothing.', medium: 'Takes every box it can and gives none away while it has a safe line.', hard: 'When the safe lines run out, gives away the shortest chain.', pro: 'Works out the end of the game exactly.' } },
    mem: { idea: 'Cards lie face down, each picture on two cards. On your turn turn two: a pair is yours and you play again; otherwise both turn back.',
      how: ['Tap a card to turn it, then another.', 'Remember where the pictures you have seen are, yours and the other’s.', 'When every pair is found, the most pairs wins.'],
      opts: '4×4 (8 pairs), 4×6 (12 pairs) or 6×6 (18 pairs). Two or more can play (in a group).',
      levels: { easy: 'A short memory: holds a few cards for a short while and forgets a lot.', medium: 'Remembers some of what it saw, forgets some, and slips now and then.', hard: 'A good memory; it seldom forgets.', pro: 'Forgets nothing it has seen. It never knows a card that was not turned in front of it.' } },
    rev: { idea: 'Place a disc so that a line of the other’s discs is trapped between it and one of yours: they all turn to your colour.',
      how: ['The small dots show where you may play.', 'Trapping works in any direction, across, down or diagonally, and in several at once.', 'A player with no move passes.', 'When neither can play, the most discs wins.', 'Tip: a corner can never be turned.'],
      opts: '8×8 is the usual board; 6×6 is shorter and 10×10 longer.' },
    man: { idea: 'The old seed game (Kalah): each player has six pits and a store. Whoever gathers the most seeds in their store wins.',
      how: ['Pick one of your pits (the bottom row): its seeds are sown one by one counter-clockwise, into your store but not the other’s.', 'Last seed in your store: play again.', 'Last seed in an empty pit of yours with seeds opposite: both go to your store.', 'When one side is empty, each takes what is left on their side; the bigger store wins.'],
      opts: 'Seeds in each pit at the start: 3 to 6.' },
    mor: { idea: 'Nine men’s morris (the mill game): a board of three squares, one inside the other. Each player has nine pieces. Three of yours in a line make a “mill”, which removes one of the other’s pieces.',
      how: ['First placing: players take turns putting their pieces on empty points until all nine are down.', 'Then moving: move a piece along a line to an empty point next to it.', 'Flying: a player down to three pieces may jump any piece to any empty point.', 'Every mill you make: pick one of the other’s pieces to remove; a piece in a mill cannot be removed unless all of theirs are in mills.', 'A player left with two pieces, or with no piece able to move, loses.', 'A draw: 50 moves each with nothing removed, or the same position three times.'] },
    dama: { idea: 'Checkers: pieces move diagonally on the dark squares and jump over the other’s pieces to capture them.',
      how: ['Tap your piece, then the square to move it to.', 'A piece steps diagonally forward, or jumps over an opposing piece to the empty square behind it.', 'If the same piece can jump again, it must go on.', 'A piece reaching the far row becomes a king, which moves in all four directions.', 'Capturing is not forced. Taking all the other’s pieces, or leaving them no move, wins; 80 moves without a capture is a draw.'],
      opts: '8×8 (12 pieces each) or 10×10 (20 pieces).' },
    chess: { idea: 'Full chess: trap the other’s king so it cannot escape (checkmate).',
      how: ['Tap your piece to see where it can go, then tap one of those squares.', 'Every rule: castling, en passant, and promotion to the piece you pick.', 'Draws: stalemate, 50 moves with no capture and no pawn move, the same position three times, or too few pieces to mate.', 'Whoever begins the round plays white.'],
      levels: { easy: 'Looks two moves ahead and does not follow exchanges through, so it loses pieces as a beginner does.', medium: 'Three moves, following every exchange to its end; it slips now and then.', hard: 'A deep search with real engine techniques (a table of positions, move ordering, check extensions); no deliberate mistakes.', pro: 'Like hard with a longer think (about three seconds), so it sees further; when ahead it avoids repeating.' } },
    odd: { idea: 'A grid of the same picture, except one. In turn: tap the different picture before the time runs out.',
      how: [`Each hit scores. First to ${ODD_TARGET_PTS} wins.`, 'The difference may be its colour, its shape, its direction, a missing detail or a number.'],
      opts: 'Difficulty: easy 3×3, medium 4×4, hard 5×5.',
      levels: { easy: 'Slow and often wrong.', medium: 'Quicker, and mostly right.', hard: 'Quick and seldom wrong.', pro: 'Very quick and hardly ever wrong.' } },
    pool: { idea: '8-ball billiards: 7 solids, 7 stripes and the black 8. Pot all of your group, then the 8 in a pocket you call.',
      how: ['Aim by dragging a finger or moving the mouse on the table; the ‹ › buttons and the mouse wheel fine-tune.',
        'Pull the power bar and let go to shoot, or press “Shoot”.',
        'The spin pad: strike the cue ball high to follow, low to draw back, or to a side to change how it leaves a cushion.',
        'The break is played from behind the line; it must pot a ball or send four balls to the cushions.',
        'The table is open after the break; the first ball you pot without a foul gives you its group.',
        'You keep playing as long as you pot your own balls without a foul.',
        'Fouls: the cue ball goes in, nothing is hit, another group’s ball is hit first, or no ball reaches a cushion. After a foul the other plays two shots from where the cue ball lies (behind the line if it went in), and keeps the second shot while potting their own balls. A message in the middle of the table explains the foul and its penalty.',
        'The 8: once your group is gone, call its pocket (tap the pocket). Potting it there wins; potting it too early, in another pocket or with a foul loses. If it falls on the break it is put back.'],
      opts: 'Numbered balls (solids 1–7, stripes 9–15) or reds and yellows as on an English table; the same rules. The one who invites picks the cloth (nine colours, grass green among them) and the frame (five); both see the same table. They also pick the time for each shot: open, or 15, 30 or 60 seconds counting down; running out of time is a foul, two shots for the other. They also choose whether the ball paths show (where the cue ball meets a ball, where that ball goes) or are hidden for a harder game; the dashed aim line stays. They pick the look of their own cue too (six), the other’s stays classic. These choices are kept until changed.',
      levels: { easy: 'Picks easy shots and its aim and power wobble a lot.', medium: 'Aims well and misses now and then; does not think past the shot.', hard: 'Accurate; thinks where the cue ball stops and plays safe when there is no shot.', pro: 'Very accurate; plans the next shot and leaves you the hardest position.' } },
  },
};

export function initGameUi(x) {
  const { core, games, h, icon, avatar, toast, ask, sounds, native, getLang, clear, show, S, startCall, startGroupCall } = x;   // x.inCall: a call is going on
  const T = () => TX[getLang()] || TX.ar;
  const $ = s => document.querySelector(s);
  const ui = { min: false, sel: -1, promo: null, mor: null, lvl: false, key: '', odd: null, tick: null, cardOff: '', fxKey: '', emo: false, rec: null, voices: [], rot: false, more: false, missed: 0, peek: null, pane: null };

  // an invitation rings with its own tune (not a call's, not a message's) until it is answered, or gone
  const ringing = () => { const s = games.s; return !!s && !s.watchAsk && (s.step === 'invited' || s.step === 'ginvited'); };
  games.on('state', () => { if (!ringing()) { clearTimeout(ui.ringAgain); sounds.stop('game'); native.popupClose && native.popupClose('game'); } render(); stallTick(); });
  // the other player does not play (gone, out of the app, past the clock): said, and after a while the round can be taken
  ui.stallKey = '';
  function stallTick() {
    const el = $('#gstall'), s = games.s;
    if (!el || !s) return;
    const st = games.stall();
    const key = !st ? '' : st.why + '|' + (st.claim > 0 ? Math.ceil(st.claim / 1000) : st.claim);
    if (key === ui.stallKey && !el.hidden === !!st) return;
    ui.stallKey = key;
    if (!st) { el.hidden = true; el.replaceChildren(); return; }
    const T_ = T(), kids = [h('span', { text: T_.stall[st.why](name(s.peer)) })];
    if (st.claim > 0) kids.push(h('small', { text: T_.claimIn(Math.ceil(st.claim / 1000)) }));
    else if (st.claim === 0) kids.push(h('button', { class: 'btn primary', id: 'gclaim', type: 'button', onclick: () => games.claim() }, T_.claim));
    else kids.push(h('small', { text: T_.claimOld }));
    el.replaceChildren(...kids); el.hidden = false;
  }
  setInterval(stallTick, 1000);
  // this device out of the app: the other one is told (it may then take the round after a while)
  document.addEventListener('visibilitychange', () => games.away(document.hidden));
  games.on('aim', a => { if (ui.pool) ui.pool.ghost(a); });          // Android: the app itself out of sight or back
  games.on('invite', s => {
    ui.min = false;
    const who = name(s.kind === 'group' ? s.host : s.peer);
    if (document.hidden || !document.hasFocus()) {
      if (native.popup) native.popup({ kind: 'game', who: s.kind === 'group' ? s.host : s.peer, title: T().notifInvite(who), body: T().names[s.g], tag: '🎮 ' + T().popGame,
        actions: [{ id: 'decline', label: T().popLater, style: 'plain' }, { id: 'accept', label: '▶ ' + T().popPlay, style: 'ok' }], ttl: INVITE_MS });
      else native.attention(T().notifInvite(who), T().names[s.g]);
    }
    sounds.play('game');
    // once more after a while, if nobody has seen it yet
    clearTimeout(ui.ringAgain);
    ui.ringAgain = setTimeout(() => { if (games.s === s && ringing() && (document.hidden || !document.hasFocus())) sounds.play('game'); }, 6000);
  });
  games.on('ended', s => {
    const f = T().ended[s.reason];
    const who = s.kind === 'group' ? s.host : s.peer;
    if (f && s.kind !== 'local') toast(typeof f === 'function' ? f(name(who)) : f);
    ui.min = false; ui.promo = null; ui.sel = -1; ui.mor = null; ui.lvl = false; ui.emo = false; ui.voices = []; ui.more = false; ui.missed = 0; ui.peek = null; ui.rot = false; ui.pool = null;
    // a recording still going on when the game ends is not lost: it waits in the chat, to be heard, sent or deleted
    if (ui.rec) { const v = ui.rec; ui.rec = null; v.r.finish().then(o => o && drafts.set(v.chat, o)); }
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
          onclick: e => { e.stopPropagation(); opt[g][o.key] = v; localStorage.setItem('sharik.opt.' + g, String(v)); e.currentTarget.parentNode.querySelectorAll('button').forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); } }, o.label(v, T_));
      }));
  }
  // more choices on a tile (the look of the table and the inviter's own cue: chosen by the one who invites, the same
  // on both screens); the last choice is remembered on this device until the person changes it
  const LOOKS = {
    pool: [
      { key: 'felt', vals: FELTS, label: (v, T_) => h('i', { class: 'swatch', title: T_.felts[v], 'aria-label': T_.felts[v], css: { background: `radial-gradient(circle at 40% 35%, ${FELT[v][2]}, ${FELT[v][0]})` } }) },
      { key: 'frame', vals: FRAMES, label: (v, T_) => h('i', { class: 'swatch wood', title: T_.frames[v], 'aria-label': T_.frames[v], css: { background: `linear-gradient(135deg, ${FRAME[v][0]}, ${FRAME[v][1]})` } }) },
      { key: 'cue', vals: CUES, label: (v, T_) => h('i', { class: 'swatch cue', title: T_.cues[v], 'aria-label': T_.cues[v], css: { background: `linear-gradient(90deg, ${CUE[v][1][1]} 0 38%, ${CUE[v][2]} 38% 44%, ${CUE[v][3][1]} 44% 66%, ${CUE[v][4]} 66% 70%, ${CUE[v][5]} 70% 100%)` } }) },
      { key: 'clock', vals: CLOCKS, text: true, label: (v, T_) => v ? T_.secs(v) : T_.clockOpen },
      { key: 'guide', vals: ['on', 'off'], text: true, label: (v, T_) => v === 'on' ? T_.guideOn : T_.guideOff },
      { key: 'black', vals: ['any', 'call'], text: true, label: (v, T_) => v === 'any' ? T_.blackAny : T_.blackCall },
    ],
  };
  function lookRows(g, opt, T_) {
    return (LOOKS[g] || []).map(o => h('div', { class: 'gseg glook', role: 'group', 'aria-label': T_.lookOf[o.key] }, h('small', { text: T_.lookOf[o.key] }),
      o.vals.map(v => h('button', { class: 'gopt' + (o.text ? '' : ' sw') + (opt[g][o.key] === v ? ' on' : ''), type: 'button', 'aria-pressed': String(opt[g][o.key] === v), title: o.text ? null : T_[o.key === 'felt' ? 'felts' : o.key === 'cue' ? 'cues' : 'frames'][v],
        onclick: e => {
          e.stopPropagation(); opt[g][o.key] = v; localStorage.setItem('sharik.look.' + g + '.' + o.key, v);
          e.currentTarget.parentNode.querySelectorAll('button').forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        } }, o.label(v, T_)))));
  }
  function defaults() {
    const o = {};
    for (const g of ORDER) {
      // the last choice of each game stays until the person changes it (on this device)
      const saved = localStorage.getItem('sharik.opt.' + g);
      o[g] = OPTS[g] ? { [OPTS[g].key]: OPTS[g].vals.find(x => String(x) === saved) ?? OPTS[g].vals[0] } : {};
      for (const l of LOOKS[g] || []) { const v = localStorage.getItem('sharik.look.' + g + '.' + l.key); o[g][l.key] = l.vals.find(x => String(x) === v) ?? l.vals[0]; }
    }
    return o;
  }
  function tile(g, opt, T_, onPlay, opts = {}) {
    // a remembered choice the other side cannot play yet: back to the default, the tile stays open
    const ok = OPTS[g] && opts.allowed;
    if (ok && !opts.allowed(g, opt[g]) && opts.allowed(g, { ...opt[g], [OPTS[g].key]: OPTS[g].vals[0] })) opt[g][OPTS[g].key] = OPTS[g].vals[0];
    const blocked = opts.allowed && !opts.allowed(g, opt[g]);
    return h('div', { class: 'gtile' + (blocked ? ' off' : ''), id: 'gpick-' + g },
      h('button', { class: 'iconbtn ginfobtn', type: 'button', id: 'ginfo-' + g, title: T_.info, 'aria-label': T_.info + ': ' + T_.names[g], onclick: e => { e.stopPropagation(); infoSheet(g); } }, icon('info')),
      h('button', { class: 'gmain', type: 'button', disabled: blocked, onclick: () => onPlay(g) }, gameIcon(g),
        h('span', { class: 'gt' }, h('b', {}, T_.names[g], BETA.has(g) ? h('em', { class: 'gtag beta', text: T_.beta }) : null, opts.group ? h('em', { class: 'gtag', text: MULTI.has(g) ? T_.multi : T_.pair }) : null),
          h('small', { text: blocked ? T_.needUpdate : T_.descs[g] }))),
      ...(LOOKS[g] ? fold(g, [optRow(g, opt, T_, opts.allowed), ...lookRows(g, opt, T_)], T_) : [optRow(g, opt, T_, opts.allowed)]));
  }
  // many choices (the table's look): folded, so the tile is as small as the others; a clear arrow opens and closes them
  function fold(g, rows, T_) {
    const box = h('div', { class: 'gmore', id: 'gmore-' + g, hidden: true }, rows);
    const btn = h('button', { class: 'gfold', type: 'button', id: 'gfold-' + g, 'aria-expanded': 'false', 'aria-controls': 'gmore-' + g,
      onclick: e => {
        e.stopPropagation();
        const open = box.hidden; box.hidden = !open;
        btn.setAttribute('aria-expanded', String(open)); btn.classList.toggle('open', open);
        btn.querySelector('span').textContent = open ? T_.optsHide : T_.optsShow;
      } }, h('span', { text: T_.optsShow }), icon('chevronDown'));
    return [btn, box];
  }

  function pick(id, dialog, closeDialog) {
    const T_ = T();
    if (games.s) { if (chatOf(games.s) === id) { ui.min = false; render(); } else toast(T_.busyMe); return; }
    const opt = defaults();
    if (id.startsWith('g:')) {
      const grp = core.groups.get(id);
      if (!grp) return;
      // a game none of the members online has yet (they run an older version) is not offered
      const online = grp.members.filter(m => m !== core.myId && core.isOnline(m));
      const allowed = online.length ? (g, o) => online.some(m => games.knows(m, g, o)) : null;
      const tiles = ORDER.map(g => tile(g, opt, T_, async gg => {
        const r = await games.inviteGroup(id, gg, opt[gg]);
        closeDialog();
        if (r === 'offline') toast(T_.noneOnline); else if (r === 'busy') toast(T_.busyMe); else if (r === 'old') toast(T_.needUpdate);
      }, { group: true, allowed }));
      dialog('games', T_.pickGame, [h('p', { class: 'muted', text: T_.pickGroupHint(grp.name) }), histBtn(id, grp.name), h('div', { class: 'gtiles' }, tiles)]);
      return;
    }
    if (!core.isOnline(id)) { toast(T_.offline); return; }
    // a device on an older version (1.2 does not even say which) is offered only the games and sizes it knows
    const allowed = (g, o) => games.knows(id, g, o);
    const tiles = ORDER.map(g => tile(g, opt, T_, async gg => {
      const r = await games.invite(id, gg, opt[gg]);
      closeDialog();
      if (r === 'offline') toast(T_.offline); else if (r === 'busy') toast(T_.busyMe); else if (r === 'old') toast(T_.needUpdate);
    }, { allowed }));
    dialog('games', T_.pickGame, [h('p', { class: 'muted', text: T_.pickHint(name(id)) }), histBtn(id, name(id)), h('div', { class: 'gtiles' }, tiles)]);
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
    dialog('games', T_.alone, [h('p', { class: 'muted', text: T_.aloneHint }), histBtn('ai', T_.computer),
      h('div', { class: 'section' }, seg([['ai', T_.vsAi, 'robot'], ['two', T_.twoHere, 'users']], () => mode, v => { mode = v; localStorage.setItem('sharik.localMode', v); }, 'localmode')),
      levelBox, h('div', { class: 'gtiles' }, tiles)]);
  }

  // ---------------------------------------------------------------- the window
  // game sounds (the shots, the end-of-round tune): this device's choice, kept; the invitation's ring is separate
  const gwin = gameWindow(() => $('#game') || document.createElement('div'));
  const gameMuted = () => localStorage.getItem('sharik.gameSound') === 'off';

  // ---------------------------------------------------------------- the phone on its side
  // The board takes the whole height; what goes with it stands in a narrow column at the end side, and the chat can be
  // opened at the start side (right in Arabic, left in English) and hidden again. Nothing lies over the board but what
  // passes by (a message that came in, the end of a round).
  const wide = () => window.innerWidth >= 560 && window.innerHeight <= 560 && window.innerWidth > window.innerHeight
    && !(native && native.orient && window.screen.width < window.screen.height);      // an upright tablet with its keyboard open is not on its side
  const onSide = s => !!s && s.step === 'playing' && !ui.min && wide();
  // billiards wants the width: its chat starts hidden; a square board leaves room for it. Each choice is kept.
  const chatKey = s => 'sharik.gameChat.' + (s.g === 'pool' ? 'pool' : 'board');
  const chatOpen = s => !!chatOf(s) && (localStorage.getItem(chatKey(s)) || (s.g === 'pool' ? 'off' : 'on')) === 'on';
  // a computer, the game filling the window: the chat beside it, as on a phone on its side, on from the start
  const deskFull = s => !!s && s.step === 'playing' && !ui.min && !wide() && innerWidth >= 900 && !gwin.free(s.g === 'pool');
  const DESK_CHAT = 'sharik.gameChat.desk';
  const chatOn = s => deskFull(s) ? !!chatOf(s) && localStorage.getItem(DESK_CHAT) !== 'off' : chatOpen(s);
  function setChat(s, on) { localStorage.setItem(deskFull(s) ? DESK_CHAT : chatKey(s), on ? 'on' : 'off'); ui.more = false; ui.missed = 0; ui.peek = null; render(); }
  function rotate(on) { ui.rot = on; ui.more = false; render(); }
  /** The screen's direction and the phone's own bars follow the game: given back when it is made small or ends. */
  function screenFor(s) {
    const side = onSide(s), want = !!s && s.step === 'playing' && !ui.min && ui.rot;
    document.body.classList.toggle('gside', side);
    const desk = deskFull(s), pane = (side || desk) && chatOn(s);
    document.body.classList.toggle('gchat', pane); document.body.classList.toggle('gdesk', desk && pane);
    if (native && native.orient && want !== !!ui.rotOn) { ui.rotOn = want; native.orient(want ? 'landscape' : 'auto'); }
    if (native && native.fullScreen && side !== !!ui.fullOn) { ui.fullOn = side; native.fullScreen(side); }
    chatPane(pane ? s : null);
  }
  let sized = '';
  window.addEventListener('resize', () => { const k = wide() + '/' + (innerWidth >= 900); if (k !== sized) { sized = k; if (games.s) render(); } });

  /** The chat beside the game: an element of its own, outside the redrawn window, so what is being typed is never lost. */
  function chatPane(s) {
    const chat = s && chatOf(s), old = ui.pane;
    if (old && (old.chat !== chat || old.lang !== getLang())) { old.el.remove(); ui.pane = null; }
    if (!s) return;
    if (!ui.pane) {
      const T_ = T(), p = ui.pane = { chat, lang: getLang(), seen: new Map() };
      p.list = h('div', { class: 'gcmsgs', id: 'gcmsgs' }, h('p', { class: 'hint', text: T_.chatEmpty }));
      p.emo = h('div', { class: 'gemos', role: 'group', 'aria-label': T_.emote, hidden: true }, EMOTES.map((e, i) => h('button', { type: 'button', onclick: () => { games.emote(i); p.emo.hidden = true; } }, e)));
      p.input = h('input', { type: 'text', id: 'gcinput', maxlength: '4000', placeholder: T_.chatSay, 'aria-label': T_.chatSay, autocomplete: 'off', enterkeyhint: 'send', dir: 'auto' });
      const say = () => { const v = p.input.value.trim(); if (!v) return; p.input.value = ''; core.sendText(chat, v); paintPane(); };
      p.input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); say(); } e.stopPropagation(); });
      p.input.addEventListener('input', () => paintPane());
      p.act = h('button', { class: 'iconbtn primary', id: 'gcsend', type: 'button' });
      // the keyboard stays open after a message is sent
      p.act.addEventListener('pointerdown', e => e.preventDefault());
      p.act.addEventListener('click', () => { if (ui.rec) stopVoice(); else if (p.input.value.trim()) say(); else startVoice(chat); });
      p.call = h('button', { class: 'iconbtn', id: 'gccall', type: 'button', title: T_.call, 'aria-label': T_.call, onclick: () => games.s && games.s.kind === 'peer' ? startCall(chat, false) : startGroupCall(chat) }, icon('phone'));
      const grp = core.groups.get(chat);
      p.el = h('aside', { class: 'gchatpane', id: 'gchatpane', 'aria-label': T_.chat },
        h('header', {}, avatar(chat, 'sm'), h('b', { text: grp ? grp.name : name(chat) }), p.call,
          h('button', { class: 'iconbtn', id: 'gchathide', type: 'button', title: T_.chatHide, 'aria-label': T_.chatHide, onclick: () => games.s && setChat(games.s, false) }, icon('close'))),
        p.list, p.emo, p.draft = h('div', { class: 'gcdraft' }),
        p.say = h('div', { class: 'gcsay' }, h('button', { class: 'iconbtn', type: 'button', title: T_.emote, 'aria-label': T_.emote, onclick: () => { p.emo.hidden = !p.emo.hidden; } }, icon('smile')), p.input, p.act));
      document.body.append(p.el);
      S.messages.chat(chat, 40).then(l => { if (ui.pane !== p) return; for (const m of l) paneMsg(m); p.list.scrollTop = p.list.scrollHeight; if (x.markRead) x.markRead(chat); });
    }
    paintPane();
  }
  function paintPane() {
    const p = ui.pane; if (!p) return;
    const T_ = T(), d = !ui.rec && drafts.get(p.chat), k = ui.rec ? (sendDirect() ? 'send' : 'check') : p.input.value.trim() ? 'send' : 'mic', label = ui.rec ? stopLabel() : k === 'send' ? T_.send : T_.voice;
    p.act.replaceChildren(icon(k)); p.act.title = label; p.act.setAttribute('aria-label', label); p.act.classList.toggle('rec', !!ui.rec);
    p.input.disabled = !!ui.rec; p.input.placeholder = ui.rec ? T_.recording : T_.chatSay;
    p.call.hidden = !!(x.inCall && x.inCall());
    if (d) { const el = x.draftBox(p.chat, 'gpane'); if (p.draft.firstChild !== el) p.draft.replaceChildren(el); }
    else if (ui.rec) { if (!p.draft.querySelector('#gvdel')) p.draft.replaceChildren(h('div', { class: 'grec' }, h('i', { class: 'dot' }), T_.recording, recDelete())); }
    else if (p.draft.firstChild) p.draft.replaceChildren();
    p.say.hidden = !!d;
  }
  const stopLabel = () => sendDirect() ? T().voiceStop : t('recListen');
  drafts.on(chat => { if (games.s && chatOf(games.s) === chat) render(); });
  const shown = m => ['text', 'image', 'voice', 'file', 'call'].includes(m.kind);
  function paneMsg(m) {
    const p = ui.pane; if (!p || !shown(m) || m.chat !== p.chat) return;
    const mine = m.from === core.myId, had = p.seen.get(m.id);
    const el = h('div', { class: 'msg ' + (mine ? 'out' : 'in') }, !mine && core.groups.has(m.chat) ? h('small', { class: 'gcfrom', text: name(m.from) }) : null, x.bubble(m, mine));
    const low = p.list.scrollHeight - p.list.scrollTop - p.list.clientHeight < 90;
    if (had) had.replaceWith(el); else { if (!p.seen.size) clear(p.list); p.list.append(el); }
    p.seen.set(m.id, el);
    if (low || (mine && !had)) p.list.scrollTop = p.list.scrollHeight;
  }
  core.on('deleted', m => { const p = ui.pane, el = p && m && p.seen.get(m.id); if (el) { el.remove(); p.seen.delete(m.id); } });
  core.on('message', (m, fresh) => {
    const s = games.s;
    if (!(onSide(s) || deskFull(s)) || chatOf(s) !== m.chat) return;
    if (ui.pane) { paneMsg(m); if (m.from !== core.myId && x.markRead && document.hasFocus() && !document.hidden) x.markRead(m.chat); return; }
    // the chat is hidden: how many are waiting, and the words for a few seconds
    if (!fresh || m.from === core.myId || !shown(m) || m.kind === 'call') return;
    ui.missed++;
    const key = ui.peek = { id: m.id, from: m.from, text: m.kind === 'text' ? m.text.slice(0, 140) : m.kind === 'voice' ? '🎤' : m.kind === 'image' ? '🖼️' : '📎 ' + ((m.file && m.file.name) || '') };
    setTimeout(() => { if (ui.peek === key) { ui.peek = null; if (games.s) render(); } }, 5000);
    render();
  });
  /** On its side: the buttons that stand in the header and under the board otherwise, named, in one small list. */
  function moreMenu(s, seat) {
    const T_ = T(), chat = chatOf(s), row = (id, ic, text, fn, cls = '') => h('button', { type: 'button', id, class: cls, onclick: () => { ui.more = false; fn(); } }, ic, h('span', { text }));
    return h('div', { class: 'gmenu', id: 'gmenu', role: 'menu' },
      s.kind === 'local' && s.ai ? row('gamelevel', icon('robot'), T_.vsLevel(T_.levels[s.ai]), () => { ui.lvl = true; render(); }) : null,
      chat && !(x.inCall && x.inCall()) ? row('gcall', icon('phone'), T_.call, () => { render(); if (s.kind === 'peer') startCall(chat, false); else startGroupCall(chat); }) : null,
      chat ? row('gemo', icon('smile'), T_.emote, () => { ui.emo = true; render(); }) : null,
      row('gamemute', icon(gameMuted() ? 'volumeOff' : 'volume'), gameMuted() ? T_.soundOn : T_.soundOff, () => { localStorage.setItem('sharik.gameSound', gameMuted() ? 'on' : 'off'); render(); }),
      row('gameinfo', icon('info'), T_.info, () => { render(); infoSheet(s.g); }),
      ui.rot ? row('gameturn', h('i', { class: 'grot', text: '⟲' }), T_.turnBack, () => rotate(false)) : null,
      row('gamemin', icon('minus'), T_.minimize, () => { ui.min = true; render(); }),
      !s.st.over && (seat >= 0 || s.kind === 'local') ? row('gameresign', icon('flag'), T_.resign, async () => { render(); if (await ask(T_.confirmResign, { ok: T_.resign, danger: true }) && games.s === s) games.resign(); }, 'danger') : null);
  }

  function render() { draw(); screenFor(games.s); }
  function draw() {
    const el = $('#game'); if (!el) return;
    const s = games.s, side = onSide(s);
    clearInterval(ui.tick); ui.tick = null;
    if (!s) { clear(el); return; }
    const key = s.gid + '/' + s.round + '/' + (s.st ? s.st.n : '-');
    if (key !== ui.key) { ui.key = key; ui.sel = -1; ui.promo = null; ui.mor = null; }
    const T_ = T();
    if (ui.min && s.step === 'playing') {
      const mine = games.myTurn();
      show(el, h('button', { class: 'gamepill' + (mine ? ' mine' : ''), id: 'gamepill', onclick: () => { ui.min = false; render(); } },
        gameIcon(s.g), h('span', { text: T_.names[s.g] + ' · ' + statusText(s) })));
      if (s.g === 'odd') oddClock(s);
      return;
    }
    const local = s.kind === 'local' && s.ai && s.step === 'playing';
    const quit = h('button', { class: 'iconbtn', id: 'gameclose', title: T_.leave, 'aria-label': T_.leave, onclick: async () => {
      if (s.step === 'invited' || s.step === 'ginvited') games.decline();
      else if (s.step !== 'playing' || await ask(T_.confirmLeave, { ok: T_.leave, danger: true })) { if (games.s === s) games.leave(); }
    } }, icon('close'));
    const head = side ? h('header', {},
      chatOf(s) ? h('button', { class: 'iconbtn gchatbtn' + (chatOn(s) ? ' on' : ''), id: 'gchatbtn', type: 'button', title: chatOn(s) ? T_.chatHide : T_.chat, 'aria-label': T_.chat, 'aria-expanded': String(chatOn(s)), onclick: () => setChat(s, !chatOn(s)) }, icon('comments'), ui.missed ? h('i', { class: 'gbadge', text: String(Math.min(99, ui.missed)) }) : null) : gameIcon(s.g),
      h('span', { class: 'gap' }),
      h('button', { class: 'iconbtn' + (ui.more ? ' on' : ''), id: 'gamemore', type: 'button', title: T_.more, 'aria-label': T_.more, 'aria-expanded': String(ui.more), onclick: () => { ui.more = !ui.more; render(); } }, icon('dots')), quit)
    : h('header', {}, gameIcon(s.g), h('b', { text: T_.names[s.g] + optLabel(s) }), BETA.has(s.g) ? h('em', { class: 'gtag beta', text: T_.beta }) : null,
      // playing the computer: its level, always in sight, and a tap away from changing it
      local ? h('button', { class: 'glevel' + (ui.lvl ? ' on' : ''), id: 'gamelevel', type: 'button', title: T_.changeLevel, 'aria-label': T_.vsLevel(T_.levels[s.ai]), 'aria-expanded': String(ui.lvl), onclick: () => { ui.lvl = !ui.lvl; render(); } }, icon('robot'), h('span', { text: T_.levels[s.ai] })) : null,
      s.step === 'playing' ? h('span', { class: 'rd', text: T_.round(s.round) }) : null,
      h('button', { class: 'iconbtn' + (gameMuted() ? ' off' : ''), id: 'gamemute', type: 'button', title: gameMuted() ? T_.soundOn : T_.soundOff, 'aria-label': gameMuted() ? T_.soundOn : T_.soundOff, 'aria-pressed': String(gameMuted()),
        onclick: () => { localStorage.setItem('sharik.gameSound', gameMuted() ? 'on' : 'off'); render(); } }, icon(gameMuted() ? 'volumeOff' : 'volume')),
      h('button', { class: 'iconbtn', id: 'gameinfo', title: T_.info, 'aria-label': T_.info, onclick: () => infoSheet(s.g) }, icon('info')),
      deskFull(s) && chatOf(s) ? h('button', { class: 'iconbtn gchatbtn' + (chatOn(s) ? ' on' : ''), id: 'gchatbtn', type: 'button', title: chatOn(s) ? T_.chatHide : T_.chat, 'aria-label': T_.chat, 'aria-expanded': String(chatOn(s)), onclick: () => setChat(s, !chatOn(s)) }, icon('comments')) : null,
      h('button', { class: 'iconbtn', id: 'gamesize', type: 'button', title: gwin.free(s.g === 'pool') ? T_.winFull : T_.winFree, 'aria-label': gwin.free(s.g === 'pool') ? T_.winFull : T_.winFree, onclick: () => { gwin.toggle(); render(); } }, icon(gwin.free(s.g === 'pool') ? 'expand' : 'window')),
      s.step === 'playing' ? h('button', { class: 'iconbtn', id: 'gamemin', title: T_.minimize, 'aria-label': T_.minimize, onclick: () => { ui.min = true; render(); } }, icon('minus')) : null,
      quit);
    const free = !side && gwin.free(s.g === 'pool');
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
    } else if (s.step === 'ginvited' && s.watchAsk) {
      body.append(h('div', { class: 'gwait' }, h('i', { class: 'spinner' }), h('p', { text: T_.loadingGame })));
      foot.append(h('button', { class: 'btn', id: 'gamecancel', onclick: () => games.leave() }, T_.cancel));
    } else if (s.step === 'ginvited') {
      const grp = core.groups.get(s.grp);
      body.append(h('div', { class: 'gwait' }, avatar(s.grp, 'xl'), h('p', { text: T_.ginvites(name(s.host), T_.names[s.g], grp ? grp.name : '') + optLabel(s) }), gameIcon(s.g, 'big')));
      foot.append(h('button', { class: 'btn', id: 'gamedecline', onclick: () => games.decline() }, T_.decline),
        h('button', { class: 'btn primary', id: 'gameaccept', onclick: () => games.accept() }, icon('gamepad'), T_.join));
    } else if (s.step === 'lobby') {
      put(body, lobby(s), commBar(s));
      if (games.isHost(s)) {
        foot.append(h('button', { class: 'btn', id: 'gamecancel', onclick: () => games.leave() }, T_.cancel),
          h('button', { class: 'btn primary', id: 'gamestart', disabled: s.players.length < 2, onclick: () => games.gStart() }, icon('gamepad'), T_.start));
      } else foot.append(h('button', { class: 'btn', onclick: () => games.leave() }, icon('leave'), T_.leave));
    } else if (s.step === 'starting') {
      body.append(h('div', { class: 'gwait' }, h('i', { class: 'spinner' }), h('p', { text: T_.starting })));
    } else {
      const seat = games.mySeat(s);
      if (local && ui.lvl) body.append(levelPick(s));
      body.append(players(s), h('div', { class: 'gstall', id: 'gstall', role: 'status', hidden: true }), h('div', { class: 'gstatus' + (s.st.over ? ' end' : games.myTurn() ? ' mine' : ''), id: 'gamestatus', text: statusText(s) }));
      if (s.kind === 'group' && seat < 0) body.append(watchBar(s));
      // never a null child: Element.append() would show it as the text "null" (as it did under the board)
      put(body, board(s), side ? sideTalk(s) : commBar(s));
      // billiards: the winning (or losing) shot rolls first; the result shows once the balls have stopped
      const hold = s.g === 'pool' && s.st.over && ui.pool && ui.pool.busy();
      if (hold) {
        const stEl = body.querySelector('#gamestatus'); if (stEl) { stEl.className = 'gstatus'; stEl.textContent = '…'; }
        if (ui.poolHold !== s.gid + '/' + s.round) { ui.poolHold = s.gid + '/' + s.round; ui.pool.onIdle(() => { if (games.s === s) render(); }); }
      } else if (!s.st.over) { if (!side && (seat >= 0 || s.kind === 'local')) foot.append(h('button', { class: 'btn danger', id: 'gameresign', onclick: async () => { if (await ask(T_.confirmResign, { ok: T_.resign, danger: true }) && games.s === s) games.resign(); } }, icon('flag'), T_.resign));
        if (!side && !free && native && native.orient && s.g !== 'pool') foot.append(h('button', { class: 'btn', id: 'gameturn', type: 'button', onclick: () => rotate(!ui.rot) }, h('i', { class: 'grot', text: '⟲' }), ui.rot ? T_.turnBack : T_.turn)); }
      else {
        if (s.wantThem && !s.wantMe) body.append(h('p', { class: 'gnote', text: T_.theyWant(name(s.peer)) }));
        foot.append(h('button', { class: 'btn', id: 'gameleave', onclick: () => games.leave() }, icon('leave'), T_.leave), againButton(s, 'gameagain'));
        const ck = s.gid + '/' + s.round;
        if (ui.cardOff !== ck) card = resultCard(s, ck);
        if (ui.fxKey !== ck) { ui.fxKey = ck; fxSound(outcome(s)); }
      }
    }
    const fx = s.step === 'playing' && s.st.over && card ? outcome(s) : '';
    const over = s.step === 'playing' && s.st.over;
    const win = h('div', { class: 'gamewin' + (s.g === 'pool' ? ' wide' : '') + (side ? '' : free ? ' free' : ' full') + (side ? ' side g-' + s.g + '-win' : '') + (side && over ? ' over' : '') + (fx ? ' fx-' + fx : ''), role: 'dialog', 'aria-label': T_.names[s.g] }, head, body, foot, card, side && ui.more ? moreMenu(s, games.mySeat(s)) : null,
      free ? gwin.EDGES.map(z => h('i', { class: 'gz ' + z, 'data-z': z, 'aria-hidden': 'true' })) : null);
    if (free) gwin.dress(win);
    show(el, win);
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
  // watching a group's game: why, where this device is in the queue, and the button to book (or give back) a turn
  function watchBar(s) {
    const T_ = T(), watcher = games.watching(s), place = games.myPlace(s), i = s.players.indexOf(core.myId);
    const sat = s.seats.map(k => '\u2068' + label(s, s.players[k]) + '\u2069').join(getLang() === 'en' ? ' and ' : ' و');   // each name isolated: mixed scripts keep their order
    const many = MULTI.has(s.g), wait = games.myWait(s), cap = games.myCap(s);
    if (cap) return h('div', { class: 'gwatch' }, h('p', { class: 'gnote', id: 'gamewatchnote', text: T_.onSide(name(cap)) }),
      h('button', { class: 'btn', id: 'gameunbook', onclick: () => games.unbook() }, T_.leaveSide));
    const note = watcher && s.late && !s.rounds ? T_.lateNote(sat) : watcher ? T_.watchingAll : wait >= 0 ? T_.waitSwap(wait) : place >= 2 && !many ? T_.place(place - 1) : T_.watching;
    // a game for two: the loser's place, or (unless the group's owner turned it off) a player's side
    const sides = watcher && !s.booking ? games.sides(s) : [];
    const sideBtn = sides.length ? h('button', { class: 'btn', id: 'gameside', onclick: e => {
      const box = e.currentTarget.parentNode.querySelector('.gsides');
      if (box) { box.remove(); return; }
      e.currentTarget.parentNode.append(h('div', { class: 'gsides' }, h('p', { class: 'hint', text: T_.sideHint }),
        sides.map(x => h('button', { class: 'btn', 'data-side': x.id, onclick: () => games.book('team', x.id) }, avatar(x.id, 'sm'), T_.sideOf(name(x.id), x.n)))));
    } }, icon('group'), T_.joinSide) : null;
    // a game for many: one more at the table, or the place of whoever has the fewest points at the end of the round
    const books = () => many ? h('div', { class: 'gbooks' },
      h('button', { class: 'btn primary', id: 'gamebook', onclick: () => games.book('join') }, icon('gamepad'), T_.bookJoin),
      h('button', { class: 'btn', id: 'gameswap', onclick: () => games.book('swap') }, icon('refresh'), T_.bookSwap))
      : h('div', { class: 'gbooks' }, h('button', { class: 'btn primary', id: 'gamebook', onclick: () => games.book() }, icon('gamepad'), sides.length ? T_.bookSwap : T_.book), sideBtn);
    let btn = null;
    if (watcher) btn = s.booking ? h('button', { class: 'btn', disabled: true }, h('i', { class: 'spinner' }), T_.booking) : books();
    else if (wait >= 0 || place >= 2) btn = h('button', { class: 'btn', id: 'gameunbook', onclick: () => games.unbook() }, T_.unbook);
    else if (i >= 0 && (s.bench || []).includes(i)) btn = books();
    return h('div', { class: 'gwatch' }, h('p', { class: 'gnote', id: 'gamewatchnote', text: note }), btn);
  }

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
    const turnId = s.kind === 'group' ? games.mover(s, st.turn) : games.seatId(s, st.turn);
    let txt = games.myTurn() && !(s.kind === 'local' && !s.ai) ? T_.yourTurn : T_.theirTurn(name(turnId));
    if (s.kind === 'local' && s.ai && st.turn === 1) txt = T_.computer + ' — ' + T_.thinking;
    if (s.g === 'chess' && st.check) txt = T_.check + ' ' + txt;
    if (s.g === 'dama' && st.chain >= 0 && games.myTurn()) txt += ' — ' + T_.chain;
    if (s.g === 'odd' && games.myTurn()) txt += ' — ' + T_.oddFind;
    if (s.g === 'mor' && games.myTurn()) {
      const p = st.turn;
      txt += ' — ' + (ui.mor ? T_.morTake : st.hand[p] ? T_.morPlace(st.hand[p]) : GAMES.mor.count(st, p) === 3 ? T_.morFly : T_.morMove);
    }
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
        const cap = games.capOf(s, i);
        if (cap !== i) return null;                          // on a side: shown with its first player
        const seat = s.seats.indexOf(i), side = games.teamOf(s, i).slice(1).map(k => label(s, s.players[k]));
        return h('div', { class: 'gchip' + (seat >= 0 ? ' seat' : ' wait') + (seat >= 0 && !st.over && st.turn === seat ? ' turn' : '') + (id === core.myId ? ' me' : '') },
          avatar(id, 'sm'), h('div', { class: 'gn' }, h('b', { text: label(s, id) + (side.length ? ' + ' + side.join(' + ') : '') }), h('span', {}, seat >= 0 ? mark(s, seat) : null, T_.roundsWon(s.score[i]))),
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
    if (gameMuted()) return;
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
      h('button', { class: 'iconbtn' + (ui.rec ? ' rec' : ''), id: 'gvoice', title: ui.rec ? stopLabel() : T_.voice, 'aria-label': ui.rec ? stopLabel() : T_.voice, onclick: () => ui.rec ? stopVoice() : startVoice(chat) }, icon(ui.rec ? (sendDirect() ? 'send' : 'check') : 'mic')),
      ui.rec ? h('span', { class: 'grec' }, h('i', { class: 'dot' }), T_.recording) : null, ui.rec ? recDelete() : null,
      h('button', { class: 'iconbtn' + (ui.emo ? ' on' : ''), id: 'gemo', title: T_.emote, 'aria-label': T_.emote, onclick: () => { ui.emo = !ui.emo; render(); } }, icon('smile')));
    if (x.holdMic && !ui.rec) x.holdMic(bar.querySelector('#gvoice'));
    const out = [!ui.rec && drafts.get(chat) ? x.draftBox(chat, 'gbar') : bar];       // in place of the buttons: the board keeps its size
    if (ui.emo) out.push(h('div', { class: 'gemos', role: 'group', 'aria-label': T_.emote }, EMOTES.map((e, i) => h('button', { type: 'button', 'data-e': i, onclick: () => { games.emote(i); ui.emo = false; render(); } }, e))));
    for (const m of ui.voices) out.push(h('button', { class: 'gvoicein' + (m.playing ? ' on' : ''), onclick: () => playVoice(m) }, icon(m.playing ? 'pause' : 'play'), h('span', { text: T_.voiceFrom(name(m.from)) })));
    return h('div', { class: 'gcommwrap' }, out);
  }
  /** On its side, with the chat hidden: what just came in, voice messages to hear, the reactions to pick from. */
  function sideTalk(s) {
    if (s.kind === 'local') return null;
    const T_ = T(), out = [];
    if (ui.emo) out.push(h('div', { class: 'gemos', role: 'group', 'aria-label': T_.emote }, EMOTES.map((e, i) => h('button', { type: 'button', 'data-e': i, onclick: () => { games.emote(i); ui.emo = false; render(); } }, e))));
    if (!chatOpen(s)) {
      for (const m of ui.voices) out.push(h('button', { class: 'gvoicein' + (m.playing ? ' on' : ''), onclick: () => playVoice(m) }, icon(m.playing ? 'pause' : 'play'), h('span', { text: T_.voiceFrom(name(m.from)) })));
      if (ui.peek) out.push(h('button', { class: 'gpeek', id: 'gpeek', type: 'button', onclick: () => setChat(s, true) }, h('b', { text: name(ui.peek.from) }), h('span', { dir: 'auto', text: ui.peek.text })));
    }
    return out.length ? h('div', { class: 'gsidetalk' }, out) : null;
  }
  async function startVoice(chat) {
    if (ui.recOpening) return;
    ui.recOpening = true; x.quiet();
    try { ui.rec = { chat, r: await Recording.start({ inCall: !!(x.inCall && x.inCall()), max: 180, onMax: () => stopVoice() }) }; }
    catch (e) { toast(t(e.name === 'NoRealMic' ? 'noMicReal' : 'noMedia')); return; }
    finally { ui.recOpening = false; }
    render();
  }
  /** Sent, or kept to be heard first (see recorded in ui.js). */
  async function stopVoice() {
    const v = ui.rec; if (!v) return;
    ui.rec = null; render();
    const out = await v.r.finish();
    if (out) await x.recorded(v.chat, out);
  }
  async function dropVoice() { const v = ui.rec; if (v && await x.dropRecording(v.r) && ui.rec === v) { ui.rec = null; render(); } }
  const recDelete = () => h('button', { class: 'iconbtn', id: 'gvdel', type: 'button', title: t('delete'), 'aria-label': t('delete'), onclick: dropVoice }, icon('trash'));
  /** A voice message arrived in the chat of the game being played: it can be heard without leaving the game. */
  function voiceIn(m) {
    const s = games.s;
    if (!s || m.kind !== 'voice' || m.from === core.myId || chatOf(s) !== m.chat || ui.voices.some(v => v.id === m.id)) return;
    ui.voices = [...ui.voices.slice(-2), { id: m.id, from: m.from, playing: false }];
    render();
  }
  /** The one being heard here is paused (see quiet in ui.js). */
  function hush() {
    ui.turn = null;
    if (!ui.audio) return;
    ui.audio.pause(); ui.audio = null;
    for (const v of ui.voices) v.playing = false;
    render();
  }
  async function playVoice(v) {
    const was = v.playing; x.quiet();
    if (was) return;
    const turn = ui.turn = {}, b = await S.blobs.get(v.id); if (!b || ui.turn !== turn) return;
    const url = URL.createObjectURL(b), a = new Audio(url);
    ui.audio = a; v.playing = true; render();
    a.onended = a.onerror = () => { URL.revokeObjectURL(url); const next = ui.voices[ui.voices.indexOf(v) + 1], mine = ui.audio === a; ui.voices = ui.voices.filter(x => x !== v); if (mine) ui.audio = null;
      core.markRead(chatOf(games.s || {}) || v.chat); render(); if (mine && next && !ui.rec && x.mayPlayNext()) playVoice(next); };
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
    if (s.g === 'mor') return h('div', { class: 'gboard g-mor', id: 'gameboard' }, morBoard(s, canPlay, send));
    if (s.g === 'gmk') return h('div', { class: 'gboard g-gmk', id: 'gameboard', css: { '--n': st.N } }, gmkBoard(s, canPlay, send, p));
    if (s.g === 'pool') return poolBoard(s);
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
        h('span', { class: 'mback b' + (st.back || 0) }, cardBack(st.back || 0)), h('span', { class: 'mface', css: { '--c1': CARDS[pic][4], '--c2': CARDS[pic][5] } }, cardPic(pic)));
    });
  }
  function cardPic(k) { const [, w, hh, d] = CARDS[k]; const s = svg(`0 0 ${w} ${hh}`, 'mpic'); s.append(el('path', { d })); return s; }
  // the back of the cards: a design of its own each round (from the seed: the same on both devices)
  const BACKS = ['M20 9 L31 20 L20 31 L9 20 Z', 'M20 8 A12 12 0 1 0 20.01 8 Z', 'M20 7 L23.5 16 L33 16.5 L25.5 22.5 L28 32 L20 26.5 L12 32 L14.5 22.5 L7 16.5 L16.5 16 Z',
    'M8 15 Q14 9 20 15 T32 15 M8 22 Q14 16 20 22 T32 22 M8 29 Q14 23 20 29 T32 29', 'M10 10 H30 V30 H10 Z M20 10 V30 M10 20 H30', 'M20 8 L30.4 14 V26 L20 32 L9.6 26 V14 Z'];
  function cardBack(k) {
    const s = svg('0 0 40 40', 'mpat');
    s.append(el('rect', { x: 4, y: 4, width: 32, height: 32, rx: 6, class: 'mframe' }));
    s.append(el('path', { d: BACKS[k] || BACKS[0], class: 'mdiamond' + (k === 3 ? ' line' : '') }));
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

  // ---------------------------------------------------------------- the computer's level, from inside the game
  function levelPick(s) {
    const T_ = T();
    return h('div', { class: 'glevels', id: 'levelpick', role: 'group', 'aria-label': T_.changeLevel },
      h('b', { text: T_.level }),
      h('div', { class: 'seg' }, LEVELS.map(l => h('button', { class: 'btn' + (s.ai === l ? ' on' : ''), type: 'button', 'data-l': l, 'aria-pressed': String(s.ai === l),
        onclick: () => { ui.lvl = false; localStorage.setItem('sharik.aiLevel', l); games.setLevel(l); render(); } }, T_.levels[l]))));
  }

  // ---------------------------------------------------------------- about a game: its idea, rules, options and levels
  // A sheet over everything (the same design as the app's other sheets): from a game's tile, or inside the game.
  // ---------------------------------------------------------------- the game history
  // A button with the tally so far (filled in when the history is read), opening the full list.
  function histBtn(withId, who) {
    const T_ = T(), small = h('small', { text: '' });
    const b = h('button', { class: 'ghist', type: 'button', id: 'ghistory', onclick: () => historySheet(withId, who) }, icon('clock'), h('span', {}, h('b', { text: withId ? T_.histWith(who) : T_.histAll }), small));
    games.history(withId).then(list => { const t = tally(list); small.textContent = list.length ? T_.histSum(t.rounds, t.w, t.l, t.d) : T_.histNone; });
    return b;
  }
  function tally(list) { const t = { rounds: 0, w: 0, l: 0, d: 0 }; for (const e of list) { t.rounds += e.rounds; t.w += e.wld[0]; t.l += e.wld[1]; t.d += e.wld[2]; } return t; }
  function whoOf(e) {
    const T_ = T();
    if (e.kind === 'ai') return T_.computer + (e.level ? ' (' + T_.levels[e.level] + ')' : '');
    if (e.kind === 'guest') return T_.guest;
    if (e.kind === 'group') return (core.groups.get(e.with)?.name || e.name || '?') + ' · ' + T_.logPlayers(e.players);
    return name(e.with) || e.name || '?';
  }
  async function historySheet(withId, who) {
    const T_ = T(), lang = getLang();
    const old = document.getElementById('ghist'); if (old) old.remove();
    const list = await games.history(withId);
    const close = () => lay.remove();
    const when = ts => new Date(ts).toLocaleString(lang === 'ar' ? 'ar-MA-u-nu-latn' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const t = tally(list);
    // per game: rounds and the tally, the most played first
    const per = new Map();
    for (const e of list) { const x = per.get(e.g) || { g: e.g, n: 0, rounds: 0, w: 0, l: 0, d: 0 }; x.n++; x.rounds += e.rounds; x.w += e.wld[0]; x.l += e.wld[1]; x.d += e.wld[2]; per.set(e.g, x); }
    const wld = (w, l, d) => h('span', { class: 'wld' }, h('em', { class: 'w', text: T_.histW(w) }), h('em', { class: 'l', text: T_.histL(l) }), h('em', { class: 'd', text: T_.histD(d) }));
    const lay = h('div', { class: 'overlay sheetov ginfov layer', id: 'ghist', onclick: e => { if (e.target === e.currentTarget) close(); } },
      h('div', { class: 'sheet ginfo ghistory', role: 'dialog', 'aria-modal': 'true', 'aria-label': T_.histTitle },
        h('header', {}, icon('clock'), h('b', { text: withId ? T_.histWith(who) : T_.histAll }), h('button', { class: 'iconbtn', id: 'ghistclose', title: T_.close, 'aria-label': T_.close, onclick: close }, icon('close'))),
        h('div', { class: 'ginfobody' },
          !list.length ? h('p', { class: 'muted', text: T_.histNone }) : [
            h('div', { class: 'histsum' }, h('b', { text: T_.histSum(t.rounds, t.w, t.l, t.d) }), wld(t.w, t.l, t.d)),
            h('section', {}, h('h4', { text: T_.histByGame }), h('ul', { class: 'histgames' }, [...per.values()].sort((a, b) => b.rounds - a.rounds).map(x =>
              h('li', {}, gameIcon(x.g), h('b', { text: T_.names[x.g] || x.g }), h('small', { text: T_.histRounds(x.rounds) }), wld(x.w, x.l, x.d))))),
            h('section', {}, h('h4', { text: T_.histList }), h('ul', { class: 'histlist', id: 'histlist' }, list.map(e =>
              h('li', {}, gameIcon(e.g), h('div', {}, h('b', { text: (T_.names[e.g] || e.g) + (withId ? '' : ' — ' + whoOf(e)) }),
                h('small', { text: when(e.t0) + ' · ' + T_.histRounds(e.rounds) + (e.kind === 'ai' && withId ? ' · ' + T_.levels[e.level] : '') })), wld(e.wld[0], e.wld[1], e.wld[2]))))),
          ],
          withId ? h('button', { class: 'btn ghost', id: 'ghistall', type: 'button', onclick: () => historySheet(null, '') }, icon('clock'), T_.histAll) : null)));
    lay.__close = close;
    document.body.append(lay);
  }

  function infoSheet(g) {
    const T_ = T(), I = INFO[getLang()] || INFO.ar, d = I[g];
    if (!d) return;
    const old = document.getElementById('ginfo'); if (old) old.remove();
    const close = () => lay.remove();
    const sec = (title, kid) => h('section', {}, h('h4', { text: title }), kid);
    const lv = { ...I.levels, ...(d.levels || {}) };
    const lay = h('div', { class: 'overlay sheetov ginfov layer', id: 'ginfo', onclick: e => { if (e.target === e.currentTarget) close(); } },
      h('div', { class: 'sheet ginfo', role: 'dialog', 'aria-modal': 'true', 'aria-label': T_.names[g] },
        h('header', {}, gameIcon(g), h('b', { text: T_.names[g] }), h('button', { class: 'iconbtn', id: 'ginfoclose', title: T_.close, 'aria-label': T_.close, onclick: close }, icon('close'))),
        h('div', { class: 'ginfobody' },
          sec(T_.infoIdea, h('p', { text: d.idea })),
          sec(T_.infoHow, h('ul', {}, d.how.map(x => h('li', { text: x })))),
          d.opts ? sec(T_.infoOpts, h('p', { text: d.opts })) : null,
          sec(T_.infoLevels, h('ul', { class: 'glv' }, LEVELS.map(l => h('li', {}, h('b', { text: T_.levels[l] }), h('span', { text: lv[l] }))))))));
    lay.__close = close;                       // the Back key and Escape close the top layer (ui.js)
    document.body.append(lay);
    const b = document.getElementById('ginfoclose'); if (b) b.focus();
  }

  // ---------------------------------------------------------------- nine men's morris
  // Placing: tap an empty point. Moving: tap a piece, then where it goes. A move that closes a mill waits for the
  // piece to remove (tapped among the ones the rules allow), and the whole move is sent at once.
  const MOR_RC = Array.from({ length: 24 }, (_, i) => { const k = i >> 3, e = 6 - k; return [[k, k], [k, 3], [k, e], [3, e], [e, e], [e, 3], [e, k], [3, k]][i & 7]; });
  function morBoard(s, canPlay, send) {
    const st = s.st, all = canPlay ? GAMES.mor.moves(st) : [], me = st.turn, placing = st.hand[me] > 0, pend = ui.mor;
    const takes = pend ? all.filter(m => m.t === pend.t && m.f === pend.f && m.x !== undefined).map(m => m.x) : [];
    const sel = pend || placing ? -1 : ui.sel;
    const targets = pend ? [] : all.filter(m => placing || m.f === sel).map(m => m.t);
    const movable = new Set(!placing && !pend ? all.map(m => m.f) : []);
    const b = st.b.slice(); if (pend) { if (pend.f !== undefined) b[pend.f] = -1; b[pend.t] = me; }
    const X = i => 5 + MOR_RC[i][1] * 10, Y = i => 5 + MOR_RC[i][0] * 10, last = st.last;
    const root = svg('0 0 70 70', 'mor');
    for (const k of [0, 1, 2]) root.append(el('rect', { x: 5 + k * 10, y: 5 + k * 10, width: 60 - 20 * k, height: 60 - 20 * k, class: 'mline' }));
    for (const j of [1, 3, 5, 7]) root.append(el('line', { x1: X(j), y1: Y(j), x2: X(16 + j), y2: Y(16 + j), class: 'mline' }));
    const hits = [];
    const tap = (i, act) => {
      if (act === 'undo') { ui.mor = null; render(); return; }
      if (act === 'take') { ui.mor = null; send(pend.f === undefined ? { t: pend.t, x: i } : { f: pend.f, t: pend.t, x: i }); return; }
      if (act === 'from') { ui.sel = ui.sel === i ? -1 : i; render(); return; }
      const f = placing ? undefined : sel;
      if (all.some(m => m.t === i && m.f === f && m.x !== undefined)) { ui.mor = { f, t: i }; ui.sel = -1; render(); return; }
      send(f === undefined ? { t: i } : { f, t: i });
    };
    for (let i = 0; i < 24; i++) {
      const v = b[i], cx = X(i), cy = Y(i);
      root.append(el('circle', { cx, cy, r: 1.4, class: 'mpt' }));
      if (v === -1 && last && last.x === i && !pend) root.append(el('circle', { cx, cy, r: 3.3, class: 'mgone' }));     // just removed
      if (v >= 0) root.append(el('circle', { cx, cy, r: 3.7, class: 'mpc p' + v + (i === sel || (pend && pend.t === i) ? ' sel' : '') + (last && last.t === i && !pend ? ' last' : '') + (takes.includes(i) ? ' take' : '') }));
      const act = pend ? (takes.includes(i) ? 'take' : i === pend.t ? 'undo' : '') : targets.includes(i) ? 'to' : movable.has(i) ? 'from' : '';
      if (act === 'to') root.append(el('circle', { cx, cy, r: 1.9, class: 'mtg' }));
      if (canPlay && act) {
        const hit = el('circle', { cx, cy, r: 4.8, class: 'mhit ' + act, 'data-i': i, tabindex: 0, role: 'button', 'aria-label': String(i + 1) });
        x.listen(hit, 'click', () => tap(i, act));
        x.listen(hit, 'keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(i, act); } });
        hits.push(hit);
      }
    }
    for (const hit of hits) root.append(hit);                 // on top of everything, so a tap always lands
    // the pieces still to place: the other's above the board, this player's below
    const mine = s.kind === 'local' && !s.ai ? 0 : Math.max(0, games.mySeat(s));
    const hand = q => h('div', { class: 'mhand', title: T().inHand, 'data-q': q }, Array.from({ length: st.hand[q] }, () => h('i', { class: 'disc p' + q })));
    return [hand(1 - mine), root, hand(mine)];
  }

  // ---------------------------------------------------------------- five in a row
  function poolBoard(s) {
    if (!ui.pool) ui.pool = poolView({ h, lang: getLang, play: mv => games.play(mv), canPlay: () => games.myTurn(), mySeat: () => games.mySeat(games.s),
      nameOf: seat => { const t = games.s; if (!t) return ''; if (t.kind === 'local') return seat === 0 ? (t.ai ? T().you : name(core.myId)) : t.ai ? T().computer : T().guest; return name(games.seatId(t, seat)); },
      debug: core.info.debug, sound: () => !gameMuted(), cueSeat: () => { const t = games.s; return t ? t.seats.indexOf(0) : -1; }, sendAim: o => games.aim(o), rotate: native && native.orient ? () => rotate(!ui.rot) : null });
    ui.pool.update(s);
    return h('div', { class: 'gboard g-pool', id: 'gameboard' }, ui.pool.el);
  }

  function gmkBoard(s, canPlay, send, p) {
    const st = s.st, N = st.N, line = new Set(st.line || []), out = [], star = new Set([3 * N + 3, 3 * N + N - 4, (N - 4) * N + 3, (N - 4) * N + N - 4, (N >> 1) * N + (N >> 1)]);
    for (let i = 0; i < N * N; i++) {
      const r = Math.floor(i / N), c = i % N, v = st.b[i];
      out.push(h('button', { class: 'gx' + (r === 0 ? ' et' : '') + (r === N - 1 ? ' eb' : '') + (c === 0 ? ' el' : '') + (c === N - 1 ? ' er' : '') + (star.has(i) ? ' star' : '') + (line.has(i) ? ' win' : '') + (st.last === i ? ' last' : ''),
        'data-r': r, 'data-c': c, disabled: !canPlay || v !== -1, 'aria-label': 'abcdefghijklmno'[c] + (N - r), onclick: () => send({ r, c }) }, v === -1 ? null : h('i', { class: 'stone ' + p(v) })));
    }
    return out;
  }

  // ---------------------------------------------------------------- small helpers
  // children that may be null or false are left out (Element.append would write them as text)
  function put(box, ...kids) { for (const k of kids.flat()) if (k != null && k !== false) box.append(k); return box; }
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
    else if (g === 'mor') { add('path', { d: 'M4 4H36V36H4Z M11 11H29V29H11Z M18 18H22V22H18Z M20 4V18 M20 22V36 M4 20H18 M22 20H36', class: 'stroke thin' }); [[4, 4, 'pa'], [20, 11, 'pa'], [36, 4, 'pa'], [29, 29, 'pb'], [4, 36, 'pb']].forEach(([cx, cy, c]) => add('circle', { cx, cy, r: 3.6, class: c })); }
    else if (g === 'gmk') { add('path', { d: 'M4 8H36M4 16H36M4 24H36M4 32H36M8 4V36M16 4V36M24 4V36M32 4V36', class: 'stroke thin' }); [8, 16, 24, 32].forEach((v, k) => add('circle', { cx: v, cy: 40 - v, r: 3.4, class: 'pa' })); add('circle', { cx: 16, cy: 16, r: 3.4, class: 'pb' }); add('circle', { cx: 24, cy: 8, r: 3.4, class: 'pb' }); }
    else if (g === 'pool') {
      // a corner of the table, the black 8 and the cue: not to be taken for a table-tennis bat
      add('rect', { x: 2, y: 4, width: 36, height: 32, rx: 5, fill: '#0f7a3d' }); add('rect', { x: 2, y: 4, width: 36, height: 32, rx: 5, fill: 'none', stroke: '#6b3f1d', 'stroke-width': 3 });
      [[4.5, 6.5], [35.5, 6.5], [4.5, 33.5], [35.5, 33.5]].forEach(([cx, cy]) => add('circle', { cx, cy, r: 2.6, fill: '#111' }));
      add('circle', { cx: 23, cy: 17, r: 9, fill: '#151515' }); add('circle', { cx: 23, cy: 17, r: 4.4, fill: '#fff' });
      const t = el('text', { x: 23, y: 19.6, 'text-anchor': 'middle', 'font-size': 7.5, 'font-weight': 700, fill: '#111' }); t.textContent = '8'; s.append(t);
      add('circle', { cx: 20, cy: 14, r: 1.8, fill: 'rgba(255,255,255,.35)' });
      add('circle', { cx: 11, cy: 28, r: 4, fill: '#f8f5ea' });
      add('path', { d: 'M8.5 30.5L1 38', stroke: '#c8a165', 'stroke-width': 2.6, 'stroke-linecap': 'round' });
    }
    else if (g === 'man') { add('rect', { x: 2, y: 10, width: 36, height: 20, rx: 10, class: 'pb soft' }); for (let c = 0; c < 3; c++) for (let r = 0; r < 2; r++) add('circle', { cx: 12 + c * 8, cy: 16 + r * 8, r: 3, class: 'pa' }); add('circle', { cx: 5.5, cy: 20, r: 2.6, class: 'pb' }); add('circle', { cx: 34.5, cy: 20, r: 2.6, class: 'pb' }); }
    return s;
  }

  /** The Back key (Android) and Escape: close the card or make the game small rather than leaving it. */
  function back() {
    const s = games.s;
    if (!s || ui.min) return false;
    if (ui.promo) { ui.promo = null; render(); return true; }
    if (ui.mor) { ui.mor = null; render(); return true; }
    if (ui.more) { ui.more = false; render(); return true; }
    if (ui.lvl) { ui.lvl = false; render(); return true; }
    if (ui.emo) { ui.emo = false; render(); return true; }
    if (s.step === 'playing' && s.st.over && ui.cardOff !== s.gid + '/' + s.round) { ui.cardOff = s.gid + '/' + s.round; render(); return true; }
    // a small window stands beside the chat: Back is for what is behind it
    if (s.step === 'playing' && !onSide(s) && gwin.free(s.g === 'pool') && innerWidth <= 600) return false;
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

  return { pick, pickLocal, render, back, logRow, logLabel, voiceIn, hush, title: () => T().games };
}
