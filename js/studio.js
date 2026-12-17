// PMD Studio: the wire-up. The editor on the left, the pages on the
// right, one engine under them, a draft kept in this browser.

import * as engine from './engine.js';
import { mount as mountEditor } from './editor.js';
import { mount as mountPreview } from './preview.js';
import { mount as mountHelp } from './help.js';
import { mount as mountExports } from './exports.js';

const byId = (id) => document.getElementById(id);
const DRAFT = 'pmdstudio.draft.v1';
const PREFS = 'pmdstudio.prefs.v1';

const state = {
  info: null,
  images: new Map(),
  lastCompiled: null,
  compileTimer: 0,
  saveTimer: 0,
  warnedImages: false,
};

const stats = {
  chars: 0,
};

// The document a first visit opens: a tour of what the editor does.
const WELCOME = [
  '---',
  'title: Welcome to PMD Studio',
  '---',
  '',
  '# Welcome to PMD Studio',
  '',
  'You are reading the right half of a live typesetter. As you type on the',
  'left, this document is laid out again — real fonts, real page breaks —',
  'by the same engine that draws the PDF you download.',
  '',
  '## Try it now',
  '',
  '- Edit this line and watch the pages move *as you type*.',
  '- Press **Ctrl+Space** for the syntax guide; every card inserts itself.',
  '- Drag the bar between the panes to give either side more room.',
  '- Select this paragraph on the page — it is real, selectable text.',
  '',
  '## What the editor understands',
  '',
  '| Syntax | Renders as',
  '|---|---',
  '| `**bold**`, `*italic*`, `` `code` `` | bold, italic, code',
  '| `# Heading` | section headings',
  '| pipe tables | the table you are reading',
  '| `> [!NOTE]` | highlighted notes, as GitHub shows them',
  '',
  '> [!TIP]',
  '> Images are *embedded into the document*: use the picture button, or',
  '> drop a file on the editor. The image travels inside the page — and',
  '> into the PDF — never a broken link.',
  '',
  'A footnote works too[^1], and so does a link to a',
  '[heading](#what-the-editor-understands) — try clicking it on the page.',
  '',
  '[^1]: The marker becomes a link to this note.',
  '',
  '## Export',
  '',
  'The **Export** button offers PDF — true A4 pages, fonts embedded —',
  'plus SVG, PMD, HTML, Markdown and plain text. The PMD file is this',
  'document as one self-contained file that any pmd tool can read back.',
  '',
  '---',
  '',
  '*Delete this text and write your own. The draft is kept in this',
  'browser automatically — come back any time.*',
].join('\n');

function toast(message, kind = 'info') {
  const el = byId('toast');
  el.textContent = message;
  el.dataset.kind = kind;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.hidden = true;
  }, kind === 'error' ? 4200 : 2400);
}

function readPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS)) || {};
  } catch {
    return {};
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS, JSON.stringify(prefs));
  } catch {
    /* a private window keeps nothing; the app works all the same */
  }
}

function applySplit(pct) {
  const split = byId('split');
  const divider = byId('divider');
  const value = Math.max(22, Math.min(78, pct));
  split.style.setProperty('--split', `${value}%`);
  divider.setAttribute('aria-valuenow', String(Math.round(value)));
  const prefs = readPrefs();
  if (prefs.split !== value) {
    prefs.split = value;
    savePrefs(prefs);
  }
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const prefs = readPrefs();
  prefs.theme = theme;
  savePrefs(prefs);
}

// The engine and the two halves ----------------------------------------------

