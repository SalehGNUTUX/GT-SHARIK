// 2.4.4: Western digits (0-9) only, everywhere the app writes a number: no Eastern Arabic or Persian digits, in Arabic too.
import fs from 'fs';
globalThis.localStorage = { getItem: k => (k === 'sharik.lang' ? 'ar' : null), setItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { language: 'ar' }, configurable: true, writable: true });   // newer Node has its own, read-only
const I = await import('../js/i18n.js');
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' — ' + extra)); if (!ok) fails++; };
const EAST = /[\u0660-\u0669\u06F0-\u06F9]/;
const now = Date.now(), old = now - 400 * 86400000;
const out = [I.time(now), I.day(now), I.day(now - 3 * 86400000), I.day(old), I.shortWhen(old), I.size(1234567), I.size(999), I.duration(125)];
check('times, dates, sizes and lengths in Arabic use 0-9', out.every(s => !EAST.test(s)), JSON.stringify(out));
const strs = [];
const walk = v => { if (typeof v === 'string') strs.push(v); else if (typeof v === 'function') { try { const r = v('1', '2', '3'); if (typeof r === 'string') strs.push(r); } catch (e) {} } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
walk(I.STR);
const bad = strs.filter(s => EAST.test(s));
check('no text of the app has Eastern Arabic digits', !bad.length, JSON.stringify(bad.slice(0, 5)));
// every place that formats by language asks for Latin digits
for (const f of fs.readdirSync(new URL('../js/', import.meta.url))) {
  const src = fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8');
  const loose = [...src.matchAll(/(?:toLocale\w*String|NumberFormat|DateTimeFormat)\(\s*([^,)]*)/g)].map(m => m[1]).filter(a => /'ar/.test(a) && !/nu-latn/.test(a));
  check(f + ': formatting in Arabic asks for Latin digits', !loose.length, JSON.stringify(loose));
}
process.exit(fails ? 1 : 0);
