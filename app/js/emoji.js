// Emojis: the panel under the message box, and messages made only of emojis (1–3), shown large and animated.
// The pictures are the device's own emoji font, or (2.5.2) one of the sets the app carries (app/vendor/emoji): nothing
// is fetched. Only the look on this device changes: a message carries the emoji itself, seen in the other side's set.
// The animations are CSS only.

/**
 * The emoji sets: the device's own, and (2.5.4) four that truly look apart: Twemoji, Fluent (flat), OpenMoji in colour
 * (drawn with outlines) and OpenMoji in lines. 2.5.2's Noto in colour looked like the phone's own and its three line
 * weights alike: they are gone, and whoever chose one finds the nearest (OLD_SET).
 */
export const EMOJI_SETS = ['system', 'tw', 'fluent', 'open', 'line'];
export const SET_FONT = { system: '', tw: 'SharikEmojiTw', fluent: 'SharikEmojiFluent', open: 'SharikEmojiOpen', line: 'SharikEmojiLine' };
export const OLD_SET = { noto: 'fluent', thin: 'line', mono: 'line', bold: 'line' };
const setOf = k => OLD_SET[k] || k;
export const currentSet = () => EMOJI_SETS.includes(setOf(localStorage.getItem('sharik.emoji'))) ? setOf(localStorage.getItem('sharik.emoji')) : 'system';
/** An element drawn in a set's font (the favourites keep the set each was chosen in). */
export function inSet(el, set) { const f = SET_FONT[set]; if (f) el.style.setProperty('font-family', `'${f}', system-ui, sans-serif`); return el; }

// favourites (2.5.2): from any set, kept with it; the first tab of the panel once there is one
const FAV = 'sharik.emoji.fav', FAV_MAX = 64;
export function favourites() {
  try { return JSON.parse(localStorage.getItem(FAV) || '[]').filter(x => x && typeof x.e === 'string' && x.e.length <= 32).map(x => ({ e: x.e, s: setOf(x.s) })).filter(x => EMOJI_SETS.includes(x.s)).slice(0, FAV_MAX); } catch (e) { return []; }
}
const isFav = e => favourites().some(x => x.e === e);
/** Adds the emoji in the set used now, or takes it away. → true when it is a favourite now */
export function toggleFavourite(e, set = currentSet()) {
  const all = favourites(), had = all.some(x => x.e === e);
  const next = had ? all.filter(x => x.e !== e) : [{ e, s: set }, ...all].slice(0, FAV_MAX);
  localStorage.setItem(FAV, JSON.stringify(next));
  return !had;
}

const CATS = [
  ['fav', '⭐', []],
  ['recent', '🕘', []],
  ['faces', '😀', '😀 😃 😄 😁 😆 😅 😂 🤣 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾'],
  ['hands', '👍', '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 🫶 👀 👂 👃 🧠 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 👪 👨‍👩‍👧 👨‍👩‍👦 👨‍👩‍👧‍👦 🧕 🤵 👰 🤰 🤱 👼 🎅 🧑‍🎓 🧑‍🏫 🧑‍⚕️ 🧑‍🍳 🧑‍💻 🧑‍🔧'],
  ['hearts', '❤️', '❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 💔 ❤️‍🔥 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💌 💋 💯 💢 💥 💫 💦 💨 🕳️ 💬 💭 💤 ✨ 🌟 ⭐ 🔥 🎉 🎊 🎈 🎁 🏆 🥇 🎯 ✅ ❌ ❓ ❗ ‼️ ⚠️ 🔔 🎵 🎶'],
  ['nature', '🌸', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🐙 🐠 🐟 🐬 🐳 🦈 🐊 🐘 🐪 🐫 🦒 🐑 🐐 🐈 🐕 🌵 🌲 🌳 🌴 🌱 🌿 🍀 🍁 🍂 🌷 🌹 🌺 🌸 🌼 🌻 🌞 🌝 🌙 🌎 ⭐ ☀️ ⛅ 🌧️ ⛈️ ❄️ ☃️ 🌈 🌊'],
  ['food', '🍉', '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🍆 🥔 🥕 🌽 🌶️ 🥒 🥬 🧅 🧄 🍞 🥐 🥖 🧀 🥚 🍳 🥞 🍗 🍖 🍔 🍟 🍕 🥪 🌮 🥗 🍝 🍜 🍲 🍛 🍚 🍰 🎂 🧁 🍩 🍪 🍫 🍬 🍭 🍯 🥛 ☕ 🍵 🧃 🧋 🍽️'],
  ['activity', '⚽', '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥅 ⛳ 🏹 🎣 🥊 🛹 ⛸️ 🎿 🏊 🚴 🧗 🏆 🎮 🕹️ 🎲 ♟️ 🧩 🎨 🎬 🎤 🎧 🎹 🥁 🎷 🎺 🎸 📚 📖 ✏️ 📝 💡 📷 📱 💻 ⏰ 🏠 🏡 🕌 🚗 🚕 🚌 🚲 ✈️ 🚀 ⛵ 🚂 🌍 🎒 🎓 💼 🛒 🧸'],
];
const BY = Object.fromEntries(CATS.map(([k, , s]) => [k, typeof s === 'string' ? s.split(' ') : s]));
const RECENT = 'sharik.emoji.recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]').slice(0, 32); } catch (e) { return []; } };
function remember(e) { localStorage.setItem(RECENT, JSON.stringify([e, ...recent().filter(x => x !== e)].slice(0, 32))); }