async function boot() {
  const prefs = readPrefs();
  applySplit(prefs.split ?? 50);
  document.documentElement.dataset.theme =
    prefs.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  try {
    await engine.load();
  } catch (error) {
    byId('engineErrorText').textContent =
      `${error.message || error}. Your draft is safe in this browser — reload to try again.`;
    byId('engineError').hidden = false;
    return;
  }

  const editor = mountEditor(byId('editorHost'), {
    onHelp: () => {
      help.toggle();
      return true;
    },
    onChange: () => {
      updateStats();
      scheduleCompile();
      scheduleSave();
    },
    onCursor: (cursor) => {
      byId('cursorPos').textContent = `Ln ${cursor.line}, Col ${cursor.col}`;
    },
    onPaste: (event) => {
      const files = [...(event.clipboardData?.files || [])].filter((file) =>
        file.type.startsWith('image/'),
      );
      if (files.length) {
        event.preventDefault();
        importImages(files, true);
      }
    },
    onDrop: (event) => {
      const files = [...(event.dataTransfer?.files || [])];
      const images = files.filter((file) => file.type.startsWith('image/'));
      const docs = files.filter((file) => /\.(md|markdown|txt)$/i.test(file.name));
      if (images.length) {
        event.preventDefault();
        importImages(images, true);
      }
      if (!images.length && docs.length) {
        event.preventDefault();
        openMarkdownFile(docs[0]);
      }
    },
  });

  const preview = mountPreview(
    {
      desk: byId('desk'),
      pages: byId('pages'),
      zoomIn: byId('zoomIn'),
      zoomOut: byId('zoomOut'),
      zoomLabel: byId('zoomLabel'),
      pageLabel: byId('pageLabel'),
      pendingBadge: byId('pendingBadge'),
    },
    { onCurrentPage: () => updateExportReadiness() },
  );

  const help = mountHelp(
    {
      overlay: byId('helpOverlay'),
      body: byId('helpBody'),
      search: byId('helpSearch'),
      close: byId('helpClose'),
    },
    {
      onInsert: (snippet, options) => editor.insert(snippet, options),
    },
  );

  const exporter = mountExports({
    getInfo: () => state.info,
    getMarkdown: () => editor.getMarkdown(),
    getCurrentPage: () => preview.currentPage,
    toast,
  });

  wireChrome({ editor, preview, help, exporter });
  restoreDraftOrWelcome();
}

// Compiling --------------------------------------------------------------------

function scheduleCompile(delay = 300) {
  clearTimeout(state.compileTimer);
  state.compileTimer = setTimeout(compileNow, delay);
}

function compileNow() {
  const markdown = editor.current.getMarkdown();
  if (markdown === state.lastCompiled) return;
  state.lastCompiled = markdown;
  try {
    state.info = engine.compileOpen(markdown);
  } catch (error) {
    toast(error.message || 'the engine could not compile', 'error');
    return;
  }
  const info = state.info;
  preview.current.render(info);
  byId('pendingBadge').hidden = !!info.valid;
  updateProblems(info);
  updateExportReadiness();
  document.title = info.title ? `${info.title} — PMD Studio` : 'PMD Studio — write Markdown, get real pages';
}

// Problems ---------------------------------------------------------------------

function updateProblems(info) {
  const problems = info.problems || [];
  const notes = info.notes || [];
  const chip = byId('problemChip');
  chip.hidden = problems.length + notes.length === 0;
  chip.textContent = problems.length
    ? `${problems.length} problem${problems.length > 1 ? 's' : ''}${notes.length ? ` · ${notes.length} note${notes.length > 1 ? 's' : ''}` : ''}`
    : `${notes.length} note${notes.length > 1 ? 's' : ''}`;
}

function toggleProblemList(open) {
  const list = byId('problemList');
  const chip = byId('problemChip');
  const show = open ?? list.hidden;
  if (!show) {
    list.hidden = true;
    chip.setAttribute('aria-expanded', 'false');
    return;
  }
  if (!state.info) return;
  const rows = document.createDocumentFragment();
  const add = ({ line, text, kind, jump }) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `p-row ${kind}`;
    const tag = document.createElement('span');
    tag.className = 'p-line';
    tag.textContent = line ? `Md ${line}` : '—';
    const body = document.createElement('span');
    body.className = 'p-text';
    body.textContent = text;
    row.append(tag, body);
    row.addEventListener('click', () => {
      toggleProblemList(false);
      if (jump) editor.current.jumpTo(jump);
    });
    rows.appendChild(row);
  };
  for (const problem of state.info.problems || []) {
    add({
      line: problem.markdown ?? problem.line ?? null,
      text: problem.warning ? `${problem.message} [${problem.code}]` : `${problem.message} [${problem.code}]`,
      kind: problem.warning ? 'note' : 'problem',
      jump: problem.markdown ?? problem.line ?? null,
    });
  }
  for (const note of state.info.notes || []) {
    add({ line: note.line, text: note.text, kind: 'note', jump: note.line });
  }
  list.replaceChildren(rows);
  list.hidden = false;
  chip.setAttribute('aria-expanded', 'true');
}

