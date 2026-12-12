// Billiards on screen: the table drawn in code (wood with sights, metal corner covers, felt, shaded balls,
// a cue with inlays — after the look of "Classic Pool Game" by henshmi, MIT), aiming by touch or mouse,
// the power bar, the spin pad, ball in hand, the called pocket for the 8, and every shot played out.
// Nothing here decides anything: shots go to games.play(); the rules (pool.js) say what happened.
import { W, H, R, HEAD_X, FOOT, POCKETS, AIM, RAILS, simulate, shotOf, canPlace, targetOf, groupOf, defaultSpot } from './pool.js';

const F = 190;                                   // the frame around the playing area (cushion + wood), mm
const TW = W + 2 * F, TH = H + 2 * F;
// cloth: [the bed, the cushions and throats, the light in the middle]
export const FELT = {
  green: ['#0f6b3a', '#0a5029', '#13804a'], grass: ['#3d8c2a', '#2c6b1d', '#4fa338'], blue: ['#145a8f', '#0d4370', '#1a6aa6'],
  red: ['#7d1418', '#5e0d10', '#8f1c20'], wine: ['#5a1630', '#410f22', '#6d1d3b'], purple: ['#4a2a7d', '#341c5c', '#5a3594'],
  teal: ['#0e6e6a', '#09524f', '#128580'], tan: ['#a27a45', '#7f5d32', '#b78c54'], black: ['#26292d', '#191b1e', '#33373c'],
};
// frame: [wood light, wood dark, grain dark, grain light, sights, pocket covers (3 shades)]
export const FRAME = {
  walnut: ['#4a2a17', '#2f190d', '20,8,2', '120,70,35', '#f5f0e6', ['#9aa0a6', '#5d6369', '#3b4045']],
  oak: ['#b88a4e', '#8c6232', '70,40,10', '235,200,140', '#3b2412', ['#d9b25a', '#a8822f', '#6f531b']],
  mahogany: ['#7a2c1c', '#4e170d', '30,6,2', '170,80,50', '#f2dfc4', ['#d9b25a', '#a8822f', '#6f531b']],
  black: ['#2a2a2d', '#111113', '0,0,0', '90,90,95', '#d8d8d8', ['#c9ced4', '#8c939b', '#545a61']],
  white: ['#efece6', '#cfcac0', '120,110,95', '255,255,255', '#5b5348', ['#c9ced4', '#8c939b', '#545a61']],
};
// cues: [tip, shaft (3 shades), joint, forearm and butt (3 shades), inlaid points, wrap, wrap lines]
export const CUE = {
  classic: ['#5a87b8', ['#e9d3a8', '#f7e8c6', '#c9a874'], '#c9ced4', ['#4b1d12', '#7b3420', '#3a150c'], '#d8c39a', '#151515', 'rgba(255,255,255,.08)'],
  ebony: ['#4a6f96', ['#ead8b2', '#f8ecd0', '#cdb084'], '#e3e6ea', ['#111', '#2b2b2e', '#050505'], '#e8e8ec', '#8f1d1d', 'rgba(255,255,255,.12)'],
  royal: ['#3b5f8a', ['#e9d3a8', '#f7e8c6', '#c9a874'], '#d9b25a', ['#0f2d6b', '#1e4fa8', '#0a1f4d'], '#e9c46a', '#101828', 'rgba(233,196,106,.18)'],
  carbon: ['#2f4f6f', ['#3a3d42', '#5a5e65', '#26282c'], '#9aa3ad', ['#1b1d20', '#3b3f45', '#121315'], '#4fd1e8', '#0b0c0e', 'rgba(79,209,232,.18)'],
  rose: ['#6a5a8a', ['#efe1c4', '#fbf1dc', '#d3b98e'], '#f1eee8', ['#5a1630', '#8a2a4c', '#3c0e20'], '#f4e6ea', '#f1eee8', 'rgba(90,22,48,.25)'],
  gold: ['#56708f', ['#e9d3a8', '#f7e8c6', '#c9a874'], '#e2b84a', ['#151515', '#33302a', '#0a0a0a'], '#e2b84a', '#2a2418', 'rgba(226,184,74,.2)'],
};
const COL = { 1: '#f2c200', 2: '#1f4fc4', 3: '#d32020', 4: '#5b2a86', 5: '#f2711c', 6: '#0f7a3a', 7: '#7a1f1f', 8: '#111' };
const ballCol = (n, style) => n === 0 ? '#f4f1e8' : style === 'uk' ? (n === 8 ? '#111' : n < 8 ? '#c8161d' : '#f3c315') : COL[n > 8 ? n - 8 : n];

