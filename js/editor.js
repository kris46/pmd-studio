// The Markdown editor: CodeMirror with the markdown mode, a set of
// formatting actions shared by the toolbar and the syntax guide, and the
// image hooks the page needs (button, drop, paste).

/** Creates the editor in `host` and returns what the page does with it. */
export function mount(host, hooks) {
  const cm = CodeMirror(host, {
    value: '',
    mode: 'markdown',
    theme: 'pmd',
    lineNumbers: true,
    lineWrapping: true,
    autofocus: true,
    indentUnit: 2,
    extraKeys: {
      'Ctrl-Space': () => hooks.onHelp(),
      'Cmd-Space': () => hooks.onHelp(),
      'Ctrl-B': () => actions.bold(),
      'Cmd-B': () => actions.bold(),
      'Ctrl-I': () => actions.italic(),
      'Cmd-I': () => actions.italic(),
      'Ctrl-K': () => actions.link(),
      'Cmd-K': () => actions.link(),
      "Ctrl-'": () => actions.code(),
      'Enter': 'newlineAndIndentContinueMarkdownList',
      'Tab': 'insertSoftTab',
    },
  });

  cm.on('change', () => hooks.onChange());
  cm.on('cursorActivity', () => {
    const { line, ch } = cm.getCursor();
    hooks.onCursor({ line: line + 1, col: ch + 1 });
  });
  CodeMirror.on(cm.getInputField(), 'paste', (event) => hooks.onPaste(event));
  CodeMirror.on(cm.getWrapperElement(), 'drop', (event) => hooks.onDrop(event));

  /** The span a wrap works on: the selection, or the word at the cursor. */
  function span() {
    const from = cm.getCursor('from');
    const to = cm.getCursor('to');
    if (from.line === to.line && from.ch === to.ch) {
      const line = cm.getLine(from.line) || '';
      const isWord = (ch) => /[\w`*_~\[\]()#.-]/.test(line[ch] ?? ' ');
      let a = from.ch;
      let b = from.ch;
      while (a > 0 && isWord(a - 1)) a--;
      while (b < line.length && isWord(b)) b++;
      if (a === b) return { from, to: from };
      return { from: { line: from.line, ch: a }, to: { line: to.line, ch: b } };
    }
    return { from, to };
  }

  /** Wraps the span with `mark`, or unwraps it if it is wrapped already. */
  function wrapSpan(mark) {
    const { from, to } = span();
    const text = cm.getRange(from, to);
    const lineText = cm.getLine(to.line) ?? '';
    const before = from.ch >= mark.length
      ? cm.getRange({ line: from.line, ch: from.ch - mark.length }, from)
      : '';
    const after = to.ch + mark.length <= lineText.length
      ? cm.getRange(to, { line: to.line, ch: to.ch + mark.length })
      : '';
    if (text.startsWith(mark) && text.endsWith(mark) && text.length >= mark.length * 2) {
      cm.replaceRange(text.slice(mark.length, -mark.length), from, to);
    } else if (before === mark && after === mark) {
      cm.replaceRange(text, { line: from.line, ch: from.ch - mark.length }, { line: to.line, ch: to.ch + mark.length });
    } else {
      const body = text || '';
      cm.replaceRange(mark + body + mark, from, to);
      cm.setSelection(
        { line: from.line, ch: from.ch + mark.length },
        { line: from.line + (body ? body.split('\n').length - 1 : 0), ch: (to.line === from.line ? to.ch : body.split('\n').pop().length) + mark.length },
      );
    }
    cm.focus();
  }

  /** A link over the selection, with its address selected for typing. */
  function link() {
    const { from, to } = span();
    let text = cm.getRange(from, to);
    if (!text || text.includes('\n')) text = 'link text';
    cm.replaceRange(`[${text}](url)`, from, to);
    const at = from.ch + 1 + text.length + 1;
    cm.setSelection({ line: from.line, ch: at }, { line: from.line, ch: at + 3 });
    cm.focus();
  }

  /** Rewrites each line of the selection with what `make` says.
   *  `make(found, text)` returns the new start of the line, or null to
   *  leave the line alone. */
  function eachLine(make) {
    const from = cm.getCursor('from');
    const to = cm.getCursor('to');
    cm.operation(() => {
      for (let line = from.line; line <= to.line; line++) {
        const text = cm.getLine(line) ?? '';
        const found = text.match(/^\s*(?:[-*]|\d+[.)]|>|#{1,6})+\s*/)?.[0] ?? '';
        const next = make(found, text);
        if (next === null) continue;
        cm.replaceRange(next, { line, ch: 0 }, { line, ch: found.length });
      }
    });
    cm.focus();
  }

  /** A heading of `level`: set it, or take it off if it is there already. */
  function heading(level) {
    const mark = `${'#'.repeat(level)} `;
    eachLine((found, text) => {
      const isHeading = /^#{1,6}\s+/.test(text);
      const isThis = text.startsWith(mark) || (text === mark.trimEnd() && text.trim() !== '');
      if (isThis) return '';
      if (isHeading) return mark;
      if (!text.trim()) return mark;
      return `${mark}${text.replace(/^#{1,6}\s+/, '')}`;
    });
  }

  /** A list marker: `- ` or `1. `, or taken off if it is there already. */
  function listMark(mark) {
    eachLine((found, text) => {
      if (/^([-*]|\d+[.)])\s/.test(text)) return '';
      if (!text.trim()) return mark;
      return mark + text;
    });
  }

  const actions = {
    bold: () => wrapSpan('**'),
    italic: () => wrapSpan('*'),
    code: () => wrapSpan('`'),
    h1: () => heading(1),
    h2: () => heading(2),
    h3: () => heading(3),
    ulist: () => listMark('- '),
    olist: () => listMark('1. '),
    quote: () => {
      eachLine((found, text) => {
        if (/^>\s/.test(text)) return '';
        if (!text.trim()) return '> ';
        return `> ${text.replace(/^>\s+/, '')}`;
      });
    },
    link,
    codeblock: () => insert('```\n$0\n```', { block: true }),
    table: () =>
      insert('| $0Column | Column |\n|---|---|\n|  |  |', { block: true }),
    rule: () => insert('---', { block: true }),
  };

  /** Inserts `text` at the cursor. `$0` marks where the cursor lands;
   *  without it the cursor lands at the end. `block` snippets go on
   *  lines of their own. */
  function insert(text, { block = false } = {}) {
    const pos = cm.getCursor();
    const lineText = cm.getLine(pos.line) ?? '';
    let payload = text;
    let markerAt = payload.indexOf('$0');
    if (markerAt >= 0) payload = payload.slice(0, markerAt) + payload.slice(markerAt + 2);
    let prefix = '';
    if (block && lineText.trim() !== '') prefix = '\n\n';
    const whole = prefix + payload;
    cm.replaceSelection(whole);
    const stop = markerAt < 0 ? whole.length : prefix.length + markerAt;
    const before = whole.slice(0, stop);
    const newlines = (before.match(/\n/g) || []).length;
    const last = before.slice(before.lastIndexOf('\n') + 1);
    cm.setCursor({
      line: pos.line + newlines,
      ch: newlines ? last.length : pos.ch + last.length,
    });
    cm.focus();
  }

  /** The Markdown for an image the page has embedded. */
  function insertImage(name, alt) {
    insert(`![${alt || name}](${name})`);
    cm.focus();
  }

  return {
    cm,
    actions,
    insert,
    insertImage,
    getMarkdown: () => cm.getValue('\n'),
    setMarkdown(text) {
      cm.setValue(text);
      cm.clearHistory();
      cm.setCursor({ line: 0, ch: 0 });
    },
    stats() {
      const value = cm.getValue();
      const { line, ch } = cm.getCursor();
      return { chars: value.length, line: line + 1, col: ch + 1 };
    },
    jumpTo(line) {
      const at = Math.max(0, Math.min(line - 1, cm.lineCount() - 1));
      cm.setCursor({ line: at, ch: 0 });
      cm.scrollIntoView({ line: at, ch: 0 }, 90);
      cm.addLineClass(at, 'background', 'jump-flash');
      setTimeout(() => cm.removeLineClass(at, 'background', 'jump-flash'), 1200);
      cm.focus();
    },
    focus: () => cm.focus(),
  };
}
