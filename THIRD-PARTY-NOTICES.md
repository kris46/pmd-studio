# Third-party notices

PMD Studio builds on the work of others. This file says who and under what
terms. Each license text is kept where it applies.

## pmd-rs — the Portable Markdown reference implementation

- Source: https://github.com/portable-markdown/pmd-rs — vendored in
  `engine/pmd-rs/`, under its MIT license (`engine/pmd-rs/LICENSE`).
- `engine/wasm/src/viewer.rs` is vendored from the crate `pmd-web` of the
  same project, with its module and tests taken out; the file says so.
- The crate `pmd-compile` embeds subsets of **Noto Serif** and
  **Noto Sans Mono** (`engine/pmd-rs/crates/pmd-compile/fonts/`), under the
  SIL Open Font License 1.1 (`OFL.txt` there). By design of the format,
  these fonts are embedded into every document PMD Studio exports.
- The pmd parser carries data derived from the Unicode Character Database
  (Unicode License v3) and the HTML standard (CC-BY 4.0); notices are in
  the pmd-rs repository.
- `engine/pmd-rs/spec/` (the format specification and its samples) is
  included so the engine builds and tests as upstream intends; see
  `engine/pmd-rs/spec/LICENSE`.

## CodeMirror 5

- Source: https://codemirror.dev/5/ — vendored minified in
  `vendor/codemirror/` (5.65.16), under its MIT license
  (`vendor/codemirror/LICENSE`).

## In the compiled engine

The WebAssembly module `wasm/pmd_studio_wasm.wasm` contains the pmd-rs
crates above and their dependencies (as pinned by pmd-rs's `Cargo.lock`),
including the shaping library harfrust and the Markdown reader
pulldown-cmark; their licenses are recorded in the pmd-rs repository.
