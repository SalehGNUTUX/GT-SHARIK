// Built-in pictures ("av:0".."av:11"), drawn here as SVG so nothing is fetched. Custom photos are small JPEG data URLs.
const SKIN = ['#f1c7a3', '#d9a27a', '#b47a55', '#8a5a3c'];
const BG = ['#1e88e5', '#0ea5e9', '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#22c55e', '#0b3b7a', '#f97316', '#06b6d4', '#64748b'];

const PEOPLE = [
  { bg: 0, skin: 0, hair: 'short', hc: '#3b2416', shirt: '#0b3b7a' },                       // man
  { bg: 6, skin: 1, hair: 'hijab', hc: '#be185d', shirt: '#9d174d' },                        // woman (hijab)
  { bg: 3, skin: 0, hair: 'long', hc: '#5b3a1e', shirt: '#b45309' },                         // woman
  { bg: 7, skin: 2, hair: 'short', hc: '#111827', shirt: '#166534', beard: true },           // man with beard
  { bg: 11, skin: 1, hair: 'bald', hc: '#e5e7eb', shirt: '#334155', beard: true, glasses: true }, // grandpa
  { bg: 5, skin: 0, hair: 'hijab', hc: '#e5e7eb', shirt: '#6d28d9', glasses: true },         // grandma
  { bg: 1, skin: 3, hair: 'kid', hc: '#111827', shirt: '#0369a1' },                          // boy
  { bg: 4, skin: 1, hair: 'pigtails', hc: '#7c2d12', shirt: '#be123c' },                     // girl
  { bg: 10, skin: 2, hair: 'long', hc: '#1f2937', shirt: '#0e7490', glasses: true },         // woman with glasses
  { bg: 9, skin: 3, hair: 'short', hc: '#0f172a', shirt: '#9a3412' },                        // young man
];

function person(p) {
  const skin = SKIN[p.skin];
  let s = `<rect width="100" height="100" fill="${BG[p.bg]}"/>`;
  if (p.hair === 'long') s += `<path d="M28 46C28 22 72 22 72 46L74 78H26Z" fill="${p.hc}"/>`;
  if (p.hair === 'hijab') s += `<circle cx="50" cy="47" r="25" fill="${p.hc}"/><path d="M14 100C16 74 30 64 50 64S84 74 86 100Z" fill="${p.hc}"/>`;
  else s += `<path d="M16 100C16 78 32 68 50 68S84 78 84 100Z" fill="${p.shirt}"/><rect x="44" y="58" width="12" height="12" rx="4" fill="${skin}"/>`;
  if (p.hair === 'pigtails') s += `<circle cx="29" cy="40" r="8" fill="${p.hc}"/><circle cx="71" cy="40" r="8" fill="${p.hc}"/>`;
  s += `<circle cx="50" cy="45" r="${p.hair === 'hijab' ? 17 : 19}" fill="${skin}"/>`;
  if (p.hair === 'short') s += `<path d="M31 44C30 27 42 22 51 22C63 22 71 29 69 44C66 35 58 31 50 31C42 31 35 35 31 44Z" fill="${p.hc}"/>`;
  if (p.hair === 'long' || p.hair === 'pigtails') s += `<path d="M31 45C30 27 42 23 51 23C63 23 71 30 69 45C65 34 57 30 50 30C42 30 35 35 31 45Z" fill="${p.hc}"/>`;
  if (p.hair === 'kid') s += `<path d="M32 40C32 26 44 23 51 23C61 23 69 28 68 40C62 33 56 37 50 32C45 37 38 33 32 40Z" fill="${p.hc}"/>`;
  if (p.hair === 'bald') s += `<path d="M31 46C31 40 33 37 35 36L35 46ZM69 46C69 40 67 37 65 36L65 46Z" fill="${p.hc}"/>`;
  if (p.beard) s += `<path d="M32 46C32 66 44 66 50 66S68 66 68 46C64 57 58 58 50 58S36 57 32 46Z" fill="${p.hc}"/>`;
  s += `<circle cx="43" cy="45" r="2.3" fill="#1f2937"/><circle cx="57" cy="45" r="2.3" fill="#1f2937"/>`;
  s += `<path d="M44 52Q50 57 56 52" stroke="#7c2d12" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  if (p.glasses) s += `<g fill="none" stroke="#111827" stroke-width="1.8"><circle cx="43" cy="45" r="5.5"/><circle cx="57" cy="45" r="5.5"/><path d="M48.5 45h3"/></g>`;
  return s;
}

const SHARK = `<rect width="100" height="100" fill="#0b2a5c"/><circle cx="50" cy="50" r="40" fill="#123d7a"/>
<path d="M50 14L60 38H40Z" fill="#3b82c4"/>
<path d="M14 58C24 36 76 32 88 52C80 70 30 76 14 58Z" fill="#4f9de0"/>
<path d="M20 60C34 70 70 68 84 56C76 66 40 72 20 60Z" fill="#e8f3ff"/>
<path d="M26 60l4 5 4-5 4 5 4-5 4 5 4-5 4 5 4-5" stroke="#fff" stroke-width="2" fill="#7f1d1d"/>
<circle cx="66" cy="48" r="4" fill="#fff"/><circle cx="67" cy="48" r="2" fill="#0f172a"/>
<path d="M88 52L96 42 94 56Z" fill="#3b82c4"/><path d="M10 52L4 44 6 60Z" fill="#3b82c4"/>`;

const CAT = `<rect width="100" height="100" fill="#f59e0b"/>
<path d="M26 36L30 12 46 28ZM74 36L70 12 54 28Z" fill="#7c2d12"/>
<circle cx="50" cy="52" r="28" fill="#fb923c"/><path d="M50 26C44 34 56 34 50 26Z" fill="#7c2d12"/>
<ellipse cx="40" cy="50" rx="4" ry="5.5" fill="#14532d"/><ellipse cx="60" cy="50" rx="4" ry="5.5" fill="#14532d"/>
<path d="M47 60h6l-3 3Z" fill="#7f1d1d"/><path d="M50 63Q46 68 42 66M50 63Q54 68 58 66" stroke="#7f1d1d" stroke-width="1.8" fill="none"/>
<path d="M24 58h14M24 64l14-2M76 58H62M76 64l-14-2" stroke="#fff7ed" stroke-width="1.5"/>`;

const SVGS = [...PEOPLE.map(person), SHARK, CAT];
export const AVATAR_COUNT = SVGS.length;
const cache = new Map();

export function builtin(n) {
  n = ((n | 0) % SVGS.length + SVGS.length) % SVGS.length;
  if (!cache.has(n)) cache.set(n, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${SVGS[n]}</svg>`));
  return cache.get(n);
}

