//! Vendored from the pmd-web crate of pmd-rs, under its MIT license, with
//! its WebAssembly module and its tests taken out: the module of PMD
//! Studio, in lib.rs, is the only one.
//!
//! [`Viewer`] opens a PMD file and gives its pages as SVG, the words and
//! links of each page, the embedded fonts, and the file as a PDF.

use std::fmt::Write;

use pmd_layout::{Item, Layout};
use pmd_parser::{Document, Error};
use pmd_style::Units;


/// A file that a page has opened.
#[derive(Default)]
pub struct Viewer {
    source: String,
    layout: Option<Layout>,
    /// Whether the file has a layout section that is not the layout of its
    /// document. The pages are then what the section says.
    stale: bool,
    /// The layout of the document of such a file, if it can be laid out.
    fresh: Option<Layout>,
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

/// Writes units as points, with as many decimals as are needed.
fn pt(out: &mut String, units: Units) {
    let sign = if units < 0 { "-" } else { "" };
    let (whole, part) = (units.abs() / 1000, units.abs() % 1000);
    let _ = write!(out, "{sign}{whole}");
    if part > 0 {
        let digits = format!("{part:03}");
        let _ = write!(out, ".{}", digits.trim_end_matches('0'));
    }
}

/// Writes numbers in points, each after a comma.
fn pts(out: &mut String, numbers: &[Units]) {
    for number in numbers {
        out.push(',');
        pt(out, *number);
    }
}

fn problem(out: &mut String, error: &Error, warning: bool) {
    let _ = write!(out, "{{\"line\":{},\"code\":", error.line);
    string(out, error.code);
    out.push_str(",\"message\":");
    string(out, &error.message);
    let _ = write!(out, ",\"warning\":{warning}}}");
}

/// Lays a document out, or paints what its layout section says: a viewer
/// does not lay out a document that has its layout recorded.
fn pages(doc: &Document<'_>) -> Result<Layout, Error> {
    match doc.layout {
        Some(_) => pmd_layout::paint(doc),
        None => pmd_layout::layout(doc),
    }
}

impl Viewer {
    /// Opens a file, and says as JSON what a page shows of it before any of
    /// its pages: whether it is valid, with every problem found; its title
    /// and language; how many pages it has and how large they are; the
    /// label of each page; how many fonts it embeds; the place of every
    /// id; and its headings with their places.
    ///
    /// A layout section is painted as it is, and checked: `stale` says
    /// whether it is another layout than that of the document, and the
    /// problems then say where the two part.
    pub fn open(&mut self, source: String) -> String {
        *self = Viewer {
            source,
            ..Viewer::default()
        };
        let mut problems = Vec::new();
        let mut out = String::from("{");
        let doc = match pmd_parser::parse(&self.source) {
            Ok(doc) => Some(doc),
            Err(error) => {
                problems.push((error, false));
                None
            }
        };
        if let Some(doc) = &doc {
            problems.extend(pmd_parser::check(doc).into_iter().map(|e| (e, false)));
            for (key, value) in [("title", "title"), ("lang", "lang")] {
                if let Some(value) = doc.meta_value(value) {
                    let _ = write!(out, "\"{key}\":");
                    string(&mut out, value);
                    out.push(',');
                }
            }
            let _ = write!(out, "\"recorded\":{},", doc.layout.is_some());
        }
        if let Some(doc) = doc.as_ref().filter(|_| problems.is_empty()) {
            match pages(doc) {
                Ok(layout) => {
                    if let Some(section) = &doc.layout {
                        let fresh = pmd_layout::layout(doc);
                        let confirmed = match &fresh {
                            Ok(fresh) => fresh.confirm(section),
                            Err(error) => Err(error.clone()),
                        };
                        if let Err(error) = confirmed {
                            problems.push((error, false));
                            (self.stale, self.fresh) = (true, fresh.ok());
                        }
                    }
                    describe(&mut out, &layout, doc);
                    let warnings = layout.warnings.iter().cloned();
                    problems.extend(warnings.map(|warning| (warning, true)));
                    self.layout = Some(layout);
                }
                Err(error) => problems.push((error, false)),
            }
        }
        let _ = write!(out, "\"stale\":{},", self.stale);
        let _ = write!(out, "\"valid\":{},\"problems\":[", self.layout.is_some());
        for (index, (error, warning)) in problems.iter().enumerate() {
            if index > 0 {
                out.push(',');
            }
            problem(&mut out, error, *warning);
        }
        out.push_str("]}");
        out
    }

