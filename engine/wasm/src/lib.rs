//! The PMD Studio engine, as a WebAssembly module.
//!
//! A page and the module share the module's memory and nothing else, as
//! `pmd-web` has it. To work on a document, a page asks `pmd_input` for
//! room, writes the Markdown there and calls `pmd_compile_open`; the
//! answer is JSON that says how the document turned out. The images the
//! Markdown names are given first, each as its name, a zero and its
//! bytes in base64, with `pmd_asset_input` and `pmd_asset_end`. Every
//! answer is read from `pmd_result` and `pmd_result_len` until the next
//! call. What follows a compile is as `pmd-web` gives it: the pages as
//! SVG, the words and links of a page as JSON, the document as a PDF.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt::Write as _;

mod viewer;

use pmd_compile::{Origin, Sources};
use viewer::Viewer;

/// What the module holds between calls.
#[derive(Default)]
struct State {
    /// The document a page is shown the pages of.
    viewer: Viewer,
    /// The Markdown of the next compile, as the page wrote it.
    input: Vec<u8>,
    /// One image as the page wrote it: its name, a zero, its base64.
    asset: Vec<u8>,
    /// The answer of the last call.
    result: Vec<u8>,
    /// The images the page has given, by the name the Markdown uses.
    images: HashMap<String, Vec<u8>>,
    /// The PMD file the last compile gave, if it gave one.
    pmd: Option<String>,
    /// Each line of the body of the PMD file, with the line of the
    /// Markdown file the line comes from.
    map: Vec<(usize, usize)>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

/// Runs `answer` on the open document and keeps what it gives.
fn reply(answer: impl FnOnce(&mut State) -> Result<Vec<u8>, String>) -> u32 {
    STATE.with_borrow_mut(|state| {
        let (result, ok) = match answer(state) {
            Ok(result) => (result, 1),
            Err(message) => (message.into_bytes(), 0),
        };
        state.result = result;
        ok
    })
}

fn none(what: &str) -> String {
    format!("the open document has no {what} with that number")
}

/// Writes text as a JSON string.
fn string(out: &mut String, text: &str) {
    out.push('"');
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            ch if u32::from(ch) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", u32::from(ch));
            }
            ch => out.push(ch),
        }
    }
    out.push('"');
}

/// Gives room for the Markdown of the next compile.
#[no_mangle]
pub extern "C" fn pmd_input(len: usize) -> *mut u8 {
    STATE.with_borrow_mut(|state| {
        state.input.clear();
        state.input.resize(len, 0);
        state.input.as_mut_ptr()
    })
}

/// Gives room for the next image: its name, a zero, its bytes in base64.
#[no_mangle]
pub extern "C" fn pmd_asset_input(len: usize) -> *mut u8 {
    STATE.with_borrow_mut(|state| {
        state.asset.clear();
        state.asset.resize(len, 0);
        state.asset.as_mut_ptr()
    })
}

/// Where the answer of the last call is.
#[no_mangle]
pub extern "C" fn pmd_result() -> *const u8 {
    STATE.with_borrow(|state| state.result.as_ptr())
}

/// How many bytes the answer of the last call has.
#[no_mangle]
pub extern "C" fn pmd_result_len() -> usize {
    STATE.with_borrow(|state| state.result.len())
}

/// Takes the staged image as the bytes it is, and keeps it by its name.
/// A page reads a file as a data address and writes the part after
/// `base64,`, so no byte of the file is spent on the way in.
#[no_mangle]
pub extern "C" fn pmd_asset_end() -> u32 {
    reply(|state| {
        let staged = std::mem::take(&mut state.asset);
        let split = staged
            .iter()
            .position(|&byte| byte == 0)
            .ok_or("an image is its name, a zero and its bytes")?;
        let (name, rest) = staged.split_at(split);
        let name = String::from_utf8(name.to_vec())
            .map_err(|_| "the name of the image is not UTF-8 text")?;
        let bytes = decode_base64(&rest[1..])?;
        state.images.insert(name, bytes);
        Ok(Vec::new())
    })
}

/// Forgets the images the page has given.
#[no_mangle]
pub extern "C" fn pmd_assets_clear() -> u32 {
    reply(|state| {
        state.images.clear();
        Ok(Vec::new())
    })
}

/// Compiles the Markdown the input buffer holds and opens what it gives.
/// The answer is the JSON of `Viewer::open` with two additions: the
/// Markdown line of each problem, and the notes of the compiler.
#[no_mangle]
pub extern "C" fn pmd_compile_open() -> u32 {
    reply(|state| {
        let input = std::mem::take(&mut state.input);
        let markdown = String::from_utf8(input).map_err(|_| "the file is not UTF-8 text")?;
        let images = &state.images;
        let load = move |_origin: Origin, path: &str| {
            images
                .get(path)
                .cloned()
                .ok_or_else(|| format!("no image named `{path}` is in this document"))
        };
        let sources = Sources { style: None, load: &load };
        match pmd_compile::compile(&markdown, &sources) {
            Ok(compiled) => {
                let lines = compiled.text.lines().count();
                state.map = (1..=lines)
                    .filter_map(|line| compiled.markdown_line(line).map(|from| (line, from)))
                    .collect();
                state.pmd = Some(compiled.text.clone());
                let info = state.viewer.open(compiled.text);
                Ok(with_notes(&info, &compiled.notes, &state.map).into_bytes())
            }
            Err(error) => {
                // No file came out: the pages of the last good compile
                // stay, and the problem says where the Markdown is mended.
                state.pmd = None;
                state.map = Vec::new();
                Ok(failed(&error).into_bytes())
            }
        }
    })
}

