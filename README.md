# PMD Studio

**Write Markdown on the left, watch real pages come out on the right.**

PMD Studio is a browser-only Markdown editor built on
[pmd-rs](https://github.com/portable-markdown/pmd-rs), the reference
implementation of Portable Markdown. While you type, your document is
compiled and laid out — real fonts, real page breaks, page numbers — and
the preview is *exactly* the PDF you download. Nothing is sent anywhere:
the whole typesetting engine runs in your browser as WebAssembly.

![PMD Studio, light theme](docs/screenshot-light.png)

## What you get

- **A live typesetter, not an approximation.** The right half shows the
  actual A4 pages the engine lays out, drawn as vector graphics, with the
  words placed over them so you can select and copy them, and links you
  can click.
- **Syntax help on a hot key.** `Ctrl+Space` opens a searchable guide to
  every piece of Markdown this editor understands — each card inserts
  itself at the cursor. What PMD keeps as plain text is said so, honestly.
- **A formatting toolbar** (`B`, `I`, `H1–H3`, lists, quote, link, code,
  table, divider), list continuation on `Enter`, `Ctrl+B` / `Ctrl+I` /
  `Ctrl-K` keys, drag-and-drop and paste of images.
- **Images are embedded into the document.** Drop a PNG, JPEG or SVG on
  the editor and it travels inside the page — into the PMD file, the PDF,
  every export. Never a broken link.
- **Six export formats**: PDF (the hero), SVG of the page in view, PMD
  (the engine's own self-contained format, fonts included), a
  single-file HTML with selectable text, plain Markdown, and plain text
  with tables kept readable.
- **A movable divider** — drag it, double-click it to reset, or use the
  arrow keys. It remembers where you left it.
- **A draft that keeps itself.** Your text is saved in this browser as
  you type and restored when you return.
- **Light and dark themes**, keyboard accessible throughout, and a
  friendly problem bar that jumps to the line the compiler is talking
  about.

![PMD Studio, dark theme](docs/screenshot-dark.png)

## Run it locally

The app is static — there is nothing to build. Any file server works:

```sh
git clone <your-fork> pmd-studio
cd pmd-studio
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk will not load the engine —
browsers keep `file://` pages from fetching; serve it, as above.)

## Host it on GitHub Pages

1. Create a repository (for example `pmd-studio`) and push this tree to
   its `main` branch — the site *is* the repository root.
2. In the repository, open **Settings → Pages**, choose *Deploy from a
   branch*, branch `main`, folder `/ (root)`, and Save.
3. Your editor is live at `https://<user>.github.io/pmd-studio/`.

All asset URLs in the app are relative, so it works at any path — a
project page, a user page, or a sub-folder.

## The engine

```
engine/
  pmd-rs/     the pmd reference implementation, vendored (MIT)
  wasm/       the PMD Studio engine crate: Markdown + images in,
              pages, PDF, PMD and structure out — a plain C-ABI module
wasm/         the built engine, pmd_studio_wasm.wasm (committed)
```

The engine has no bindings layer: a page writes bytes into a buffer,
calls a function, reads the answer. Rebuild it with:

```sh
engine/build.sh          # needs rustup; adds wasm32-unknown-unknown
```

The committed `wasm/pmd_studio_wasm.wasm` is what the site uses, so
deploying never requires a Rust toolchain.

## Project layout

```
index.html          the page
css/studio.css      the whole design system, two themes
js/engine.js        WebAssembly loader, typed calls
js/editor.js        CodeMirror + the formatting actions
js/preview.js       pages, text layer, links, zoom
js/help.js          the syntax guide
js/exports.js       the six export formats
js/studio.js        the wire-up: draft, divider, menus, status bar
vendor/codemirror/  CodeMirror 5.65.16 (MIT)
```

## Keyboard shortcuts

| Keys | What they do |
|---|---|
| `Ctrl+Space` | syntax guide (also `F1`) |
| `Ctrl+S` | save the draft now |
| `Ctrl+B` / `Ctrl+I` | bold / italic |
| `Ctrl+K` | link |
| `Enter` | continue a list |
| `Esc` | close the guide, the menu, the problem list |
| `Ctrl+Shift+L` | light / dark |

## Privacy

Everything happens in your browser. No network request leaves the page
after it loads; drafts and images are stored in this browser only.

## License and credits

PMD Studio is MIT licensed — see `LICENSE`, and `THIRD-PARTY-NOTICES.md`
for the works it builds on: the pmd-rs project and its crates, CodeMirror
5, and the Noto font subsets that travel inside every document.
