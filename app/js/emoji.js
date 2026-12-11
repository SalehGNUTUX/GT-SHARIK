// Emojis: the panel under the message box, and messages made only of emojis (1–3), shown large and animated.
// The pictures are the device's own emoji font: nothing is bundled or fetched. The animations are CSS only.

const CATS = [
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
  const show = k => {
    const list = k === 'recent' ? recent() : BY[k];
    grid.replaceChildren(...(list.length ? list.map(e => h('button', { class: 'emo', type: 'button', text: e, title: e,
      onclick: () => { remember(e); onPick(e); } })) : [h('p', { class: 'emohint', text: labels.hint })]));
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.cat === k);
    grid.scrollTop = 0;
  };
  for (const [k, ic] of CATS) tabs.append(h('button', { type: 'button', class: 'emotab', 'data-cat': k, title: labels[k] || k, 'aria-label': labels[k] || k, text: ic, onclick: () => show(k) }));
  const panel = h('div', { class: 'emopanel', id: 'emopanel' }, tabs, grid);
  show(recent().length ? 'recent' : 'faces');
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