/** A safe image URL for an avatar value: our own SVGs, or a JPEG/PNG/WebP data URL (never SVG from others). */
export function avatarUrl(v, fallbackSeed = '') {
  if (typeof v === 'string') {
    const m = /^av:(\d{1,2})$/.exec(v);
    if (m) return builtin(Number(m[1]));
    if (isPhoto(v)) return v;
  }
  let h = 0; for (const c of String(fallbackSeed)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return builtin(Math.abs(h));
}
export const isPhoto = v => typeof v === 'string' && v.length < 200000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
export const isAvatar = v => (typeof v === 'string' && /^av:\d{1,2}$/.test(v)) || isPhoto(v);

/** A group's or channel's picture (2.4.0): one of the group emblems ("gl:<n>"), or a small photo; always drawn with a group mark. */
export const GROUP_EMBLEMS = [['users', '#1d6fd8', '#38bdf8'], ['house', '#0f766e', '#2dd4bf'], ['smile', '#be123c', '#fb7185'], ['bolt', '#b45309', '#fbbf24'],
  ['gamepad', '#6d28d9', '#a78bfa'], ['music', '#9d174d', '#f472b6'], ['palette', '#1e40af', '#60a5fa'], ['trophy', '#a16207', '#facc15'],
  ['globe', '#155e75', '#22d3ee'], ['sun', '#c2410c', '#fb923c'], ['moon', '#312e81', '#818cf8'], ['comments', '#166534', '#4ade80']];
export const groupPic = v => typeof v === 'string' && ((/^gl:(\d{1,2})$/.test(v) && Number(v.slice(3)) < GROUP_EMBLEMS.length) || (isPhoto(v) && v.length < 60000));

/** Square-crops and shrinks a picked photo to a small JPEG (a group's: smaller, it travels with the group). */
export async function photoFromFile(file, size = 256, most = 120000) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close();
  for (const q of [0.82, 0.7, 0.55, 0.4, 0.3]) { const u = c.toDataURL('image/jpeg', q); if (u.length < most) return u; }
  return c.toDataURL('image/jpeg', 0.2);
}
