// The engine loader: one WebAssembly module, loaded once, called through
// the shared-memory buffer that pmd-web's design gives. Every answer is
// copied out of the module before it is returned, so a later call that
// grows the memory never pulls the ground from under an earlier one.

const enc = new TextEncoder();
const dec = new TextDecoder();

let ex = null;

/** The answer of the last call, copied out of the module's memory. */
function answer() {
  const len = ex.pmd_result_len();
  const ptr = ex.pmd_result();
  return new Uint8Array(ex.memory.buffer, ptr, len).slice();
}

/** The answer of the last call, as text. */
function answerText() {
  return dec.decode(answer());
}

/** Writes `text` into the input buffer and calls `call`, which reads it. */
function send(call, text) {
  const bytes = enc.encode(text);
  const ptr = ex.pmd_input(bytes.length);
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return call();
}

/** Writes an image, as its name, a zero and the base64 of a data address. */
function sendAsset(call, name, base64) {
  const bytes = enc.encode(name + '\0' + base64);
  const ptr = ex.pmd_asset_input(bytes.length);
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  return call();
}

/** Loads the module. Rejects if it cannot be fetched or instantiated. */
export async function load() {
  if (ex) return;
  const response = await fetch('wasm/pmd_studio_wasm.wasm');
  if (!response.ok) throw new Error(`the engine file could not be fetched (${response.status})`);
  let instance;
  try {
    ({ instance } = await WebAssembly.instantiateStreaming(response, {}));
  } catch {
    // A server that does not say `application/wasm` falls back to this.
    const bytes = await response.arrayBuffer();
    ({ instance } = await WebAssembly.instantiate(bytes, {}));
  }
  ex = instance.exports;
}

/** Compiles Markdown and opens it: the JSON of Viewer::open, with the
 *  Markdown line of each problem and the notes of the compiler added. */
export function compileOpen(markdown) {
  if (!send(() => ex.pmd_compile_open(), markdown)) throw new Error(answerText());
  const raw = answerText();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('the engine gave an answer this page could not read');
  }
}

/** One page as an SVG document. */
export function pageSVG(index) {
  if (ex.pmd_page(index) !== 1) throw new Error(answerText());
  return answerText();
}

/** The words, links and fields of one page, as JSON. */
export function pageText(index) {
  if (ex.pmd_text(index) !== 1) throw new Error(answerText());
  return JSON.parse(answerText());
}

/** The whole document as a PDF file. */
export function pdf() {
  if (ex.pmd_pdf() !== 1) throw new Error(answerText());
  return answer();
}

/** The whole document as the PMD file the last compile gave. */
export function pmd() {
  if (ex.pmd_pmd() !== 1) throw new Error(answerText());
  return answerText();
}

/** The structure of the document as JSON. */
export function structure() {
  if (ex.pmd_json() !== 1) throw new Error(answerText());
  return JSON.parse(answerText());
}

/** Keeps an image by the name the Markdown uses, as the page reads the
 *  file: the part of a data address after `base64,`. */
export function addImage(name, dataUrl) {
  const comma = dataUrl.indexOf(',');
  const base64 = comma < 0 ? dataUrl : dataUrl.slice(comma + 1);
  if (!sendAsset(() => ex.pmd_asset_end(), name, base64)) throw new Error(answerText());
}

/** Forgets the images the page has given. */
export function clearImages() {
  ex.pmd_assets_clear();
}