const TX = {
  ar: { beta: 'تجريبية', power: 'القوة', spin: 'الدوران', pullShort: 'وجّه العصا، ثم اسحب للخلف واترك', pull: 'وجّه العصا بإصبعك من الأمام أو أمسكها نفسها وأدرها، ثم دون رفعه اسحب للخلف واترك للضرب — أو استعمل شريط القوة', pullMouse: 'صوّب بالفأرة أو أمسك العصا نفسها وأدرها، ثم اسحب للخلف واترك للضرب — أو استعمل شريط القوة', inHand: 'الكرة في يدك: اسحب البيضاء إلى حيث تريد', inKitchen: 'ضع البيضاء خلف الخط', callPocket: 'اختر جيب الكرة السوداء', anyPocket: 'أسقط الكرة السوداء في أي جيب لتفوز', onEight: 'على السوداء',
    locked: '🔒 العصا مثبّتة — انقر على الطاولة لتحريرها', clickLock: 'انقر لتثبيت العصا', rotate: 'تدوير الشاشة أفقياً', unrotate: 'إرجاع الشاشة كما كانت', twoShots: 'ضربتان', secondShot: 'الضربة الثانية', felt: 'لون القماش', solids: 'الكاملة (1–7)', stripes: 'المخططة (9–15)', reds: 'الحمراء', yellows: 'الصفراء', open: 'الطاولة مفتوحة', yourTurn: 'دورك', theirTurn: 'دور الآخر', shoot: 'اضرب', fine: 'تدقيق التصويب',
    fouls: { scratch: 'خطأ: سقطت البيضاء', nohit: 'خطأ: لم تلمس أي كرة', wrongfirst: 'خطأ: لمستَ كرة ليست لك أولاً', weakbreak: 'خطأ: كسرة ضعيفة', norail: 'خطأ: لم تصل أي كرة إلى الحافة' },
    tipsOff: 'إيقاف الرسائل التوضيحية', tipsOn: 'إظهار الرسائل التوضيحية', foul: 'خطأ', clockLeft: n => `⏱ ${n}`, why: { time: 'انتهى وقت الضربة.', scratch: 'سقطت الكرة البيضاء في الجيب.', nohit: 'لم تلمس الكرة البيضاء أي كرة.', wrongEight: 'لمست البيضاء السوداء أولاً قبل أن تُنهي مجموعتك.', wrongNotEight: 'كان على البيضاء أن تلمس السوداء أولاً.',
      wrongGroup: 'لمست البيضاء أولاً كرة من مجموعة الخصم.', weakbreak: 'كسرة ضعيفة: لم تدخل كرة ولم تصل أربع كرات إلى الحواف.', norail: 'بعد التلامس لم تدخل كرة ولم تصل أي كرة إلى الحافة.' },
    penaltyTwo: n => `الجزاء: ينتقل الدور إلى «${n}» وله ضربتان، من حيث تقف البيضاء.`, penaltyTwoKitchen: n => `الجزاء: ينتقل الدور إلى «${n}» وله ضربتان، ويضع البيضاء خلف الخط.`,
    penalty: n => `الجزاء: ينتقل الدور إلى «${n}» والكرة في يده، يضع البيضاء حيث يشاء.`, penaltyKitchen: n => `الجزاء: ينتقل الدور إلى «${n}» والكرة في يده، يضع البيضاء خلف الخط.`,
    theirBall: 'أدخلتَ كرة من مجموعة الخصم', theirBallWhy: n => `تُحسب له وتبقى في الجيب، وينتقل الدور إلى «${n}».`, tapClose: 'انقر للإغلاق', rulesUs: 'القانون الرسمي: اتحاد البلياردو العالمي (WPA) ↗', rulesUk: 'القانون الرسمي: الاتحاد الدولي للبلياردو ذي الكرات الثماني (IEPF) ↗',
    respot: 'سقطت السوداء في الكسرة: أُعيدت إلى مكانها', assigned: g => `صارت لك ${g}`, ballInHandFor: n => `الكرة في يد ${n}` },
  en: { beta: 'Beta', power: 'Power', spin: 'Spin', pullShort: 'Steer the cue, then pull back and let go', pull: 'Steer the cue with a finger in front, or hold the stick itself and turn it; then without lifting pull back and let go to shoot — or use the power bar', pullMouse: 'Aim with the mouse, or hold the stick itself and turn it; then pull back and let go to shoot — or use the power bar', inHand: 'Ball in hand: drag the cue ball where you like', inKitchen: 'Place the cue ball behind the line', callPocket: 'Pick the pocket for the 8', anyPocket: 'Pot the 8 in any pocket to win', onEight: 'On the 8',
    locked: '🔒 Cue fixed — click the table to free it', clickLock: 'Click to fix the cue', rotate: 'Turn the screen sideways', unrotate: 'Turn the screen back', twoShots: 'two shots', secondShot: 'second shot', felt: 'Cloth colour', solids: 'solids (1–7)', stripes: 'stripes (9–15)', reds: 'reds', yellows: 'yellows', open: 'Open table', yourTurn: 'Your turn', theirTurn: 'Their turn', shoot: 'Shoot', fine: 'Fine aim',
    fouls: { scratch: 'Foul: the cue ball went in', nohit: 'Foul: no ball was hit', wrongfirst: 'Foul: the wrong ball first', weakbreak: 'Foul: a weak break', norail: 'Foul: no ball reached a cushion' },
    tipsOff: 'Stop the explanations', tipsOn: 'Show the explanations', foul: 'Foul', clockLeft: n => `⏱ ${n}`, why: { time: 'The time for the shot ran out.', scratch: 'The cue ball went into a pocket.', nohit: 'The cue ball hit no ball.', wrongEight: 'The cue ball hit the 8 first, before your group was cleared.', wrongNotEight: 'The cue ball had to hit the 8 first.',
      wrongGroup: 'The cue ball first hit a ball of the other group.', weakbreak: 'A weak break: no ball went in and fewer than four balls reached a cushion.', norail: 'After the contact no ball went in and none reached a cushion.' },
    penaltyTwo: n => `Penalty: ${n} plays next with two shots, from where the cue ball lies.`, penaltyTwoKitchen: n => `Penalty: ${n} plays next with two shots, placing the cue ball behind the line.`,
    penalty: n => `Penalty: ${n} plays next with ball in hand, placing the cue ball anywhere.`, penaltyKitchen: n => `Penalty: ${n} plays next with ball in hand, placing the cue ball behind the line.`,
    theirBall: 'You potted a ball of the other group', theirBallWhy: n => `It counts for them and stays down; ${n} plays next.`, tapClose: 'Tap to close', rulesUs: 'Official rules: World Pool-Billiard Association (WPA) ↗', rulesUk: 'Official rules: International Eightball Pool Federation (IEPF) ↗',
    respot: 'The 8 fell on the break: back on its spot', assigned: g => `You have the ${g}`, ballInHandFor: n => `Ball in hand for ${n}` },
};

// the sounds, made here (no files): resin balls clicking, the leather tip on the cue ball, a cushion's dull thud, and a
// ball dropping into a pocket and rattling down; each from filtered noise and short tones, a little different each time
let actx = null, noise = null;
function noiseBuf() {
  if (noise) return noise;
  noise = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}
// a burst of noise through a filter, with a fast fall
function burst(at, { type = 'bandpass', f, q = 1, vol, dur }) {
  const src = actx.createBufferSource(), flt = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = noiseBuf(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
  src.connect(flt); flt.connect(g); g.connect(actx.destination);
  src.start(at, Math.random() * 0.5); src.stop(at + dur + 0.02);
}
// a short tone that falls in pitch
function ping(at, { f0, f1, vol, dur, type = 'sine' }) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
  o.connect(g); g.connect(actx.destination); o.start(at); o.stop(at + dur + 0.02);
}
function knock(kind, v) {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const now = actx.currentTime + 0.005, j = 0.94 + Math.random() * 0.12;
    const loud = Math.min(1, v / 3000);
    if (kind === 'ball') {                                       // the sharp "clack" of two resin balls
      const vol = 0.55 * Math.pow(loud, 0.7); if (vol < 0.01) return;
      burst(now, { f: 3600 * j, q: 2.5, vol, dur: 0.035 });
      burst(now, { type: 'highpass', f: 6500, vol: vol * 0.5, dur: 0.012 });
      ping(now, { f0: 2950 * j, f1: 2700 * j, vol: vol * 0.35, dur: 0.045, type: 'triangle' });
    } else if (kind === 'cue') {                                 // the leather tip: a soft knock, deeper when hard
      const vol = 0.25 + 0.4 * loud;
      burst(now, { f: 1500 * j, q: 1.2, vol, dur: 0.03 });
      ping(now, { f0: 420 * j, f1: 260, vol: vol * 0.5, dur: 0.06 });
    } else if (kind === 'rail') {                                // a cushion: rubber and cloth, a dull thud
      const vol = 0.5 * Math.pow(loud, 0.8); if (vol < 0.01) return;
      burst(now, { type: 'lowpass', f: 520 * j, q: 0.8, vol, dur: 0.11 });
      ping(now, { f0: 140 * j, f1: 75, vol: vol * 0.6, dur: 0.12 });
    } else if (kind === 'pocket') {                              // in: a knock on the jaw, a drop, then the rattle down
      const vol = 0.35 + 0.35 * loud;
      burst(now, { f: 900 * j, q: 1.5, vol: vol * 0.7, dur: 0.05 });
      ping(now + 0.03, { f0: 180 * j, f1: 70, vol, dur: 0.2 });
      for (let i = 0, t = 0.12; i < 5; i++, t += 0.07 + i * 0.035)
        burst(now + t, { f: (1100 - i * 120) * j, q: 3, vol: vol * 0.45 * Math.pow(0.7, i), dur: 0.04 });
      burst(now + 0.15, { type: 'lowpass', f: 300, vol: vol * 0.25, dur: 0.45 });
    }
  } catch (e) { /* no sound: no matter */ }
}

/**
 * The billiards view. env: { h, lang(), play(move), canPlay(), mySeat(), nameOf(seat), sound() (on/off), cueSeat() (the inviter's seat) }
 * Returns { el, update(session) }: the same element every time (the game window keeps it between redraws).
 */
