// The preview: the pages the engine lays out, drawn as SVG, with a layer
// of real words and links over them, so a page can be read, selected and
// clicked exactly as the PDF it becomes.

import * as engine from './engine.js';

/** Fits the pages into the desk, or holds a zoom the user chose. */
export function mount(ui, callbacks) {
  const { desk, pages, zoomIn, zoomOut, zoomLabel, pageLabel, pendingBadge } = ui;
  let info = null;
  let zoom = null; // null = fit the desk
  let current = 0;
  let pageW = 820;

  const pt = () => (info ? info.width : 595.276) * (96 / 72);

  function fitted() {
    const free = desk.clientWidth - 76;
    return Math.min(2400, Math.max(320, free));
  }

  function applySize() {
    pageW = zoom === null ? fitted() : Math.max(240, Math.min(2600, (pt() * zoom) / 100));
    pages.style.setProperty('--page-w', `${Math.round(pageW)}px`);
    if (info) pages.style.setProperty('--pxpt', (pageW / info.width).toFixed(4));
    zoomLabel.textContent = zoom === null ? 'Fit' : `${Math.round(zoom)}%`;
    zoomLabel.title = zoom === null ? 'Switch to 100%' : 'Fit the page to the pane';
  }

  function whichPage() {
    const above = desk.scrollTop + desk.clientHeight * 0.35;
    for (let i = 0; i < pages.children.length; i++) {
      const el = pages.children[i];
      if (el.offsetTop + el.offsetHeight > above) return i;
    }
    return Math.max(0, pages.children.length - 1);
  }

  function updateLabel() {
    current = whichPage();
    const total = info && info.valid ? info.pages : current + 1;
    pageLabel.textContent = `Page ${current + 1} of ${total}`;
    callbacks.onCurrentPage(current);
  }

  function empty(message) {
    pages.replaceChildren(
      Object.assign(document.createElement('div'), {
        className: 'pages-empty',
        textContent: message,
      }),
    );
  }

  /** The words of a page, as spans a reader can select and copy. */
  function textLayer(page) {
    const layer = document.createElement('div');
    layer.className = 'text-layer';
    if (!info) return layer;
    const text = engine.pageText(page);
    const { width, height } = info;
    const word = (w) => {
      const span = document.createElement('span');
      span.className = 'tl-word';
      span.textContent = w[4];
      span.style.left = `${(w[1] / width) * 100}%`;
      span.style.bottom = `${(1 - w[2] / height) * 100}%`;
      span.style.fontSize = `calc(${w[3]}pt * var(--pxpt, 1.3))`;
      layer.appendChild(span);
    };
    const link = (l) => {
      const anchor = document.createElement('a');
      anchor.className = 'page-link';
      anchor.href = l[0].startsWith('#') ? '#' : l[0];
      if (!l[0].startsWith('#')) {
        anchor.target = '_blank';
        anchor.rel = 'noopener';
      } else {
        anchor.dataset.anchor = l[0].slice(1);
      }
      anchor.style.left = `${(l[1] / width) * 100}%`;
      anchor.style.top = `${(l[2] / height) * 100}%`;
      anchor.style.width = `${(l[3] / width) * 100}%`;
      anchor.style.height = `${(l[4] / height) * 100}%`;
      layer.appendChild(anchor);
    };
    text.words.forEach(word);
    text.links.forEach(link);
    return layer;
  }

  function render(next) {
    const had = info;
    info = next;
    pendingBadge.hidden = !!next.valid;
    if (!next.valid) {
      // The pages of the last good compile stay while the problem is fixed.
      if (!had) empty('Nothing to lay out yet — start writing on the left.');
      return;
    }
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < next.pages; i++) {
      const page = document.createElement('div');
      page.className = 'page';
      page.dataset.index = i;
      page.innerHTML = engine.pageSVG(i);
      page.appendChild(textLayer(i));
      fragment.appendChild(page);
    }
    pages.replaceChildren(fragment);
    applySize();
    requestAnimationFrame(updateLabel);
  }

  function setZoom(next) {
    if (next === 'fit') zoom = null;
    else if (next === 'toggle') zoom = zoom === null ? 100 : null;
    else zoom = Math.max(40, Math.min(240, next));
    applySize();
  }

  function step(direction) {
    const now = zoom === null ? (fitted() / pt()) * 100 : zoom;
    setZoom(Math.round(now + direction * 10));
  }

  // What a click on a link in a page does.
  pages.addEventListener('click', (event) => {
    const link = event.target.closest('.page-link');
    if (!link || !link.dataset.anchor || !info) return;
    const place = (info.anchors || {})[link.dataset.anchor];
    if (!place) return;
    event.preventDefault();
    const el = pages.children[place[0]];
    if (!el) return;
    desk.scrollTo({
      top: el.offsetTop + (place[1] / info.height) * el.offsetHeight - 14,
      behavior: 'smooth',
    });
  });

  desk.addEventListener('scroll', () => requestAnimationFrame(updateLabel), { passive: true });
  new ResizeObserver(() => {
    applySize();
    updateLabel();
  }).observe(desk);

  zoomIn.addEventListener('click', () => step(1));
  zoomOut.addEventListener('click', () => step(-1));
  zoomLabel.addEventListener('click', () => setZoom('toggle'));

  return {
    render,
    setZoom,
    updateLabel,
    get currentPage() {
      return current;
    },
    get zoom() {
      return zoom;
    },
  };
}