    /// A page as an SVG document. Pages are counted from zero.
    pub fn page(&self, index: usize) -> Option<String> {
        let layout = self.layout.as_ref()?;
        (index < layout.pages.len()).then(|| layout.page_svg(index))
    }

    /// What a reader selects and follows on a page, as JSON: every word
    /// with its left end, its baseline, its size, its face and its text,
    /// every part of a link with its box and what it leads to, and every
    /// form field with its name, its kind, the value it stands for if it is
    /// a choice, what the form section gives it, its box, and the face and
    /// the size of what is typed into it. Lengths are in points from the
    /// top left corner of the page.
    pub fn text(&self, index: usize) -> Option<String> {
        let items = self.layout.as_ref()?.pages.get(index)?;
        let doc = pmd_parser::parse(&self.source).ok()?;
        let kinds = doc.field_list();
        let (mut words, mut links, mut fields) = (String::new(), String::new(), String::new());
        for item in items {
            match item {
                Item::Field {
                    x,
                    y,
                    width,
                    height,
                    name,
                    value,
                    face,
                    size,
                    ..
                } => {
                    let Some(field) = kinds.iter().find(|field| field.name == name) else {
                        continue;
                    };
                    fields.push_str(if fields.is_empty() { "[" } else { ",[" });
                    string(&mut fields, name);
                    fields.push(',');
                    string(&mut fields, field.kind);
                    for text in [value.as_deref(), doc.form_value(name)] {
                        fields.push(',');
                        match text {
                            Some(text) => string(&mut fields, text),
                            None => fields.push_str("null"),
                        }
                    }
                    pts(&mut fields, &[*x, *y, *width, *height]);
                    let _ = write!(fields, ",{face}");
                    pts(&mut fields, &[*size]);
                    fields.push(']');
                }
                Item::Text(run) => {
                    words.push_str(if words.is_empty() { "[" } else { ",[" });
                    let _ = write!(words, "{}", run.face);
                    pts(&mut words, &[run.x, run.baseline, run.size]);
                    words.push(',');
                    string(&mut words, &run.text);
                    words.push(']');
                }
                Item::Link {
                    x,
                    y,
                    width,
                    height,
                    target,
                } => {
                    links.push_str(if links.is_empty() { "[" } else { ",[" });
                    string(&mut links, target);
                    pts(&mut links, &[*x, *y, *width, *height]);
                    links.push(']');
                }
                _ => {}
            }
        }
        Some(format!(
            "{{\"words\":[{words}],\"links\":[{links}],\"fields\":[{fields}]}}"
        ))
    }

    /// The font file of a face, as the document embeds it. Faces are
    /// counted as the words of [`Viewer::text`] count them.
    pub fn face(&self, index: usize) -> Option<Vec<u8>> {
        let asset = self.layout.as_ref()?.faces().nth(index)?.to_string();
        let doc = pmd_parser::parse(&self.source).ok()?;
        doc.asset(&asset)?.bytes().ok()
    }

    /// The pages as a PDF file. A layout section that is not the layout of
    /// the document gives none: the file would show what the document does
    /// not say.
    pub fn pdf(&self) -> Result<Vec<u8>, String> {
        let layout = self.layout.as_ref().ok_or("no document is open")?;
        if self.stale {
            return Err("the layout section is not the layout of this document".to_string());
        }
        let doc = pmd_parser::parse(&self.source).map_err(|e| e.to_string())?;
        layout.pdf(&doc).map_err(|e| e.to_string())
    }

    /// The structure of the document as JSON.
    pub fn json(&self) -> Result<String, String> {
        let doc = pmd_parser::parse(&self.source).map_err(|e| e.to_string())?;
        Ok(pmd_parser::to_json(&doc))
    }

