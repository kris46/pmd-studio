// The syntax guide: every piece of Markdown this editor understands, as
// cards that insert themselves. The honest parts are here too — what PMD
// keeps as plain text, said so, so the learning curve has no surprises.

const SECTIONS = [
  {
    id: 'basics',
    title: 'Headings & emphasis',
    items: [
      { name: 'Heading 1', code: '# Heading', note: 'The first heading gives the document its title if the front matter does not.', insert: '# $0Heading', block: true },
      { name: 'Heading 2', code: '## Heading', note: 'Sections get a rule under them on the page.', insert: '## $0Heading', block: true },
      { name: 'Heading 3', code: '### Heading', note: 'For deeper structure.', insert: '### $0Heading', block: true },
      { name: 'Bold', code: '**bold**', note: 'Or select text and press Ctrl+B.', insert: '**$0**' },
      { name: 'Italic', code: '*italic*', note: 'Or select text and press Ctrl+I.', insert: '*$0*' },
      { name: 'Code span', code: '`code`', note: 'Set in the mono face, inside the line.', insert: '`$0`' },
      { name: 'Hard line break', code: 'text·· ↵', note: 'Two spaces before Enter keep the next line in the same paragraph.', insert: '  \n$0' },
    ],
  },
  {
    id: 'lists',
    title: 'Lists, quotes & alerts',
    items: [
      { name: 'Bullet list', code: '- item', note: 'Press Enter and the next bullet is written for you.', insert: '- $0item', block: true },
      { name: 'Numbered list', code: '1. item', note: 'Any number works — the page numbers them in order.', insert: '1. $0item', block: true },
      { name: 'Quote', code: '> quoted line', note: 'Indented with a rule at the side.', insert: '> $0quoted line', block: true },
      { name: 'Note', code: '> [!NOTE]\n> text', note: 'The quotes GitHub shows as alerts, kept as highlighted boxes.', insert: '> [!NOTE]\n> $0', block: true },
      { name: 'Tip', code: '> [!TIP]', note: 'A green-edged box.', insert: '> [!TIP]\n> $0', block: true },
      { name: 'Important', code: '> [!IMPORTANT]', note: 'For what must not be skipped.', insert: '> [!IMPORTANT]\n> $0', block: true },
      { name: 'Warning', code: '> [!WARNING]', note: 'A red-edged box.', insert: '> [!WARNING]\n> $0', block: true },
      { name: 'Caution', code: '> [!CAUTION]', note: 'The strongest of the five.', insert: '> [!CAUTION]\n> $0', block: true },
      { name: 'Divider line', code: '---', note: 'A rule between sections. Blank line above it, or it reads as a heading underline.', insert: '---', block: true },
    ],
  },
  {
    id: 'links',
    title: 'Links & footnotes',
    items: [
      { name: 'Link', code: '[text](https://…)', note: 'Or Ctrl+K. A full address is kept; a relative one is left as text, with a note.', insert: '[$0text](url)' },
      { name: 'Link to a heading', code: '[text](#section-id)', note: 'The id is the heading\'s text in lower case, hyphens for spaces — as GitHub names it. Clicking it in the preview scrolls the page.', insert: '[$0text](#section-id)' },
      { name: 'Footnote marker', code: 'text[^1]', note: 'The marker becomes a link to the note.', insert: '[^$01]' },
      { name: 'Footnote note', code: '[^1]: the note', note: 'Put it where the note should appear; the marker above links to it.', insert: '[^1]: $0the note', block: true },
    ],
  },
  {
    id: 'media',
    title: 'Images',
    items: [
      { name: 'Image, from your computer', code: '![alt text](file.png)', note: 'Use the picture button, drop a file on the editor, or paste one. The image is embedded in the document — it travels into every export, never a broken link.', insert: '![$0alt text](file.png)' },
      { kind: 'na', name: 'Image, from the web', code: '![alt](https://…/x.png)', note: 'The engine cannot fetch a web address, so the image is kept as a link with a note. Save the file and import it instead.' },
    ],
  },
  {
    id: 'tables',
    title: 'Tables & code blocks',
    items: [
      { name: 'Table', code: '| Column | Column |\n|---|---|\n|  |  |', note: 'A `:` in the rule line aligns a column: `:--` left, `:-:` centre, `--:` right.', insert: '| $0Column | Column |\n|---|---|\n|  |  |', block: true },
      { name: 'Fenced code block', code: '```rust\nfn main() {}\n```', note: 'The word after the fence is kept as the language tag.', insert: '```\n$0\n```', block: true },
      { name: 'Indented code', code: '␣␣␣␣ four spaces', note: 'A paragraph indented by four spaces is a code block.', insert: '    $0', block: true },
      { name: 'Heading anchor', code: '# Heading {#custom-id}', note: 'Give a heading its own id, then link to it with (#custom-id).', insert: '# $0Heading {#custom-id}', block: true },
    ],
  },
  {
    id: 'meta',
    title: 'Front matter',
    items: [
      { name: 'The block', code: '---\ntitle: My document\nlang: en\n---', note: 'The very top of the file, between two --- lines. Title, date, lang, subject, author, keyword.', insert: '---\ntitle: $0\nlang: en\n---\n\n', block: true },
      { name: 'Date', code: 'date: 2026-12-17', note: 'Must be written YYYY-MM-DD, or it is left out with a note.', insert: 'date: $0' },
      { name: 'Lists of values', code: 'author: [Ada, Grace]', note: 'Or one `- name` line under the key. `keyword:` works the same way.', insert: 'author: [$0]' },
      { kind: 'info', name: 'Title without the block', code: '# Quarterly report', note: 'No title in the block? The first level-one heading becomes the title.' },
    ],
  },
  {
    id: 'limits',
    title: 'Read as plain text',
    items: [
      { kind: 'na', name: 'Strikethrough', code: '~~crossed out~~', note: 'PMD has no syntax for it, so the text stands as it is.' },
      { kind: 'na', name: 'Task list', code: '- [ ] todo', note: 'Kept as the text of the list item.' },
      { kind: 'na', name: 'Math', code: '$x^2 + y^2$', note: 'Kept as text; the page has no math face.' },
      { kind: 'na', name: 'Raw HTML', code: '<div>…</div>', note: 'Kept as text, with a note. <br> alone works, as a line break.' },
    ],
  },
];