export function poolView(env) {
  const { h } = env;
  const T = () => TX[env.lang()] || TX.ar;
  const canvas = h('canvas', { class: 'poolcv', 'aria-label': 'billiards' });
  const note = h('div', { class: 'poolnote', id: 'poolnote', 'aria-live': 'polite' });
  const info = h('div', { class: 'poolinfo' });
  const powerBar = h('div', { class: 'poolpower', id: 'poolpower', role: 'slider', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i'), h('span'));
  const spinPad = h('div', { class: 'poolspin', id: 'poolspin', title: '' }, h('i'));
  const fineL = h('button', { class: 'iconbtn poolfine', id: 'poolleft', type: 'button' }, '‹');
  const fineR = h('button', { class: 'iconbtn poolfine', id: 'poolright', type: 'button' }, '›');
  const shootBtn = h('button', { class: 'btn primary poolshoot', id: 'poolshoot', type: 'button' });
  // a phone: turn the screen sideways for a bigger table, and back
  const rotBtn = env.rotate ? h('button', { class: 'iconbtn poolrot', id: 'poolrot', type: 'button' }, '⟲') : null;
  if (rotBtn) rotBtn.addEventListener('click', () => env.rotate());
  const tipsBtn = h('button', { class: 'iconbtn pooltips', id: 'pooltips', type: 'button' }, 'ⓘ');
  const controls = h('div', { class: 'poolctl' }, h('div', { class: 'poolaim' }, fineL, fineR), powerBar, spinPad, shootBtn, tipsBtn, rotBtn);
  const notice = h('div', { class: 'poolfoul', id: 'poolfoul', role: 'alert', hidden: true, onclick: () => { notice.hidden = true; } });
  const el = h('div', { class: 'poolwrap', id: 'poolwrap' }, info, h('div', { class: 'pooltable' }, canvas, notice), note, controls);
  let noticeTimer = 0;
  // the explanations (the notice in the middle, the hints under the table): each player can switch them off for
  // themselves; what must be done (place the cue ball, call the pocket) is still said
  const tipsOn = () => localStorage.getItem('sharik.poolTips') !== 'off';
  tipsBtn.addEventListener('click', () => { localStorage.setItem('sharik.poolTips', tipsOn() ? 'off' : 'on'); if (!tipsOn()) notice.hidden = true; paintInfo(); });
  /** A message in the middle of the table: what happened and what it costs (a foul), or why the turn passed. */
  // the official rules, for whoever wants to read the rule behind a foul: the World Pool-Billiard Association (American
  // balls) and the International Eightball Pool Federation (red and yellow); fixed addresses, opened outside the app
  const RULES = { us: 'https://wpapool.com/rules-of-play/', uk: 'https://www.wepf.org/iro_rules.php' };
  function rulesLink(st) {
    const uk = st && st.style === 'uk';
    return h('a', { class: 'poolrules', href: RULES[uk ? 'uk' : 'us'], target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, T()[uk ? 'rulesUk' : 'rulesUs']);
  }
  function tell(kind, title, lines, extra) {
    if (!tipsOn()) return;
    const off = h('button', { class: 'pooltipsoff', type: 'button', onclick: e => { e.stopPropagation(); localStorage.setItem('sharik.poolTips', 'off'); notice.hidden = true; paintInfo(); } }, T().tipsOff);
    notice.replaceChildren(h('b', { text: title }), ...lines.map(x => h('p', { text: x })), extra || null, h('small', { text: T().tapClose }), off);
    notice.className = 'poolfoul ' + kind; notice.hidden = false;
    clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { notice.hidden = true; }, 6500);
  }

  const v = {
    s: null, shown: null, queue: [], anim: null, aim: { x: 1, y: 0 }, power: 0, dragPower: false, spin: { x: 0, y: 0 },
    place: null, call: -1, callSet: false, k: 1, portrait: false, dpr: 1, bg: null, key: '', msg: '', msgUntil: 0,
  };
  if (env.debug) canvas.__pool = () => ({ W, F, k: v.k, portrait: v.portrait, aim: v.aim, power: v.power, cue: (({ x, y }) => ({ x, y }))(curBalls().find(b => b.n === 0)) });   // for the tests
  const ctx = canvas.getContext('2d');
  // the cue of a seat: the one who invited has the cue they chose, everyone else the classic one
  const cueOf = seat => { const st = v.s && v.s.st; return st && st.cue && env.cueSeat && env.cueSeat() === seat ? st.cue : 'classic'; };

  // ---------------------------------------------------------------- geometry of the view
  function layout() {
    const box = canvas.parentElement && canvas.parentElement.getBoundingClientRect();
    if (!box || !box.width) return false;
    // upright when that shows the table bigger (a phone held upright)
    const bh = box.height || box.width * TH / TW;
    const portrait = Math.min(box.width / TH, bh / TW) > Math.min(box.width / TW, bh / TH) * 1.05;
    const ww = portrait ? TH : TW, hh = portrait ? TW : TH;
    const k = Math.min(box.width / ww, (box.height || box.width * hh / ww) / hh);
    const cw = Math.floor(ww * k), ch = Math.floor(hh * k), dpr = Math.min(2.5, window.devicePixelRatio || 1);
    if (v.portrait !== portrait || v.k !== k || v.dpr !== dpr || canvas.width !== Math.round(cw * dpr)) {
      Object.assign(v, { portrait, k, dpr });
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
      v.bg = null;
    }
    return true;
  }
  const setT = c => {                              // world (mm) → canvas pixels
    const k = v.k * v.dpr;
    if (v.portrait) c.setTransform(0, -k, k, 0, F * k, (W + F) * k);    // the head rail at the bottom: shooting up the screen
    else c.setTransform(k, 0, 0, k, F * k, F * k);
  };
  const toWorld = e => {
    const r = canvas.getBoundingClientRect(), px = (e.clientX - r.left) / v.k, py = (e.clientY - r.top) / v.k;
    return v.portrait ? { x: W + F - py, y: px - F } : { x: px - F, y: py - F };
  };

  // ---------------------------------------------------------------- the table, drawn once per size
  function drawTable() {
    const off = document.createElement('canvas');
    off.width = canvas.width; off.height = canvas.height;
    const c = off.getContext('2d'); setT(c);
    const st0 = v.s && v.s.st, felt = FELT[(st0 && st0.felt) || 'green'] || FELT.green, fr = FRAME[(st0 && st0.frame) || 'walnut'] || FRAME.walnut;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // wood
    const wood = c.createLinearGradient(0, -F, 0, H + F);
    wood.addColorStop(0, fr[0]); wood.addColorStop(0.5, fr[1]); wood.addColorStop(1, fr[0]);
    c.fillStyle = wood; rr(c, -F, -F, TW, TH, 60); c.fill();
    c.save(); rr(c, -F, -F, TW, TH, 60); c.clip();
    for (let i = 0; i < 260; i++) {                 // the grain
      const y = -F + rnd() * TH, len = 300 + rnd() * 1400, x = -F + rnd() * TW;
      c.strokeStyle = `rgba(${rnd() < 0.5 ? fr[2] : fr[3]},${0.12 + rnd() * 0.25})`; c.lineWidth = 1 + rnd() * 4;
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + len / 3, y + (rnd() - 0.5) * 18, x + 2 * len / 3, y + (rnd() - 0.5) * 18, x + len, y + (rnd() - 0.5) * 10); c.stroke();
    }
    c.restore();
    c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 6; rr(c, -F + 3, -F + 3, TW - 6, TH - 6, 58); c.stroke();
    // sights (diamonds)
    c.fillStyle = fr[4];
    const dia = (x, y) => { c.beginPath(); c.moveTo(x, y - 13); c.lineTo(x + 8, y); c.lineTo(x, y + 13); c.lineTo(x - 8, y); c.closePath(); c.fill(); };
    for (let i = 1; i < 8; i++) if (i !== 4) { dia(W * i / 8, -F * 0.55); dia(W * i / 8, H + F * 0.55); }
    for (let i = 1; i < 4; i++) { dia(-F * 0.55, H * i / 4); dia(W + F * 0.55, H * i / 4); }
    // cushions (rubber, a darker felt) and the playing cloth
    c.fillStyle = felt[1]; c.fillRect(-48, -48, W + 96, H + 96);
    const cloth = c.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, W * 0.65);
    cloth.addColorStop(0, felt[2]); cloth.addColorStop(1, felt[0]);
    c.fillStyle = cloth; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${0.03 + rnd() * 0.04})`; c.fillRect(rnd() * W, rnd() * H, 3, 3); }   // the nap
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 3; c.strokeRect(0, 0, W, H);
    // the cushion noses: a light edge
    c.strokeStyle = 'rgba(255,255,255,.10)'; c.lineWidth = 4;
    for (const s of RAILS.slice(0, 6)) { c.beginPath(); c.moveTo(s.ax, s.ay); c.lineTo(s.bx, s.by); c.stroke(); }
    // head string, spots
    c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 3; c.beginPath(); c.moveTo(HEAD_X, 0); c.lineTo(HEAD_X, H); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)'; for (const [x, y] of [[FOOT.x, FOOT.y], [HEAD_X, H / 2]]) { c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.fill(); }
    // pocket throats and holes
    const throats = [
      [[95, 0], [45, -40], [-40, 45], [0, 95]], [[W - 95, 0], [W - 45, -40], [W + 40, 45], [W, 95]],
      [[95, H], [45, H + 40], [-40, H - 45], [0, H - 95]], [[W - 95, H], [W - 45, H + 40], [W + 40, H - 45], [W, H - 95]],
      [[W / 2 - 65, 0], [W / 2 - 45, -38], [W / 2 + 45, -38], [W / 2 + 65, 0]], [[W / 2 - 65, H], [W / 2 - 45, H + 38], [W / 2 + 45, H + 38], [W / 2 + 65, H]],
    ];
    c.fillStyle = felt[1];                         // the bed between the jaws, in the cushion's shade
    for (const t of throats) { c.beginPath(); t.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); }
    // metal covers at the pockets
    const covers = [[-F + 20, -F + 20, 0], [W / 2, -F + 20, 1], [W + F - 20, -F + 20, 2], [-F + 20, H + F - 20, 3], [W / 2, H + F - 20, 4], [W + F - 20, H + F - 20, 5]];
    for (const [x, y, i] of covers) {
      const side = i === 1 || i === 4;
      const g = c.createLinearGradient(x - 120, y - 120, x + 120, y + 120);
      g.addColorStop(0, fr[5][0]); g.addColorStop(0.5, fr[5][1]); g.addColorStop(1, fr[5][2]);
      c.fillStyle = g;
      if (side) rr(c, x - 130, i === 1 ? -F + 6 : H + 30, 260, F - 36, 26);
      else rr(c, i % 3 === 0 ? -F + 6 : W + 6, i < 3 ? -F + 6 : H + 6, F - 12, F - 12, 50);
      c.fill();
    }
    for (const P of POCKETS) {
      const g = c.createRadialGradient(P.x, P.y, 4, P.x, P.y, P.r + 14);
      g.addColorStop(0, '#000'); g.addColorStop(0.8, '#070707'); g.addColorStop(1, '#2a2a2a');
      c.fillStyle = g; c.beginPath(); c.arc(P.x, P.y, P.r + 12, 0, Math.PI * 2); c.fill();
    }
    v.bg = off;
  }

  // ---------------------------------------------------------------- balls and the cue
  function drawBall(c, n, x, y, style) {
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(x + 7, y + 9, R * 0.98, R * 0.9, 0, 0, Math.PI * 2); c.fill();
    const col = ballCol(n, style), stripe = style !== 'uk' && n > 8;
    c.save(); c.beginPath(); c.arc(x, y, R, 0, Math.PI * 2); c.clip();
    c.fillStyle = stripe ? '#f4f1e8' : col; c.fillRect(x - R, y - R, 2 * R, 2 * R);
    if (stripe) { c.fillStyle = col; c.fillRect(x - R, y - R * 0.55, 2 * R, R * 1.1); }
    const g = c.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.1, x, y, R * 1.05);
    g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
    c.fillStyle = g; c.fillRect(x - R, y - R, 2 * R, 2 * R);
    c.restore();
    if (n > 0 && style !== 'uk') {
      c.fillStyle = '#fbfaf4'; c.beginPath(); c.arc(x, y, R * 0.47, 0, Math.PI * 2); c.fill();
      c.save(); c.translate(x, y); if (v.portrait) c.rotate(Math.PI / 2);
      c.fillStyle = '#111'; c.font = `700 ${R * (n > 9 ? 0.62 : 0.7)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(n), 0, 1.5); c.restore();
    }
    // a thin dark rim: a red ball stays clear on the red cloth
    c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, R - 1.5, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(x - R * 0.38, y - R * 0.42, R * 0.2, R * 0.13, -0.6, 0, Math.PI * 2); c.fill();
  }
  function drawCue(c, x, y, ux, uy, pull, look) {
    const K = CUE[look] || CUE.classic;
    c.save(); c.translate(x, y); c.rotate(Math.atan2(uy, ux) + Math.PI);
    const start = R + 10 + pull, L = 1450, w0 = 6.5, w1 = 15;
    const at = d => w0 + (w1 - w0) * (d / L);
    const part = (a, b, fill) => { c.fillStyle = fill; c.beginPath(); c.moveTo(start + a, -at(a)); c.lineTo(start + b, -at(b)); c.lineTo(start + b, at(b)); c.lineTo(start + a, at(a)); c.closePath(); c.fill(); };
    const shade = (w, [a, b, d]) => { const g = c.createLinearGradient(0, -w, 0, w); g.addColorStop(0, a); g.addColorStop(0.5, b); g.addColorStop(1, d); return g; };
    c.fillStyle = 'rgba(0,0,0,.28)'; c.save(); c.translate(10, 14); part(0, L, 'rgba(0,0,0,.28)'); c.restore();
    part(0, 9, K[0]);                                              // tip
    part(9, 30, '#f3f1ea');                                        // ferrule
    part(30, 760, shade(10, K[1]));                                // shaft
    part(760, 780, K[2]); part(780, 786, '#222');                  // joint
    const fa = shade(14, K[3]);
    part(786, 1080, fa);                                           // forearm
    c.fillStyle = K[4];                                            // inlaid points
    for (const sgn of [-1, 1]) { c.beginPath(); c.moveTo(start + 1080, sgn * at(1080) * 0.9); c.lineTo(start + 900, 0); c.lineTo(start + 1080, sgn * at(1080) * 0.2); c.closePath(); c.fill(); }
    part(1080, 1300, K[5]);                                        // wrap
    c.strokeStyle = K[6]; c.lineWidth = 2;
    for (let d = 1090; d < 1300; d += 14) { c.beginPath(); c.moveTo(start + d, -at(d)); c.lineTo(start + d + 7, at(d)); c.stroke(); }
    part(1300, 1440, fa); part(1440, L, '#0d0d0d');               // butt and bumper
    c.restore();
  }

  // ---------------------------------------------------------------- aiming help: where the cue ball meets something
  function traceAim(balls, cx, cy, ux, uy) {
    let best = { t: Infinity, ball: null };
    for (const b of balls) {
      if (b.n === 0 || b.in) continue;
      const fx = cx - b.x, fy = cy - b.y, bq = fx * ux + fy * uy, cq = fx * fx + fy * fy - 4 * R * R, disc = bq * bq - cq;
      if (disc < 0) continue;
      const t = -bq - Math.sqrt(disc);
      if (t > 0 && t < best.t) best = { t, ball: b };
    }
    // the cushions (the nose lines, less a ball)
    for (const [t, ok] of [[(R - cx) / ux, ux < 0], [(W - R - cx) / ux, ux > 0], [(R - cy) / uy, uy < 0], [(H - R - cy) / uy, uy > 0]]) if (ok && t > 0 && t < best.t) best = { t, ball: null };
    return best;
  }

  // ---------------------------------------------------------------- drawing a frame
  function draw(balls) {
    if (!layout()) return;
    if (!v.bg) drawTable();
    const c = ctx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height); c.drawImage(v.bg, 0, 0);
    setT(c);
    const st = v.s && v.s.st, style = st ? st.style : 'us';
    const live = !v.anim && st && !st.over && env.canPlay();
    if (live && st.bih) {                                          // where the cue ball may go
      c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(0, 0, st.bih === 'kitchen' ? HEAD_X : W, H);
    }
    if (live && targetOf(st, st.turn) === 'eight' && !st.any8) {             // the called pocket
      const P = AIM[v.call >= 0 ? v.call : 0];
      if (v.call >= 0) { c.strokeStyle = '#fbbf24'; c.lineWidth = 8; c.beginPath(); c.arc(P.x, P.y, 62, 0, Math.PI * 2); c.stroke(); }
    }
    for (const b of balls) if (!b.in && b.n !== 0) drawBall(c, b.n, b.x, b.y, style);
    const cue = balls.find(b => b.n === 0);
    if (cue && !cue.in) {
      drawBall(c, 0, cue.x, cue.y, style);
      if (live && st.bih) { c.strokeStyle = canPlace(st, cue.x, cue.y) ? 'rgba(255,255,255,.8)' : '#f87171'; c.lineWidth = 4; c.setLineDash([10, 8]); c.beginPath(); c.arc(cue.x, cue.y, R + 10, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
      if (live && !v.placing) {
        const { x: ux, y: uy } = v.aim, tr = traceAim(balls, cue.x, cue.y, ux, uy);
        const gx = cue.x + ux * tr.t, gy = cue.y + uy * tr.t;
        c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 3; c.setLineDash([14, 12]);
        c.beginPath(); c.moveTo(cue.x + ux * R, cue.y + uy * R); c.lineTo(gx, gy); c.stroke(); c.setLineDash([]);
        // the paths (where the cue ball meets a ball, where each goes): unless the inviter chose a game without them
        if (st.guide !== 'off') c.strokeStyle = 'rgba(255,255,255,.75)', c.lineWidth = 3, c.beginPath(), c.arc(gx, gy, R, 0, Math.PI * 2), c.stroke();
        if (tr.ball && st.guide !== 'off') {
          const nx = tr.ball.x - gx, ny = tr.ball.y - gy, nl = Math.sqrt(nx * nx + ny * ny) || 1;
          c.strokeStyle = 'rgba(251,191,36,.9)'; c.lineWidth = 4; c.beginPath(); c.moveTo(tr.ball.x, tr.ball.y); c.lineTo(tr.ball.x + nx / nl * 260, tr.ball.y + ny / nl * 260); c.stroke();
          const tx = ux - nx / nl * (ux * nx / nl + uy * ny / nl), ty = uy - ny / nl * (ux * nx / nl + uy * ny / nl), tl = Math.sqrt(tx * tx + ty * ty);
          if (tl > 0.05) { c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 3; c.beginPath(); c.moveTo(gx, gy); c.lineTo(gx + tx / tl * 160, gy + ty / tl * 160); c.stroke(); }
        }
        drawCue(c, cue.x, cue.y, ux, uy, 20 + v.power * 3.2, cueOf(st.turn));
      }
    }
    // the other player's turn: their cue, faded, where they aim and as far back as they pull (their cue ball where
    // they hold it, when it is in hand)
    // before they move it, their cue rests where the turn would aim: always there, always faded, so it is clear whose turn it is
    const g = v.ghost && st && v.ghost.n === st.n ? v.ghost : { x: v.aim.x, y: v.aim.y, p: 0, call: -1 };
    let shown = live && cue && !cue.in && !v.placing ? 'mine:' + cueOf(st.turn) : '';
    if (!live && st && !st.over && !v.anim && !v.queue.length && st.turn !== env.mySeat()) {
      const gx = cue && !cue.in ? cue.x : null, gy = cue && !cue.in ? cue.y : null;
      if (gx != null) {
        shown = 'theirs:' + cueOf(st.turn);
        c.save(); c.globalAlpha = 0.35;
        c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 3; c.setLineDash([14, 12]);
        c.beginPath(); c.moveTo(gx + g.x * R, gy + g.y * R); c.lineTo(gx + g.x * 700, gy + g.y * 700); c.stroke(); c.setLineDash([]);
        c.globalAlpha = 0.45;
        drawCue(c, gx, gy, g.x, g.y, 20 + g.p * 3.2, cueOf(st.turn));
        if (g.call >= 0 && g.call < AIM.length) { const P = AIM[g.call]; c.strokeStyle = '#fbbf24'; c.lineWidth = 8; c.beginPath(); c.arc(P.x, P.y, 62, 0, Math.PI * 2); c.stroke(); }
        c.restore();
      }
    }
    canvas.dataset.cue = shown;                                    // which cue is on the table (and whose): for the tests
  }

  // ---------------------------------------------------------------- playing a shot out
  function runQueue() {
    if (v.anim || !v.queue.length) return;
    const job = v.queue.shift();
    if (job.m.timeout) {                     // the time ran out: nothing moves, only the turn and the notice
      v.shown = job.to; afterShot(job.to);
      if (v.queue.length) runQueue(); else { resetAim(); redraw(); idle(); }
      return;
    }
    const r = simulate(job.from, shotOf(job.m), true);
    if (env.sound()) knock('cue', 300 + job.m.p * 30);              // the tip on the cue ball
    const start = performance.now(); let si = 0;
    v.anim = { r };
    const step = now => {
      const t = Math.max(0, (now - start) / 1000), fi = Math.min(r.frames.length - 1, Math.floor(t * 100));   // the first frame may carry an earlier time
      const f = r.frames[fi];
      draw(job.from.map((b, i) => ({ n: b.n, x: f[2 * i], y: f[2 * i + 1], in: Number.isNaN(f[2 * i]) })));
      while (si < r.sounds.length && r.sounds[si].t <= t) { if (env.sound()) knock(r.sounds[si].k, r.sounds[si].v); si++; }
      if (fi < r.frames.length - 1) { requestAnimationFrame(step); return; }
      v.anim = null; v.shown = job.to;
      afterShot(job.to);
      if (v.queue.length) runQueue(); else { resetAim(); redraw(); idle(); }
    };
    requestAnimationFrame(step);
  }
  function afterShot(st) {
    const L = T(), l = st.last; if (!l) return;
    let msg = '';
    if (l.respot) msg = L.respot;
    if (l.foul) msg = L.fouls[l.foul] + (st.over ? '' : ' — ' + L.ballInHandFor(env.nameOf(st.turn)));
    else if (l.assigned) msg = (env.mySeat() === l.p ? L.assigned(groupName(st, l.assigned)) : '');
    if (msg) { v.msg = msg; v.msgUntil = Date.now() + 4500; }
    if (st.over) return;                          // the end of the round has its own card
    if (l.foul) {
      const w = L.why, f = l.foul;
      const why = f === 'wrongfirst' ? (l.first === 8 ? w.wrongEight : l.target === 'eight' ? w.wrongNotEight : w.wrongGroup) : w[f];
      tell('foul', L.foul + (l.p === env.mySeat() ? '' : ' — ' + env.nameOf(l.p)), [why, (st.two ? (st.bih === 'kitchen' ? L.penaltyTwoKitchen : L.penaltyTwo) : st.bih === 'kitchen' ? L.penaltyKitchen : L.penalty)(env.nameOf(st.turn))], rulesLink(st));
    } else if (st.turn !== l.p && l.pocketed && l.pocketed.length && st.grp[l.p]) {
      // potted only the other group's balls: no foul, but the turn passes
      const mineIn = l.pocketed.some(b => groupOf(b.n) === st.grp[l.p]);
      if (!mineIn && l.pocketed.some(b => b.n !== 0 && b.n !== 8)) tell('info', L.theirBall, [L.theirBallWhy(env.nameOf(st.turn))]);
    }
  }
  const groupName = (st, g) => { const L = T(); return st.style === 'uk' ? (g === 's' ? L.reds : L.yellows) : g === 's' ? L.solids : L.stripes; };

  // ---------------------------------------------------------------- input
  function resetAim() {
    const st = v.s && v.s.st; if (!st) return;
    v.power = 0; v.spin = { x: 0, y: 0 }; v.callSet = false; v.call = -1; v.locked = false;
    v.place = st.bih ? defaultSpot(st) : null;
    const cue = curBalls().find(b => b.n === 0);
    // aim at the head of the rack for the break, else at the nearest ball that may be hit
    const tgt = targetOf(st, st.turn), ok = n => tgt === 'open' ? n !== 0 && n !== 8 : tgt === 'eight' ? n === 8 : groupOf(n) === tgt;
    let best = null;
    for (const b of st.b) if (!b.in && b.n && (st.brk || ok(b.n))) { const d = (b.x - cue.x) ** 2 + (b.y - cue.y) ** 2; if (!best || d < best.d) best = { b, d }; }
    if (best) { const dx = best.b.x - cue.x, dy = best.b.y - cue.y, l = Math.sqrt(dx * dx + dy * dy) || 1; v.aim = { x: dx / l, y: dy / l }; }
    autoCall();
  }
  function autoCall() {                            // the pocket nearest to where the 8 would go
    const st = v.s && v.s.st;
    if (!st || v.callSet || st.any8 || targetOf(st, st.turn) !== 'eight') return;
    const balls = curBalls(), cue = balls.find(b => b.n === 0), tr = traceAim(balls, cue.x, cue.y, v.aim.x, v.aim.y);
    const e = st.b.find(b => b.n === 8);
    let dx = v.aim.x, dy = v.aim.y;
    if (tr.ball && tr.ball.n === 8) { dx = e.x - (cue.x + v.aim.x * tr.t); dy = e.y - (cue.y + v.aim.y * tr.t); }
    let best = 0, bv = -Infinity;
    AIM.forEach((P, i) => { const px = P.x - e.x, py = P.y - e.y, l = Math.sqrt(px * px + py * py), c2 = (px * dx + py * dy) / (l * Math.sqrt(dx * dx + dy * dy) || 1); if (c2 > bv) { bv = c2; best = i; } });
    v.call = best;
  }
  const curBalls = () => {
    const st = v.s.st;
    return st.b.map(b => b.n === 0 && st.bih && v.place ? { ...b, x: v.place.x, y: v.place.y, in: false } : b);
  };
  const ready = () => v.s && v.s.st && !v.s.st.over && !v.anim && !v.queue.length && env.canPlay();

  let drag = null, mouseUsed = false;
  canvas.addEventListener('pointerover', e => { if (e.pointerType === 'mouse' && !mouseUsed) { mouseUsed = true; if (v.s) paintInfo(); } });
  canvas.addEventListener('pointerdown', e => {
    if (!ready()) return;
    const p = toWorld(e), st = v.s.st, cue = curBalls().find(b => b.n === 0);
    // a pocket, when shooting at the 8: call it
    if (targetOf(st, st.turn) === 'eight' && !st.any8) {
      const k = AIM.findIndex(P => (P.x - p.x) ** 2 + (P.y - p.y) ** 2 < 110 * 110);
      if (k >= 0) { v.call = k; v.callSet = true; redraw(); return; }
    }
    const mouse = e.pointerType === 'mouse';
    if (st.bih && (p.x - cue.x) ** 2 + (p.y - cue.y) ** 2 < (R * 3) ** 2) { drag = 'place'; v.placing = true; canvas.setPointerCapture(e.pointerId); move(p); return; }
    // the player takes hold of the cue, in one of two ways, and both do the same: moving sideways turns it, moving back
    // pulls it (letting go shoots), and pushing it forward again goes back to turning — all without lifting
    //  - by the stick itself, behind the cue ball: it turns with the hand, like a lever
    //  - anywhere else (in front): a finger aims at once where it touches (the mouse already aims by moving), and a
    //    click without moving fixes the cue for the mouse (another click frees it)
    const qx = p.x - cue.x, qy = p.y - cue.y, along = -(qx * v.aim.x + qy * v.aim.y), across = Math.abs(qx * v.aim.y - qy * v.aim.x);
    const grip = along > R && along < 1500 && across < Math.max(45, (mouse ? 22 : 32) / v.k);
    if (!grip && !mouse) move(p);
    drag = 'press';
    v.hold = { grip, mouse, cx: e.clientX, cy: e.clientY, x: p.x, y: p.y, aim: { ...v.aim }, keep: { ...v.aim }, last: p, turned: false };
    canvas.setPointerCapture(e.pointerId);
  });
  const alongOf = p => { const cue = curBalls().find(b => b.n === 0); return -((p.x - cue.x) * v.aim.x + (p.y - cue.y) * v.aim.y); };
  /** The cue turns around the cue ball by as much as the hand did since the last move. */
  function turnWith(p) {
    const H = v.hold, cue = curBalls().find(b => b.n === 0);
    const ax = H.last.x - cue.x, ay = H.last.y - cue.y, bx = p.x - cue.x, by = p.y - cue.y;
    H.last = p;
    if (ax * ax + ay * ay < 4 * R * R || bx * bx + by * by < 4 * R * R) return;      // over the ball itself: no direction to speak of
    turnAim(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  }
  const anchor = p => Object.assign(v.hold, { x: p.x, y: p.y, aim: { ...v.aim }, keep: { ...v.aim }, turned: true });
  function holdMove(p, e) {
    const H = v.hold;
    if (drag === 'press' && Math.hypot(e.clientX - H.cx, e.clientY - H.cy) < 8) return;
    const dx = p.x - H.x, dy = p.y - H.y, back = -(dx * H.aim.x + dy * H.aim.y), across = Math.abs(dx * H.aim.y - dy * H.aim.x);
    // back, along the cue: pulling it. Once it has been turned, only a clear move back counts, and from zero, so that
    // a hand drifting while it aims does not shoot
    if (back * v.k > (H.turned ? 26 : 5) && back > across * (H.turned ? 2 : 0.7)) {
      v.aim = { ...H.keep }; drag = 'pull';             // the aim as it was just before the hand went back
      v.pull0 = alongOf(H.turned ? p : { x: H.x, y: H.y });
      autoCall(); redraw(); return;
    }
    if (H.mouse && v.locked && !H.grip) return;          // a fixed cue turns only when held by the stick itself
    drag = 'turn'; turnWith(p);
    if (back * v.k <= 4) H.keep = { ...v.aim };
    if (Math.hypot(dx, dy) * v.k > 10 && (across > back * 0.5 || back < 0)) anchor(p);
  }
  canvas.addEventListener('pointermove', e => {
    if (!ready()) return;
    if (!drag && (e.pointerType !== 'mouse' || v.locked)) return;
    const p = toWorld(e);
    if (drag === 'press' || drag === 'turn') { holdMove(p, e); return; }
    if (drag === 'pull') {
      const far = (alongOf(p) - v.pull0) * v.k;
      v.power = Math.max(0, Math.min(100, Math.round(far / 170 * 100)));
      if (far < -10) { drag = 'turn'; v.hold.last = p; anchor(p); }       // pushed forward again: back to turning it
      paintControls(); redraw(); return;
    }
    move(p);
  });
  const up = () => {
    const H = v.hold;
    if (drag === 'press') {
      drag = null;
      if (H.mouse && !H.grip) { if (v.locked) v.locked = false; else { move({ x: H.x, y: H.y }); v.locked = true; } paintInfo(); }
      redraw(); return;
    }
    if (drag === 'pull' && v.power >= (H.turned ? 4 : 2)) { drag = null; shoot(); return; }
    if (drag === 'pull' || drag === 'turn') {
      drag = null; v.power = 0;
      if (H.mouse && H.grip) v.locked = true;            // turned by the stick: it stays there, and does not jump to the mouse
      paintControls(); redraw(); return;
    }
    if (drag === 'place') { v.placing = false; } drag = null; redraw();
  };
  canvas.addEventListener('pointerup', up);
  // the system took the touch away (a notification, a gesture): that is not letting go, nothing is shot
  canvas.addEventListener('pointercancel', () => { v.power = 0; v.placing = false; drag = null; paintControls(); redraw(); });
  function move(p) {
    const st = v.s.st;
    if (drag === 'place') {
      const x = Math.max(R, Math.min((st.bih === 'kitchen' ? HEAD_X : W - R), p.x)), y = Math.max(R, Math.min(H - R, p.y));
      v.place = { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
    } else {
      const cue = curBalls().find(b => b.n === 0), dx = p.x - cue.x, dy = p.y - cue.y, l = Math.sqrt(dx * dx + dy * dy);
      if (l > R) v.aim = { x: dx / l, y: dy / l };
      autoCall();
    }
    redraw();
  }
  const turnAim = a => { const c = Math.cos(a), s = Math.sin(a); v.aim = { x: v.aim.x * c - v.aim.y * s, y: v.aim.x * s + v.aim.y * c }; autoCall(); redraw(); };
  let hold = null;
  for (const [b, dir] of [[fineL, -1], [fineR, 1]]) {
    b.addEventListener('pointerdown', () => { if (!ready()) return; turnAim(dir * 0.0025 * (v.portrait ? -1 : 1)); let n = 0; hold = setInterval(() => { n++; turnAim(dir * (n > 15 ? 0.008 : 0.0025) * (v.portrait ? -1 : 1)); }, 60); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearInterval(hold));
  }
  // power: pull the bar, let go to shoot
  const setPower = e => {
    const r = powerBar.getBoundingClientRect(), vert = r.height > r.width;
    const f = vert ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    v.power = Math.max(0, Math.min(100, Math.round((vert ? f : (getComputedStyle(powerBar).direction === 'rtl' ? 1 - f : f)) * 100)));
    paintControls(); redraw();
  };
  powerBar.addEventListener('pointerdown', e => { if (!ready()) return; v.dragPower = true; powerBar.setPointerCapture(e.pointerId); setPower(e); });
  powerBar.addEventListener('pointermove', e => { if (v.dragPower) setPower(e); });
  powerBar.addEventListener('pointerup', () => { if (!v.dragPower) return; v.dragPower = false; if (v.power >= 2) shoot(); else { v.power = 0; paintControls(); redraw(); } });
  powerBar.addEventListener('pointercancel', () => { v.dragPower = false; v.power = 0; paintControls(); redraw(); });
  shootBtn.addEventListener('click', () => { if (!ready()) return; if (!v.power) v.power = 45; shoot(); });
  // spin: where the cue strikes the cue ball
  const setSpin = e => {
    const r = spinPad.getBoundingClientRect(); let x = ((e.clientX - r.left) / r.width - 0.5) * 2, y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    const l = Math.sqrt(x * x + y * y); if (l > 0.8) { x *= 0.8 / l; y *= 0.8 / l; }
    v.spin = { x, y }; paintControls();
  };
  let spinDrag = false;
  spinPad.addEventListener('pointerdown', e => { if (!ready()) return; spinDrag = true; spinPad.setPointerCapture(e.pointerId); setSpin(e); });
  spinPad.addEventListener('pointermove', e => { if (spinDrag) setSpin(e); });
  spinPad.addEventListener('pointerup', () => { spinDrag = false; });
  spinPad.addEventListener('dblclick', () => { v.spin = { x: 0, y: 0 }; paintControls(); });
  canvas.addEventListener('wheel', e => { if (!ready()) return; e.preventDefault(); turnAim((e.deltaY > 0 ? 1 : -1) * (e.shiftKey ? 0.01 : 0.002)); }, { passive: false });

  function shoot() {
    const st = v.s.st;
    const p = Math.max(1, Math.min(100, v.power));
    const m = { dx: Math.round(v.aim.x * 1e6), dy: Math.round(v.aim.y * 1e6), p, sx: Math.round(v.spin.x * 50 / 0.8 * 0.8), sy: Math.round(-v.spin.y * 50 / 0.8 * 0.8) };
    if (m.sx * m.sx + m.sy * m.sy > 2500) { m.sx = Math.trunc(m.sx * 0.99); m.sy = Math.trunc(m.sy * 0.99); }
    if (!m.dx && !m.dy) return;
    if (st.bih) { if (!v.place || !canPlace(st, v.place.x, v.place.y)) { flash(T().inHand); return; } m.cx = v.place.x; m.cy = v.place.y; }
    if (targetOf(st, st.turn) === 'eight' && !st.any8) { if (v.call < 0) { flash(T().callPocket); return; } m.call = v.call; }
    v.power = 0; paintControls();
    env.play(m);
  }
  const flash = text => { v.msg = text; v.msgUntil = Date.now() + 3000; redraw(); };

  function paintControls() {
    powerBar.firstChild.style.setProperty('--p', v.power + '%');
    powerBar.lastChild.textContent = T().power + (v.power ? ' ' + v.power + '%' : '');
    powerBar.setAttribute('aria-valuenow', String(v.power));
    spinPad.firstChild.style.left = 50 + v.spin.x * 50 + '%'; spinPad.firstChild.style.top = 50 + v.spin.y * 50 + '%';
    spinPad.title = T().spin;
  }

  // ---------------------------------------------------------------- what is shown around the table
  function paintInfo() {
    el.dataset.busy = v.anim || v.queue.length ? '1' : '';          // a shot still rolling on screen
    const L = T(), st = v.s.st, me = env.mySeat();
    if (rotBtn) rotBtn.title = L.rotate;
    const chip = seat => {
      const g = st.grp[seat], left = g ? st.b.filter(b => !b.in && groupOf(b.n) === g).length : null;
      const dots = g ? st.b.filter(b => groupOf(b.n) === g).map(b => h('i', { class: 'pb' + (b.n > 8 && st.style !== 'uk' ? ' st' : '') + (b.in ? ' in' : ''), css: { '--c': ballCol(b.n, st.style) } })) : [];
      const tl = st.turn === seat ? clockLeft() : null;
      let clk = null;
      if (tl !== null) { clk = h('em', { class: 'pclock', role: 'timer', 'aria-label': L.clockLeft(Math.ceil(tl)) }, h('span')); ring(clk, tl, st.clock); }
      return h('div', { class: 'pchip' + (st.turn === seat && !st.over ? ' turn' : '') }, h('b', { text: env.nameOf(seat) }), clk,
        h('small', { text: (g ? (left ? groupName(st, g) : L.onEight) : L.open) + (st.turn === seat && !st.over && st.extra ? ' · ' + L.twoShots : st.turn === seat && !st.over && st.last && st.last.second ? ' · ' + L.secondShot : '') }), h('span', { class: 'pdots' }, dots));
    };
    info.replaceChildren(chip(0), chip(1));
    let line = '';
    if (Date.now() < v.msgUntil) line = v.msg;
    else if (!st.over && env.canPlay() && !v.anim) line = st.bih ? (st.bih === 'kitchen' ? L.inKitchen : L.inHand) : targetOf(st, st.turn) === 'eight' ? (st.any8 ? L.anyPocket : L.callPocket) : el.closest('.side') ? L.pullShort : mouseUsed ? L.pullMouse : L.pull;
    if (line && v.locked && !st.over && env.canPlay() && !v.anim) line = L.locked + ' · ' + line;
    else if (line && !v.locked && mouseUsed && !st.over && env.canPlay() && !v.anim && !st.bih) line = L.clickLock + ' · ' + line;
    if (!tipsOn() && Date.now() >= v.msgUntil && !st.bih && targetOf(st, st.turn) !== 'eight') line = v.locked ? '🔒' : '';
    tipsBtn.classList.toggle('off', !tipsOn()); tipsBtn.title = tipsOn() ? L.tipsOff : L.tipsOn; tipsBtn.setAttribute('aria-pressed', String(tipsOn()));
    note.textContent = line;
    const mine = !st.over && env.canPlay() && !v.anim;
    controls.classList.toggle('off', !mine);
    shootBtn.textContent = L.shoot; powerBar.lastChild.textContent = L.power + (v.power ? ' ' + v.power + '%' : '');
    fineL.title = fineR.title = L.fine;
  }
  function redraw() {
    if (!v.s) return;
    if (!v.anim) draw(curBalls());
    paintInfo();
    if (env.sendAim && ready()) aimSoon();
  }
  // this player's aim, power, cue ball in hand and called pocket go to the other side (at most ~8 times a second)
  let aimTimer = 0, aimLast = '';
  function aimSoon() {
    if (aimTimer) return;
    aimTimer = setTimeout(() => {
      aimTimer = 0;
      const st = v.s && v.s.st;
      if (!ready() || !st) return;
      const o = { n: st.n, x: Math.round(v.aim.x * 1e4) / 1e4, y: Math.round(v.aim.y * 1e4) / 1e4, p: Math.round(v.power), call: v.call >= 0 ? v.call : -1 };
      if (st.bih && v.place) { o.px = Math.round(v.place.x); o.py = Math.round(v.place.y); }
      const k = JSON.stringify(o);
      if (k !== aimLast) { aimLast = k; env.sendAim(o); }
    }, 120);
  }

  new ResizeObserver(() => { v.bg = null; if (!v.anim) redraw(); }).observe(el);
  setInterval(() => { if (v.msg && Date.now() > v.msgUntil && v.msgUntil) { v.msgUntil = 0; v.msg = ''; if (v.s) paintInfo(); } }, 500);
  // the shot clock: counted from when the turn shows on this screen (after the last shot has rolled out); this
  // device says "time" for its own player only, the other side just shows the count
  const clockLeft = () => {
    const st = v.s && v.s.st;
    if (!st || !st.clock || st.over || v.anim || v.queue.length) return null;
    if (v.clockN !== st.n || v.clockG !== v.key) { v.clockN = st.n; v.clockG = v.key; v.clockAt = Date.now(); v.clockSent = false; }
    return Math.max(0, st.clock - (Date.now() - v.clockAt) / 1000);
  };
  // the ring empties as the time goes, the seconds left in the middle
  const ring = (el, left, total) => { el.style.setProperty('--f', String(Math.max(0, left / total))); el.firstChild.textContent = String(Math.ceil(left)); el.classList.toggle('hurry', left <= 5); };
  setInterval(() => {
    const st = v.s && v.s.st, left = clockLeft();
    if (left === null) return;
    const el = info.querySelector('.pclock');
    if (el) ring(el, left, st.clock); else paintInfo();
    if (left === 0 && !v.clockSent && env.canPlay()) { v.clockSent = true; v.power = 0; drag = null; env.play({ timeout: 1 }); }
  }, 100);

  // waiting for the balls to stop (the end of a round is told only once its last shot has been seen)
  let idlers = [];
  const idle = () => { const f = idlers; idlers = []; f.forEach(fn => { try { fn(); } catch (e) {} }); };

  return {
    el,
    /** A shot still rolling on screen (or waiting its turn to roll). */
    busy: () => !!(v.anim || v.queue.length),
    /** fn once nothing rolls any more. */
    onIdle(fn) { if (!v.anim && !v.queue.length) fn(); else idlers.push(fn); },
    /** The other player's aim, as they move it (see aimSoon); drawn faded on this side. */
    ghost(o) {
      const st = v.s && v.s.st;
      const num = (x, a, b) => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b;
      if (!st || !o || o.n !== st.n || !num(o.x, -1.01, 1.01) || !num(o.y, -1.01, 1.01) || !num(o.p, 0, 100)) return;
      const l = Math.sqrt(o.x * o.x + o.y * o.y); if (l < 0.5) return;
      const g = { n: o.n, x: o.x / l, y: o.y / l, p: o.p, call: Number.isInteger(o.call) ? o.call : -1 };
      if (num(o.px, 0, W) && num(o.py, 0, H)) { g.px = o.px; g.py = o.py; }
      v.ghost = g;
      if (st.bih && g.px != null && st.turn !== env.mySeat()) v.place = { x: g.px, y: g.py };   // their cue ball, where they hold it
      if (!v.anim && !v.queue.length) draw(curBalls());
    },
    update(s) {
      const key = s.gid + '/' + s.round;
      const st = s.st;
      if (key !== v.key) { v.key = key; v.queue = []; v.anim = null; v.shown = st; v.s = s; v.bg = null; resetAim(); paintControls(); redraw(); return; }
      const prev = v.queue.length ? v.queue[v.queue.length - 1].to : v.shown;
      v.s = s;
      if (prev && st.n === prev.n + 1 && st.last && st.last.m) {
        // the balls as they were, the cue ball where it was put
        const from = prev.b.map(b => b.n === 0 && prev.bih ? { ...b, x: st.last.m.cx, y: st.last.m.cy, in: false } : { ...b });
        v.queue.push({ from, m: st.last.m, to: st });
        runQueue();
      } else if (!prev || st.n !== prev.n) { v.queue = []; v.shown = st; if (!v.anim) resetAim(); }
      if (!v.anim && !v.queue.length) redraw(); else paintInfo();
    },
  };
}

function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
