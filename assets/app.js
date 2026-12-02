/* Portfolio — lettore statico con controlli su due righe. */
import { LocalBinaryDataFactory } from './binary-data.js';
const $ = id => document.getElementById(id);
const config = { brand: 'PORTFOLIO', title: '', pdf: './portfolio.pdf', downloadName: 'portfolio.pdf', ...window.FLIPBOOK_CONFIG };
const ui = Object.fromEntries(['stage','book-mount','loading','loading-text','error','error-text','retry','download','fullscreen','previous','next','page','page-form','total','announcement','zoom-out','zoom-in','password-dialog','password','password-form','password-message','password-cancel'].map(id => [id, $(id)]));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchReader = matchMedia('(pointer: coarse)').matches;
let pdfjs, pdf, loadingTask, book, bookHost, generation = 0, current = 1, total = 0;
let ratio = 1.414, slots = 2, pageWidth = 0, zoomScale = 1, ready = false, pumping = false, navigating = false;
let desired = [], imageCache = new Map(), imageWidths = new Map(), pendingRenders = new Map();
let activeTasks = new Set(), pinnedPages = new Set(), deferredURLs = new Set();
let resizeTimer, lastGeometry = '', needsReflow = false, passwordReply, touchStart, toastTimer;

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
  const locked = !ready || navigating || isTurning();
  ui.download.disabled = !ready;
  ui['zoom-in'].disabled = locked || zoomScale >= 3;
  ui['zoom-out'].disabled = locked || zoomScale <= 0.5;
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
  if (isTurning()) return;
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
  return sheet;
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
  if (bookHost) {
    const shift = slots === 2 && current === 1 ? -pageWidth / 2 : slots === 2 && total % 2 === 0 && current === total ? pageWidth / 2 : 0;
    bookHost.style.transform = `translateX(${shift}px)`;
  }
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
function buildBook(force = false) {
  if (!ready || !pdf) return;
  if (isTurning()) { needsReflow = true; return; }
  const width = Math.max(80, ui.stage.clientWidth - 40);
  const height = Math.max(50, ui.stage.clientHeight - 40);
  const nextSlots = width >= 700 && total > 1 ? 2 : 1;
  const pw = Math.max(25, Math.floor(Math.min(width / nextSlots, height / ratio) * zoomScale));
  const ph = Math.round(pw * ratio);
  const geometry = `${pw}/${ph}/${nextSlots}`;
  if (!force && lastGeometry === geometry) return;
  slots = nextSlots; pageWidth = pw; lastGeometry = geometry; needsReflow = false;
  const mountWidth = Math.max(ui.stage.clientWidth, pw * slots + 40);
  const mountHeight = Math.max(ui.stage.clientHeight, ph + 40);
  ui['book-mount'].style.width = `${mountWidth}px`;
  ui['book-mount'].style.height = `${mountHeight}px`;
  if (!bookHost) {
    bookHost = document.createElement('div');
    bookHost.className = 'book';
    ui['book-mount'].append(bookHost);
  }
  bookHost.classList.add('reflow');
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
      maxShadowOpacity: 0.22, drawShadow: true,
      flippingTime: reducedMotion ? 1 : 650,
      mobileScrollSupport: false, swipeDistance: 28, useMouseEvents: !touchReader,
      showPageCorners: !reducedMotion, disableFlipByClick: false
    });
    book.on('flip', updateState);
    book.on('init', updateState);
    book.on('changeOrientation', updateState);
    book.on('changeState', event => {
      // StPageFlip emits this event before assigning its new internal state.
      // Read the state after the callback returns, including when unlocking UI.
      queueMicrotask(() => {
        if (!ready || !book) return;
        if (event.data === 'read') {
          navigating = false; pinnedPages.clear(); syncImages();
          if (needsReflow) buildBook(true);
          pumpImages();
        }
        setControls();
      });
    });
    book.loadFromHTML(Array.from({ length: total }, (_, i) => makeSheet(i + 1)));
    updateState();
  }
  ui.stage.scrollLeft = Math.max(0, (mountWidth - ui.stage.clientWidth) / 2);
  ui.stage.scrollTop = Math.max(0, (mountHeight - ui.stage.clientHeight) / 2);
  requestAnimationFrame(() => bookHost?.classList.remove('reflow'));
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
  if (pumping || !ready || isTurning()) return;
  pumping = true;
  const token = generation;
  try {
    while (token === generation && ready && !isTurning()) {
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
  ready = false; navigating = false; zoomScale = 1; setControls();
  ui['password-dialog'].close(); passwordReply = null;
  for (const task of activeTasks) task.cancel();
  if (book) { book.destroy(); book = null; }
  bookHost = null; ui['book-mount'].replaceChildren();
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
  if (!ready || !book || navigating || isTurning()) return;
  number = Math.max(1, Math.min(total, Math.trunc(Number(number)) || 1));
  const engine = book, token = generation;
  navigating = true; pinnedPages = new Set(spreadForPage(number)); setControls();
  try {
    await Promise.all([...pinnedPages].map(n => ensurePage(n, targetWidth(n), token)));
    if (engine !== book || token !== generation) return;
    syncImages();
    if (animated && !reducedMotion) engine.flip(number - 1, 'bottom');
    else { engine.turnToPage(number - 1); updateState(); }
  } catch (error) {
    if (token === generation) { console.error(error); toast('Impossibile aprire questa pagina. Puoi scaricare il PDF originale.'); }
  } finally {
    if (engine === book && !isTurning()) { navigating = false; pinnedPages.clear(); setControls(); }
  }
}
function previous() { if (!ui.previous.disabled) goTo(current === 2 && slots === 2 ? 1 : current - slots); }
function next() { if (!ui.next.disabled) goTo(current === 1 && slots === 2 ? 2 : current + slots); }
function zoomBy(delta) {
  if (!ready || navigating || isTurning()) return;
  zoomScale = Math.max(0.5, Math.min(3, zoomScale + delta));
  buildBook(true);
  ui.announcement.textContent = `Zoom ${Math.round(zoomScale * 100)} per cento`;
}
ui.retry.addEventListener('click', () => loadDocument());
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
ui.fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else toast('Per una vista più ampia, ruota il dispositivo in orizzontale.');
  } catch { toast('Lo schermo intero non è disponibile in questo browser.'); }
});
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? 'Esci da schermo intero' : 'Schermo intero';
  ui.fullscreen.setAttribute('aria-label', label); ui.fullscreen.title = label;
  ui.fullscreen.setAttribute('aria-pressed', document.fullscreenElement ? 'true' : 'false');
});
ui.stage.addEventListener('touchstart', event => {
  touchStart = null;
  if (!touchReader || !ready || !book || zoomScale > 1 || event.touches.length !== 1) return;
  const touch = event.touches[0]; touchStart = { x: touch.clientX, y: touch.clientY, time: performance.now(), token: generation };
}, { passive: true });
ui.stage.addEventListener('touchmove', event => {
  if (!touchStart || event.touches.length !== 1) { touchStart = null; return; }
  const dx = event.touches[0].clientX - touchStart.x, dy = event.touches[0].clientY - touchStart.y;
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10 && event.cancelable) event.preventDefault();
}, { passive: false });
ui.stage.addEventListener('touchend', event => {
  const start = touchStart; touchStart = null;
  if (!start || start.token !== generation || !ready || !book || !event.changedTouches.length || event.touches.length) return;
  const touch = event.changedTouches[0], dx = touch.clientX - start.x, dy = touch.clientY - start.y;
  const duration = performance.now() - start.time;
  if (duration > 1800 || isTurning()) return;
  if (Math.abs(dx) > Math.max(35, pageWidth * 0.12) && Math.abs(dy) < Math.abs(dx) * 0.7) {
    if (event.cancelable) event.preventDefault(); dx < 0 ? next() : previous();
  } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && duration < 500) {
    const rect = bookHost.getBoundingClientRect();
    if (event.cancelable) event.preventDefault(); touch.clientX < rect.left + rect.width * 0.35 ? previous() : next();
  }
}, { passive: false });
ui.stage.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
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
  if (!ready || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || ui['password-dialog'].open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); previous(); }
  if (event.key === 'ArrowRight') { event.preventDefault(); next(); }
  if (event.key === 'Home') { event.preventDefault(); goTo(1, false); }
  if (event.key === 'End') { event.preventDefault(); goTo(total, false); }
});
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