/** Wires the overlay. `onInsert` gets the snippet of a card that is clicked. */
export function mount(ui, { onInsert }) {
  const { overlay, body, search, close: closeButton } = ui;
  let lastFocus = null;

  const match = (item, query) =>
    !query ||
    [item.name, item.code, item.note].join(' ').toLowerCase().includes(query);

  function render(query) {
    const q = (query || '').trim().toLowerCase();
    body.replaceChildren();
    let shown = 0;
    for (const section of SECTIONS) {
      const items = section.items.filter((item) => match(item, q));
      if (!items.length) continue;
      shown += items.length;
      const head = document.createElement('h3');
      head.textContent = section.title;
      const grid = document.createElement('div');
      grid.className = 'cards';
      for (const item of items) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'card' + (item.kind ? ` ${item.kind}` : '');
        card.innerHTML = `<b></b><code></code><small></small>`;
        card.querySelector('b').textContent = item.name;
        card.querySelector('code').textContent = item.code;
        card.querySelector('small').textContent = item.note;
        if (item.kind === 'na') {
          const tag = document.createElement('span');
          tag.className = 'na-tag';
          tag.textContent = 'kept as text';
          card.appendChild(tag);
        } else if (item.kind === 'info') {
          const tag = document.createElement('span');
          tag.className = 'na-tag';
          tag.textContent = 'how it works';
          card.appendChild(tag);
        }
        if (item.insert) {
          card.addEventListener('click', () => {
            onInsert(item.insert, { block: item.block });
            card.animate(
              [{ transform: 'scale(0.97)' }, { transform: 'scale(1)' }],
              { duration: 180, easing: 'ease-out' },
            );
          });
        }
        grid.appendChild(card);
      }
      const wrap = document.createElement('div');
      wrap.className = 'help-section';
      wrap.append(head, grid);
      body.appendChild(wrap);
    }
    if (!shown) {
      const none = document.createElement('div');
      none.className = 'pages-empty';
      none.textContent = `Nothing matches “${query}”.`;
      body.appendChild(none);
    }
  }

  function open() {
    lastFocus = document.activeElement;
    overlay.hidden = false;
    render(search.value);
    search.focus();
    search.select();
  }

  function close() {
    overlay.hidden = true;
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }

  search.addEventListener('input', () => render(search.value));
  closeButton.addEventListener('click', close);
  overlay.addEventListener('pointerdown', (event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
    if (event.key === 'Tab') {
      const focusables = overlay.querySelectorAll(
        'button, input, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  return {
    open,
    close,
    toggle() {
      overlay.hidden ? open() : close();
    },
    get isOpen() {
      return !overlay.hidden;
    },
  };
}
