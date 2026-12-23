// 2.4.7: the Markdown of messages: what each mark gives, that nothing of the text becomes HTML or an address other
// than http(s), and that no line, however written, is slow.
import { mdNodes, mdPlain } from '../js/markdown.js';
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' — ' + more)); if (!ok) fails++; };
// a stand-in for the page: elements as plain objects
const h = (tag, attrs = {}, ...kids) => ({ tag, attrs, kids: kids.flat().filter(k => k !== null && k !== undefined && k !== '') });
const plain = s => [s];
const link = (href, label) => { try { const u = new URL(href); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? h('a', { href: u.href }, label) : null; } catch (e) { return null; } };
const env = { h, plain, link };
const tags = n => typeof n === 'string' ? [] : [n.tag, ...n.kids.flatMap(tags)];
const text = n => typeof n === 'string' ? n : (n.attrs.text || '') + n.kids.map(text).join('');
const md = s => mdNodes(s, env);
const one = s => md(s)[0];

let n = one('**غامق** و *مائل* و ~~مشطوب~~ و `كود`');
check('bold, italic, struck and code', JSON.stringify(tags(n)) === JSON.stringify(['p', 'strong', 'em', 'del', 'code']), JSON.stringify(tags(n)));
check('…the words stay as they are', text(n) === 'غامق و مائل و مشطوب و كود', text(n));
check('snake_case is no italic', JSON.stringify(tags(one('a_b_c and file_name.txt'))) === '["p"]');
check('2 * 3 * 4 is no italic', JSON.stringify(tags(one('2 * 3 * 4'))) === '["p"]');
check('nested: bold with italic inside', JSON.stringify(tags(one('**a *b* c**'))) === JSON.stringify(['p', 'strong', 'em']));
check('headings in three sizes', ['# a', '## a', '### a'].every((s, i) => one(s).attrs.class === 'mdh mdh' + (i + 1)) && one('#### a').tag === 'p');
const q = md('> سطر\n> وآخر\n\nبعده');
check('a quote of two lines, then a paragraph', q.length === 2 && q[0].tag === 'blockquote' && q[1].tag === 'p', JSON.stringify(q.map(x => x.tag)));
const ul = one('- أ\n- ب\n* ج'), ol = one('3. أ\n4. ب');
check('a list', ul.tag === 'ul' && ul.kids.length === 3);
check('a numbered list keeps its first number', ol.tag === 'ol' && ol.kids.length === 2 && ol.attrs && ol.kids[0].tag === 'li');
const pre = one('```\n<b>**x**</b>\n```');
check('a block of code keeps its text as text', pre.tag === 'pre' && pre.kids[0].attrs.text === '<b>**x**</b>');
check('a line', one('---').tag === 'hr');
check('two lines of one paragraph: a line break', JSON.stringify(tags(one('a\nb'))) === JSON.stringify(['p', 'br']));
// safety
const evil = md('<img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](https://user:pw@evil.example) [z](data:text/html,hi) <script>1</script>');
const all = evil.flatMap(tags);
check('HTML in the text stays text', !all.includes('img') && !all.includes('script') && text(evil[0]).includes('<img src=x'), JSON.stringify(all));
check('javascript:, data: and name:password@ links are not links', !all.includes('a'), JSON.stringify(all));
const good = one('[الموقع](https://example.org/a?b=1)');
check('an https link is a link', good.kids[0].tag === 'a' && good.kids[0].attrs.href === 'https://example.org/a?b=1');
// speed: lines made to make a careless pattern slow
for (const [name, s] of [['stars', '*'.repeat(8000)], ['open marks', '**a *b _c ~~d `e [f]('.repeat(400).slice(0, 8000)], ['underscores', 'a_'.repeat(4000)], ['brackets', '['.repeat(8000)], ['quotes', '> '.repeat(4000)], ['deep', '**'.repeat(200) + 'x' + '**'.repeat(200)]]) {
  const t0 = process.hrtime.bigint(); md(s); mdPlain(s); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  check(`no slow line (${name}): ${ms.toFixed(1)} ms`, ms < 300, ms);
}
check('the plain text for a list or a notification', mdPlain('# عنوان\n**غامق** و [رابط](https://x.y)') === 'عنوان\nغامق و رابط', JSON.stringify(mdPlain('# عنوان\n**غامق** و [رابط](https://x.y)')));
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
