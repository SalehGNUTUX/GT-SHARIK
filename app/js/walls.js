// Chat wallpapers: ready ones drawn by the app's own style sheet (a colour and a pattern), or a photo of the user's.
// One for all the chats, and another for any chat on its own. Kept on this device only; nobody else is told.
import * as S from './store.js';

/** name → [colour, pattern, scene at the foot], drawn in app.css (.wallp) for the dark and the light look. */
export const WALLS = {
  doodle: ['sea', 'doodle'], deep: ['deep', '', 'deep'], medina: ['night', 'stars', 'medina'], desert: ['sand', '', 'dunes'], zellij: ['teal', 'zellij'], net: ['indigo', 'net'],
  green: ['green', 'doodle'], sunset: ['sunset', '', 'peaks'], aurora: ['aurora', 'stars', 'peaks'], waves: ['teal', 'waves'], rose: ['rose', 'hearts'], dots: ['grey', 'dots'], ink: ['ink', ''],
};
const MAX_SIDE = 1920, DIM = 25;
const pc = (v, max) => Math.min(max, Math.max(0, Number(v) || 0));
const clean = w => { const tone = w && typeof w === 'object' && { dim: pc(w.dim, 80), blur: pc(w.blur, 100) }; return !tone ? null : w.img ? { img: String(w.img), ...tone } : Object.hasOwn(WALLS, w.w) ? { w: w.w, ...tone } : null; };

/** A chosen file as a picture. Android hands it over through the gallery, whose first answer may fail: read whole, and again. */
async function decode(file) {
  for (let i = 0; ; i++) {
    try { return await createImageBitmap(new Blob([await file.arrayBuffer()], { type: file.type })); }
    catch (e) { if (i === 3) throw e; await new Promise(r => setTimeout(r, 150 * (i + 1))); }
  }
}

export class Walls {
  constructor() { this.all = null; this.by = {}; this.urls = new Map(); }
  async load(known) {
    const k = (await S.kv.get('walls').catch(() => null)) || {};
    this.all = clean(k.all);
    for (const [id, w] of Object.entries(k.by || {})) {
      if (known(id)) { const c = clean(w); if (c) this.by[id] = c; }
      else if (w && w.img) await S.blobs.del(w.img).catch(() => {});          // the chat is gone: its photo too
    }
  }
  _save() { return S.kv.set('walls', { all: this.all, by: this.by }); }
  /** What this place has of its own (chat null: all the chats). */
  own(chat) { return (chat ? this.by[chat] : this.all) || null; }
  of(chat) { return this.by[chat] || this.all; }
  custom() { return Object.keys(this.by).length; }

  async set(chat, w) {
    const old = this.own(chat), nu = clean(w);
    if (chat) { if (nu) this.by[chat] = nu; else delete this.by[chat]; } else this.all = nu;
    await this._save();
    if (old && old.img && (!nu || nu.img !== old.img)) { this._drop(old.img); await S.blobs.del(old.img).catch(() => {}); }
  }
  async clearOwn() { for (const id of Object.keys(this.by)) await this.set(id, null); }
  /** A photo of the user's: made no larger than a screen needs, which also leaves its place and date out. */
  async photo(chat, file) {
    const bmp = await decode(file), k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    const b = await new Promise((res, rej) => c.toBlob(x => x ? res(x) : rej(new Error('image')), 'image/jpeg', .86));
    const key = 'wall:' + (chat || 'all') + ':' + Date.now();
    await S.blobs.put(key, b);
    await this.set(chat, { img: key, dim: DIM, blur: 0 });
  }
  _drop(key) { const u = this.urls.get(key); if (u) { URL.revokeObjectURL(u); this.urls.delete(key); } }
  async _url(key) {
    if (!this.urls.has(key)) { const b = await S.blobs.get(key).catch(() => null); if (!b) return null; if (!this.urls.has(key)) this.urls.set(key, URL.createObjectURL(b)); }
    return this.urls.get(key);
  }
  /** The wallpaper as an element that fills what holds it. w: { w: a ready one, dim, blur } | { img, dim, blur } | null (the app's own look) */
  node(w) {
    const el = document.createElement('div');
    el.className = 'wallp'; el.setAttribute('aria-hidden', 'true');
    if (w && w.img) {
      el.dataset.c = 'img';
      this._url(w.img).then(u => { if (u) el.style.backgroundImage = `url("${u}")`; });
    } else if (w) { const [c, p, f] = WALLS[w.w]; el.dataset.c = c; if (p) el.dataset.p = p; if (f) el.dataset.s = f; }
    el.appendChild(document.createElement('i'));
    if (w) this.tone(el, w);
    return el;
  }
  /** How dark and how blurred it is, in percent. */
  tone(el, w) {
    el.style.setProperty('--dim', String(pc(w.dim, 80) / 100)); el.style.setProperty('--b', String(pc(w.blur, 100)));
    el.classList.toggle('blurred', pc(w.blur, 100) > 0);
  }
}
