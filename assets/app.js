/* Portfolio — lettore statico con controlli su due righe. */
import { LocalBinaryDataFactory } from './binary-data.js';
const $ = id => document.getElementById(id);
const config = { brand: 'PORTFOLIO', title: '', pdf: './portfolio.pdf', downloadName: 'portfolio.pdf', ...window.FLIPBOOK_CONFIG };
const ui = Object.fromEntries(['stage','book-mount','loading','loading-text','error','error-text','retry','home','contents','download','fullscreen','exit-fullscreen','previous','next','page','page-form','total','announcement','zoom-out','zoom-in','password-dialog','password','password-form','password-message','password-cancel'].map(id => [id, $(id)]));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchReader = matchMedia('(pointer: coarse)').matches;
let pdfjs, pdf, loadingTask, book, bookHost, bookSurface, generation = 0, current = 1, total = 0;
let ratio = 1.414, slots = 2, pageWidth = 0, zoomScale = 1, ready = false, pumping = false, navigating = false;
let desired = [], imageCache = new Map(), imageWidths = new Map(), pendingRenders = new Map();
let activeTasks = new Set(), pinnedPages = new Set(), deferredURLs = new Set();
let resizeTimer, lastGeometry = '', needsReflow = false, passwordReply, gesture = null, toastTimer;
let centerFrame = 0, centerContext = null, gestureFrame = 0;
let immersive = false;
const MIN_ZOOM = 0.5, MAX_ZOOM = 3;
const TURN_DURATION = reducedMotion ? 1 : 700;

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
function spreadForPage(number) {
  if (slots === 1 || number === 1) return [number];
  const first = 2 + 2 * Math.floor((number - 2) / 2);
  return first < total ? [first, first + 1] : [first];
}
function isTurning() { return !!book && book.getState() !== 'read'; }
function setControls() {
  const locked = !ready || navigating || isTurning() || !!gesture;
  ui.home.disabled = locked;
  ui.contents.disabled = locked || total < 2;
  ui.download.disabled = !ready;
  ui['zoom-in'].disabled = locked || zoomScale >= MAX_ZOOM;
  ui['zoom-out'].disabled = locked || zoomScale <= MIN_ZOOM;
  ui.page.disabled = locked;
  ui.previous.disabled = locked || current <= 1;
  ui.next.disabled = locked || Math.max(...spreadForPage(current)) >= total;
}
function showError(message) {
  ready = false;
  ui.loading.hidden = true;
  ui.error.hidden = false;
  ui['error-text'].textContent = message;
  ui.stage.setAttribute('aria-busy', 'false');
  setControls();
}
function pageElements(number) {
  return ui['book-mount'].querySelectorAll(`[data-page="${number}"] .page-image`);
}
function putImage(number, url) {
  for (const img of pageElements(number)) if (img.getAttribute('src') !== url) img.src = url;
}
function syncImages() {
  if (isTurning() || gesture) return;
  for (const [number, url] of imageCache) putImage(number, url);
  for (const url of deferredURLs) URL.revokeObjectURL(url);
  deferredURLs.clear();
}
function makeSheet(number) {
  const sheet = document.createElement('div');
  sheet.className = 'page-sheet';
  sheet.dataset.page = number;
  sheet.setAttribute('role', 'img');
  sheet.setAttribute('aria-label', `Pagina ${number}`);
  const img = document.createElement('img');
  img.className = 'page-image'; img.alt = ''; img.draggable = false;
  if (imageCache.has(number)) img.src = imageCache.get(number);
  const placeholder = document.createElement('span');
  placeholder.className = 'page-placeholder';
  placeholder.textContent = '…';
  sheet.append(img, placeholder);
  const links = document.createElement('div');
  links.className = 'page-links';
  for (const link of config.links || []) {
    if (link.page !== number || !Array.isArray(link.rect)) continue;
    const internal = Number.isInteger(link.targetPage) && link.targetPage >= 1 && link.targetPage <= total;
    let url = null;
    if (!internal) {
      try { url = new URL(link.href); } catch { continue; }
      if (!['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) continue;
    }
    const anchor = document.createElement('a');
    anchor.className = 'page-link'; anchor.href = internal ? `#pagina=${link.targetPage}` : url.href; anchor.draggable = false;
    anchor.setAttribute('aria-label', link.label); anchor.title = link.label;
    if (internal) {
      anchor.dataset.targetPage = link.targetPage;
      anchor.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        goTo(link.targetPage);
      });
    } else if (['https:', 'http:'].includes(url.protocol)) { anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; }
    const [x, y, w, h] = link.rect;
    Object.assign(anchor.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
    links.append(anchor);
  }
  sheet.append(links);
  return sheet;
}
function centerOffset(page) {
  if (slots !== 2) return 0;
  if (page === 1) return -pageWidth / 2;
  return total % 2 === 0 && page === total ? pageWidth / 2 : 0;
}
function applyCenter(offset) { if (bookHost) bookHost.style.transform = `translate3d(${offset}px,0,0)`; }
function installCoverBoundary(engine) {
  const renderer = engine.getRender();
  const voidArea = document.createElement('div');
  voidArea.className = 'book-boundary-void';
  voidArea.setAttribute('aria-hidden', 'true');
  voidArea.hidden = true;
  engine.getUI().getDistElement().append(voidArea);
  const drawBottom = renderer.drawBottomPage.bind(renderer);
  renderer.drawBottomPage = () => {
    voidArea.hidden = true;
    const calc = engine.getFlipController().getCalculation();
    const page = renderer.flippingPage;
    const isCover = page === engine.getPage(0) || page === engine.getPage(total - 1);
    // At either end, StPageFlip uses the same cover for the folding page and
    // the page revealed beneath it. The revealed area must instead be empty,
    // otherwise the old facing page remains visible until the turn ends.
    if (engine.getOrientation() !== 'landscape' || !calc || !page || !isCover || page !== renderer.bottomPage) {
      drawBottom();
      return;
    }
    const rect = engine.getBoundsRect(), backward = calc.getDirection() === 1;
    const points = calc.getBottomClipArea().filter(Boolean);
    if (points.length < 3) return;
    const polygon = points.map(p => `${backward ? rect.pageWidth - p.x : p.x}px ${p.y}px`).join(',');
    Object.assign(voidArea.style, {
      left: `${rect.left + (backward ? 0 : rect.pageWidth)}px`, top: `${rect.top}px`,
      width: `${rect.pageWidth}px`, height: `${rect.height}px`,
      zIndex: String(engine.getSettings().startZIndex + 3),
      clipPath: `polygon(${polygon})`, webkitClipPath: `polygon(${polygon})`
    });
    voidArea.hidden = false;
  };
}
function followTurn() {
  if (!book || !bookHost || !isTurning()) { centerFrame = 0; return; }
  const calc = book.getFlipController().getCalculation();
  if (calc && slots === 2) {
    if (!centerContext) {
      const direction = calc.getDirection() === 0 ? 1 : -1;
      const target = direction > 0 ? (current === 1 ? 2 : current + 2) : (current === 2 ? 1 : current - 2);
      centerContext = { from: centerOffset(current), to: centerOffset(Math.max(1, Math.min(total, target))) };
    }
    const progress = Math.max(0, Math.min(1, calc.getFlippingProgress() / 100));
    const eased = progress * progress * (3 - 2 * progress);
    applyCenter(centerContext.from + (centerContext.to - centerContext.from) * eased);
  }
  centerFrame = requestAnimationFrame(followTurn);
}
function targetWidth(number) {
  return spreadForPage(current).includes(number) ? Math.min(3000, Math.max(1500, Math.ceil(pageWidth * Math.min(devicePixelRatio || 1, 2)))) : 1500;
}
function updateState() {
  if (!ready) return;
  current = book ? Math.min(total, book.getCurrentPageIndex() + 1) : 1;
  ui.page.value = current;
  ui.page.max = total;
  ui.total.textContent = `/ ${total}`;
  const last = Math.max(...spreadForPage(current));
  ui.announcement.textContent = last > current ? `Pagine ${current}–${last} di ${total}` : `Pagina ${current} di ${total}`;
  if (!isTurning()) applyCenter(centerOffset(current));
  setControls();
  const url = new URL(location.href);
  url.hash = `pagina=${current}`;
  history.replaceState(null, '', url);
  desired = [];
  for (const n of [current, last, current + 1, current - 1, current + 2, current + 3, current - 2, current + 4]) {
    if (n >= 1 && n <= total && !desired.includes(n)) desired.push(n);
  }
  syncImages();
  pumpImages();
}
function buildBook(force = false, focus = null) {
  if (!ready || !pdf) return;
  if (isTurning() || gesture) { needsReflow = true; return; }
  const width = Math.max(80, ui.stage.clientWidth - 8);
  const height = Math.max(50, ui.stage.clientHeight - 8);
  // Keep the book layout: a single cover followed by facing pages on desktop.
  const nextSlots = !touchReader && total > 1 ? 2 : 1;
  const pw = Math.max(25, Math.floor(Math.min(width / nextSlots, height / ratio) * zoomScale));
  const ph = Math.round(pw * ratio);
  const geometry = `${pw}/${ph}/${nextSlots}`;
  if (!force && lastGeometry === geometry) return;
  slots = nextSlots; pageWidth = pw; lastGeometry = geometry; needsReflow = false;
  const mountWidth = Math.max(ui.stage.clientWidth, pw * slots + 8);
  const mountHeight = Math.max(ui.stage.clientHeight, ph + 8);
  ui['book-mount'].style.width = `${mountWidth}px`;
  ui['book-mount'].style.height = `${mountHeight}px`;
  if (!bookHost) {
    bookHost = document.createElement('div');
    bookHost.className = 'book';
    bookSurface = document.createElement('div'); bookSurface.className = 'book-surface';
    bookSurface.append(bookHost); ui['book-mount'].append(bookSurface);
  }
  Object.assign(bookSurface.style, { width: `${pw * slots}px`, height: `${ph}px` });
  Object.assign(bookHost.style, { width: `${pw * slots}px`, height: `${ph}px`, minWidth: `${pw}px`, minHeight: `${ph}px` });
  if (total === 1) {
    bookHost.classList.add('single');
    if (!bookHost.firstChild) bookHost.append(makeSheet(1));
    updateState();
  } else if (book) {
    // Reuse the same renderer and page DOM when resizing or zooming.
    // The renderer reads this public settings object in update().
    Object.assign(book.getSettings(), { width: pw, height: ph, minWidth: pw, maxWidth: pw, minHeight: ph, maxHeight: ph });
    book.update();
    updateState();
  } else {
    book = new St.PageFlip(bookHost, {
      width: pw, height: ph, size: 'fixed', autoSize: false,
      usePortrait: true, showCover: true, startPage: Math.max(0, current - 1),
      maxShadowOpacity: 0, drawShadow: false,
      flippingTime: TURN_DURATION,
      mobileScrollSupport: false, swipeDistance: 28, useMouseEvents: !touchReader,
      showPageCorners: !touchReader && !reducedMotion, disableFlipByClick: false
    });
    book.on('flip', updateState);
    book.on('init', updateState);
    book.on('changeOrientation', updateState);
    book.on('changeState', event => {
      // StPageFlip emits this event before assigning its new internal state.
      // Read the state after the callback returns, including when unlocking UI.
      queueMicrotask(() => {
        if (!ready || !book) return;
        bookHost.classList.toggle('is-turning', isTurning());
        if (event.data === 'read') {
          cancelAnimationFrame(centerFrame); centerFrame = 0; centerContext = null;
          applyCenter(centerOffset(current));
          navigating = false; pinnedPages.clear(); syncImages();
          if (needsReflow) buildBook(true);
          pumpImages();
        } else if (!centerFrame && !reducedMotion) {
          centerFrame = requestAnimationFrame(followTurn);
        }
        setControls();
      });
    });
    book.loadFromHTML(Array.from({ length: total }, (_, i) => makeSheet(i + 1)));
    // Keep the cover flexible like the inner pages: no rigid-card rotation.
    for (let i = 0; i < total; i++) book.getPage(i).setDensity('soft');
    installCoverBoundary(book);
    updateState();
  }
  ui.stage.scrollLeft = Math.max(0, (mountWidth - ui.stage.clientWidth) / 2);
  ui.stage.scrollTop = Math.max(0, (mountHeight - ui.stage.clientHeight) / 2);
  if (focus) {
    const rect = bookSurface.getBoundingClientRect();
    ui.stage.scrollLeft += rect.left + focus.x * rect.width - focus.clientX;
    ui.stage.scrollTop += rect.top + focus.y * rect.height - focus.clientY;
  }
}
async function raster(number, width, token) {
  const page = await pdf.getPage(number);
  if (token !== generation) throw new Error('cancelled');
  const base = page.getViewport({ scale: 1 });
  const cap = width > 1500 ? 6000000 : 2400000;
  const viewport = page.getViewport({ scale: Math.min(width / base.width, Math.sqrt(cap / (base.width * base.height))) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, background: '#ffffff' });
  activeTasks.add(task);
  try { await task.promise; } finally { activeTasks.delete(task); }
  if (token !== generation) { canvas.width = 0; throw new Error('cancelled'); }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0; canvas.height = 0;
  if (!blob) throw new Error('Impossibile disegnare la pagina.');
  return URL.createObjectURL(blob);
}
async function ensurePage(number, width = targetWidth(number), token = generation) {
  if (token !== generation) throw new Error('cancelled');
  if (imageCache.has(number) && imageWidths.get(number) >= width) return imageCache.get(number);
  if (pendingRenders.has(number)) {
    await pendingRenders.get(number);
    return ensurePage(number, width, token);
  }
  const work = (async () => {
    const url = await raster(number, width, token);
    const decoded = new Image(); decoded.src = url;
    try { await decoded.decode(); } catch { URL.revokeObjectURL(url); throw new Error('Impossibile preparare la pagina.'); }
    if (token !== generation) { URL.revokeObjectURL(url); throw new Error('cancelled'); }
    const old = imageCache.get(number);
    imageCache.set(number, url); imageWidths.set(number, width);
    if (old) deferredURLs.add(old);
    syncImages();
    return url;
  })();
  pendingRenders.set(number, work);
  try { return await work; } finally { if (pendingRenders.get(number) === work) pendingRenders.delete(number); }
}
function evictImages() {
  if (isTurning()) return;
  for (const [number, url] of imageCache) {
    if (imageCache.size <= 12) break;
    if (desired.includes(number) || pinnedPages.has(number)) continue;
    for (const img of pageElements(number)) img.removeAttribute('src');
    URL.revokeObjectURL(url); imageCache.delete(number); imageWidths.delete(number);
  }
}
async function pumpImages() {
  if (pumping || !ready || isTurning() || navigating || gesture) return;
  pumping = true;
  const token = generation;
  try {
    while (token === generation && ready && !isTurning() && !navigating && !gesture) {
      const number = desired.find(n => !imageCache.has(n) || imageWidths.get(n) < targetWidth(n));
      if (!number) break;
      await ensurePage(number, targetWidth(number), token);
      evictImages();
    }
  } catch (error) {
    if (token === generation && error.name !== 'RenderingCancelledException') {
      console.error(error); toast('Una pagina non è leggibile. Puoi scaricare il PDF originale.');
    }
  } finally {
    pumping = false;
    if (token !== generation && ready) pumpImages();
  }
}
async function loadDocument(initialPage = 1) {
  const token = ++generation;
  ready = false; navigating = false; gesture = null; zoomScale = 1; setControls();
  cancelAnimationFrame(centerFrame); centerFrame = 0; centerContext = null;
  cancelAnimationFrame(gestureFrame); gestureFrame = 0; ui.stage.classList.remove('is-gesturing');
  ui['password-dialog'].close(); passwordReply = null;
  for (const task of activeTasks) task.cancel();
  if (book) { book.destroy(); book = null; }
  bookHost = null; bookSurface = null; ui['book-mount'].replaceChildren();
  ui['book-mount'].style.width = ''; ui['book-mount'].style.height = '';
  for (const url of [...imageCache.values(), ...deferredURLs]) URL.revokeObjectURL(url);
  imageCache.clear(); imageWidths.clear(); pendingRenders.clear(); deferredURLs.clear(); pinnedPages.clear(); desired = [];
  if (loadingTask) { const old = loadingTask; loadingTask = null; await old.destroy().catch(() => {}); }
  if (token !== generation) return;
  pdf = null; total = 0; current = 1; ui.page.value = 1; ui.total.textContent = '/ —';
  ui.error.hidden = true; ui.loading.hidden = false;
  ui.stage.scrollTo(0, 0); ui['loading-text'].textContent = 'Apertura del documento…'; ui.stage.setAttribute('aria-busy', 'true');
  try {
    loadingTask = pdfjs.getDocument({
      url: new URL(config.pdf, document.baseURI).href,
      cMapUrl: new URL('../vendor/pdfjs/', import.meta.url).href, cMapPacked: true,
      standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
      wasmUrl: new URL('../vendor/pdfjs/wasm/', import.meta.url).href,
      iccUrl: new URL('../vendor/pdfjs/iccs/', import.meta.url).href,
      BinaryDataFactory: LocalBinaryDataFactory, useWorkerFetch: false,
      useSystemFonts: false, isEvalSupported: false, enableXfa: false
    });
    loadingTask.onProgress = ({ loaded, total: bytes }) => {
      if (token === generation && bytes > 0) ui['loading-text'].textContent = `Apertura del documento… ${Math.min(100, Math.round(100 * loaded / bytes))}%`;
    };
    loadingTask.onPassword = (reply, reason) => {
      if (token !== generation) return;
      passwordReply = reply; ui.password.value = '';
      ui['password-message'].textContent = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'Password non corretta. Riprova.' : 'Inserisci la password del documento.';
      if (!ui['password-dialog'].open) ui['password-dialog'].showModal();
      ui.password.focus();
    };
    pdf = await loadingTask.promise;
    if (token !== generation) return;
    total = pdf.numPages;
    const first = await pdf.getPage(1);
    const viewport = first.getViewport({ scale: 1 }); ratio = viewport.height / viewport.width;
    const metadata = await pdf.getMetadata().catch(() => null);
    if (token !== generation) return;
    document.title = `${config.title || metadata?.info?.Title || 'Portfolio'} · ${config.brand}`;
    current = Math.max(1, Math.min(total, Math.trunc(initialPage) || 1));
    ui['loading-text'].textContent = 'Preparazione delle pagine…';
    await ensurePage(current, 1500, token);
    if (token !== generation) return;
    ready = true; ui.loading.hidden = true; ui.stage.setAttribute('aria-busy', 'false'); buildBook(true);
  } catch (error) {
    if (token !== generation) return;
    console.error(error);
    let message = 'Non riesco ad aprire il portfolio. Controlla il documento e riprova.';
    if (location.protocol === 'file:') message = 'Apri questa pagina da GitHub Pages o da un server locale.';
    else if (error.name === 'MissingPDFException' || /404|fetch|network/i.test(error.message)) message = 'Il documento online non è disponibile. Controlla che portfolio.pdf sia presente nel repository.';
    showError(message);
  }
}
async function goTo(number, animated = true) {
  if (!ready || !book || navigating || isTurning() || gesture) return;
  number = Math.max(1, Math.min(total, Math.trunc(Number(number)) || 1));
  const destination = spreadForPage(number)[0];
  if (destination === current) { ui.page.value = current; return; }
  const engine = book, token = generation;
  navigating = true; pinnedPages = new Set(spreadForPage(number)); setControls();
  try {
    await Promise.all([...pinnedPages].map(n => ensurePage(n, targetWidth(n), token)));
    // Let in-flight PDF rendering finish before starting the visible animation.
    await Promise.allSettled([...pendingRenders.values()]);
    if (engine !== book || token !== generation) return;
    syncImages();
    if (animated && !reducedMotion) {
      engine.getSettings().flippingTime = TURN_DURATION;
      // Distant animated jumps (Contents / Home) must center on the actual
      // destination, not on the adjacent spread inferred by a normal turn.
      centerContext = { from: centerOffset(current), to: centerOffset(destination) };
      engine.flip(number - 1, 'bottom');
    }
    else {
      engine.turnToPage(number - 1);
      // Contents links and direct page jumps must update the visible sheets
      // before controls become available for the next navigation action.
      engine.getRender().drawFrame();
      updateState();
    }
  } catch (error) {
    if (token === generation) { console.error(error); toast('Impossibile aprire questa pagina. Puoi scaricare il PDF originale.'); }
  } finally {
    if (engine === book && !isTurning()) { centerContext = null; navigating = false; pinnedPages.clear(); setControls(); }
  }
}
function previous() { if (!ui.previous.disabled) goTo(current === 2 && slots === 2 ? 1 : current - slots); }
function next() { if (!ui.next.disabled) goTo(current === 1 && slots === 2 ? 2 : current + slots); }
function zoomBy(delta) {
  if (!ready || navigating || isTurning() || gesture) return;
  const stageRect = ui.stage.getBoundingClientRect(), rect = bookSurface.getBoundingClientRect();
  const clientX = stageRect.left + ui.stage.clientWidth / 2, clientY = stageRect.top + ui.stage.clientHeight / 2;
  const focus = { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height, clientX, clientY };
  zoomScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomScale + delta));
  buildBook(true, focus);
  ui.announcement.textContent = `Zoom ${Math.round(zoomScale * 100)} per cento`;
}
ui.retry.addEventListener('click', () => loadDocument());
ui.home.addEventListener('click', () => goTo(1));
ui.contents.addEventListener('click', () => goTo(2));
ui.previous.addEventListener('click', previous); ui.next.addEventListener('click', next);
ui['zoom-in'].addEventListener('click', () => zoomBy(0.25));
ui['zoom-out'].addEventListener('click', () => zoomBy(-0.25));
ui['page-form'].addEventListener('submit', event => { event.preventDefault(); goTo(ui.page.value, false); ui.page.blur(); });
ui.page.addEventListener('change', () => goTo(ui.page.value, false));
ui.download.addEventListener('click', () => {
  if (!ready) return;
  const anchor = document.createElement('a');
  anchor.href = new URL(config.pdf, document.baseURI).href; anchor.download = config.downloadName || 'portfolio.pdf';
  anchor.target = '_blank'; anchor.rel = 'noopener'; document.body.append(anchor); anchor.click(); anchor.remove();
});
function nativeFullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement; }
function syncFullscreenControls() {
  const active = immersive || !!nativeFullscreenElement();
  const label = active ? 'Esci da schermo intero' : 'Schermo intero';
  ui.fullscreen.setAttribute('aria-label', label); ui.fullscreen.title = label;
  ui.fullscreen.setAttribute('aria-pressed', active ? 'true' : 'false');
}
function setImmersive(active) {
  immersive = active;
  document.body.classList.toggle('reader-immersive', active);
  ui['exit-fullscreen'].hidden = !active;
  syncFullscreenControls();
  requestAnimationFrame(() => {
    buildBook(true);
    (active ? ui['exit-fullscreen'] : ui.fullscreen).focus({ preventScroll: true });
  });
}
async function toggleFullscreen() {
  if (immersive) { setImmersive(false); return; }
  if (nativeFullscreenElement()) {
    try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* The browser also provides its own fullscreen exit. */ }
    syncFullscreenControls();
    return;
  }
  try {
    const root = document.documentElement;
    if (root.requestFullscreen && document.fullscreenEnabled !== false) {
      await root.requestFullscreen({ navigationUI: 'hide' });
      syncFullscreenControls();
      return;
    }
    if (root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
      syncFullscreenControls();
      return;
    }
  } catch { /* iPhone and restricted browser contexts use the immersive view. */ }
  setImmersive(true);
}
ui.fullscreen.addEventListener('click', toggleFullscreen);
ui['exit-fullscreen'].addEventListener('click', () => setImmersive(false));
document.addEventListener('fullscreenchange', syncFullscreenControls);
document.addEventListener('webkitfullscreenchange', syncFullscreenControls);
function midpoint(touches) {
  return { x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 };
}
function distance(touches) {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}
function beginPinch(touches) {
  const mid = midpoint(touches), rect = bookSurface.getBoundingClientRect();
  gesture = {
    type: 'pinch', distance: Math.max(1, distance(touches)), startScale: zoomScale, scale: zoomScale,
    rect, x: (mid.x - rect.left) / rect.width, y: (mid.y - rect.top) / rect.height, mid
  };
  ui.stage.classList.add('is-gesturing');
  bookSurface.style.willChange = 'transform';
  setControls();
}
function previewPinch() {
  gestureFrame = 0;
  if (gesture?.type !== 'pinch' || !bookSurface) return;
  const g = gesture, relative = g.scale / g.startScale;
  const x = g.mid.x - g.rect.left - g.x * g.rect.width * relative;
  const y = g.mid.y - g.rect.top - g.y * g.rect.height * relative;
  bookSurface.style.transform = `translate3d(${x}px,${y}px,0) scale(${relative})`;
}
function finishPinch() {
  if (gesture?.type !== 'pinch') return;
  const g = gesture;
  cancelAnimationFrame(gestureFrame); gestureFrame = 0; gesture = null;
  bookSurface.style.transform = ''; bookSurface.style.willChange = '';
  ui.stage.classList.remove('is-gesturing');
  zoomScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, g.scale));
  buildBook(true, { x: g.x, y: g.y, clientX: g.mid.x, clientY: g.mid.y });
  ui.announcement.textContent = `Zoom ${Math.round(zoomScale * 100)} per cento`;
}
function startOneFinger(touch, target, suppressTap = false) {
  const rect = bookSurface.getBoundingClientRect();
  gesture = {
    type: zoomScale > 1.01 ? 'pan' : 'swipe', x: touch.clientX, y: touch.clientY,
    scrollLeft: ui.stage.scrollLeft, scrollTop: ui.stage.scrollTop,
    time: performance.now(), moved: false, target, suppressTap, dx: 0, dy: 0,
    onPage: touch.clientX >= rect.left && touch.clientX <= rect.right && touch.clientY >= rect.top && touch.clientY <= rect.bottom
  };
}
function dragPoint(g) {
  const bounds = g.engine.getBoundsRect(), gutter = bounds.left + bounds.pageWidth;
  const travel = Math.max(0, Math.min(bounds.pageWidth, g.direction === 0 ? -g.dx : g.dx));
  // A phone displays half of the two-page fold geometry. Map a screen-width
  // drag onto the complete turn, including backwards drags from the left edge.
  const distance = travel * (slots === 1 ? 2 : 1);
  return {
    x: gutter + (g.direction === 0 ? bounds.pageWidth - distance : slots === 1 ? travel : -bounds.pageWidth + distance),
    y: bounds.top + Math.max(1, Math.min(bounds.height - 1, (g.corner === 'top' ? bounds.height * .12 : bounds.height * .88) + g.dy))
  };
}
function resetPageDrag(g) {
  if (g?.engine === book && g.type === 'fold') {
    const controller = book.getFlipController(), renderer = book.getRender();
    renderer.setBottomPage(null); renderer.setFlippingPage(null); renderer.clearShadow();
    controller.reset(); controller.setState('read'); renderer.drawFrame();
    bookHost.classList.remove('is-turning');
  }
  if (gesture === g) gesture = null;
  pinnedPages.clear();
}
function finishPageDrag(g) {
  if (g.engine !== book || g.type !== 'fold') return;
  const controller = book.getFlipController(), calc = controller.getCalculation();
  if (!calc) { resetPageDrag(g); setControls(); return; }
  controller.fold(dragPoint(g));
  const travel = Math.max(0, g.direction === 0 ? -g.dx : g.dx);
  const velocity = travel / Math.max(1, performance.now() - g.time);
  const complete = travel >= pageWidth * .28 || (travel >= 35 && velocity >= .45);
  const bounds = book.getBoundsRect();
  gesture = null;
  controller.setState('flipping');
  controller.animateFlippingTo(calc.getPosition(), {
    x: complete ? -bounds.pageWidth : bounds.pageWidth,
    y: g.corner === 'top' ? 0 : bounds.height
  }, complete);
  setControls();
}
async function beginPageDrag(g) {
  g.direction = g.dx < 0 ? 0 : 1;
  const target = g.direction === 0 ? (current === 1 && slots === 2 ? 2 : current + slots) : (current === 2 && slots === 2 ? 1 : current - slots);
  if (target < 1 || target > total) { g.type = 'blocked'; return; }
  g.type = 'drag-loading'; g.engine = book;
  const rect = bookSurface.getBoundingClientRect();
  g.corner = g.y < rect.top + rect.height / 2 ? 'top' : 'bottom';
  const pages = [...new Set([...spreadForPage(current), ...spreadForPage(target)])];
  pinnedPages = new Set(pages); setControls();
  try {
    await Promise.all(pages.map(n => ensurePage(n)));
    if (gesture !== g || g.engine !== book || !ready) return;
    // Install decoded images before the folding renderer starts. Rendering
    // may finish during a gesture, when normal image synchronization is paused.
    for (const n of pages) putImage(n, imageCache.get(n));
    const bounds = book.getBoundsRect(), gutter = bounds.left + bounds.pageWidth;
    const controller = book.getFlipController();
    if (!controller.start({ x: gutter + (g.direction === 0 ? bounds.pageWidth - 1 : slots === 1 ? 1 : -bounds.pageWidth + 1), y: bounds.top + (g.corner === 'top' ? 1 : bounds.height - 1) })) {
      resetPageDrag(g); setControls(); return;
    }
    g.type = 'fold'; controller.fold(dragPoint(g));
    if (g.released) finishPageDrag(g);
  } catch (error) {
    if (gesture !== g || g.engine !== book) return;
    resetPageDrag(g); setControls();
    toast('Impossibile preparare la pagina. Riprova a sfogliare.');
  }
}
ui.stage.addEventListener('touchstart', event => {
  if (!ready || !book || navigating || (isTurning() && gesture?.type !== 'fold')) return;
  if (event.touches.length >= 2) {
    if (event.cancelable) event.preventDefault();
    if (gesture?.type === 'fold' || gesture?.type === 'drag-loading') resetPageDrag(gesture);
    if (gesture?.type !== 'pinch') beginPinch(event.touches);
  } else if (event.touches.length === 1) {
    startOneFinger(event.touches[0], event.target);
  }
}, { passive: false });
ui.stage.addEventListener('touchmove', event => {
  if (!gesture || !ready || (isTurning() && gesture.type !== 'fold')) return;
  if (event.touches.length >= 2) {
    if (event.cancelable) event.preventDefault();
    if (gesture.type === 'fold' || gesture.type === 'drag-loading') resetPageDrag(gesture);
    if (gesture?.type !== 'pinch') beginPinch(event.touches);
    gesture.scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, gesture.startScale * distance(event.touches) / gesture.distance));
    gesture.mid = midpoint(event.touches);
    if (!gestureFrame) gestureFrame = requestAnimationFrame(previewPinch);
  } else if (event.touches.length === 1 && gesture.type !== 'pinch') {
    const dx = event.touches[0].clientX - gesture.x, dy = event.touches[0].clientY - gesture.y;
    gesture.dx = dx; gesture.dy = dy;
    if (Math.hypot(dx, dy) > 5) gesture.moved = true;
    if (gesture.type === 'pan') {
      if (event.cancelable) event.preventDefault();
      ui.stage.scrollLeft = gesture.scrollLeft - dx;
      ui.stage.scrollTop = gesture.scrollTop - dy;
    } else if (gesture.type === 'fold' || gesture.type === 'drag-loading') {
      if (event.cancelable) event.preventDefault();
      if (gesture.type === 'fold') gesture.engine.getFlipController().fold(dragPoint(gesture));
    } else if (Math.abs(dx) > Math.abs(dy) * 1.15 && Math.abs(dx) > 10) {
      if (event.cancelable) event.preventDefault();
      if (gesture.type === 'swipe' && gesture.onPage && !gesture.suppressTap && !reducedMotion) beginPageDrag(gesture);
    }
  }
}, { passive: false });
ui.stage.addEventListener('touchend', event => {
  if (!gesture) return;
  if (gesture.type === 'pinch') {
    if (event.cancelable) event.preventDefault();
    finishPinch();
    if (event.touches.length === 1) startOneFinger(event.touches[0], event.target, true);
    else { gesture = null; syncImages(); pumpImages(); setControls(); }
    return;
  }
  if (event.touches.length) return;
  if (gesture.type === 'fold' || gesture.type === 'drag-loading') {
    if (event.cancelable) event.preventDefault();
    if (event.changedTouches.length) {
      gesture.dx = event.changedTouches[0].clientX - gesture.x;
      gesture.dy = event.changedTouches[0].clientY - gesture.y;
    }
    gesture.released = true;
    if (gesture.type === 'fold') finishPageDrag(gesture);
    return;
  }
  const g = gesture; gesture = null;
  if (!event.changedTouches.length || !ready || isTurning()) { setControls(); return; }
  const touch = event.changedTouches[0], dx = touch.clientX - g.x, dy = touch.clientY - g.y;
  const linked = g.target?.closest?.('a.page-link');
  if (g.type === 'pan' || g.type === 'blocked' || g.suppressTap) {
    if ((g.moved || g.suppressTap) && event.cancelable) event.preventDefault();
  } else if (performance.now() - g.time < 1800) {
    if (Math.abs(dx) > Math.max(35, pageWidth * 0.12) && Math.abs(dy) < Math.abs(dx) * 0.7) {
      if (event.cancelable) event.preventDefault(); dx < 0 ? next() : previous();
    } else if (!linked && Math.abs(dx) < 10 && Math.abs(dy) < 10 && performance.now() - g.time < 500) {
      const rect = bookHost.getBoundingClientRect();
      if (event.cancelable) event.preventDefault(); touch.clientX < rect.left + rect.width * 0.35 ? previous() : next();
    }
  }
  if (needsReflow) buildBook(true);
  syncImages(); pumpImages(); setControls();
}, { passive: false });
ui.stage.addEventListener('touchcancel', () => {
  if (gesture?.type === 'fold' || gesture?.type === 'drag-loading') resetPageDrag(gesture);
  cancelAnimationFrame(gestureFrame); gestureFrame = 0; gesture = null;
  if (bookSurface) { bookSurface.style.transform = ''; bookSurface.style.willChange = ''; }
  ui.stage.classList.remove('is-gesturing');
  if (needsReflow) buildBook(true);
  syncImages(); pumpImages(); setControls();
}, { passive: true });