    /// The layout of the document: not what a stale layout section says.
    fn own(&self) -> Option<&Layout> {
        match self.stale {
            true => self.fresh.as_ref(),
            false => self.layout.as_ref(),
        }
    }

    /// The file with the layout of its document in its layout section.
    pub fn recorded(&self) -> Result<String, String> {
        let layout = self.own().ok_or("there is no layout to record")?;
        let record = layout.record();
        pmd_parser::with_layout(&self.source, Some(&record)).map_err(|e| e.to_string())
    }

    /// The layout section that the layout of the document gives.
    pub fn record(&self) -> Option<String> {
        Some(self.own()?.record())
    }

    /// The file with `value` as what its form section gives the field
    /// `name`, and nothing else changed. An empty value leaves the field
    /// with no entry. The open file stays as it is. A layout section is
    /// recorded again.
    pub fn fill(&self, name: &str, value: &str) -> Result<String, String> {
        let filled = pmd_parser::with_field(&self.source, name, Some(value));
        again(filled.map_err(|e| e.to_string())?)
    }

    /// The file with every cell that a formula is about holding what the
    /// formula gives. The open file stays as it is. A layout section is
    /// recorded again.
    pub fn recalculate(&self) -> Result<String, String> {
        again(pmd_parser::recalculated(&self.source).map_err(|e| e.to_string())?)
    }
}

/// A text that was changed, with its layout recorded again if it has one
/// recorded: section 10.3 of `LAYOUT.md`. A text that is not valid is given
/// back as it is, for [`Viewer::open`] to say why.
fn again(text: String) -> Result<String, String> {
    let record = pmd_parser::parse(&text)
        .ok()
        .filter(|doc| doc.layout.is_some() && pmd_parser::check(doc).is_empty())
        .map(|doc| pmd_layout::layout(&doc).map(|layout| layout.record()))
        .transpose()
        .map_err(|e| e.to_string())?;
    match record {
        Some(record) => pmd_parser::with_layout(&text, Some(&record)).map_err(|e| e.to_string()),
        None => Ok(text),
    }
}

/// Writes what [`Viewer::open`] says of the pages, each entry before a comma.
fn describe(out: &mut String, layout: &Layout, doc: &Document<'_>) {
    let _ = write!(out, "\"pages\":{},\"width\":", layout.pages.len());
    pt(out, layout.page.width);
    out.push_str(",\"height\":");
    pt(out, layout.page.height);
    out.push_str(",\"labels\":[");
    for (index, label) in layout.labels.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        string(out, label);
    }
    let _ = write!(out, "],\"faces\":{},", layout.faces().count());

    // The place of each id is where it is first, and the place of each
    // heading where the heading starts.
    let headings = doc.heading_list();
    let mut places = vec![None; headings.len()];
    let mut anchors = String::new();
    let mut seen = std::collections::BTreeSet::new();
    for (page, items) in layout.pages.iter().enumerate() {
        for item in items {
            match item {
                Item::Anchor { y, id, .. } if seen.insert(id.as_str()) => {
                    anchors.push_str(if anchors.is_empty() { "" } else { "," });
                    string(&mut anchors, id);
                    let _ = write!(anchors, ":[{page}");
                    pts(&mut anchors, &[*y]);
                    anchors.push(']');
                }
                Item::Heading { y, heading, .. } => {
                    if let Some(place) = places.get_mut(*heading).filter(|place| place.is_none()) {
                        *place = Some((page, *y));
                    }
                }
                _ => {}
            }
        }
    }
    let _ = write!(out, "\"anchors\":{{{anchors}}},\"outline\":[");
    let placed = headings.iter().zip(places).filter_map(|(heading, place)| {
        let (page, y) = place?;
        Some((heading, page, y))
    });
    for (index, (heading, page, y)) in placed.enumerate() {
        if index > 0 {
            out.push(',');
        }
        let _ = write!(out, "[{},", heading.level);
        string(out, &pmd_parser::text_of(heading.content));
        let _ = write!(out, ",{page}");
        pts(out, &[y]);
        out.push(']');
    }
    out.push_str("],");
}

