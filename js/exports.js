// The exports: PDF as the hero, then SVG, PMD, HTML, Markdown and plain
// text. Each one is built from the engine's own output, so what you
// download is what you saw.

import * as engine from './engine.js';

/** Wires the export actions. The getters say what to export. */
export function mount({ getInfo, getMarkdown, getCurrentPage, onPageCount, toast }) {
  const save = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const slug = (text) =>
    (text || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'document';

  const name = (ext) => `${slug(getInfo()?.title)}.${ext}`;

  const needsDocument = () => {
    const info = getInfo();
    if (info && info.valid) return true;
    toast('The document has a problem to fix first — see the red count in the status bar.', 'error');
    return false;
  };

  function run(label, make) {
    return () => {
      if (!needsDocument()) return;
      try {
        make();
        toast(`${label} downloaded`);
      } catch (error) {
        toast(error.message || `${label} could not be made`, 'error');
      }
    };
  }

  /** The words and links of a page, as absolutely-positioned elements. */
  function layerHTML(page) {
    const info = getInfo();
    const text = engine.pageText(page);
    const word = (w) =>
      `<span class="tl-word" style="left:${(w[1] / info.width) * 100}%;bottom:${(1 - (w[2] / info.height)) * 100}%;font-size:calc(${w[3]}pt * var(--pxpt))">${escape(w[4])}</span>`;
    const link = (l) =>
      `<a class="page-link" href="${escape(l[0])}" ${l[0].startsWith('#') ? '' : 'target="_blank" rel="noopener"'} style="left:${(l[1] / info.width) * 100}%;top:${(l[2] / info.height) * 100}%;width:${(l[3] / info.width) * 100}%;height:${(l[4] / info.height) * 100}%;"></a>`;
    return `<div class="text-layer">${text.words.map(word).join('')}${text.links.map(link).join('')}</div>`;
  }

  function escape(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** One standalone HTML file: every page inline, with its text layer. */
  function html() {
    const info = getInfo();
    const pages = [];
    for (let i = 0; i < info.pages; i++) {
      pages.push(
        `  <div class="page" style="aspect-ratio:${info.width}/${info.height}">${engine.pageSVG(i)}${layerHTML(i)}</div>`,
      );
    }
    const title = escape(info.title || 'Document');
    const file = `<!doctype html>
<html lang="${escape(info.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { margin: 0; background: #45474e; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  .pages { display: flex; flex-direction: column; align-items: center; gap: 28px; padding: 32px 16px 80px; }
  .page { width: min(800px, calc(100vw - 32px)); background: #fff; border-radius: 3px;
          box-shadow: 0 2px 6px rgba(0,0,0,.35), 0 18px 50px -18px rgba(0,0,0,.5); position: relative; }
  .page > svg { display: block; width: 100%; height: auto; border-radius: inherit; }
  .text-layer { position: absolute; inset: 0; z-index: 2; overflow: hidden; }
  .tl-word { position: absolute; color: transparent; line-height: 1; white-space: pre; cursor: text; user-select: text; }
  .tl-word::selection { background: rgba(79,70,229,.28); }
  .page-link { position: absolute; z-index: 3; }
  .page-link:hover { background: rgba(79,70,229,.14); outline: 1.5px solid #4f46e5; outline-offset: -1.5px; }
  @media print { body { background: #fff; } .pages { gap: 0; padding: 0; } .page { width: 100%; box-shadow: none; } }
  :root { --pxpt: 1.33; }
</style>
</head>
<body>
<div class="pages">
${pages.join('\n')}
</div>
<script>
  // The words scale with the page: set --pxpt from the rendered width.
  new ResizeObserver(() => {
    const page = document.querySelector('.page');
    if (page) document.documentElement.style.setProperty('--pxpt', page.getBoundingClientRect().width / ${info.width});
  }).observe(document.querySelector('.page'));
</script>
</body>
</html>
`;
    save(new Blob([file], { type: 'text/html;charset=utf-8' }), name('html'));
  }

  /** The plain text of the document: the structure, flattened. */
  function plainOf(inlines) {
    const flat = (list) =>
      (list || [])
        .map((inline) => {
          switch (inline.type) {
            case 'text':
              return inline.text;
            case 'code':
              return inline.text;
            case 'emph':
            case 'strong':
              return flat(inline.content);
            case 'link': {
              const label = flat(inline.content);
              const target = inline.target || '';
              if (target.startsWith('#') || target === label) return label;
              return /^[a-z][a-z0-9+.-]*:/i.test(target) ? `${label} <${target}>` : label;
            }
            case 'image':
              return inline.alt || '';
            case 'directive':
              return flat(inline.content);
            case 'softbreak':
              return '\n';
            case 'hardbreak':
              return '\n';
            default:
              return '';
          }
        })
        .join('');
    return flat(inlines).replace(/\n{3,}/g, '\n\n');
  }

  function txt() {
    const structure = engine.structure();
    const meta = new Map(structure.meta || []);
    const out = [];
    const line = (text = '') => out.push(text);
    const rule = (text, mark) =>
      line(mark.repeat(Math.min(64, Math.max(20, plainLength(text)))));

    const plainLength = (text) => text.replace(/\n/g, ' ').length;

    if (meta.get('title')) {
      line(meta.get('title'));
      rule(meta.get('title'), '═');
      line();
    }
    if (meta.get('date')) line(`Date: ${meta.get('date')}`);
    if (meta.size > 0) line();

    const blocks = (list, depth = 0) => {
      for (const block of list || []) {
        switch (block.type) {
          case 'heading': {
            const text = plainOf(block.content);
            if (!depth) line();
            line(text);
            // A level-1 heading usually is the title, which the header
            // already underlines; the rest get a rule of their own.
            if (block.level === 1) line();
            else if (block.level === 2) rule(text, '─');
            else line();
            break;
          }
          case 'paragraph':
            line();
            line(plainOf(block.content));
            line();
            break;
          case 'code':
            line();
            for (const part of block.text.split('\n')) line(`    ${part}`);
            line();
            break;
          case 'quote':
            line();
            for (const part of blocksText([block], '> ')) line(part);
            line();
            break;
          case 'list': {
            line();
            let n = block.start ?? 1;
            for (const item of block.items || []) {
              const bullet = block.ordered ? `${n}. ` : '- ';
              const parts = [];
              walkText(item, parts);
              parts.forEach((part, index) => line(`${'  '.repeat(depth)}${index ? '    ' : bullet}${part}`));
              if (block.ordered) n++;
            }
            line();
            break;
          }
          case 'table': {
            line();
            const rows = [...(block.head || []), ...(block.rows || [])]
              .map((row) => (row.cells || []).map((cell) => (cell && cell.join ? '' : plainOf(cell))))
              .filter((cells) => cells.length);
            if (rows.length) {
              const widths = rows[0].map((_, at) => Math.max(...rows.map((cells) => (cells[at] || '').length)));
              const pad = (cell, at) => {
                const align = (block.align || [])[at];
                const width = widths[at];
                if (align === 'right') return (cell || '').padStart(width);
                if (align === 'center') {
                  const left = Math.floor((width - (cell || '').length) / 2);
                  return (cell || '').padStart(left + cell.length).padEnd(width);
                }
                return (cell || '').padEnd(width);
              };
              const row = (cells) => ` ${cells.map((cell, at) => pad(cell, at)).join(' │ ')} `;
              line(row(rows[0]));
              line(`${widths.map((width) => '─'.repeat(width + 2)).join('┼')}`);
              for (const cells of rows.slice(1)) line(row(cells));
            }
            line();
            break;
          }
          case 'rule':
            line();
            line('─'.repeat(48));
            line();
            break;
          case 'directive': {
            const label = (block.name === 'note' ? (block.classes || [])[0] || 'note' : block.name).toUpperCase();
            const marker = block.name === 'footnote' && (block.id || '').startsWith('fn-')
              ? `[${(block.id || '').slice(3)}] `
              : `[${label}] `;
            line();
            const parts = [];
            walkText(block.children || [], parts, marker);
            parts.forEach((part) => line(part));
            line();
            break;
          }
          default:
            break;
        }
      }
    };

    /** The lines a nested block gives, for quotes and directives. */
    function walkText(list, parts, prefix = '') {
      for (const block of list || []) {
        if (block.type === 'paragraph') {
          for (const part of plainOf(block.content).split('\n')) parts.push(prefix + part);
        } else if (block.type === 'heading') {
          parts.push(prefix + '#'.repeat(block.level) + ' ' + plainOf(block.content));
        } else if (block.type === 'code') {
          for (const part of block.text.split('\n')) parts.push(prefix + '    ' + part);
        } else if (block.type === 'quote') {
          walkText(block.children || [], parts, prefix + '> ');
        } else if (block.type === 'list') {
          let n = block.start ?? 1;
          for (const item of block.items || []) {
            walkText(item, parts, prefix + (block.ordered ? `${n}. ` : '- '));
            if (block.ordered) n++;
          }
        } else if (block.type === 'table') {
          parts.push(prefix + '[table]');
        } else if (block.type === 'directive') {
          walkText(block.children || [], parts, prefix);
        }
      }
    }

    /** A quote, as the lines of its children with the marker added. */
    function blocksText(list, marker) {
      const parts = [];
      walkText(list, parts, marker);
      return parts;
    }

    blocks(structure.body);
    let text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    save(new Blob([text], { type: 'text/plain;charset=utf-8' }), name('txt'));
  }

  const actions = {
    pdf: run('PDF', () => save(new Blob([engine.pdf()], { type: 'application/pdf' }), name('pdf'))),
    svg: run('SVG', () => {
      const page = getCurrentPage();
      save(new Blob([engine.pageSVG(page)], { type: 'image/svg+xml;charset=utf-8' }), `${name('svg').replace(/\.svg$/, '')}-page-${page + 1}.svg`);
    }),
    pmd: run('PMD', () => save(new Blob([engine.pmd()], { type: 'text/plain;charset=utf-8' }), name('pmd'))),
    html: run('HTML', html),
    md: () => {
      try {
        save(new Blob([getMarkdown()], { type: 'text/markdown;charset=utf-8' }), name('md'));
        toast('Markdown downloaded');
      } catch (error) {
        toast(error.message || 'Markdown could not be saved', 'error');
      }
    },
    txt: run('Plain text', txt),
  };

  return {
    actions,
    isEnabled: () => !!getInfo()?.valid,
    name,
  };
}