/**
 * The panel. `onPick(emoji)` is called for each tap; `labels` = { recent, faces, … , hint }.
 */
export function emojiPanel(h, onPick, labels) {
  const grid = h('div', { class: 'emogrid', role: 'listbox' });
  const tabs = h('div', { class: 'emotabs', role: 'tablist' });
  let cur = '';
  // a long press (or the right button) on an emoji: a favourite, or not any more (2.5.2); a tap picks it as before
  const emoBtn = (e, set) => {
    const b = h('button', { class: 'emo' + (isFav(e) ? ' fav' : ''), type: 'button', text: e, title: e, 'data-e': e });
    if (set) inSet(b, set);
    let timer = null, held = false, x0 = 0, y0 = 0;
    const hold = () => { held = true; timer = null; const on = toggleFavourite(e, set || currentSet()); if (labels.note) labels.note(on ? labels.favAdded : labels.favRemoved); if (cur === 'fav') show('fav'); else b.classList.toggle('fav', on); };
    b.addEventListener('pointerdown', ev => { held = false; x0 = ev.clientX; y0 = ev.clientY; clearTimeout(timer); timer = setTimeout(hold, 500); });
    b.addEventListener('pointermove', ev => { if (timer && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) { clearTimeout(timer); timer = null; } });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => { clearTimeout(timer); timer = null; });
    b.addEventListener('contextmenu', ev => { ev.preventDefault(); if (!held) hold(); });
    b.addEventListener('click', () => { if (held) { held = false; return; } remember(e); onPick(e); });
    return b;
  };
  const show = k => {
    cur = k;
    const list = k === 'fav' ? favourites() : (k === 'recent' ? recent() : BY[k]).map(e => ({ e }));
    grid.replaceChildren(...(list.length ? list.map(x => emoBtn(x.e, x.s)) : [h('p', { class: 'emohint', text: k === 'fav' ? labels.favHint : labels.hint })]));
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.cat === k);
    grid.scrollTop = 0;
  };
  for (const [k, ic] of CATS) tabs.append(h('button', { type: 'button', class: 'emotab', 'data-cat': k, title: labels[k] || k, 'aria-label': labels[k] || k, text: ic, onclick: () => show(k) }));
  const panel = h('div', { class: 'emopanel', id: 'emopanel' }, tabs, grid);
  show(favourites().length ? 'fav' : recent().length ? 'recent' : 'faces');
  return panel;
}

// ---------------------------------------------------------------- big animated emojis
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const PICT = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

/** The emojis of a message made only of emojis (1 to 3), or null. */
export function onlyEmojis(text) {
  const s = (text || '').trim();
  if (!s || s.length > 40 || !seg) return null;
  const out = [];
  for (const { segment } of seg.segment(s)) {
    if (/^\s+$/.test(segment)) continue;
    if (!PICT.test(segment) || /\p{L}/u.test(segment)) return null;
    out.push(segment);
    if (out.length > 3) return null;
  }
  return out.length ? out : null;
}

/** One emoji and nothing else (a reaction, which comes from the other device): no letters, no marks piled on it. */
export function isEmoji(e) {
  return typeof e === 'string' && e.length > 0 && e.length <= 32 && PICT.test(e) && /^[\p{Extended_Pictographic}\p{Emoji_Component}]+$/u.test(e) && (!seg || [...seg.segment(e)].length === 1);
}

// which animation suits which emoji
const ANIM = [
  ['beat', '❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 ❤️‍🔥 💕 💞 💓 💗 💖 💘 💝 💟 ❣️ 🥰 😍 😘 🫶'],
  ['laugh', '😂 🤣 😆 😹 😅 😁 😄 😃 😀'],
  ['wave', '👋 🤚 🖐️ ✋'],
  ['flame', '🔥 ✨ 🌟 ⭐ 💫 💥'],
  ['party', '🎉 🎊 🥳 🎈 🎁 🏆 🥇'],
  ['clap', '👏 🙌 🙏 👍 👎 👌 🤝 💪 ✌️ 🤞'],
  ['cry', '😢 😭 🥺 😿 💔 😞 😔'],
  ['angry', '😡 😠 🤬 😤 👿 💢'],
  ['shock', '😱 😮 😲 🤯 😳 🙀 😨'],
  ['sleep', '😴 💤 🥱 😪'],
  ['spin', '🌍 🌎 🌏 ⚽ 🏀 🎾 🎱 🌀 🍕 🍩'],
];
const bare = e => e.replace(/[\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, '');
const ANIM_OF = new Map(ANIM.flatMap(([a, s]) => s.split(' ').flatMap(e => [[e, a], [bare(e), a]])));
export const animOf = e => ANIM_OF.get(e) || ANIM_OF.get(bare(e)) || 'bounce';   // without the variation and skin-tone marks

/** The large animated emojis of a bubble: they play when shown and again on a tap. */
export function bigEmojis(h, list) {
  const box = h('div', { class: 'bigemo n' + list.length, dir: 'ltr' },
    ...list.map((e, i) => h('span', { class: 'be a-' + animOf(e), text: e, css: { 'animation-delay': (i * .15) + 's' } })));
  box.addEventListener('click', () => {
    for (const s of box.children) { s.classList.remove('play'); void s.offsetWidth; s.classList.add('play'); }
  });
  return box;
}