// Images -----------------------------------------------------------------------

function importImages(files, insert) {
  let done = 0;
  let failed = 0;
  for (const file of files) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        engine.addImage(file.name, String(reader.result));
        state.images.set(file.name, String(reader.result));
        if (insert) {
          const alt = file.name.replace(/\.[a-z0-9]+$/i, '');
          editor.current.insertImage(file.name, alt);
        }
      } catch (error) {
        failed++;
        toast(error.message || `${file.name} could not be read`, 'error');
      } finally {
        if (++done === files.length) {
          if (failed === 0 && done) toast(`${done} image${done > 1 ? 's' : ''} embedded in the document`);
          state.lastCompiled = null; // images changed: compile again even if the text did not
          scheduleCompile(60);
          scheduleSave();
        }
      }
    };
    reader.onerror = () => {
      failed++;
      if (++done === files.length) scheduleCompile(60);
    };
    reader.readAsDataURL(file);
  }
}

// Saving -----------------------------------------------------------------------

function scheduleSave() {
  const el = byId('saveState');
  el.textContent = 'Saving…';
  el.classList.add('saving');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(persist, 450);
}

function persist() {
  const el = byId('saveState');
  const draft = {
    markdown: editor.current.getMarkdown(),
    images: [...state.images].map(([name, dataUrl]) => ({ name, dataUrl })),
    savedAt: Date.now(),
  };
  try {
    localStorage.setItem(DRAFT, JSON.stringify(draft));
  } catch {
    try {
      const lighter = { ...draft, images: [] };
      localStorage.setItem(DRAFT, JSON.stringify(lighter));
      if (!state.warnedImages) {
        state.warnedImages = true;
        toast('The draft is too large for this browser with its images — kept without them', 'error');
      }
    } catch {
      el.textContent = 'Not saved (browser refused)';
      el.classList.remove('saving');
      return;
    }
  }
  el.classList.remove('saving');
  el.textContent = `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function restoreDraftOrWelcome() {
  let draft = null;
  try {
    draft = JSON.parse(localStorage.getItem(DRAFT));
  } catch {
    draft = null;
  }
  if (draft && typeof draft.markdown === 'string') {
    for (const image of draft.images || []) {
      try {
        engine.addImage(image.name, image.dataUrl);
        state.images.set(image.name, image.dataUrl);
      } catch {
        /* an image the engine refuses to hold is left out */
      }
    }
    editor.current.setMarkdown(draft.markdown);
    if (draft.savedAt) {
      byId('saveState').textContent = `Saved ${new Date(draft.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
  } else {
    editor.current.setMarkdown(WELCOME);
    persist();
  }
  compileNow();
  editor.current.focus();
}

// The chrome: buttons, menus, the divider ---------------------------------------

let editor = { current: null };
let preview = { current: null };

function wireChrome({ editor: ed, preview: pv, help, exporter }) {
  editor.current = ed;
  preview.current = pv;

  // Toolbar.
  for (const button of document.querySelectorAll('.toolbar .tbtn')) {
    button.addEventListener('click', () => {
      const act = button.dataset.act;
      if (act === 'image') {
        byId('fileImage').click();
        return;
      }
      const action = ed.actions[act];
      if (action) action();
    });
  }
  byId('fileImage').addEventListener('change', (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length) importImages(files, true);
  });

  // Top bar.
  byId('btnNew').addEventListener('click', () => {
    if (ed.getMarkdown().trim() && !confirm('Start a new document? The current draft is replaced.')) return;
    engine.clearImages();
    state.images.clear();
    state.lastCompiled = null;
    ed.setMarkdown('');
    compileNow();
    scheduleSave();
    ed.focus();
    toast('A new document — the draft is saved as you type');
  });
  byId('btnOpen').addEventListener('click', () => byId('fileOpen').click());
  byId('fileOpen').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) openMarkdownFile(file);
  });
  byId('btnHelp').addEventListener('click', () => help.toggle());
  byId('btnTheme').addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });

  // The export menu.
  const menu = byId('exportMenu');
  const btnExport = byId('btnExport');
  const closeMenu = () => {
    menu.hidden = true;
    btnExport.setAttribute('aria-expanded', 'false');
  };
  const openMenu = () => {
    menu.hidden = false;
    btnExport.setAttribute('aria-expanded', 'true');
    const rect = btnExport.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8));
    let top = rect.bottom + 8;
    if (top + height > innerHeight - 8) top = Math.max(8, rect.top - height - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  };
  btnExport.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  document.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !menu.contains(event.target) && !btnExport.contains(event.target)) closeMenu();
  });
  for (const item of menu.querySelectorAll('button[data-act]')) {
    item.addEventListener('click', () => {
      const action = exporter.actions[item.dataset.act];
      if (item.disabled) return;
      action();
      closeMenu();
    });
  }

  // The problem chip.
  byId('problemChip').addEventListener('click', () => toggleProblemList());

  // The divider.
  const split = byId('split');
  const divider = byId('divider');
  const vertical = () => matchMedia('(max-width: 900px)').matches;
  let dragging = false;
  divider.addEventListener('pointerdown', (event) => {
    dragging = true;
    split.classList.add('dragging');
    divider.classList.add('dragging');
    divider.setPointerCapture(event.pointerId);
  });
  divider.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const rect = split.getBoundingClientRect();
    const pct = vertical()
      ? ((event.clientY - rect.top) / rect.height) * 100
      : ((event.clientX - rect.left) / rect.width) * 100;
    applySplit(pct);
  });
  const endDrag = (event) => {
    if (!dragging) return;
    dragging = false;
    split.classList.remove('dragging');
    divider.classList.remove('dragging');
    try {
      divider.releasePointerCapture(event.pointerId);
    } catch {
      /* the pointer was already gone */
    }
  };
  divider.addEventListener('pointerup', endDrag);
  divider.addEventListener('pointercancel', endDrag);
  divider.addEventListener('dblclick', () => applySplit(50));
  divider.addEventListener('keydown', (event) => {
    const now = Number(divider.getAttribute('aria-valuenow')) || 50;
    const step = (delta) => {
      event.preventDefault();
      applySplit(now + delta);
    };
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') step(-3);
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') step(3);
    if (event.key === 'Home') step(-100);
    if (event.key === 'End') step(100);
  });

  // Keys that belong to the page, not to CodeMirror.
  document.addEventListener('keydown', (event) => {
    const inEditor = event.target.closest?.('.CodeMirror');
    if (event.key === 'F1') {
      event.preventDefault();
      help.toggle();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.code === 'Space' && !inEditor) {
      event.preventDefault();
      help.toggle();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      clearTimeout(state.saveTimer);
      persist();
      toast('Saved in this browser');
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      return;
    }
    if (event.key === 'Escape') {
      if (!byId('exportMenu').hidden) {
        closeMenu();
      } else if (!byId('problemList').hidden) {
        toggleProblemList(false);
      } else if (help.isOpen) {
        help.close();
      }
    }
  });

  window.addEventListener('beforeunload', () => {
    clearTimeout(state.saveTimer);
    persist();
  });
}

function updateStats() {
  const value = editor.current ? editor.current.getMarkdown() : '';
  byId('charCount').textContent = `${value.length} chars`;
}

function updateExportReadiness() {
  const menu = byId('exportMenu');
  const ready = !!state.info?.valid;
  for (const item of menu.querySelectorAll('button[data-act]')) {
    if (item.dataset.act === 'md') continue;
    item.disabled = !ready;
  }
}

function openMarkdownFile(file) {
  file
    .text()
    .then((text) => {
      engine.clearImages();
      state.images.clear();
      state.lastCompiled = null;
      editor.current.setMarkdown(text);
      compileNow();
      scheduleSave();
      editor.current.focus();
      toast(`Opened ${file.name}`);
    })
    .catch(() => toast(`${file.name} could not be read`, 'error'));
}

boot();
