// The promotional clip: seek(t) draws the moment t, always the same, so that the pictures can be made in any order.
const FA = {}, $ = (q, e = document) => e.querySelector(q);
const el = (cls, html = '', css = {}) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; Object.assign(e.style, css); return e; };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, p) => a + (b - a) * p;
const out = p => 1 - Math.pow(1 - clamp(p), 4), back = p => { p = clamp(p); const c = 1.4; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); }, io = p => { p = clamp(p); return p * p * (3 - 2 * p); };
const IC = {
  lock: '<svg viewBox="0 0 24 24"><path d="M6 10V7a6 6 0 0 1 12 0v3h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1zm3 0h6V7a3 3 0 0 0-6 0z"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><path d="M12 2a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4zM5 11h2v1a5 5 0 0 0 10 0v-1h2v1a7 7 0 0 1-6 6.9V22h-2v-3.1A7 7 0 0 1 5 12z"/></svg>',
  ear: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 1 9 9v7a2 2 0 0 1-2 2h-3v-8h3v-1a7 7 0 0 0-14 0v1h3v8H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 9-9z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M4 5.5v13c0 1 1 1.600 1.900 1l10.200-6.500c.8-.5.8-1.500 0-2L5.900 4.500C5 4 4 4.500 4 5.500zM18 5h2.500v14H18z"/></svg>',
  group: '<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM1 20c0-4 3-7 8-7s8 3 8 7v1H1zm17.500 1H23v-1c0-3-2-5.500-6-5.500 1.500 1.500 2 3.500 1.500 6.500z"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.500V9h5.500z"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><path d="M6.600 2.500 9.500 3l1.500 5-2.500 2a13 13 0 0 0 5.500 5.500l2-2.500 5 1.500.5 2.900c.2 2-1.500 3.600-3.500 3.600C9.500 21 3 14.500 3 6c0-2 1.600-3.700 3.600-3.500z"/></svg>',
  user: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18-1.400 1.400L15 17.800V21H4c0-4 2-6.500 5.500-7.300L1.600 4.400zM12 3a4.500 4.500 0 0 1 2.500 8.200L8.300 5A4.500 4.500 0 0 1 12 3z"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="M8.500 6 10 7.500 5.500 12l4.500 4.500L8.500 18l-6-6zm7 0 6 6-6 6-1.500-1.500 4.500-4.500L14 7.500z"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M12 2 1.500 11.500h3V21h15v-9.500h3zm0 9a6 6 0 0 1 4.300 1.800l-1.400 1.400a4 4 0 0 0-5.800 0l-1.400-1.400A6 6 0 0 1 12 11zm0 4.500a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400z"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.900 6h-2.900a15 15 0 0 0-1.400-3.500A8 8 0 0 1 18.900 8zM12 4c.8 1.100 1.500 2.500 1.900 4h-3.800c.4-1.500 1.100-2.900 1.900-4zM4.300 14a8 8 0 0 1 0-4h3.300a17 17 0 0 0 0 4zm.8 2H8a15 15 0 0 0 1.400 3.500A8 8 0 0 1 5.100 16zM8 8H5.100a8 8 0 0 1 4.300-3.500A15 15 0 0 0 8 8zm4 12c-.8-1.100-1.500-2.500-1.900-4h3.800c-.4 1.500-1.100 2.900-1.900 4zm2.300-6H9.700a15 15 0 0 1 0-4h4.600a15 15 0 0 1 0 4zm.3 5.500A15 15 0 0 0 16 16h2.900a8 8 0 0 1-4.300 3.500zM16.400 14a17 17 0 0 0 0-4h3.300a8 8 0 0 1 0 4z"/></svg>' };
let META = {}; const waits = [], EN = document.documentElement.lang === 'en', dirX = EN ? -1 : 1;
// what each scene says: the title, a line under it, the same in English (Arabic clip only), and the points
const ALL = { ar: {
  intro: ['عائلتك قريبة منك، في البيت وبعيداً عنه', '', 'Your family close to you, at home and away'],
  hero: ['على حاسوبك، وعلى هاتفك', '', 'One messenger for your computer and your phone'],
  pair: ['إضافة آمنة برمز من 6 أرقام', 'بلا حسابات ولا رقم هاتف: الرمز نفسه على الجهازين', 'No accounts, no phone number: the same code on both'],
  chat: ['محادثات حيّة', 'رسائل وصور وتفاعلات تصل في لحظتها', 'Messages, photos and reactions, the moment they are sent'],
  voice: ['رسائل صوتية<br>كما تريدها', '', 'Voice messages, your way', ['تنقية الصوت من ضجيج المكان', 'استمع إليها قبل إرسالها', 'تتوالى وحدها حتى الأخيرة']],
  call: ['مكالمات صوت وفيديو', 'مشفّرة من طرف إلى طرف', 'Voice and video calls, encrypted end to end'],
  group: ['العائلة كلها<br>في مكان واحد', '', 'The whole family in one place', ['مجموعات وقنوات', 'ملفات بلا حدّ للحجم', 'مكالمة جماعية على شبكة البيت']],
  games: ['إحدى عشرة لعبة تجمعكم', 'العبوا معاً من بعيد، أو تحدَّ الحاسوب', 'Eleven games: together, or against the computer'],
  anywhere: ['نسختان، والاختيار لك', '', 'Two editions: choose yours', [['المحلية', 'على شبكة البيت وحدها،<br>وتعمل حتى إن انقطع الإنترنت', 'Local: your home network, even offline'], ['الشاملة', 'في البيت، ومع من تحب أينما كان،<br>عبر الإنترنت بمفتاح الجهاز', 'Global: at home, and from anywhere']]],
  privacy: ['خصوصيتك أولاً', '', 'Your privacy comes first', ['تشفير من طرف إلى طرف', 'بلا حسابات ولا خوادم', 'قفل بكلمة مرور أو نقش أو بصمة', 'شيفرته مفتوحة للجميع']],
  looks: ['على ذوقك', 'داكن وفاتح، عربي وإنجليزي', 'Dark or light, Arabic or English'],
  outro: ['حمّله مجاناً لعائلتك', 'لينكس وأندرويد · برنامج حر مفتوح المصدر', 'Free and open source, for Linux and Android'],
}, en: {
  intro: ['Your family close to you, at home and away', '', ''],
  hero: ['On your computer, and on your phone', '', 'One messenger for the whole family'],
  pair: ['Add each other safely with a 6-digit code', 'No accounts, no phone number: the same code on both devices', ''],
  chat: ['Chats that feel alive', 'Messages, photos and reactions, the moment they are sent', ''],
  voice: ['Voice messages,<br>your way', '', '', ['Clean sound, less background noise', 'Listen before you send', 'The next one plays by itself']],
  call: ['Voice and video calls', 'Encrypted end to end', ''],
  group: ['The whole family<br>in one place', '', '', ['Groups and channels', 'Files with no size limit', 'Group calls on the home network']],
  games: ['Eleven games to share', 'Play together from afar, or take on the computer', ''],
  anywhere: ['Two editions: the choice is yours', '', '', [['Local', 'On your home network alone,<br>even when the internet is down', ''], ['Global', 'At home, and with loved ones anywhere,<br>over the internet', '']]],
  privacy: ['Your privacy<br>comes first', '', '', ['End-to-end encryption', 'No accounts, no servers', 'Lock: password, pattern or fingerprint', 'Open source for everyone']],
  looks: ['Make it yours', 'Dark or light, English or Arabic', ''],
  outro: ['Free for your whole family', 'Linux and Android · Free and open source', ''],
} }, TX = ALL[EN ? 'en' : 'ar'];

/** A device playing one clip. map: [moment in the scene, moment in the clip], the latter in ms, or a named one ('sent+300'). */
class Device {
  constructor(kind, name, map, w, x, y) {
    this.m = META[name]; if (!this.m) throw new Error('no clip ' + name); this.name = name; this.kind = kind; this.w = w; if (EN) x = 1920 - x - w; this.x = x; this.y = y;
    const m = this.m, pad = kind === 'pc' ? 16 : 13, h = Math.round((w - 2 * pad) * m.h / m.w);
    this.map = map.map(([t, c]) => { if (typeof c === 'number') return [t, c]; const [, n, d] = /^(\w+)([+-]\d+)?$/.exec(c); if (!(n in m.marks)) throw new Error(`${name}: no moment ${n}`); return [t, m.marks[n] + (+d || 0)]; });
    this.e = el('dev ' + kind, `<div class="case"><div class="scr" style="height:${h}px"><div class="view"><img><div class="tap"></div>${kind === 'pc' ? '<div class="cur"><svg viewBox="0 0 24 32"><path d="M2 2v24l6-6 4 10 5-2-4-10h9z" fill="#fff" stroke="#0a1f44" stroke-width="2"/></svg></div>' : ''}</div></div></div>${kind === 'pc' ? '<div class="stand"></div><div class="foot"></div>' : ''}`, { width: w + 'px', left: x + 'px', top: y + 'px' });
    this.img = $('img', this.e); this.tap = $('.tap', this.e); this.cur = $('.cur', this.e); this.view = $('.view', this.e); this.sw = w - 2 * pad; this.sh = h;
  }
  clock(t) { const a = this.map; if (t <= a[0][0]) return a[0][1]; for (let i = 1; i < a.length; i++) if (t <= a[i][0]) return lerp(a[i - 1][1], a[i][1], (t - a[i - 1][0]) / (a[i][0] - a[i - 1][0])); return a.at(-1)[1]; }
  draw(t) {
    const c = this.clock(t), f = this.m.frames; let n = f[0][1]; for (const [ft, k] of f) { if (ft > c) break; n = k; }
    const src = `../clips/${this.name}/${String(n).padStart(4, '0')}.jpg`; if (this.src !== src) { this.src = src; this.img.src = src; waits.push(this.img.decode()); }
    const tap = this.m.taps.filter(p => c >= p[0] && c < p[0] + 520).at(-1); this.tap.style.opacity = 0;
    if (tap) { const p = (c - tap[0]) / 520; Object.assign(this.tap.style, { left: tap[1] * this.sw + 'px', top: tap[2] * this.sh + 'px', opacity: 1 - p, transform: `scale(${lerp(.35, 1.25, out(p))})` }); }
    if (this.cur) { let x = .6, y = .72; for (const p of this.m.taps) { if (c >= p[0]) { x = p[1]; y = p[2]; } else { const q = io((c - (p[0] - 800)) / 750); x = lerp(x, p[1], q); y = lerp(y, p[2], q); break; } } Object.assign(this.cur.style, { left: x * this.sw + 'px', top: y * this.sh + 'px', display: this.m.taps.length ? '' : 'none' }); }
  }
  /** Closer to what happens on the screen: [moment, how close, across, down] (across and down: 0 to 1, as in the Arabic film). */
  look(t, keys) {
    let a = keys[0], b = a, p = 1; for (const k of keys) { if (t >= k[0]) { a = b = k; } else { b = k; p = io((t - (k[0] - 1)) / 1); break; } }
    const [z, x, y] = [1, 2, 3].map(i => lerp(a[i], b[i], b === a ? 1 : p)), fx = EN ? 1 - x : x, ox = clamp(this.sw / 2 - fx * this.sw * z, this.sw * (1 - z), 0), oy = clamp(this.sh / 2 - y * this.sh * z, this.sh * (1 - z), 0);
    this.view.style.transform = `translate(${ox}px, ${oy}px) scale(${z})`;
  }
  /** from: where it comes from; a slow drift keeps it alive */
  place(t, len, o = {}) {
    const p = out((t - (o.at || 0)) / 1.1), s = (o.s || 1) * lerp(.9, 1, p) * (1 + .02 * t / len), d = Math.sin(t * .9 + (o.ph || 0)) * 5;
    this.e.style.transform = `perspective(2200px) translate(${lerp((o.dx || 0) * dirX, 0, p)}px, ${lerp(o.dy || 0, 0, p) + d}px) rotateY(${lerp((o.ry0 ?? 0) * dirX, (o.ry || 0) * dirX, p)}deg) scale(${s})`; this.e.style.opacity = clamp((t - (o.at || 0)) / .35); this.draw(t);
  }
}
/** Words that rise one after the other. */
const rise = (nodes, t, at = .15, step = .16) => nodes.forEach((n, i) => { const p = out((t - at - i * step) / .8); n.style.opacity = p; n.style.transform = `translateY(${lerp(46, 0, p)}px)` + (n.classList.contains('rule') ? ` scaleX(${p})` : ''); });
const title = ([ar, sub, en], y = 46) => { const e = el('abs center', `<h1>${ar}</h1>${sub ? `<div class="ar">${sub}</div>` : ''}${en ? `<div class="en">${en}</div>` : ''}`, { top: y + (en ? 0 : 22) + 'px' }); return e; };
const side = ([ar, , en, pts], ics, y) => el('abs side', `<h1>${ar}</h1><div class="rule"></div>${en ? `<div class="en">${en}</div>` : ''}${pts.map((s, i) => `<div class="pt"><i>${IC[ics[i]]}</i><span>${s}</span></div>`).join('')}`, { top: y + 'px' });

const SCENES = {
  intro(s) {
    const l = el('abs center', '<img class="logo" src="../docs/logo.png">', { top: '150px' }), a = el('abs center', `<h1 style="font-size:66px">${TX.intro[0]}</h1><div class="en">${TX.intro[2]}</div>`, { top: '690px' }); s.append(l, a);
    return t => { const p = back(t / .9); l.style.transform = `scale(${lerp(.4, 1, p) * (1 + t * .008)})`; l.style.opacity = clamp(t / .4); rise([...a.children], t, .9); };
  },
  hero(s) {
    const h = title(TX.hero, 40), c = el('abs center chips', '<span class="chip">Linux</span><span class="chip">Android</span>', { top: '222px' });
    const pc = new Device('pc', 'chat-pc', [[0, 'end']], 1000, 300, 320), ph = new Device('ph', 'chat-ph', [[0, 'end']], 318, 1330, 330); s.append(pc.e, ph.e, h, c); pc.m.taps.length && (pc.cur.style.visibility = 'hidden');
    return (t, L) => { pc.place(t, L, { dx: -500, ry0: 28, ry: 7 }); ph.place(t, L, { dx: 500, at: .35, ry0: -28, ry: -7, ph: 2 }); rise([...h.children, ...c.children], t); };
  },
  pair(s) {
    const h = title(TX.pair, 34), m = [[0, 0], [1.2, 'list+600'], [3.2, 'code'], [6.6, 'code+2200'], [8.2, 'paired'], [9.6, 'end']];
    const pc = new Device('pc', 'pair-pc', m, 1000, 260, 318), ph = new Device('ph', 'pair-ph', m, 318, 1350, 330); s.append(pc.e, ph.e, h);
    return (t, L) => { pc.place(t, L, { dy: 500 }); pc.look(t, [[0, 1, .5, .5], [2.4, 1.75, .5, .5], [7.2, 1.75, .5, .5], [8.6, 1, .5, .5]]); ph.place(t, L, { dy: 500, at: .2, ph: 2 }); rise([...h.children], t); };
  },
  chat(s) {
    const h = title(TX.chat, 34), m = [[0, 0], [.9, 'type'], [3.8, 'sent'], [5, 'react+900'], [6.4, 'photo'], [7.2, 'photo+1300'], [8.8, 'sent2'], [9.6, 'end']];
    const ph = new Device('ph', 'chat-ph', m, 318, 250, 330), pc = new Device('pc', 'chat-pc', m, 1000, 650, 318); s.append(pc.e, ph.e, h);
    return (t, L) => { pc.place(t, L, { dx: 500 }); pc.look(t, [[0, 1, .5, .5], [1.6, 1.5, .33, .78], [3.8, 1.5, .33, .78], [5, 1.42, .33, .4], [9.6, 1.42, .33, .55]]); ph.place(t, L, { dx: -500, at: .2, ph: 2 }); rise([...h.children], t); };
  },
  voice(s) {
    const h = side(TX.voice, ['mic', 'ear', 'next'], 210);
    const a = new Device('ph', 'voice-ph', [[0, 0], [1, 'play'], [7, 'third'], [9.6, 'third+2600']], 400, 130, 100), b = new Device('ph', 'sheet-ph', [[0, 0], [1.3, 'hold'], [1.8, 'sheet'], [3.5, 'off'], [4.3, 'off+1300'], [5.2, 'rec'], [7, 'rec+2600'], [7.7, 'draft'], [9.1, 'sent'], [9.6, 'sent+500']], 400, 600, 100); s.append(a.e, b.e, h);
    return (t, L) => { a.place(t, L, { dy: 600 }); b.place(t, L, { dy: -600, at: .25, ph: 2 }); rise([...h.children], t, .3, .22); };
  },
  call(s) {
    const h = title(TX.call, 34), m = [[0, 0], [.9, 'ring'], [2.1, 'ring+1500'], [2.9, 'ring+2080'], [2.91, 'live+100'], [7.2, 'live+4200']];
    const pc = new Device('pc', 'call-pc', m, 1000, 260, 318), ph = new Device('ph', 'call-ph', m, 318, 1350, 330); s.append(pc.e, ph.e, h);
    return (t, L) => { pc.place(t, L, { dx: -500, ry0: 20 }); pc.cur.style.visibility = t > 2 ? 'hidden' : ''; ph.place(t, L, { dx: 500, at: .2, ry0: -20, ph: 2 }); rise([...h.children], t); };
  },
  group(s) {
    const h = side(TX.group, ['group', 'file', 'phone'], 210), pc = new Device('pc', 'group-pc', [[0, 0], [2.6, 'talk'], [3.4, 'file'], [6.2, 'done'], [7.2, 'end']], 1000, 70, 190); s.append(pc.e, h);
    return (t, L) => { pc.place(t, L, { dx: -600, ry0: 25, ry: 5 }); pc.look(t, [[0, 1, .5, .5], [2, 1.42, .34, .62], [7.2, 1.42, .34, .68]]); rise([...h.children], t, .3, .2); };
  },
  games(s) {
    const h = title(TX.games, 34), pc = new Device('pc', 'pool-pc', [[0, 0], [2.6, 'pull'], [3.6, 'shot'], [9.6, 'shot+6000']], 1000, 650, 318), ph = new Device('ph', 'chess-ph', [[0, 0], [9, 'end']], 318, 250, 330); s.append(pc.e, ph.e, h);
    return (t, L) => { pc.place(t, L, { dy: 500 }); pc.look(t, [[0, 1, .5, .5], [2, 1.5, .5, .5]]); ph.place(t, L, { dy: 500, at: .2, ph: 2 }); rise([...h.children], t); };
  },
  anywhere(s) {
    const h = title(TX.anywhere, 90), [a, b] = TX.anywhere[3].map(([n, d, e], i) => el('abs card' + (i ? ' gold' : ''), `${i ? IC.globe : IC.home}<h2>${n}</h2><p>${d}</p>${e ? `<div class="en" style="text-align:center">${e}</div>` : ''}`, { [!!i === EN ? 'right' : 'left']: '230px', top: '340px' })); s.append(h, a, b);
    return t => { rise([...h.children], t); for (const [e, at, d] of [[a, .5, 1], [b, 1.1, -1]]) { const p = back((t - at) / .9); e.style.opacity = clamp((t - at) / .3); e.style.transform = `translate(${lerp(260 * d * dirX, 0, p)}px, ${Math.sin(t * 1.1 + at * 3) * 6}px)`; $('svg', e).style.transform = `scale(${1 + .05 * Math.sin(t * 2.6 + at)})`; } };
  },
  privacy(s) {
    const h = side(TX.privacy, ['lock', 'user', 'phone', 'code'], 170), ph = new Device('ph', 'lock-ph', [[0, 0], [1.2, 'locked'], [1.8, 'locked+1200'], [5, 'open'], [7.2, 'end']], 410, 380, 92); s.append(ph.e, h); h.querySelectorAll('.pt i')[2].innerHTML = IC.lock;
    return (t, L) => { ph.place(t, L, { dx: -500, ry0: 30, ry: 8 }); rise([...h.children], t, .3, .3); };
  },
  looks(s) {
    const h = title(TX.looks, 34), pc = new Device('pc', 'looks-pc', [[0, 0], [1.2, 'light'], [2.4, 'english'], [3.6, 'dark'], [4.8, 'end']], 1000, 460, 318); s.append(pc.e, h);
    return (t, L) => { pc.place(t, L, { dy: 500 }); rise([...h.children], t); };
  },
  outro(s) {
    const l = el('abs center', '<img class="logo" src="../docs/logo.png" style="width:400px;height:400px;border-radius:82px">', { top: '80px' }), a = el('abs center', `<h1 style="font-size:64px">${TX.outro[0]}</h1><div class="ar">${TX.outro[1]}</div><div class="en">${TX.outro[2]}</div>`, { top: '520px' }), u = el('abs center', '<span class="url">salehgnutux.github.io/GT-SHARIK</span>', { top: '850px' }); s.append(l, a, u);
    return (t, L) => { const p = back(t / .9); l.style.transform = `scale(${lerp(.5, 1, p) * (1 + t * .006)})`; l.style.opacity = clamp(t / .4); rise([...a.children], t, .6, .25); const q = back((t - 1.7) / .8); u.style.opacity = clamp((t - 1.7) / .3); u.style.transform = `scale(${lerp(.6, 1, q) * (1 + .018 * Math.sin(t * 3.2))})`; s.style.opacity = 1 - clamp((t - (L - 1)) / .9); };
  },
};

let parts = [], total = 0;
window.setup = async (meta, tl) => {
  META = meta; let at = 0;
  for (const [id, bars] of tl.scenes) { const s = el('scene'); $('#stage').append(s); const len = bars * tl.bar; parts.push({ id, at, len, s, up: SCENES[id](s) }); at += len; }
  total = at; await document.fonts.ready; await Promise.all(['700 74px "Noto Kufi Arabic"', '400 34px "Noto Kufi Arabic"', '600 28px "Noto Sans"', '700 74px "Noto Sans"'].map(f => document.fonts.load(f, 'شارك Sharik')));
  if (!document.fonts.check('700 74px "Noto Kufi Arabic"', 'شارك')) throw new Error('the Arabic font is not there');
  await Promise.all([...document.querySelectorAll('.logo')].map(i => i.decode())); return total;
};
function backdrop(t) {
  const x = $('#bg').getContext('2d'), g = x.createLinearGradient(0, 0, 1920, 1080); g.addColorStop(0, '#04102a'); g.addColorStop(.55, '#08235a'); g.addColorStop(1, '#061330'); x.fillStyle = g; x.fillRect(0, 0, 1920, 1080);
  const glow = (cx, cy, r, c) => { const q = x.createRadialGradient(cx, cy, 0, cx, cy, r); q.addColorStop(0, c); q.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = q; x.fillRect(0, 0, 1920, 1080); };
  glow(480 + 260 * Math.sin(t * .17), 260 + 120 * Math.cos(t * .21), 820, 'rgba(29,111,216,.42)'); glow(1500 + 220 * Math.cos(t * .13), 860 + 110 * Math.sin(t * .19), 760, 'rgba(14,165,233,.28)'); glow(1650 + 120 * Math.sin(t * .11), 120, 520, 'rgba(251,191,36,.10)');
  x.lineWidth = 2; for (let k = 0; k < 5; k++) { x.beginPath(); for (let i = 0; i <= 1920; i += 24) { const y = 820 + k * 34 + Math.sin(i * .0032 + t * (.5 + k * .06) + k) * (70 - k * 8) + Math.sin(i * .0011 - t * .3) * 60; i ? x.lineTo(i, y) : x.moveTo(i, y); } x.strokeStyle = `rgba(86,180,255,${.20 - k * .03})`; x.stroke(); }
  for (let i = 0; i < 46; i++) { const r = n => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); }; const y = 1100 - ((r(1) * 1180 + t * (14 + r(2) * 30)) % 1180), a = .12 + .3 * r(3) * (.6 + .4 * Math.sin(t * 2 + i)); x.fillStyle = i % 6 ? `rgba(150,210,255,${a})` : `rgba(255,205,90,${a})`; x.beginPath(); x.arc(r(4) * 1920 + Math.sin(t * .4 + i) * 22, y, 1.5 + r(5) * 3.2, 0, 7); x.fill(); }
}
window.seek = async t => {
  waits.length = 0; backdrop(t);
  for (const p of parts) {
    const lt = t - p.at, last = p === parts.at(-1), on = lt >= 0 && lt < p.len; p.s.style.visibility = on ? 'visible' : 'hidden'; if (!on) continue;
    p.s.style.opacity = last ? clamp(lt / .3) : Math.min(clamp(lt / .3), clamp((p.len - lt) / .32)); p.s.style.transform = last ? '' : `scale(${1 + .05 * io((lt - p.len + .4) / .4)})`; p.up(lt, p.len);
  }
  await Promise.all(waits); await new Promise(r => requestAnimationFrame(() => r()));
};