/// A page as SVG: [`Viewer::page`].
#[no_mangle]
pub extern "C" fn pmd_page(index: usize) -> u32 {
    reply(|state| {
        state
            .viewer
            .page(index)
            .map(String::into_bytes)
            .ok_or_else(|| none("page"))
    })
}

/// The words and links of a page as JSON: [`Viewer::text`].
#[no_mangle]
pub extern "C" fn pmd_text(index: usize) -> u32 {
    reply(|state| {
        state
            .viewer
            .text(index)
            .map(String::into_bytes)
            .ok_or_else(|| none("page"))
    })
}

/// The font file of a face: [`Viewer::face`].
#[no_mangle]
pub extern "C" fn pmd_face(index: usize) -> u32 {
    reply(|state| state.viewer.face(index).ok_or_else(|| none("face")))
}

/// The pages as a PDF file: [`Viewer::pdf`].
#[no_mangle]
pub extern "C" fn pmd_pdf() -> u32 {
    reply(|state| state.viewer.pdf())
}

/// The structure of the document as JSON: [`Viewer::json`].
#[no_mangle]
pub extern "C" fn pmd_json() -> u32 {
    reply(|state| state.viewer.json().map(String::into_bytes))
}

/// The PMD file the last compile gave, if it gave one.
#[no_mangle]
pub extern "C" fn pmd_pmd() -> u32 {
    reply(|state| {
        state
            .pmd
            .clone()
            .map(String::into_bytes)
            .ok_or_else(|| "no document is open".to_string())
    })
}

/// The answer for a Markdown file that did not compile. The line is of
/// the Markdown file, as there is no PMD file to have one.
fn failed(error: &pmd_compile::Error) -> String {
    let line = match error.line {
        Some(line) => line.to_string(),
        None => "null".to_string(),
    };
    let mut out = String::from("{\"valid\":false,\"problems\":[{\"line\":null,\"markdown\":");
    out.push_str(&line);
    out.push_str(",\"code\":\"compile\",\"message\":");
    string(&mut out, &error.text);
    out.push_str(",\"warning\":false}],\"notes\":[]}");
    out
}

/// The answer of `Viewer::open` with the Markdown line of each problem
/// and the notes of the compiler added. The problems are the last part of
/// the answer, so the rest is kept as it is.
fn with_notes(info: &str, notes: &[pmd_compile::Note], map: &[(usize, usize)]) -> String {
    let marker = "\"problems\":[";
    let Some(at) = info.rfind(marker) else {
        return info.to_string();
    };
    let head = &info[..at + marker.len()];
    // The problems end the answer: `...]}`.
    let tail = &info[at + marker.len()..];
    let items = tail.strip_suffix("]}").unwrap_or("");
    let mut out = String::from(head);
    let mut first = true;
    for item in split_items(items) {
        if !first {
            out.push(',');
        }
        first = false;
        out.push_str(&with_markdown_line(&item, map));
    }
    out.push_str("],\"notes\":[");
    for (index, note) in notes.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        let _ = write!(out, "{{\"line\":{},\"text\":", note.line);
        string(&mut out, &note.text);
        out.push('}');
    }
    out.push_str("]}");
    out
}

/// The items of a problems array, split at the commas that are not in a
/// string.
fn split_items(items: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut item = String::new();
    let mut in_string = false;
    let mut escaped = false;
    for ch in items.chars() {
        if escaped {
            item.push(ch);
            escaped = false;
        } else if in_string && ch == '\\' {
            item.push(ch);
            escaped = true;
        } else if ch == '"' {
            in_string = !in_string;
            item.push(ch);
        } else if ch == ',' && !in_string {
            out.push(std::mem::take(&mut item));
        } else {
            item.push(ch);
        }
    }
    if !item.is_empty() {
        out.push(item);
    }
    out
}

/// One problem with the Markdown line of its PMD line added, if the map
/// has it.
fn with_markdown_line(item: &str, map: &[(usize, usize)]) -> String {
    let Some(at) = item.find("\"line\":") else {
        return item.to_string();
    };
    let rest = &item[at + 7..];
    let end = rest
        .find(|ch: char| !ch.is_ascii_digit())
        .unwrap_or(rest.len());
    let Ok(line) = rest[..end].parse::<usize>() else {
        return item.to_string();
    };
    let markdown = map
        .binary_search_by_key(&line, |&(pmd, _)| pmd)
        .ok()
        .map(|at| map[at].1)
        .map(|line| line.to_string())
        .unwrap_or_else(|| "null".to_string());
    let mut out = String::from(&item[..at + 7 + end]);
    out.push_str(",\"markdown\":");
    out.push_str(&markdown);
    out.push_str(&item[at + 7 + end..]);
    out
}

/// The bytes of base64 text, with any space or line end left out.
fn decode_base64(text: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let mut word = 0u32;
    let mut digits = 0;
    for &byte in text {
        let value = match byte {
            b' ' | b'\t' | b'\r' | b'\n' => continue,
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => break,
            other => return Err(format!("`{}` is not base64", other as char)),
        } as u32;
        word = word << 6 | value;
        digits += 1;
        if digits == 4 {
            out.push((word >> 16) as u8);
            out.push((word >> 8) as u8);
            out.push(word as u8);
            word = 0;
            digits = 0;
        }
    }
    match digits {
        0 => {}
        2 => out.push((word >> 4) as u8),
        3 => {
            out.push((word >> 10) as u8);
            out.push((word >> 2) as u8);
        }
        _ => return Err("the base64 ended early".to_string()),
    }
    Ok(out)
}