ui['password-form'].addEventListener('submit', event => {
  event.preventDefault(); const reply = passwordReply; passwordReply = null;
  ui['password-dialog'].close(); reply?.(ui.password.value); ui.password.value = '';
});
function cancelPassword() {
  passwordReply = null; ui['password-dialog'].close(); if (loadingTask) loadingTask.destroy();
  showError('Apertura annullata. Puoi riprovare ad aprire il documento.');
}
ui['password-cancel'].addEventListener('click', cancelPassword);
ui['password-dialog'].addEventListener('cancel', event => { event.preventDefault(); cancelPassword(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && immersive) { event.preventDefault(); setImmersive(false); return; }
  if (!ready || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || ui['password-dialog'].open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); previous(); }
  if (event.key === 'ArrowRight') { event.preventDefault(); next(); }
  if (event.key === 'Home') { event.preventDefault(); goTo(1, false); }
  if (event.key === 'End') { event.preventDefault(); goTo(total, false); }
});
// A full-width fixed toolbar gives iOS an opaque top-edge colour to sample.
// Reserve its measured height, including the Home Screen safe area, so it
// never covers the book and changes of orientation remain automatic.
const toolbar = document.querySelector('.reader-tools');
function measureToolbar() {
  document.documentElement.style.setProperty('--tools-height', `${toolbar.getBoundingClientRect().height}px`);
}
measureToolbar();
new ResizeObserver(measureToolbar).observe(toolbar);
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => buildBook(), 180); }).observe(ui.stage);
window.addEventListener('hashchange', () => {
  const n = Number(new URLSearchParams(location.hash.slice(1)).get('pagina')); if (ready && n) goTo(n, false);
});
try {
  pdfjs = await import('../vendor/pdfjs/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;
  await loadDocument(Number(new URLSearchParams(location.hash.slice(1)).get('pagina')) || 1);
} catch (error) {
  console.error(error);
  showError(location.protocol === 'file:' ? 'Pubblica i file su GitHub Pages oppure aprili da un server locale.' : 'Il lettore non è stato caricato. Controlla che siano presenti anche le cartelle assets e vendor e usa un browser aggiornato.');
}
