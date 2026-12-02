/* Sfogliabile — visualizzatore statico per GitHub Pages. */
import { LocalBinaryDataFactory } from './binary-data.js';
const $ = id => document.getElementById(id);
const config = { brand: 'SFOGLIABILE', title: '', pdf: './documento.pdf', downloadName: 'documento.pdf', ...window.FLIPBOOK_CONFIG };
const ui = Object.fromEntries(['stage','book-mount','loading','loading-text','error','error-text','open','error-open','retry','file','download','fullscreen','previous','next','page','page-form','total','hint','reading-mode','announcement','document-title','footer-note','zoom','zoom-dialog','zoom-title','zoom-canvas','zoom-scroll','zoom-level','zoom-out','zoom-in','zoom-close','zoom-previous','zoom-next','zoom-loading','password-dialog','password','password-form','password-message','password-cancel'].map(id => [id, $(id)]));
let pdfjs, pdf, loadingTask, book, bookHost, generation = 0, current = 1, total = 0;
let ratio = 1.414, slots = 2, pageWidth = 0, ready = false, pumping = false;
let desired = [], imageCache = new Map(), activeTasks = new Set(), downloadURL = '', localURL = '';
let fileName = config.downloadName, resizeTimer, lastGeometry = '', passwordReply;
let zoomPage = 1, zoomScale = 1, zoomTask, zoomSequence = 0, toastTimer;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchReader = matchMedia('(pointer: coarse)').matches;
let touchStart = null;

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

