// 2.4.7: messages written in Markdown, drawn safely. Only fixed elements and text nodes are made (never HTML from the
// message), a link goes through the same checks and question as any link of a message, and the nesting is bounded.
// Supported: **bold** __bold__, *italic* _italic_, ~~struck~~, `code`, ``` blocks ```, # headings (three sizes),
// > quotes, - * + lists, 1. lists, --- a line, [text](https://…), and the addresses found in plain text.

const INLINE = /(`+)([^`\n]{1,2000}?)\1|\*\*(?=\S)([^\n]{0,2000}?\S)\*\*|__(?=\S)([^\n]{0,2000}?\S)__|~~(?=\S)([^\n]{0,2000}?\S)~~|\*(?=[^\s*])([^*\n]{0,2000}?[^\s*])\*|(?<![\p{L}\p{N}_])_(?=[^\s_])([^_\n]{0,2000}?[^\s_])_(?![\p{L}\p{N}_])|\[([^\[\]\n]{1,300})\]\(([^()\s]{1,2000})\)/u;   // bounded: no slow backtracking on a long line
const MAX_DEPTH = 6;

/**
 * The nodes of a Markdown text.
 * env: { h, plain(text) → nodes (the addresses in plain text), link(href, label) → a node or null }
 */
export function mdNodes(text, env, depth = 0) {
  const out = [], lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const { h } = env;
  let i = 0, para = [];
  const flush = () => {
    if (!para.length) return;
    const kids = [];
    para.forEach((l, k) => { if (k) kids.push(h('br')); kids.push(...inline(l, env, 0)); });
    out.push(h('p', { dir: 'auto' }, ...kids)); para = [];
  };
  while (i < lines.length) {
    const l = lines[i];
    // ``` a block of code ```
    const fence = l.match(/^\s*(```|~~~)\s*([\w+-]{0,20})\s*$/);
    if (fence) {
      flush();
      const body = []; i++;
      while (i < lines.length && !new RegExp('^\\s*' + fence[1] + '\\s*$').test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(h('pre', { class: 'mdpre', dir: 'ltr' }, h('code', { text: body.join('\n') })));
      continue;
    }
    if (/^\s*$/.test(l)) { flush(); i++; continue; }
    const hd = l.match(/^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/);
    if (hd) { flush(); out.push(h('div', { class: 'mdh mdh' + hd[1].length, dir: 'auto' }, ...inline(hd[2], env, 0))); i++; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push(h('hr', { class: 'mdhr' })); i++; continue; }
    if (depth < 3 && /^\s{0,3}>/.test(l)) {          // quotes in quotes: three deep at most, then text
      flush();
      const body = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      out.push(h('blockquote', { class: 'mdq', dir: 'auto' }, ...mdNodes(body.join('\n'), env, depth + 1)));
      continue;
    }
    const li = l.match(/^\s{0,3}([-*+]|\d{1,9}[.)])\s+(.*)$/);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]), first = ordered ? parseInt(li[1], 10) : 1, items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s{0,3}([-*+]|\d{1,9}[.)])\s+(.*)$/);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        items.push(h('li', {}, ...inline(m[2], env, 0))); i++;
      }
      out.push(h(ordered ? 'ol' : 'ul', { class: 'mdl', dir: 'auto', ...(first > 1 && first < 1e6 ? { start: String(first) } : {}) }, ...items));
      continue;
    }
    para.push(l); i++;
  }
  flush();
  return out;
}

function inline(s, env, depth) {
  const { h } = env, out = [];
  if (depth > MAX_DEPTH) return env.plain(s);
  while (s) {
    const m = s.match(INLINE);
    if (!m) { out.push(...env.plain(s)); break; }
    if (m.index) out.push(...env.plain(s.slice(0, m.index)));
    if (m[2] !== undefined) out.push(h('code', { class: 'mdc', dir: 'ltr', text: m[2] }));
    else if (m[3] !== undefined || m[4] !== undefined) out.push(h('strong', {}, ...inline(m[3] ?? m[4], env, depth + 1)));
    else if (m[5] !== undefined) out.push(h('del', {}, ...inline(m[5], env, depth + 1)));
    else if (m[6] !== undefined || m[7] !== undefined) out.push(h('em', {}, ...inline(m[6] ?? m[7], env, depth + 1)));
    else if (m[8] !== undefined) { const a = env.link(m[9], m[8]); out.push(...(a ? [a] : env.plain(m[0]))); }
    s = s.slice(m.index + m[0].length);
  }
  return out;
}

/** The same text without its marks, for one line of a list, a notification or a quote. */
export function mdPlain(text) {
  return String(text)
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/^\s{0,3}#{1,3}\s+/gm, '').replace(/^\s{0,3}>\s?/gm, '').replace(/^\s{0,3}[-*+]\s+/gm, '• ')
    .replace(/\[([^\]\n]+)\]\(([^()\s]+)\)/g, '$1')
    .replace(/\*\*(\S[^\n]{0,2000}?)\*\*|__(\S[^\n]{0,2000}?)__/g, '$1$2').replace(/~~(\S[^\n]{0,2000}?)~~/g, '$1')
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*/g, '$1$2').replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1');
}

/** The basics, for the help of the MD button: [what is typed, what it gives]. */
export const MD_HELP = [
  ['**نص**', 'bold'], ['*نص*', 'italic'], ['~~نص~~', 'strike'], ['`code`', 'code'],
  ['# عنوان', 'heading'], ['> اقتباس', 'quote'], ['- عنصر', 'list'], ['1. عنصر', 'numbered'],
  ['[نص](https://…)', 'link'], ['```\ncode\n```', 'block'],
];