function setControls() {
  ui.download.disabled = !ready;
  ui.zoom.disabled = !ready;
  ui.page.disabled = !ready;
  ui.previous.disabled = !ready || current <= 1;
  const end = slots === 2 && current > 1 ? Math.min(total, current + 1) : current;
  ui.next.disabled = !ready || end >= total;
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

function makeSheet(number) {
  const sheet = document.createElement('div');
  sheet.className = 'page-sheet';
  sheet.dataset.page = number;
  sheet.setAttribute('role', 'img');
  sheet.setAttribute('aria-label', `Pagina ${number}`);
  const img = document.createElement('img');
  img.className = 'page-image';
  img.alt = '';
  img.draggable = false;
  if (imageCache.has(number)) img.src = imageCache.get(number);
  const placeholder = document.createElement('span');
  placeholder.className = 'page-placeholder';
  placeholder.textContent = `Pagina ${number} · caricamento…`;
  sheet.append(img, placeholder);
  return sheet;
}

function updateState() {
  if (!ready) return;
  current = book ? Math.min(total, book.getCurrentPageIndex() + 1) : 1;
  ui.page.value = current;
  ui.page.max = total;
  ui.total.textContent = `/ ${total}`;
  const last = slots === 2 && current > 1 ? Math.min(total, current + 1) : current;
  const label = last > current ? `Pagine ${current}–${last} di ${total}` : `Pagina ${current} di ${total}`;
  ui.announcement.textContent = label;
  ui['reading-mode'].textContent = slots === 2 ? 'DOPPIA PAGINA' : 'PAGINA SINGOLA';
  ui.hint.textContent = total === 1 ? 'Usa “Ingrandisci” per leggere i dettagli.' : slots === 1 ? 'Scorri a destra o sinistra, oppure usa le frecce.' : 'Trascina un angolo o usa le frecce per sfogliare.';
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
  pumpImages();
}

function buildBook(force = false) {
  if (!ready || !pdf) return;
  const rect = ui.stage.getBoundingClientRect();
  const width = Math.max(100, rect.width - (innerWidth > 740 ? 36 : 4));
  const height = Math.max(60, rect.height - (innerWidth > 740 ? 40 : 30));
  const nextSlots = width >= 700 && total > 1 ? 2 : 1;
  const pw = Math.max(30, Math.floor(Math.min(width / nextSlots, height / ratio)));
  const ph = Math.round(pw * ratio);
  const geometry = `${pw}/${ph}/${nextSlots}`;
  if (!force && lastGeometry === geometry) return;
  const restore = current;
  if (book) { book.destroy(); book = null; }
  ui['book-mount'].replaceChildren();
  slots = nextSlots;
  pageWidth = pw;
  lastGeometry = geometry;
  bookHost = document.createElement('div');
  bookHost.className = 'book';
  bookHost.style.width = `${pw * slots}px`;
  bookHost.style.height = `${ph}px`;
  ui['book-mount'].append(bookHost);
  const sheets = Array.from({ length: total }, (_, i) => makeSheet(i + 1));
  if (total === 1) {
    sheets[0].style.cssText = 'width:100%;height:100%';
    bookHost.append(sheets[0]);
    updateState();
    return;
  }
  book = new St.PageFlip(bookHost, {
    width: pw, height: ph, size: 'fixed', autoSize: false,
    usePortrait: true, showCover: true, startPage: Math.max(0, restore - 1),
    maxShadowOpacity: 0.22, drawShadow: true,
    flippingTime: reducedMotion ? 1 : 650,
    mobileScrollSupport: false, swipeDistance: 28,
    useMouseEvents: !touchReader,
    showPageCorners: !reducedMotion, disableFlipByClick: false
  });
  book.on('flip', updateState);
  book.on('init', updateState);
  book.on('changeOrientation', updateState);
  book.loadFromHTML(sheets);
  updateState();
}

async function raster(number, width, token) {
  const page = await pdf.getPage(number);
  if (token !== generation) throw new Error('cancelled');
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(width / base.width, Math.sqrt(2400000 / (base.width * base.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, background: '#ffffff' });
  activeTasks.add(task);
  try { await task.promise; } finally { activeTasks.delete(task); }
  if (token !== generation) { canvas.width = 0; throw new Error('cancelled'); }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('Impossibile disegnare la pagina.');
  return URL.createObjectURL(blob);
}

async function pumpImages() {
  if (pumping || !ready) return;
  pumping = true;
  const token = generation;
  try {
    while (token === generation && ready) {
      const number = desired.find(n => !imageCache.has(n));
      if (!number) break;
      const url = await raster(number, 1500, token);
      if (token !== generation) { URL.revokeObjectURL(url); break; }
      imageCache.set(number, url);
      putImage(number, url);
      if (imageCache.size > 12) {
        for (const [n, oldURL] of imageCache) {
          if (desired.includes(n)) continue;
          for (const img of pageElements(n)) img.removeAttribute('src');
          URL.revokeObjectURL(oldURL);
          imageCache.delete(n);
          if (imageCache.size <= 12) break;
        }
      }
    }
  } catch (error) {
    if (token === generation && error.name !== 'RenderingCancelledException') {
      console.error(error);
      toast('Una pagina non è leggibile. Puoi scaricare il PDF originale.');
    }
  } finally {
    pumping = false;
    if (token !== generation && ready) pumpImages();
  }
}

async function loadDocument(file = null, initialPage = 1) {
  const token = ++generation;
  ready = false;
  setControls();
  ui['zoom-dialog'].close();
  ui['password-dialog'].close();
  passwordReply = null;
  for (const task of activeTasks) task.cancel();
  if (book) { book.destroy(); book = null; }
  ui['book-mount'].replaceChildren();
  for (const url of imageCache.values()) URL.revokeObjectURL(url);
  imageCache.clear();
  desired = [];
  if (localURL) { URL.revokeObjectURL(localURL); localURL = ''; }
  if (loadingTask) { const old = loadingTask; loadingTask = null; await old.destroy().catch(() => {}); }
  if (token !== generation) return;
  pdf = null;
  total = 0;
  current = 1;
  ui.page.value = 1;
  ui.total.textContent = '/ —';
  ui.error.hidden = true;
  ui.loading.hidden = false;
  ui['loading-text'].textContent = 'Apertura del documento…';
  ui.stage.setAttribute('aria-busy', 'true');
  try {
    const source = file ? { data: new Uint8Array(await file.arrayBuffer()) } : { url: new URL(config.pdf, document.baseURI).href };
    if (token !== generation) return;
    loadingTask = pdfjs.getDocument({
      ...source,
      cMapUrl: new URL('../vendor/pdfjs/', import.meta.url).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
      wasmUrl: new URL('../vendor/pdfjs/wasm/', import.meta.url).href,
      iccUrl: new URL('../vendor/pdfjs/iccs/', import.meta.url).href,
      BinaryDataFactory: LocalBinaryDataFactory, useWorkerFetch: false,
      useSystemFonts: false, isEvalSupported: false, enableXfa: false
    });
    const thisTask = loadingTask;
    loadingTask.onProgress = ({ loaded, total: bytes }) => {
      if (token === generation && bytes > 0) ui['loading-text'].textContent = `Apertura del documento… ${Math.min(100, Math.round(100 * loaded / bytes))}%`;
    };
    loadingTask.onPassword = (reply, reason) => {
      if (token !== generation) return;
      passwordReply = reply;
      ui['password-message'].textContent = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'Password non corretta. Riprova.' : 'Inserisci la password del documento.';
      ui.password.value = '';
      if (!ui['password-dialog'].open) ui['password-dialog'].showModal();
      ui.password.focus();
    };
    const doc = await thisTask.promise;
    if (token !== generation) return;
    pdf = doc;
    total = pdf.numPages;
    const first = await pdf.getPage(1);
    const viewport = first.getViewport({ scale: 1 });
    ratio = viewport.height / viewport.width;
    const metadata = await pdf.getMetadata().catch(() => null);
    if (token !== generation) return;
    const title = config.title || metadata?.info?.Title || (file ? file.name.replace(/\.pdf$/i, '') : 'Il tuo documento');
    ui['document-title'].textContent = title;
    document.title = `${title} · ${config.brand}`;
    if (file) {
      localURL = URL.createObjectURL(file);
      downloadURL = localURL;
      fileName = file.name;
      ui['footer-note'].textContent = 'PDF aperto sul tuo dispositivo.';
      ui['footer-note'].title = 'Questo file non viene caricato online.';
    } else {
      downloadURL = new URL(config.pdf, document.baseURI).href;
      fileName = config.downloadName || 'documento.pdf';
      ui['footer-note'].textContent = 'Il piacere di sfogliare.';
      ui['footer-note'].removeAttribute('title');
    }
    current = Math.max(1, Math.min(total, initialPage));
    ui['loading-text'].textContent = 'Preparazione delle pagine…';
    const firstURL = await raster(current, 1500, token);
    if (token !== generation) { URL.revokeObjectURL(firstURL); return; }
    imageCache.set(current, firstURL);
    ready = true;
    ui.loading.hidden = true;
    ui.stage.setAttribute('aria-busy', 'false');
    buildBook(true);
  } catch (error) {
    if (token !== generation) return;
    console.error(error);
    let message = 'Non riesco ad aprire il documento. Controlla che il file sia un PDF valido, oppure scegli un altro PDF.';
    if (location.protocol === 'file:') message = 'Apri questa pagina da GitHub Pages o da un server locale. In alternativa usa “Apri PDF” se il browser lo consente.';
    else if (!file && (error.name === 'MissingPDFException' || /404|fetch|network/i.test(error.message))) message = 'Il documento online non è disponibile. Puoi aprire un PDF dal dispositivo. Per pubblicarlo, caricalo nel repository con il nome documento.pdf.';
    showError(message);
  }
}

function goTo(number, animated = true) {
  if (!ready) return;
  number = Math.max(1, Math.min(total, Math.trunc(Number(number)) || 1));
  if (!book) return;
  try {
    if (animated && !reducedMotion) book.flip(number - 1, 'bottom');
    else { book.turnToPage(number - 1); updateState(); }
  } catch { book.turnToPage(number - 1); updateState(); }
}

function previous() { if (book && !ui.previous.disabled) book.flipPrev('bottom'); }
function next() { if (book && !ui.next.disabled) book.flipNext('bottom'); }

function syncZoomControls() {
  ui['zoom-title'].textContent = `Pagina ${zoomPage} di ${total}`;
  ui['zoom-level'].textContent = `${Math.round(zoomScale * 100)}%`;
  ui['zoom-out'].disabled = zoomScale <= 0.75;
  ui['zoom-in'].disabled = zoomScale >= 3;
  ui['zoom-previous'].disabled = zoomPage <= 1;
  ui['zoom-next'].disabled = zoomPage >= total;
}

async function renderZoom() {
  if (!ready || !ui['zoom-dialog'].open) return;
  const sequence = ++zoomSequence, token = generation;
  if (zoomTask) zoomTask.cancel();
  syncZoomControls();
  ui['zoom-loading'].hidden = false;
  try {
    const page = await pdf.getPage(zoomPage);
    if (sequence !== zoomSequence || token !== generation) return;
    const base = page.getViewport({ scale: 1 });
    const cssWidth = Math.max(100, ui['zoom-scroll'].clientWidth - (innerWidth > 740 ? 40 : 24)) * zoomScale;
    const factor = Math.min(devicePixelRatio || 1, 2, 4096 / cssWidth, Math.sqrt(8000000 / (cssWidth * cssWidth * base.height / base.width)));
    const viewport = page.getViewport({ scale: cssWidth * factor / base.width });
    const canvas = ui['zoom-canvas'];
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssWidth * base.height / base.width}px`;
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, background: '#ffffff' });
    zoomTask = task;
    activeTasks.add(task);
    try { await task.promise; } finally { activeTasks.delete(task); if (zoomTask === task) zoomTask = null; }
  } catch (error) {
    if (error.name !== 'RenderingCancelledException' && token === generation) toast('Impossibile ingrandire questa pagina. Puoi scaricare il PDF.');
  } finally {
    if (sequence === zoomSequence) ui['zoom-loading'].hidden = true;
  }
}

ui.open.addEventListener('click', () => ui.file.click());
ui['error-open'].addEventListener('click', () => ui.file.click());
ui.retry.addEventListener('click', () => loadDocument());
ui.file.addEventListener('change', () => {
  const file = ui.file.files[0];
  ui.file.value = '';
  if (!file) return;
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) { toast('Scegli un file in formato PDF.'); return; }
  loadDocument(file);
});
ui.previous.addEventListener('click', previous);
ui.next.addEventListener('click', next);
// Sui telefoni il gesto di sfoglio accetta anche scorrimenti lenti.
// L'animazione resta quella del libro; il trascinamento degli angoli resta
// disponibile con mouse/trackpad sui dispositivi con puntatore preciso.
ui.stage.addEventListener('touchstart', event => {
  touchStart = null;
  if (!touchReader || !ready || !book || event.touches.length !== 1) return;
  const touch = event.touches[0];
  touchStart = { x: touch.clientX, y: touch.clientY, time: performance.now(), token: generation };
}, { passive: true });
ui.stage.addEventListener('touchmove', event => {
  if (!touchStart || event.touches.length !== 1) { touchStart = null; return; }
  const dx = event.touches[0].clientX - touchStart.x;
  const dy = event.touches[0].clientY - touchStart.y;
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10 && event.cancelable) event.preventDefault();
}, { passive: false });
ui.stage.addEventListener('touchend', event => {
  const start = touchStart;
  touchStart = null;
  if (!start || start.token !== generation || !ready || !book || !event.changedTouches.length || event.touches.length) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
  const duration = performance.now() - start.time;
  if (duration > 1800 || book.getState() !== 'read') return;
  if (Math.abs(dx) > Math.max(35, pageWidth * 0.12) && Math.abs(dy) < Math.abs(dx) * 0.7) {
    if (event.cancelable) event.preventDefault();
    dx < 0 ? next() : previous();
  } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && duration < 500) {
    const rect = bookHost.getBoundingClientRect();
    if (event.cancelable) event.preventDefault();
    touch.clientX < rect.left + rect.width * 0.35 ? previous() : next();
  }
}, { passive: false });
ui.stage.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
ui['page-form'].addEventListener('submit', event => { event.preventDefault(); goTo(ui.page.value, false); ui.page.blur(); });
ui.page.addEventListener('change', () => goTo(ui.page.value, false));
ui.download.addEventListener('click', () => {
  if (!ready) return;
  const anchor = document.createElement('a');
  anchor.href = downloadURL;
  anchor.download = fileName;
  anchor.target = '_blank';
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
});
ui.fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else toast('Per una vista più ampia, ruota il dispositivo in orizzontale.');
  } catch { toast('Lo schermo intero non è disponibile in questo browser.'); }
});
document.addEventListener('fullscreenchange', () => ui.fullscreen.setAttribute('aria-label', document.fullscreenElement ? 'Esci da schermo intero' : 'Schermo intero'));
ui.zoom.addEventListener('click', () => {
  if (!ready) return;
  zoomPage = current;
  zoomScale = 1;
  ui['zoom-dialog'].showModal();
  ui['zoom-scroll'].scrollTo(0, 0);
  renderZoom();
});
ui['zoom-close'].addEventListener('click', () => ui['zoom-dialog'].close());
ui['zoom-dialog'].addEventListener('close', () => {
  ++zoomSequence;
  if (zoomTask) { zoomTask.cancel(); zoomTask = null; }
  ui['zoom-canvas'].width = 0;
  ui['zoom-canvas'].height = 0;
});
ui['zoom-out'].addEventListener('click', () => { zoomScale = Math.max(0.75, zoomScale - 0.25); renderZoom(); });
ui['zoom-in'].addEventListener('click', () => { zoomScale = Math.min(3, zoomScale + 0.25); renderZoom(); });
for (const [id, delta] of [['zoom-previous', -1], ['zoom-next', 1]]) ui[id].addEventListener('click', () => {
  zoomPage = Math.max(1, Math.min(total, zoomPage + delta));
  goTo(zoomPage, false);
  ui['zoom-scroll'].scrollTo(0, 0);
  renderZoom();
});
ui['password-form'].addEventListener('submit', event => { event.preventDefault(); const reply = passwordReply; passwordReply = null; ui['password-dialog'].close(); reply?.(ui.password.value); ui.password.value = ''; });
function cancelPassword() { passwordReply = null; ui['password-dialog'].close(); if (loadingTask) loadingTask.destroy(); showError('Apertura annullata. Scegli un altro PDF o riprova il documento online.'); }
ui['password-cancel'].addEventListener('click', cancelPassword);
ui['password-dialog'].addEventListener('cancel', event => { event.preventDefault(); cancelPassword(); });
document.addEventListener('keydown', event => {
  if (!ready || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || ui['zoom-dialog'].open || ui['password-dialog'].open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); previous(); }
  if (event.key === 'ArrowRight') { event.preventDefault(); next(); }
  if (event.key === 'Home') { event.preventDefault(); goTo(1, false); }
  if (event.key === 'End') { event.preventDefault(); goTo(total, false); }
});
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { buildBook(); if (ui['zoom-dialog'].open) renderZoom(); }, 180);
}).observe(ui.stage);
window.addEventListener('hashchange', () => { const n = Number(new URLSearchParams(location.hash.slice(1)).get('pagina')); if (ready && n) goTo(n, false); });
$('brand').textContent = config.brand;

try {
  pdfjs = await import('../vendor/pdfjs/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;
  const initial = Number(new URLSearchParams(location.hash.slice(1)).get('pagina')) || 1;
  await loadDocument(null, initial);
} catch (error) {
  console.error(error);
  showError(location.protocol === 'file:' ? 'Pubblica i file su GitHub Pages oppure aprili da un server locale: il doppio clic su index.html non avvia il lettore PDF.' : 'Il lettore non è stato caricato. Controlla di aver caricato anche le cartelle assets e vendor e usa un browser aggiornato.');
}
