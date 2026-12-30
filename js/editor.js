/* Anotador — editor: páginas, herramientas, selección, historial, paneles, atajos e inserción de páginas. */
(function (A) {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const S = () => A.S;

  const INK = [['#111827', 'Negro'], ['#1D4ED8', 'Azul'], ['#DC2626', 'Rojo'], ['#16A34A', 'Verde'], ['#EA580C', 'Naranja'], ['#7C3AED', 'Morado'], ['#DB2777', 'Rosado'], ['#0891B2', 'Celeste']];
  const HLS = [['#FACC15', 'Amarillo'], ['#4ADE80', 'Verde'], ['#F472B6', 'Rosado'], ['#38BDF8', 'Celeste'], ['#FB923C', 'Naranja']];
  /* Paletas editables (se guardan en este equipo): tocar de nuevo un color elegido lo cambia. */
  const PAL_KEY = 'anotador.palette';
  function palStore() { try { return JSON.parse(localStorage.getItem(PAL_KEY)) || {}; } catch (e) { return {}; } }
  function palOf(kind) {
    const def = kind === 'hl' ? HLS : INK, saved = palStore()[kind] || [];
    return def.map(([c, n], i) => { const v = saved[i]; return v && v.toLowerCase() !== c.toLowerCase() ? [v, 'Color personalizado ' + (i + 1)] : [c, n]; });
  }
  function palSet(kind, i, hex) {
    const all = palStore(); const cur = palOf(kind).map((x) => x[0]); cur[i] = hex; all[kind] = cur; all.t = Date.now();
    try { localStorage.setItem(PAL_KEY, JSON.stringify(all)); } catch (e) { /* nada */ }
    if (A.sync) A.sync.schedule();
  }
  function palReset(kind) { const all = palStore(); delete all[kind]; all.t = Date.now(); try { localStorage.setItem(PAL_KEY, JSON.stringify(all)); } catch (e) { /* nada */ } if (A.sync) A.sync.schedule(); }
  A.onPaletteSync = () => { if (A.view === 'editor') renderPanel(); };
  const palEdited = (kind) => palOf(kind).some(([c], i) => c !== (kind === 'hl' ? HLS : INK)[i][0]);
  const penBtnSeen = () => { try { return localStorage.getItem('anotador.penBtn') === '1'; } catch (e) { return false; } };
  const FILLS = [['none', 'Sin relleno'], ['#FFFFFF', 'Blanco'], ['#FEF3C7', 'Amarillo claro'], ['#DBEAFE', 'Azul claro'], ['#DCFCE7', 'Verde claro'], ['#FCE7F3', 'Rosado claro'], ['#E5E7EB', 'Gris claro']];
  const W_LIM = { 'pen.w': [0.4, 10, 0.1, 0.2], 'hl.w': [2, 40, 0.5, 1], 'hl.a': [10, 100, 1, 5] }; // mínimo, máximo, paso de la barra, paso de − y +
  const W_SHAPE = { s: 1.2, m: 2, l: 3.2 }, R_ERASE = { s: 5, m: 11, l: 20 };

  const E = (A.E = {
    doc: null, pdf: null, bytes: null, zoom: 1, views: [], byId: new Map(),
    undo: [], redo: [], sel: null, clip: null, ptr: null, cur: 0, penSeen: (function () { try { return localStorage.getItem('anotador.penSeen') === '1'; } catch (e) { return false; } })(), saveTimer: null, thumbTimers: {}
  });

  /* ================= abrir / cerrar ================= */
  A.openDoc = async function (id) {
    const doc = await A.store.getDoc(id);
    if (!doc) { A.toast('No se encontró el documento.'); return; }
    if (E.pdf) { try { E.pdf.destroy(); } catch (e) { /* nada */ } }
    E.doc = doc; E.undo = []; E.redo = []; E.sel = null; E.pdf = null; E.bytes = null; E.cur = 0; E.edited = false;
    pdfPageCache = new Map(); thumbBase.clear();
    if (!doc.ann) doc.ann = {};
    if (doc.hasPdf) {
      E.bytes = await A.store.getFile(id);
      try { E.pdf = await A.loadPdf(E.bytes); } catch (e) { console.error(e); A.toast('No se pudo leer el PDF.'); return; }
    }
    A.view = 'editor';
    if (A.sync && A.auth && A.auth.signedIn()) A.sync.schedule(600); // traer lo último del otro equipo
    $('#library').classList.add('hidden');
    $('#editor').classList.remove('hidden');
    $('#doc-name').textContent = doc.name;
    updateSub();
    setStatus('saved');
    applyPanelVisibility();
    applyThumbs();
    setTool(S().tool, true);
    buildPages();
    fitWidth();
    renderThumbs();
    updateUndo();
  };

  async function closeDoc() {
    hideSelMenu();
    await saveNow();
    if (E.doc) {
      try {
        E.doc.thumb = await A.makeThumb(E.doc, E.pdf);
        if (E.edited) E.doc.updatedAt = Date.now(); // la miniatura nueva también viaja a Drive
        await A.store.putDoc(E.doc);
      } catch (e) { /* nada */ }
      if (A.sync) A.sync.schedule(800);
    }
    E.edited = false;
    E.io && E.io.disconnect();
    $('#pages').innerHTML = ''; $('#thumbs').innerHTML = '';
    E.views = []; E.byId.clear();
    if (E.pdf) { try { E.pdf.destroy(); } catch (e) { /* nada */ } E.pdf = null; }
    E.doc = null;
    A.showLibrary();
  }

  function updateSub() {
    const d = E.doc;
    $('#doc-sub').textContent = (d.folder ? d.folder + ' · ' : '') + d.pages.length + (d.pages.length === 1 ? ' página' : ' páginas');
  }

  /* ================= guardar ================= */
  function setStatus(s) {
    E.saveState = s;
    if (A.renderStatus) { A.renderStatus(); return; }
    const el = $('#save-status');
    el.classList.toggle('busy', s !== 'saved');
    el.classList.toggle('ok', s === 'saved');
    el.querySelector('span').textContent = s === 'saved' ? 'Guardado en este equipo' : s === 'saving' ? 'Guardando…' : 'Cambios sin guardar';
  }
  function dirty() {
    E.doc.updatedAt = Date.now(); E.edited = true;
    setStatus('dirty');
    clearTimeout(E.saveTimer);
    E.saveTimer = setTimeout(saveNow, 700);
  }
  async function saveNow() {
    clearTimeout(E.saveTimer); E.saveTimer = null;
    if (!E.doc) return;
    setStatus('saving');
    try { await A.store.putDoc(E.doc); setStatus('saved'); if (A.sync) A.sync.schedule(); }
    catch (e) { console.error(e); setStatus('dirty'); A.toast('No se pudo guardar. Revisa el espacio del equipo.'); }
  }
  A.editorFlush = async function () { if (E.saveTimer) await saveNow(); };
  /* Cambios que llegan del otro equipo mientras el documento está abierto */
  A.applyRemoteDoc = function (prev, next) {
    if (!E.doc || E.doc.id !== next.id) return;
    if (E.txt) { setTimeout(() => A.applyRemoteDoc(prev, next), 800); return; } // esperar a que termine de escribir
    if (E.ptr) { setTimeout(() => A.applyRemoteDoc(prev, next), 150); return; }
    const J = (x) => JSON.stringify(x || null);
    const mineMoved = J(E.doc.ann) !== J(prev.ann) || J(E.doc.pages) !== J(prev.pages);
    const target = mineMoved ? A.mergeDocs(prev, E.doc, next) : next;
    const pagesChanged = J(E.doc.pages) !== J(target.pages);
    const before = E.doc.ann;
    E.doc.pages = target.pages; E.doc.ann = target.ann || {};
    if (target.name !== E.doc.name) { E.doc.name = target.name; $('#doc-name').textContent = E.doc.name; }
    E.doc.folder = target.folder || '';
    if (!mineMoved) E.doc.updatedAt = next.updatedAt;
    if (pagesChanged) {
      const top = $('#viewport').scrollTop;
      clearSel(); pdfPageCache = new Map(pdfPageCache);
      buildPages(); $('#viewport').scrollTop = top; renderThumbs(); updateSub();
    } else {
      for (const v of E.views) {
        if (J(before[v.page.id]) === J(E.doc.ann[v.page.id])) continue;
        if (v.rendered) drawInk(v);
        scheduleThumb(v.page.id);
      }
      if (E.sel) refreshSelBox();
    }
    if (mineMoved) dirty();
  };
  window.addEventListener('beforeunload', (e) => { if (E.saveTimer) { saveNow(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && E.saveTimer) saveNow(); });

  /* ================= páginas en pantalla ================= */
  const dpr = () => Math.min(window.devicePixelRatio || 1, 3);

  function buildPages() {
    E.io && E.io.disconnect();
    const host = $('#pages');
    host.innerHTML = '';
    E.views = []; E.byId.clear();
    E.io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const v = en.target._v;
        v.visible = en.isIntersecting;
        if (en.isIntersecting) ensureRendered(v); else if (v.rendered) maybeFree(v);
      }
    }, { root: $('#viewport'), rootMargin: '900px 0px' });
    E.doc.pages.forEach((pg, i) => {
      const el = document.createElement('div');
      el.className = 'page';
      el.innerHTML = '<canvas class="base"></canvas><canvas class="img"></canvas><canvas class="hl"></canvas><canvas class="ink"></canvas><canvas class="live"></canvas><span class="num"></span>';
      const v = { page: pg, el, base: el.children[0], img: el.children[1], hl: el.children[2], ink: el.children[3], live: el.children[4], rendered: false, scale: 0, task: 0, visible: false };
      el._v = v;
      el.querySelector('.num').textContent = i + 1;
      host.appendChild(el);
      E.views.push(v); E.byId.set(pg.id, v);
      E.io.observe(el);
    });
    layoutPages();
  }

  function layoutPages() {
    for (const v of E.views) {
      v.el.style.width = Math.round(v.page.w * E.zoom) + 'px';
      v.el.style.height = Math.round(v.page.h * E.zoom) + 'px';
    }
    $('#btn-zoom-fit').textContent = Math.round(E.zoom * 100) + '%';
  }

  function renderScale(v) {
    let s = E.zoom * dpr();
    const maxSide = 4800;
    if (v.page.w * s > maxSide) s = maxSide / v.page.w;
    if (v.page.h * s > maxSide) s = maxSide / v.page.h;
    return s;
  }

  let pdfPageCache = new Map();
  function pdfPage(i) {
    if (!pdfPageCache.has(i)) pdfPageCache.set(i, E.pdf.getPage(i + 1));
    return pdfPageCache.get(i);
  }

  async function ensureRendered(v) {
    const s = renderScale(v);
    if (v.rendered && Math.abs(v.scale - s) < 0.01) return;
    const token = ++v.task;
    const W = Math.max(1, Math.round(v.page.w * s)), H = Math.max(1, Math.round(v.page.h * s));
    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const ctx = off.getContext('2d');
    try {
      if (v.page.kind === 'pdf' && E.pdf) {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
        const p = await pdfPage(v.page.pdfIndex);
        if (token !== v.task) return;
        await p.render({ canvasContext: ctx, viewport: p.getViewport({ scale: s * (v.page.w / p.getViewport({ scale: 1 }).width) }) }).promise;
      } else {
        ctx.setTransform(s, 0, 0, s, 0, 0);
        A.drawTemplate(ctx, v.page);
      }
    } catch (e) { if (token === v.task) console.warn('render', e); return; }
    if (token !== v.task) return;
    for (const c of [v.base, v.img, v.hl, v.ink, v.live]) { c.width = W; c.height = H; }
    v.base.getContext('2d').drawImage(off, 0, 0);
    v.scale = s; v.rendered = true;
    drawInk(v);
    if (E.sel && E.sel.pageId === v.page.id) drawSelOverlay();
  }

  function maybeFree(v) {
    if (E.views.length < 30) return;
    for (const c of [v.base, v.img, v.hl, v.ink, v.live]) { c.width = 1; c.height = 1; }
    v.rendered = false; v.scale = 0;
  }

  function rerenderVisible() {
    for (const v of E.views) if (v.visible) ensureRendered(v); else { v.rendered = false; }
  }

  function drawInk(v, hideIds, extra) {
    if (!v.rendered && !v.scale) return;
    const s = v.scale;
    const hl = v.hl.getContext('2d'), ink = v.ink.getContext('2d'), im = v.img.getContext('2d');
    for (const [c, el] of [[hl, v.hl], [ink, v.ink], [im, v.img]]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, el.width, el.height); c.setTransform(s, 0, 0, s, 0, 0); }
    let objs = annOf(v.page.id);
    if (E.txt && E.txt.v === v) hideIds = new Set([...(hideIds || []), E.txt.o.id]);
    if (extra) { // lo que se está moviendo se pinta en su mismo lugar del orden
      const mv = new Map(extra.map((o) => [o.id, o]));
      objs = objs.map((o) => { const n = mv.get(o.id); if (n) mv.delete(o.id); return n || o; }).concat([...mv.values()]);
      if (hideIds) { hideIds = new Set(hideIds); for (const o of extra) hideIds.delete(o.id); }
    }
    A.ink.renderPage(hl, ink, objs, hideIds, im);
  }

  function liveCtx(v) {
    const c = v.live.getContext('2d');
    c.setLineDash([]); // la selección deja guiones activados en este lienzo
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, v.live.width, v.live.height);
    c.setTransform(v.scale, 0, 0, v.scale, 0, 0);
    return c;
  }

  /* ================= zoom ================= */
  function setZoom(z, ax, ay) {
    if (E.txt) closeTextEditor(true);
    z = Math.max(0.25, Math.min(5, z));
    const vp = $('#viewport');
    const r = vp.getBoundingClientRect();
    if (ax === undefined) { ax = r.left + r.width / 2; ay = r.top + r.height / 2; }
    // punto de la página bajo el ancla
    let anchor = null;
    for (const v of E.views) {
      const b = v.el.getBoundingClientRect();
      if (ay >= b.top - 9 && ay <= b.bottom + 9) { anchor = { v, x: (ax - b.left) / E.zoom, y: (ay - b.top) / E.zoom }; break; }
    }
    E.zoom = z;
    layoutPages();
    if (anchor) {
      const b = anchor.v.el.getBoundingClientRect();
      vp.scrollLeft += b.left + anchor.x * z - ax;
      vp.scrollTop += b.top + anchor.y * z - ay;
    }
    clearTimeout(E.zoomTimer);
    E.zoomTimer = setTimeout(() => { rerenderVisible(); if (S().tool === 'eraser') updateCursor(); }, 120);
    if (E.sel) positionSelMenu();
  }
  // aplica un zoom y deja la página actual a la vista, centrada horizontalmente
  function zoomOnCurrent(z) {
    const cur = E.cur, vp = $('#viewport');
    setZoom(z);
    E.cur = cur;
    const v = E.views[cur];
    if (!v) return;
    const vr = vp.getBoundingClientRect(), r = v.el.getBoundingClientRect();
    vp.scrollTop += r.top - vr.top - 12;
    vp.scrollLeft += (r.left + r.width / 2) - (vr.left + vr.width / 2);
    setCurrent(cur);
  }
  function fitWidth() {
    const vp = $('#viewport');
    const pg = E.doc.pages[E.cur] || E.doc.pages[0];
    zoomOnCurrent((vp.clientWidth - 48) / pg.w);
  }
  function hideZoomMenu() { const m = $('#zoom-menu'); if (m) m.classList.add('hidden'); }
  function toggleZoomMenu() {
    const m = $('#zoom-menu');
    if (!m.classList.contains('hidden')) { hideZoomMenu(); return; }
    m.classList.remove('hidden');
    const r = $('.zoom').getBoundingClientRect();
    m.style.left = Math.max(6, Math.min(innerWidth - m.offsetWidth - 6, r.left)) + 'px';
    m.style.top = (r.bottom + 6) + 'px';
    const inp = $('#zoom-input');
    inp.value = Math.round(E.zoom * 100);
    inp.focus(); inp.select();
  }
  function applyZoomInput() {
    const n = parseFloat(String($('#zoom-input').value).replace(',', '.').replace('%', ''));
    if (!isFinite(n) || n <= 0) { A.toast('Escribe un número, por ejemplo 150.', 2500); return; }
    zoomOnCurrent(n / 100);
    hideZoomMenu();
  }

  /* ================= anotaciones e historial ================= */
  function annOf(pageId) { return E.doc.ann[pageId] || []; }
  function setAnn(pageId, arr, record, before) {
    const prev = before || annOf(pageId);
    E.doc.ann[pageId] = arr;
    if (record !== false) { E.undo.push({ t: 'ann', pageId, before: prev, after: arr }); E.redo = []; if (E.undo.length > 300) E.undo.shift(); }
    const v = E.byId.get(pageId);
    if (v) drawInk(v);
    scheduleThumb(pageId);
    dirty(); updateUndo();
  }
  function snapshotPages() { return { pages: E.doc.pages.slice(), ann: Object.assign({}, E.doc.ann) }; }
  function commitPages(before) {
    E.undo.push({ t: 'pages', before, after: snapshotPages() }); E.redo = [];
    afterPagesChange();
  }
  function afterPagesChange() {
    clearSel();
    pdfPageCache = new Map(pdfPageCache);
    const top = $('#viewport').scrollTop;
    buildPages(); $('#viewport').scrollTop = top;
    renderThumbs(); updateSub(); dirty(); updateUndo();
  }
  function applyEntry(en, dir) {
    if (en.t === 'ann') {
      E.doc.ann[en.pageId] = dir === 'undo' ? en.before : en.after;
      clearSel();
      const v = E.byId.get(en.pageId);
      if (v) { drawInk(v); scrollToPage(E.views.indexOf(v), true); }
      scheduleThumb(en.pageId); dirty();
    } else {
      const st = dir === 'undo' ? en.before : en.after;
      E.doc.pages = st.pages.slice(); E.doc.ann = Object.assign({}, st.ann);
      afterPagesChange();
    }
    updateUndo();
  }
  function undo() { const en = E.undo.pop(); if (!en) return; E.redo.push(en); applyEntry(en, 'undo'); }
  function redo() { const en = E.redo.pop(); if (!en) return; E.undo.push(en); applyEntry(en, 'redo'); }
  function updateUndo() { $('#btn-undo').disabled = !E.undo.length; $('#btn-redo').disabled = !E.redo.length; }

  /* ================= entrada (lápiz, dedo, ratón) ================= */
  function fingerDraws() {
    const f = S().finger;
    return f === 'on' || (f === 'auto' && !E.penSeen);
  }
  function updateTouchMode() { $('#viewport').classList.toggle('pan', !fingerDraws()); }

  function local(v, e) {
    const b = v.el.getBoundingClientRect();
    return [(e.clientX - b.left) / E.zoom, (e.clientY - b.top) / E.zoom];
  }

  function onDown(e) {
    if (e.target.closest && e.target.closest('.txt-edit')) return; // se está escribiendo
    if (e.pointerType === 'pen' && !E.penSeen) { E.penSeen = true; try { localStorage.setItem('anotador.penSeen', '1'); } catch (er) { /* nada */ } updateTouchMode(); }
    if (e.pointerType === 'touch' && !fingerDraws()) return;
    if (e.pointerType === 'pen' && !(e.buttons & 33) && !(e.pressure > 0)) return; // botón presionado sin tocar la pantalla
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (E.touches >= 2) return;
    const pageEl = e.target.closest('.page');
    if (!pageEl) { if (S().tool === 'select') clearSel(); return; }
    const v = pageEl._v;
    if (!v.rendered) return;
    e.preventDefault();
    hideColorPop();
    if (S().panel && window.innerWidth <= 1100) { S().panel = false; applyPanelVisibility(); }
    $('#pages').setPointerCapture(e.pointerId);
    const [x, y] = local(v, e);
    let tool = S().tool;
    // Lápiz digital: la goma trasera borra; el botón lateral (S Pen, lápiz de Windows) borra según el ajuste.
    let eraseMode = S().eraser.mode;
    if (e.pointerType === 'pen') {
      if ((e.buttons & 34) && !penBtnSeen()) { try { localStorage.setItem('anotador.penBtn', '1'); } catch (er) { /* nada */ } }
      if (e.button === 5 || (e.buttons & 32)) tool = 'eraser';
      else if ((e.button === 2 || (e.buttons & 2)) && S().penButton !== 'off') { tool = 'eraser'; eraseMode = S().penButton; }
    }
    if (tool === 'text') { try { $('#pages').releasePointerCapture(e.pointerId); } catch (er) { /* nada */ } textTap(v, x, y); return; }
    if (E.txt) closeTextEditor(true);
    E.ptr = { id: e.pointerId, v, tool, x0: x, y0: y, type: e.pointerType, eraseMode };
    if (tool === 'pen' || tool === 'hl') startStroke(e, x, y);
    else if (tool === 'eraser') startErase(x, y);
    else if (tool === 'shapes') E.ptr.shape = { x1: x, y1: y, x2: x, y2: y };
    else if (tool === 'select') startSelect(x, y);
  }

  function onMove(e) {
    const p = E.ptr;
    // Lápiz que toca la pantalla con el botón lateral ya presionado: algunos equipos lo envían como movimiento, no como «tocar».
    if (!p && e.pointerType === 'pen' && (e.buttons & 34) && (e.pressure > 0 || (e.buttons & 1))) { onDown(e); return; }
    if (!p || p.id !== e.pointerId) { hoverCursor(e); return; }
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const list = evs.length ? evs : [e];
    if (p.tool === 'pen' || p.tool === 'hl') { for (const ce of list) addPoint(ce); drawLiveStroke(); }
    else if (p.tool === 'eraser') { for (const ce of list) { const [x, y] = local(p.v, ce); eraseAt(x, y); } const [x, y] = local(p.v, e); drawEraserCursor(p.v, x, y); }
    else if (p.tool === 'shapes') { const [x, y] = local(p.v, e); p.shape.x2 = x; p.shape.y2 = y; if (e.shiftKey) constrain(p.shape); drawLiveShape(); }
    else if (p.tool === 'select') { const [x, y] = local(p.v, e); moveSelect(x, y, e); }
  }

  function onUp(e) {
    const p = E.ptr;
    if (!p || p.id !== e.pointerId) return;
    try { $('#pages').releasePointerCapture(e.pointerId); } catch (er) { /* nada */ }
    if (p.tool === 'pen' || p.tool === 'hl') endStroke(e.type === 'pointercancel');
    else if (p.tool === 'eraser') endErase();
    else if (p.tool === 'shapes') endShape();
    else if (p.tool === 'select') endSelect();
    E.ptr = null;
    if (E.sel) positionSelMenu();
  }

  function cancelPointer() {
    const p = E.ptr;
    if (!p) return;
    if (p.tool === 'pen' || p.tool === 'hl' || p.tool === 'shapes') liveCtx(p.v);
    if (p.tool === 'eraser') endErase();
    if (p.tool === 'select') { if (p.orig) { E.doc.ann[p.v.page.id] = p.orig; drawInk(p.v); } liveCtx(p.v); clearSel(); }
    E.ptr = null;
  }

  /* ----- trazos ----- */
  function startStroke(e, x, y) {
    const st = S();
    const isHl = E.ptr.tool === 'hl';
    E.ptr.stroke = { id: A.uid(), type: 'stroke', tool: isHl ? 'hl' : 'pen', color: isHl ? st.hl.color : st.pen.color, width: isHl ? st.hl.w : st.pen.w, pts: [] };
    if (isHl && st.hl.a < 100) E.ptr.stroke.alpha = st.hl.a / 100;
    E.ptr.v.live.classList.toggle('hl', isHl);
    addPoint(e);
    drawLiveStroke();
  }
  function pressureOf(e) {
    if (e.pointerType !== 'pen' || !S().pressure || E.ptr.tool === 'hl') return 1;
    const pr = e.pressure || 0.5;
    return Math.round((0.35 + pr * 1.3) * 100) / 100;
  }
  function addPoint(e) {
    const p = E.ptr;
    const [x, y] = local(p.v, e);
    const pts = p.stroke.pts;
    const last = pts[pts.length - 1];
    const minD = 0.6 / E.zoom;
    if (last && Math.hypot(last[0] - x, last[1] - y) < minD) return;
    pts.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100, pressureOf(e)]);
  }
  function drawLiveStroke() {
    const p = E.ptr;
    const c = liveCtx(p.v);
    A.ink.drawStroke(c, p.stroke);
  }
  function endStroke(cancelled) {
    const p = E.ptr;
    liveCtx(p.v);
    p.v.live.classList.remove('hl');
    if (cancelled || !p.stroke.pts.length) return;
    let s = p.stroke;
    const fitted = s.tool === 'hl' && S().hl.fit ? fitToText(p.v, s) : null;
    if (fitted) s = fitted;
    else if (s.tool === 'hl' && S().hl.straight && s.pts.length > 2) {
      const a = s.pts[0], b = s.pts[s.pts.length - 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let dev = 0;
      for (const q of s.pts) dev = Math.max(dev, A.ink.distSeg(q[0], q[1], a[0], a[1], b[0], b[1]));
      if (len > 20 && dev < Math.max(8, len * 0.12)) s = { ...s, pts: [a, b] };
    }
    setAnn(p.v.page.id, annOf(p.v.page.id).concat([s]));
  }

  /* ----- resaltador ajustado al renglón -----
     Se miran los píxeles de la página (sirve igual para texto real y para capturas o escaneos):
     se busca la franja de filas con tinta que hay bajo el trazo. */
  function fitToText(v, s) {
    const xs = s.pts.map((q) => q[0]), ys = s.pts.map((q) => q[1]).sort((a, b) => a - b);
    const x1 = Math.max(0, Math.min(...xs)), x2 = Math.min(v.page.w, Math.max(...xs)), len = x2 - x1;
    if (len < 6 || ys[ys.length - 1] - ys[0] > Math.max(12, len * 0.2)) return null; // no es una pasada horizontal
    const band = textBand(v, x1, x2, ys[ys.length >> 1]);
    if (!band) return null;
    const h = band[1] - band[0], k = { mid: 0.5, most: 0.72, full: 1.16 }[S().hl.fitMode] || 1.16;
    const y = Math.round(((band[0] + band[1]) / 2) * 100) / 100;
    const back = s.pts[0][0] > s.pts[s.pts.length - 1][0];
    return { ...s, width: Math.round(h * k * 100) / 100, cap: 'butt', pts: back ? [[x2, y, 1], [x1, y, 1]] : [[x1, y, 1], [x2, y, 1]] };
  }
  function textBand(v, x1, x2, yc) {
    if (!v.rendered) return null;
    const Q = 3, EXT = 90, WIN = 55; // píxeles por punto, margen lateral y altura que se miran
    const X1 = Math.max(0, x1 - EXT), X2 = Math.min(v.page.w, x2 + EXT), Y1 = Math.max(0, yc - WIN), Y2 = Math.min(v.page.h, yc + WIN);
    const W = Math.round((X2 - X1) * Q), H = Math.round((Y2 - Y1) * Q);
    if (W < 4 || H < 12) return null;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    const z = v.scale;
    for (const src of v.page.kind === 'pdf' ? [v.base, v.img] : [v.img]) c.drawImage(src, X1 * z, Y1 * z, (X2 - X1) * z, (Y2 - Y1) * z, 0, 0, W, H);
    c.setTransform(Q, 0, 0, Q, -X1 * Q, -Y1 * Q);
    for (const o of annOf(v.page.id)) if (o.type === 'text') A.ink.draw(c, o);
    const d = c.getImageData(0, 0, W, H).data;
    const lum = new Uint8Array(W * H);
    for (let i = 0; i < lum.length; i++) lum[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
    const a0 = Math.max(0, Math.round((x1 - X1) * Q)), a1 = Math.min(W, Math.round((x2 - X1) * Q));
    // fondo: el tono más repetido bajo el trazo
    const cy = Math.round((yc - Y1) * Q), hist = new Uint32Array(16);
    for (let y = Math.max(0, cy - 30); y < Math.min(H, cy + 30); y++) for (let x = a0; x < a1; x++) hist[lum[y * W + x] >> 4]++;
    const bg = hist.indexOf(Math.max(...hist)) * 16 + 8;
    const prof = (xa, xb) => { const r = new Float32Array(H); for (let y = 0; y < H; y++) { let n = 0; for (let x = xa; x < xb; x++) if (Math.abs(lum[y * W + x] - bg) > 60) n++; r[y] = n / (xb - xa); } return r; };
    const core = findBand(prof(a0, a1), cy, Q);
    if (!core) return null;
    // con las palabras vecinas la altura sale igual en todo el renglón («casa» no tiene letras altas)
    const wide = findBand(prof(0, W), (core[0] + core[1]) >> 1, Q);
    const b = wide && wide[0] <= core[0] + Q && wide[1] >= core[1] - Q && wide[1] - wide[0] <= (core[1] - core[0]) * 1.8 ? wide : core;
    return [Y1 + b[0] / Q, Y1 + (b[1] + 1) / Q];
  }
  function findBand(r, c, Q) {
    const H = r.length;
    for (const t of [0.003, 0.015, 0.04, 0.09]) {
      let m = -1;
      for (let k = 0; k <= 8 * Q && m < 0; k++) { if (r[c - k] > t) m = c - k; else if (r[c + k] > t) m = c + k; }
      if (m < 0) return null;
      let a = m, b = m;
      while (a > 0 && r[a - 1] > t) a--;
      while (b < H - 1 && r[b + 1] > t) b++;
      // dos renglones que se tocan: se separan por el valle entre ellos
      for (let again = true; again;) {
        again = false;
        let peak = 0; for (let y = a; y <= b; y++) peak = Math.max(peak, r[y]);
        let up = 0, best = -1;
        const down = new Float32Array(b - a + 2);
        for (let y = b; y >= a; y--) down[y - a] = Math.max(down[y - a + 1], r[y]);
        for (let y = a; y <= b; y++) {
          up = Math.max(up, r[y]);
          if (r[y] < peak * 0.14 && up > peak * 0.45 && down[y - a] > peak * 0.45 && (best < 0 || r[y] < r[best])) best = y;
        }
        if (best >= 0) { if (m <= best) b = best - 1; else a = best + 1; again = b > a; }
      }
      const h = (b - a + 1) / Q;
      if (a > 0 && b < H - 1 && h <= 46) return h >= 3.5 ? [a, b] : null;
    }
    return null;
  }

  /* ----- borrador ----- */
  function eraseRadius(mode) { return (mode || (E.ptr && E.ptr.eraseMode) || S().eraser.mode) === 'zone' ? R_ERASE[S().eraser.size] : 4 / E.zoom + 2; }
  function startErase(x, y) {
    E.ptr.before = annOf(E.ptr.v.page.id);
    E.ptr.changed = false;
    E.ptr.last = [x, y];
    $('#pages').style.setProperty('--tool-cursor', circleByCss() ? circleCursor(eraseRadius() * E.zoom, E.ptr.eraseMode !== 'zone') : 'none');
    eraseAt(x, y, true);
    drawEraserCursor(E.ptr.v, x, y);
  }
  function eraseAt(x, y, first) {
    const p = E.ptr;
    const r = eraseRadius();
    const hlOnly = S().eraser.hlOnly;
    const steps = [];
    if (!first && p.last) {
      const d = Math.hypot(x - p.last[0], y - p.last[1]);
      const n = Math.ceil(d / Math.max(1, r / 2));
      for (let k = 1; k <= n; k++) steps.push([p.last[0] + ((x - p.last[0]) * k) / n, p.last[1] + ((y - p.last[1]) * k) / n]);
    } else steps.push([x, y]);
    p.last = [x, y];
    let objs = annOf(p.v.page.id);
    let changed = false;
    for (const [sx, sy] of steps) {
      if (p.eraseMode === 'zone') {
        const res = A.ink.eraseZone(objs, sx, sy, r, hlOnly);
        if (res) { objs = res; changed = true; }
      } else {
        const keep = objs.filter((o) => o.type === 'image' || (hlOnly && !(o.type === 'stroke' && o.tool === 'hl')) || !A.ink.hit(o, sx, sy, r));
        if (keep.length !== objs.length) { objs = keep; changed = true; }
      }
    }
    if (changed) { E.doc.ann[p.v.page.id] = objs; p.changed = true; drawInk(p.v); }
  }
  function endErase() {
    const p = E.ptr;
    liveCtx(p.v);
    updateCursor();
    if (p.changed) setAnn(p.v.page.id, annOf(p.v.page.id), true, p.before);
  }
  function drawEraserCursor(v, x, y) {
    if (!v.rendered) return;
    const c = liveCtx(v), pressed = E.ptr && E.ptr.tool === 'eraser';
    const whole = (pressed ? E.ptr.eraseMode : S().eraser.mode) !== 'zone';
    if ((whole && !pressed) || (pressed && circleByCss())) return;
    // el círculo mide exactamente lo que alcanza a borrar
    c.beginPath(); c.arc(x, y, eraseRadius(), 0, Math.PI * 2);
    c.fillStyle = whole ? 'rgba(220,38,38,.12)' : 'rgba(255,255,255,.35)'; c.fill();
    if (whole) { c.lineWidth = 4 / E.zoom; c.strokeStyle = '#fff'; c.stroke(); }
    c.lineWidth = (whole ? 2 : 1) / E.zoom; c.strokeStyle = whole ? '#DC2626' : '#6B7280'; c.stroke();
  }
  // Con el ratón el círculo es el propio puntero; con lápiz o dedo (o si es muy grande) se dibuja en la hoja.
  function circleByCss() { return E.ptr.type === 'mouse' && eraseRadius() * E.zoom <= 60; }
  function circleCursor(r, whole) {
    const n = Math.ceil(r * 2 + 6), c = n / 2;
    return svgCursor(`<circle cx="${c}" cy="${c}" r="${r}" fill="${whole ? 'rgba(220,38,38,.12)' : 'rgba(255,255,255,.35)'}" stroke="#fff" stroke-width="${whole ? 4 : 3}"/><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${whole ? '#DC2626' : '#374151'}" stroke-width="${whole ? 2 : 1.2}"/>${whole ? '' : `<circle cx="${c}" cy="${c}" r="1.2" fill="#374151"/>`}`, n, n, Math.round(c), Math.round(c), 'cell', true);
  }
  let hoverV = null, hoverEl = null;
  function hoverCursor(e) {
    if (e.pointerType === 'touch') return;
    const pageEl = e.target.closest && e.target.closest('.page');
    // selección: flechas de mover y de cambiar tamaño
    if (hoverEl && hoverEl !== pageEl) { hoverEl.style.cursor = ''; hoverEl = null; }
    if (S().tool === 'select' && pageEl) {
      let cur = '';
      if (E.sel && E.sel.box && pageEl._v.page.id === E.sel.pageId) {
        const [x, y] = local(pageEl._v, e);
        const h = handleAt(x, y), b = E.sel.box;
        if (h === 8) cur = ROT_CURSOR;
        else if (h >= 4) cur = h % 2 === 0 ? 'ns-resize' : 'ew-resize';
        else if (h >= 0) cur = h % 2 === 0 ? 'nwse-resize' : 'nesw-resize';
        else if (x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2) cur = 'move';
      }
      if (!cur || cur === 'move') {
        const [x, y] = local(pageEl._v, e);
        if (annOf(pageEl._v.page.id).some((o) => o.type === 'text' && A.ink.linkAt(o, x, y))) cur = 'pointer';
      }
      pageEl.style.cursor = cur; hoverEl = cur ? pageEl : null;
    }
    // borrador por zona con lápiz digital: el círculo acompaña la punta
    if (S().tool !== 'eraser' || S().eraser.mode !== 'zone' || e.pointerType !== 'pen') { if (hoverV) { liveCtx(hoverV); hoverV = null; } return; }
    if (hoverV && (!pageEl || pageEl._v !== hoverV)) { liveCtx(hoverV); hoverV = null; }
    if (!pageEl) return;
    hoverV = pageEl._v;
    const [x, y] = local(hoverV, e);
    drawEraserCursor(hoverV, x, y);
  }

  /* ----- forma del puntero según la herramienta ----- */
  /* Tamaño de los punteros de herramienta (se ven mejor al compartir pantalla). El navegador admite hasta 128 px. */
  const CUR_K = 2;
  function svgCursor(svg, w, h, hx, hy, fallback, noScale) {
    const k = noScale ? 1 : CUR_K;
    return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + Math.round(w * k) + '" height="' + Math.round(h * k) + '" viewBox="0 0 ' + w + ' ' + h + '">' + svg + '</svg>') + '") ' + Math.round(hx * k) + ' ' + Math.round(hy * k) + ', ' + fallback;
  }
  const OUT = 'stroke="#fff" stroke-width="3.2" stroke-linejoin="round" fill="none"';
  const ROT_ARC = 'M6 13 A7 7 0 1 1 13 20 M3 10 L6 13.5 L9.5 10.5 M16 17 L13 20 L16.5 23';
  const ROT_CURSOR = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 26 26"><path d="' + ROT_ARC + '" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="' + ROT_ARC + '" fill="none" stroke="#111827" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>') + '") 14 14, grab';
  const LINE = 'stroke="#1F2937" stroke-width="1.3" stroke-linejoin="round"';
  // Lápiz y resaltador apuntan arriba a la izquierda, como la mano derecha en una pizarra (el dibujo se voltea en vertical).
  function toolCursor() {
    const st = S();
    const t = st.tool;
    if (t === 'pen') {
      const body = 'M6 20 L21 5 L27 11 L12 26 Z', tip = 'M2.5 29.5 L6 20 L12 26 Z';
      return svgCursor(`<g transform="matrix(1 0 0 -1 0 32)"><path d="${body} M2.5 29.5 L6 20 L12 26 Z" ${OUT}/><path d="${body}" fill="#fff" ${LINE}/><path d="M21 5 L24 2 L30 8 L27 11 Z" fill="#9CA3AF" ${LINE}/><path d="${tip}" fill="#F5D7A8" ${LINE}/><path d="M2.5 29.5 L4.2 24.8 L7.2 27.8 Z" fill="${st.pen.color}"/></g>`, 32, 32, 3, 3, 'crosshair');
    }
    if (t === 'hl') {
      const body = 'M9 17 L22 4 L30 12 L17 25 Z';
      return svgCursor(`<g transform="matrix(1 0 0 -1 0 32)"><path d="${body} M3 29 L5 21 L13 29 Z" ${OUT}/><path d="${body}" fill="#fff" ${LINE}/><path d="M9 17 L17 25 L13 29 L5 21 Z" fill="#E5E7EB" ${LINE}/><path d="M3 29 L5 21 L13 29 Z" fill="${st.hl.color}" ${LINE}/></g>`, 32, 32, 4, 4, 'crosshair');
    }
    if (t === 'eraser') {
      if (st.eraser.mode === 'zone') {
        const r = Math.max(4, Math.min(60, R_ERASE[st.eraser.size] * E.zoom));
        return circleCursor(r, false);
      }
      // el punto rojo marca el lugar exacto que se borrará
      return svgCursor(`<path d="M4 14 L14 4 L30 20 L20 30 Z" ${OUT}/><path d="M4 14 L14 4 L21 11 L11 21 Z" fill="#F9A8D4" ${LINE}/><path d="M11 21 L21 11 L30 20 L20 30 Z" fill="#fff" ${LINE}/><circle cx="4.5" cy="4.5" r="2.2" fill="#DC2626" stroke="#fff" stroke-width="1.2"/>`, 32, 32, 4.5, 4.5, 'cell');
    }
    if (t === 'shapes') {
      const k = st.shape.kind, col = st.shape.stroke === 'none' ? (st.shape.fill !== 'none' ? st.shape.fill : '#1F2937') : st.shape.stroke;
      const ic = { line: 'M19 30 L30 19', arrow: 'M19 30 L30 19 M24 19 H30 V25', rect: 'M18 21 H30 V30 H18 Z', ellipse: 'M24 21 A6 4.5 0 1 1 23.9 21 Z', tri: 'M24 19 L30 30 H18 Z', axes: 'M19 18 V30 H31', cube: 'M18 22 H26 V30 H18 Z M18 22 L21 19 H29 V27 L26 30 M26 22 L29 19', cyl: 'M18 21 A6 2 0 1 0 30 21 A6 2 0 1 0 18 21 M18 21 V29 M30 21 V29 M18 29 A6 2 0 0 0 30 29', cone: 'M24 18 L18 29 M24 18 L30 29 M18 29 A6 2 0 0 0 30 29' }[k] || 'M18 21 H30 V30 H18 Z';
      const cross = 'M10 1 V8 M10 12 V19 M1 10 H8 M12 10 H19';
      return svgCursor(`<path d="${cross}" stroke="#fff" stroke-width="3.4"/><path d="${cross}" stroke="#111827" stroke-width="1.4"/><path d="${ic}" fill="none" stroke="#fff" stroke-width="3.6" stroke-linejoin="round"/><path d="${ic}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linejoin="round"/>`, 32, 32, 10, 10, 'crosshair');
    }
    if (t === 'text') {
      const ib = 'M7 3 Q11 3 12 6 Q13 3 17 3 M12 6 V26 M7 29 Q11 29 12 26 Q13 29 17 29 M9 16 H15';
      return svgCursor(`<path d="${ib}" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="${ib}" fill="none" stroke="#111827" stroke-width="1.6" stroke-linecap="round"/>`, 24, 32, 12, 16, 'text');
    }
    return 'default';
  }
  function updateCursor() {
    $('#pages').style.setProperty('--tool-cursor', toolCursor());
  }

  /* ----- formas ----- */
  function currentShape(sh) {
    const st = S().shape;
    let stroke = st.stroke, fill = st.fill;
    const solid = A.ink.SOLIDS.includes(st.kind);
    if (stroke === 'none' && (!solid || fill === 'none')) stroke = st.lastStroke || '#1F2937'; // líneas y ejes siempre llevan trazo
    if (!solid) fill = 'none';
    return { id: A.uid(), type: 'shape', shape: st.kind, x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, stroke, fill, width: W_SHAPE[st.w], dashed: st.dashed };
  }
  function constrain(sh) {
    const k = S().shape.kind;
    const dx = sh.x2 - sh.x1, dy = sh.y2 - sh.y1;
    if (k === 'line' || k === 'arrow') {
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(dx, dy);
      sh.x2 = sh.x1 + l * Math.cos(a); sh.y2 = sh.y1 + l * Math.sin(a);
    } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); sh.x2 = sh.x1 + Math.sign(dx || 1) * m; sh.y2 = sh.y1 + Math.sign(dy || 1) * m; }
  }
  function drawLiveShape() {
    const p = E.ptr;
    const c = liveCtx(p.v);
    A.ink.drawShape(c, currentShape(p.shape));
  }
  function endShape() {
    const p = E.ptr;
    liveCtx(p.v);
    const sh = p.shape;
    if (Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) < 3) return;
    setAnn(p.v.page.id, annOf(p.v.page.id).concat([currentShape(sh)]));
  }

  /* ================= selección ================= */
  /* Tiradores: 0-3 esquinas, 4-7 lados (arriba, derecha, abajo, izquierda), 8 girar */
  const ROT_OFF = 30;
  function selHandles(b) {
    const z = E.zoom, mx = (b.x1 + b.x2) / 2, my = (b.y1 + b.y2) / 2;
    const v = E.byId.get(E.sel.pageId), ph = v ? v.page.h : Infinity;
    const below = b.y2 + (ROT_OFF + 12) / z < ph;
    const rot = below ? [mx, b.y2 + ROT_OFF / z] : [mx, b.y1 - ROT_OFF / z];
    const sides = (b.x2 - b.x1) * z > 44 || (b.y2 - b.y1) * z > 44;
    return { pts: [[b.x1, b.y1], [b.x2, b.y1], [b.x2, b.y2], [b.x1, b.y2], [mx, b.y1], [b.x2, my], [mx, b.y2], [b.x1, my], rot], sides, below };
  }
  function handleAt(x, y) {
    const b = E.sel.box, r = 13 / E.zoom, H = selHandles(b);
    if (Math.hypot(H.pts[8][0] - x, H.pts[8][1] - y) <= r) return 8;
    for (let i = 0; i < 4; i++) if (Math.hypot(H.pts[i][0] - x, H.pts[i][1] - y) <= r) return i;
    if (H.sides) for (let i = 4; i < 8; i++) if (Math.hypot(H.pts[i][0] - x, H.pts[i][1] - y) <= r) return i;
    return -1;
  }
  function startSelect(x, y) {
    const p = E.ptr;
    hideSelMenu();
    if (E.sel && E.sel.pageId === p.v.page.id) {
      const h = handleAt(x, y);
      const b = E.sel.box;
      if (h === 8) {
        p.mode = 'rotate'; p.orig = annOf(p.v.page.id); p.box0 = { ...b };
        p.cx = (b.x1 + b.x2) / 2; p.cy = (b.y1 + b.y2) / 2; p.a0 = Math.atan2(y - p.cy, x - p.cx); p.ang = 0;
        return;
      }
      if (h >= 0) {
        const anc = [[b.x2, b.y2], [b.x1, b.y2], [b.x1, b.y1], [b.x2, b.y1], [b.x1, b.y2], [b.x1, b.y1], [b.x1, b.y1], [b.x2, b.y1]][h];
        p.mode = 'scale'; p.anchor = anc; p.h = h; p.orig = annOf(p.v.page.id); p.box0 = { ...b };
        return;
      }
      if (x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2) { p.mode = 'move'; p.orig = annOf(p.v.page.id); E.sel.box0 = { ...b }; return; }
    }
    clearSel();
    p.mode = S().select.mode === 'lasso' ? 'lasso' : 'rect';
    p.lasso = [[x, y]];
  }
  function moveSelect(x, y, e) {
    const p = E.ptr;
    p.didMove = true;
    if (p.mode === 'rect' || p.mode === 'lasso') {
      const c = liveCtx(p.v);
      c.lineWidth = 1.2 / E.zoom; c.strokeStyle = '#2563EB'; c.fillStyle = 'rgba(37,99,235,.06)'; c.setLineDash([5 / E.zoom, 4 / E.zoom]);
      if (p.mode === 'rect') { p.x = x; p.y = y; c.beginPath(); c.rect(p.x0, p.y0, x - p.x0, y - p.y0); c.fill(); c.stroke(); }
      else { p.lasso.push([x, y]); c.beginPath(); p.lasso.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.closePath(); c.fill(); c.stroke(); }
      return;
    }
    const ids = E.sel.ids;
    let f;
    if (p.mode === 'move') {
      const dx = x - p.x0, dy = y - p.y0;
      f = (o) => A.ink.move(o, dx, dy);
      E.sel.box = shiftBox(E.sel.box0, dx, dy);
    } else if (p.mode === 'rotate') {
      let a = Math.atan2(y - p.cy, x - p.cx) - p.a0;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      const step = Math.PI / 12; // 15°
      if (e.shiftKey) a = Math.round(a / step) * step;
      else { const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); if (Math.abs(a - q) < 0.05) a = q; } // se pega a 0°, 90°, 180°
      p.ang = a;
      f = (o) => A.ink.rotate(o, p.cx, p.cy, a);
    } else if (p.h >= 4) {
      // lados: estirar en una sola dirección
      const b0 = p.box0, [ax, ay] = p.anchor;
      let sx = 1, sy = 1;
      if (p.h === 4 || p.h === 6) { const hy = p.h === 4 ? b0.y1 : b0.y2; sy = (y - ay) / (hy - ay || 1); const h0 = (b0.y2 - b0.y1) || 1; if (Math.abs(sy) * h0 < 4) sy = Math.sign(sy || 1) * 4 / h0; }
      else { const hx = p.h === 5 ? b0.x2 : b0.x1; sx = (x - ax) / (hx - ax || 1); const w0 = (b0.x2 - b0.x1) || 1; if (Math.abs(sx) * w0 < 4) sx = Math.sign(sx || 1) * 4 / w0; }
      f = (o) => A.ink.scale(o, ax, ay, sx, sy);
      const xs = [ax + (b0.x1 - ax) * sx, ax + (b0.x2 - ax) * sx], ys = [ay + (b0.y1 - ay) * sy, ay + (b0.y2 - ay) * sy];
      E.sel.box = { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
    } else {
      const [ax, ay] = p.anchor, b0 = p.box0;
      const w0 = (b0.x2 - b0.x1) || 1, h0 = (b0.y2 - b0.y1) || 1;
      const hx = [b0.x1, b0.x2, b0.x2, b0.x1][p.h], hy = [b0.y1, b0.y1, b0.y2, b0.y2][p.h];
      let sx = (x - ax) / (hx - ax || 1), sy = (y - ay) / (hy - ay || 1);
      if (!e.shiftKey) { const s = Math.max(0.05, (Math.abs(sx) + Math.abs(sy)) / 2); sx = Math.sign(sx || 1) * s; sy = Math.sign(sy || 1) * s; }
      if (Math.abs(sx) * w0 < 4) sx = Math.sign(sx || 1) * 4 / w0;
      if (Math.abs(sy) * h0 < 4) sy = Math.sign(sy || 1) * 4 / h0;
      f = (o) => A.ink.scale(o, ax, ay, sx, sy);
      const xs = [ax, ax + (b0.x1 - ax) * sx, ax + (b0.x2 - ax) * sx], ys = [ay, ay + (b0.y1 - ay) * sy, ay + (b0.y2 - ay) * sy];
      E.sel.box = { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
    }
    E.doc.ann[p.v.page.id] = p.orig.map((o) => (ids.has(o.id) ? f(o) : o));
    if (!p.raf) p.raf = requestAnimationFrame(() => { p.raf = 0; drawInk(p.v); drawSelOverlay(); });
  }
  function shiftBox(b, dx, dy) { return { x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy }; }
  function endSelect() {
    const p = E.ptr;
    if (p.raf) { cancelAnimationFrame(p.raf); p.raf = 0; }
    if (p.mode === 'rect' || p.mode === 'lasso') {
      liveCtx(p.v);
      const objs = annOf(p.v.page.id);
      const sel = p.mode === 'rect' ? { rect: { x1: p.x0, y1: p.y0, x2: p.x === undefined ? p.x0 : p.x, y2: p.y === undefined ? p.y0 : p.y } } : { lasso: p.lasso };
      let ids;
      if (p.mode === 'rect' && p.x === undefined) {
        // toque simple: el objeto más reciente bajo el punto
        const rev = objs.slice().reverse(), rr = 6 / E.zoom;
        const hit = rev.find((o) => o.type !== 'image' && A.ink.hit(o, p.x0, p.y0, rr)) || rev.find((o) => o.type === 'image' && A.ink.hit(o, p.x0, p.y0, rr));
        ids = new Set(hit ? [hit.id] : []);
        const url = hit && A.ink.linkAt(hit, p.x0, p.y0);
        if (url) openLink(url);
        E.lastTap = hit && hit.type === 'text' ? { id: hit.id, t: Date.now() } : null;
      } else { sel.full = S().select.partial === false; ids = A.ink.selectIn(objs, sel); }
      if (ids.size) setSel(p.v.page.id, ids); else clearSel();
      return;
    }
    let editAfter = null;
    if (p.mode === 'move' && !p.didMove) {
      // toque sobre lo ya seleccionado: si es un enlace, se abre; doble toque sobre un texto, se edita
      const o = selObjs().find((q) => A.ink.linkAt(q, p.x0, p.y0));
      if (o) openLink(A.ink.linkAt(o, p.x0, p.y0));
      const tx = selObjs().find((q) => q.type === 'text' && A.ink.hit(q, p.x0, p.y0, 4 / E.zoom));
      if (tx && E.lastTap && E.lastTap.id === tx.id && Date.now() - E.lastTap.t < 500) editAfter = tx.id;
      E.lastTap = tx ? { id: tx.id, t: Date.now() } : null;
    }
    // mover o escalar: registrar en el historial
    const after = annOf(p.v.page.id);
    E.doc.ann[p.v.page.id] = p.orig;
    setAnn(p.v.page.id, after, true, p.orig);
    E.sel.box0 = null; p.mode = 'done';
    refreshSelBox();
    if (editAfter) { E.lastTap = null; setTimeout(editSelText, 0); }
  }

  function setSel(pageId, ids) {
    E.sel = { pageId, ids, box: null };
    refreshSelBox();
    renderPanel();
  }
  function refreshSelBox() {
    if (!E.sel) return;
    const objs = annOf(E.sel.pageId).filter((o) => E.sel.ids.has(o.id));
    if (!objs.length) { clearSel(); return; }
    E.sel.box = A.ink.unionBox(objs);
    drawSelOverlay();
    positionSelMenu();
  }
  function clearSel() {
    if (E.sel) { const v = E.byId.get(E.sel.pageId); if (v && v.rendered) liveCtx(v); }
    E.sel = null; hideSelMenu(); hideColorPop();
    if (S().tool === 'select') renderPanel();
  }
  function drawSelOverlay() {
    if (!E.sel || !E.sel.box) return;
    const v = E.byId.get(E.sel.pageId);
    if (!v || !v.rendered) return;
    const c = liveCtx(v);
    const z = E.zoom, p = E.ptr && E.ptr.mode === 'rotate' ? E.ptr : null;
    const b = p ? p.box0 : E.sel.box;
    const H = selHandles(b);
    c.save();
    if (p) { c.translate(p.cx, p.cy); c.rotate(p.ang); c.translate(-p.cx, -p.cy); } // el recuadro gira junto con la selección
    c.lineWidth = 1.3 / z; c.strokeStyle = '#2563EB'; c.setLineDash([5 / z, 4 / z]); c.fillStyle = 'rgba(37,99,235,.04)';
    c.beginPath(); c.rect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1); c.fill(); c.stroke();
    c.setLineDash([]);
    // varilla y tirador de giro
    const [rx, ry] = H.pts[8], ey = H.below ? b.y2 : b.y1;
    c.lineWidth = 1.6 / z; c.beginPath(); c.moveTo(rx, ey); c.lineTo(rx, ry); c.stroke();
    const dot = (x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = '#2563EB'; c.fill(); c.lineWidth = 1.6 / z; c.strokeStyle = '#fff'; c.stroke(); };
    dot(rx, ry, 6.5 / z);
    c.lineWidth = 1.5 / z; c.strokeStyle = '#fff'; c.beginPath(); c.arc(rx, ry, 3.2 / z, -Math.PI * 0.85, Math.PI * 0.45); c.stroke();
    for (let i = 0; i < 4; i++) dot(H.pts[i][0], H.pts[i][1], 6.5 / z);
    if (H.sides) for (let i = 4; i < 8; i++) dot(H.pts[i][0], H.pts[i][1], 5 / z);
    c.restore();
    if (p) {
      const deg = Math.round((p.ang * 180) / Math.PI);
      const t = (deg > 0 ? '+' : '') + deg + '°';
      c.font = `600 ${13 / z}px system-ui, sans-serif`;
      const tw = c.measureText(t).width, tx = p.cx - tw / 2 - 6 / z, ty = p.cy - 11 / z;
      c.fillStyle = 'rgba(17,24,39,.82)'; c.beginPath(); c.rect(tx, ty, tw + 12 / z, 22 / z); c.fill();
      c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(t, tx + 6 / z, ty + 11 / z);
    }
  }
  function positionSelMenu() {
    const m = $('#selmenu');
    if (!E.sel || !E.sel.box || (E.ptr && E.ptr.tool === 'select')) { m.classList.add('hidden'); return; }
    const v = E.byId.get(E.sel.pageId);
    const host = $('.ed-body').getBoundingClientRect();
    const pr = v.el.getBoundingClientRect();
    m.classList.remove('hidden');
    const cb = m.querySelector('[data-act="color"]');
    if (cb) cb.classList.toggle('hidden', selObjs().every((o) => o.type === 'image'));
    const so = selObjs();
    m.querySelector('[data-act="edit"]').classList.toggle('hidden', !(so.length === 1 && so[0].type === 'text'));
    m.querySelector('[data-act="link"]').classList.toggle('hidden', !so.some((o) => A.ink.hasLink(o)));
    const mw = m.offsetWidth, mh = m.offsetHeight;
    let left = pr.left - host.left + ((E.sel.box.x1 + E.sel.box.x2) / 2) * E.zoom - mw / 2;
    let top = pr.top - host.top + E.sel.box.y1 * E.zoom - mh - 12;
    if (top < 6) top = pr.top - host.top + E.sel.box.y2 * E.zoom + ROT_OFF + 22;
    left = Math.max(6, Math.min(host.width - mw - 6, left));
    top = Math.max(6, Math.min(host.height - mh - 6, top));
    m.style.left = left + 'px'; m.style.top = top + 'px';
  }
  function hideSelMenu() { $('#selmenu').classList.add('hidden'); }

  function selObjs() { return E.sel ? annOf(E.sel.pageId).filter((o) => E.sel.ids.has(o.id)) : []; }
  function deleteSel() {
    if (!E.sel) return;
    const pid = E.sel.pageId, ids = E.sel.ids;
    clearSel();
    setAnn(pid, annOf(pid).filter((o) => !ids.has(o.id)));
  }
  function dupSel() {
    if (!E.sel) return;
    const pid = E.sel.pageId;
    const copies = selObjs().map((o) => ({ ...A.ink.move(o, 14, 14), id: A.uid() }));
    setAnn(pid, annOf(pid).concat(copies));
    setSel(pid, new Set(copies.map((o) => o.id)));
  }
  function copySel() {
    if (!E.sel) return;
    E.clip = selObjs();
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText('Smart Notes').catch(() => {}); } catch (e) { /* nada */ }
    A.toast(E.clip.length === 1 ? 'Copiado 1 elemento.' : 'Copiados ' + E.clip.length + ' elementos.');
  }
  function cutSel() {
    if (!E.sel) return;
    const n = E.sel.ids.size;
    E.clip = selObjs();
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText('Smart Notes').catch(() => {}); } catch (e) { /* nada */ }
    deleteSel();
    A.toast((n === 1 ? 'Cortado 1 elemento.' : 'Cortados ' + n + ' elementos.') + ' Ve a otra página y pega con ' + (A.K.paste || 'Ctrl+V') + '.', 2600);
  }
  function paste() {
    if (!E.clip || !E.clip.length) return;
    const v = E.views[E.cur];
    if (!v) return;
    const pid = v.page.id;
    const same = E.sel && E.sel.pageId === pid;
    const copies = E.clip.map((o) => ({ ...A.ink.move(o, same ? 14 : 0, same ? 14 : 0), id: A.uid() }));
    if (S().tool !== 'select') setTool('select');
    setAnn(pid, annOf(pid).concat(copies));
    setSel(pid, new Set(copies.map((o) => o.id)));
  }
  /* ================= imágenes (portapapeles o archivo) ================= */
  const IMG_MAX = 1600;
  function loadBitmap(blob) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('imagen')); };
      im.src = url;
    });
  }
  async function encodeImage(blob) {
    const im = await loadBitmap(blob);
    let w = im.naturalWidth, h = im.naturalHeight;
    const k = Math.min(1, IMG_MAX / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.drawImage(im, 0, 0, cw, ch);
    let alpha = false;
    try {
      const d = ctx.getImageData(0, 0, cw, ch).data;
      for (let i = 3; i < d.length; i += 16) if (d[i] < 250) { alpha = true; break; }
    } catch (e) { /* nada */ }
    const png = c.toDataURL('image/png');
    let src = png;
    if (!alpha) {
      const j = document.createElement('canvas'); j.width = cw; j.height = ch;
      const jc = j.getContext('2d'); jc.fillStyle = '#fff'; jc.fillRect(0, 0, cw, ch); jc.drawImage(c, 0, 0);
      const jpg = j.toDataURL('image/jpeg', 0.9);
      if (jpg.length < png.length * 0.8) src = jpg;
    }
    return { src, iw: cw, ih: ch, sw: w, sh: h };
  }
  async function insertImageBlob(blob) {
    if (!E.doc) return;
    const v = E.views[E.cur] || E.views[0];
    if (!v) return;
    let info;
    try { info = await encodeImage(blob); } catch (e) { A.toast('No se pudo leer la imagen.'); return; }
    const pg = v.page;
    // tamaño: como se veía en pantalla, sin pasar del 85 % de la página ni de lo visible
    const vr = $('#viewport').getBoundingClientRect(), pr = v.el.getBoundingClientRect();
    const vis = {
      x1: Math.max(0, (vr.left - pr.left) / E.zoom), y1: Math.max(0, (vr.top - pr.top) / E.zoom),
      x2: Math.min(pg.w, (vr.right - pr.left) / E.zoom), y2: Math.min(pg.h, (vr.bottom - pr.top) / E.zoom),
    };
    if (vis.x2 - vis.x1 < 40 || vis.y2 - vis.y1 < 40) { vis.x1 = 0; vis.y1 = 0; vis.x2 = pg.w; vis.y2 = pg.h; }
    let w = info.sw / dpr() / E.zoom, h = info.sh / dpr() / E.zoom;
    const maxW = Math.min(pg.w * 0.85, (vis.x2 - vis.x1) * 0.9), maxH = Math.min(pg.h * 0.85, (vis.y2 - vis.y1) * 0.9);
    const f = Math.min(1, maxW / w, maxH / h);
    w *= f; h *= f;
    const cx = (vis.x1 + vis.x2) / 2, cy = (vis.y1 + vis.y2) / 2;
    const o = { id: A.uid(), type: 'image', x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, src: info.src, iw: info.iw, ih: info.ih };
    await A.ink.preloadImages([o]);
    if (S().tool !== 'select') setTool('select');
    setAnn(pg.id, annOf(pg.id).concat([o]));
    setSel(pg.id, new Set([o.id]));
  }
  function clipImage(dt) {
    if (!dt) return null;
    for (const it of dt.items || []) if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) return f; }
    for (const f of dt.files || []) if (/^image\//.test(f.type)) return f;
    return null;
  }
  function onPaste(e) {
    if (A.view !== 'editor' || !E.doc) return;
    if ($$('.modal').some((m) => !m.classList.contains('hidden'))) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
    const img = clipImage(e.clipboardData);
    e.preventDefault();
    if (img) { insertImageBlob(img); return; }
    const t = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    if (t && t.trim() && !(t === 'Smart Notes' && E.clip)) insertText(t);
    else if (E.clip && E.clip.length) paste();
    else A.toast('El portapapeles está vacío.');
  }
  async function pasteFromClipboard() {
    hideImgMenu();
    if (!navigator.clipboard || !navigator.clipboard.read) { A.toast('Este navegador no permite leer el portapapeles. Usa «Desde la galería».', 4000); return; }
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const t = it.types.find((x) => /^image\//.test(x));
        if (t) { await insertImageBlob(await it.getType(t)); return; }
      }
      for (const it of items) {
        if (!it.types.includes('text/plain')) continue;
        const t = await (await it.getType('text/plain')).text();
        if (t && t.trim() && !(t === 'Smart Notes' && E.clip)) { insertText(t); return; }
      }
      if (E.clip && E.clip.length) { paste(); return; }
      A.toast('El portapapeles está vacío.');
    } catch (err) {
      A.toast('No se pudo leer el portapapeles (permiso denegado o vacío).', 4000);
    }
  }
  function toggleImgMenu(btn) {
    const m = $('#img-menu');
    if (!m.classList.contains('hidden')) { hideImgMenu(); return; }
    m.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    let left = r.right + 8, top = r.top;
    if (left + m.offsetWidth > innerWidth - 6) left = Math.max(6, r.left);
    if (left === Math.max(6, r.left)) top = r.bottom + 8;
    top = Math.max(6, Math.min(innerHeight - m.offsetHeight - 6, top));
    m.style.left = left + 'px'; m.style.top = top + 'px';
  }
  function hideImgMenu() { const m = $('#img-menu'); if (m) m.classList.add('hidden'); }

  /* ================= texto ================= */
  const TXT_SIZES = { s: 12, m: 16, l: 24, xl: 36 };
  function txtSt() { if (!S().text) S().text = { color: '#111827', size: 'm' }; return S().text; }
  function openLink(url) {
    if (!/^https?:\/\//i.test(url)) return;
    const w = window.open(url, '_blank', 'noopener');
    if (!w) A.toast('El navegador bloqueó la ventana. Mantén pulsado el enlace e inténtalo de nuevo.', 3500);
  }
  function visRect(v) {
    const pg = v.page, vr = $('#viewport').getBoundingClientRect(), pr = v.el.getBoundingClientRect();
    const vis = {
      x1: Math.max(0, (vr.left - pr.left) / E.zoom), y1: Math.max(0, (vr.top - pr.top) / E.zoom),
      x2: Math.min(pg.w, (vr.right - pr.left) / E.zoom), y2: Math.min(pg.h, (vr.bottom - pr.top) / E.zoom),
    };
    if (vis.x2 - vis.x1 < 40 || vis.y2 - vis.y1 < 40) return { x1: 0, y1: 0, x2: pg.w, y2: pg.h };
    return vis;
  }
  function insertText(text) {
    text = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\s+$/, '');
    if (!text.trim() || !E.doc) return;
    const v = E.views[E.cur] || E.views[0];
    if (!v) return;
    if (E.txt) closeTextEditor(true);
    const pg = v.page, vis = visRect(v), st = txtSt(), size = TXT_SIZES[st.size] || 16;
    const wrap = Math.max(size * 6, Math.min(pg.w - 36, (vis.x2 - vis.x1) * 0.9));
    let o = A.ink.fitText({ id: A.uid(), type: 'text', x1: 0, y1: 0, x2: 0, y2: 0, text, size, color: st.color, wrap });
    const w = o.x2 - o.x1, h = o.y2 - o.y1;
    const x1 = Math.max(12, Math.min(pg.w - w - 12, (vis.x1 + vis.x2) / 2 - w / 2));
    const y1 = Math.max(10, Math.min(pg.h - h - 10, (vis.y1 + vis.y2) / 2 - h / 2));
    o = A.ink.fitText({ ...o, x1, y1, x2: x1, y2: y1 });
    if (S().tool !== 'select') setTool('select');
    setAnn(pg.id, annOf(pg.id).concat([o]));
    setSel(pg.id, new Set([o.id]));
  }
  async function pasteTextFromClipboard() {
    try {
      const t = navigator.clipboard && navigator.clipboard.readText ? await navigator.clipboard.readText() : '';
      if (t && t.trim()) insertText(t); else A.toast('El portapapeles no tiene texto.');
    } catch (e) { A.toast('No se pudo leer el portapapeles (permiso denegado).', 3500); }
  }
  function textTap(v, x, y) {
    if (E.txt) { closeTextEditor(true); return; } // el primer toque fuera termina el texto
    const hit = annOf(v.page.id).slice().reverse().find((o) => o.type === 'text' && A.ink.hit(o, x, y, 4 / E.zoom));
    if (hit) { openTextEditor(v, hit); return; }
    const st = txtSt(), size = TXT_SIZES[st.size] || 16;
    const x1 = Math.max(4, Math.min(x, v.page.w - size * 3)), y1 = Math.max(2, Math.min(y - size * 0.7, v.page.h - size * 1.4));
    openTextEditor(v, { id: A.uid(), type: 'text', x1, y1, x2: x1, y2: y1, text: '', size, color: st.color, wrap: Math.max(size * 4, v.page.w - x1 - 18) });
  }
  function editSelText() {
    const o = selObjs()[0];
    if (!o || o.type !== 'text') return;
    const v = E.byId.get(E.sel.pageId);
    clearSel();
    openTextEditor(v, o);
  }
  function openTextEditor(v, o) {
    if (E.txt) closeTextEditor(true);
    hideSelMenu && hideSelMenu();
    const ta = document.createElement('textarea');
    ta.className = 'txt-edit'; ta.value = o.text || ''; ta.spellcheck = true;
    ta.setAttribute('autocapitalize', 'sentences');
    E.txt = { v, o: { ...o }, ta };
    v.el.appendChild(ta);
    layoutTextEditor();
    ta.addEventListener('input', layoutTextEditor);
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); closeTextEditor(true); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (E.txt && E.txt.ta === ta && document.activeElement !== ta) closeTextEditor(true); }, 150));
    drawInk(v);
    ta.focus({ preventScroll: true });
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* nada */ }
    // en tabletas el teclado solo aparece si el foco llega al soltar el lápiz o el dedo
    const f = () => { window.removeEventListener('pointerup', f, true); if (E.txt && E.txt.ta === ta) ta.focus({ preventScroll: true }); };
    window.addEventListener('pointerup', f, true);
  }
  function layoutTextEditor() {
    const t = E.txt;
    if (!t) return;
    const z = E.zoom, o = t.o, ta = t.ta;
    const lay = A.ink.textLayout({ ...o, text: ta.value || ' ' });
    const w = Math.min(o.wrap || 1e9, Math.max(lay.w + o.size * 0.8, o.size * 3));
    Object.assign(ta.style, {
      left: o.x1 * z + 'px', top: o.y1 * z + 'px', width: w * z + 'px',
      fontSize: o.size * z + 'px', fontFamily: A.ink.TEXT_FONT, lineHeight: String(A.ink.TEXT_LH), color: o.color,
    });
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, o.size * A.ink.TEXT_LH * z) + 'px';
  }
  function closeTextEditor(commit) {
    const t = E.txt;
    if (!t) return;
    E.txt = null;
    const text = t.ta.value.replace(/\s+$/, '');
    t.ta.remove();
    const pid = t.v.page.id, list = annOf(pid), idx = list.findIndex((x) => x.id === t.o.id);
    if (commit && text.trim()) {
      const o = A.ink.fitText({ ...t.o, text });
      if (idx < 0) setAnn(pid, list.concat([o]));
      else if (JSON.stringify(list[idx]) !== JSON.stringify(o)) setAnn(pid, list.map((x) => (x.id === o.id ? o : x)));
      else drawInk(t.v);
    } else if (commit && idx >= 0) setAnn(pid, list.filter((x) => x.id !== t.o.id)); // texto vaciado: se borra
    else drawInk(t.v);
  }
  A.closeTextEditor = closeTextEditor;

  function recolorSel(color) {
    if (!E.sel) return;
    const pid = E.sel.pageId, ids = E.sel.ids;
    setAnn(pid, annOf(pid).map((o) => (!ids.has(o.id) || o.type === 'image' ? o : o.type === 'stroke' || o.type === 'text' ? { ...o, color } : o.stroke === 'none' && A.ink.hasFill(o) ? { ...o, fill: color } : { ...o, stroke: color })));
    refreshSelBox();
  }
  function showColorPop(anchorEl) {
    const pop = $('#colorpop');
    pop.innerHTML = palOf('pen').concat(palOf('hl')).map(([c, n]) => `<button class="sw" style="background:${c}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('');
    pop.classList.remove('hidden');
    const host = $('.ed-body').getBoundingClientRect();
    const r = anchorEl.getBoundingClientRect();
    pop.style.left = Math.max(6, Math.min(host.width - 216, r.left - host.left)) + 'px';
    pop.style.top = (r.bottom - host.top + 8) + 'px';
  }
  function hideColorPop() { $('#colorpop').classList.add('hidden'); }

  /* ================= herramientas y panel ================= */
  function setTool(t, silent) {
    if (E.ptr) cancelPointer();
    if (E.txt && t !== 'text') closeTextEditor(true);
    if (t !== 'select') clearSel();
    S().tool = t; A.saveSettings();
    $$('#toolbar .tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    const vp = $('#viewport');
    vp.className = 'viewport t-' + t;
    updateTouchMode();
    renderPanel();
    if (!silent && !S().panel && window.innerWidth > 760) { /* el panel sigue oculto */ }
  }

  function sw(list, cur, key) {
    const keyed = key === 'pen.color' || key === 'hl.color' || key === 'shape.stroke';
    return list.map(([c, n], i) => (n = keyed && A.K['color.' + (i + 1)] ? n + ' (tecla ' + A.K['color.' + (i + 1)] + ')' : n, `<button class="sw${c === 'none' ? ' none' : ''}${c === cur ? ' on' : ''}" ${c !== 'none' ? `style="background:${c}"` : ''} data-set="${key}" data-val="${c}" title="${n}" aria-label="${n}"></button>`)).join('');
  }
  function customSw(key, cur, list) {
    const known = list.some(([c]) => c === cur);
    return `<button class="sw custom${known ? '' : ' on'}" title="Otro color" aria-label="Otro color" data-pick="${key}" data-cur="${cur.startsWith('#') && cur.length === 7 ? cur : '#000000'}" ${known ? '' : `style="background:${cur}"`}></button>`;
  }
  function widths(key, cur, sizes, kind) {
    return '<div class="opts">' + ['s', 'm', 'l'].map((k) => `<button class="opt${cur === k ? ' on' : ''}" data-set="${key}" data-val="${k}" aria-label="Grosor ${k === 's' ? 'fino' : k === 'm' ? 'medio' : 'grueso'}"><span class="bar" style="height:${sizes[k]}px;${kind === 'hl' ? 'background:' + S().hl.color : ''}"></span></button>`).join('') + '</div>';
  }
  /* Barra deslizable de grosor, con − y + y una muestra del trazo a su tamaño real */
  const getPath = (key) => key.split('.').reduce((o, k) => o[k], S());
  function slider(key, val, color) {
    const [min, max, step] = W_LIM[key], op = key === 'hl.a';
    return `<div class="wslider" data-w="${key}">${op ? '' : `<div class="wprev"><i style="background:${color}"></i></div>`}
      <div class="wrow"><button data-wstep="-1" aria-label="${op ? 'Menos intenso' : 'Más fino'}">−</button><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" aria-label="${op ? 'Intensidad' : 'Grosor'}"><button data-wstep="1" aria-label="${op ? 'Más intenso' : 'Más grueso'}">+</button><output></output></div></div>`;
  }
  function paintSlider(el) {
    const key = el.dataset.w, v = getPath(key), [min, max] = W_LIM[key];
    const inp = el.querySelector('input');
    if (+inp.value !== v) inp.value = v;
    inp.style.setProperty('--p', ((v - min) / (max - min)) * 100 + '%');
    el.querySelector('output').textContent = v.toFixed(1).replace('.0', '');
    if (key === 'hl.a') { el.querySelector('output').textContent = v + '%'; const i = $('#panel .wprev i'); if (i) i.style.opacity = v / 100; return; }
    el.querySelector('i').style.height = Math.max(1, v * (E.doc ? E.zoom : 1)) + 'px';
  }
  function setWidth(el, v) {
    const [min, max] = W_LIM[el.dataset.w];
    setPath(el.dataset.w, Math.round(Math.max(min, Math.min(max, v)) * 10) / 10);
    paintSlider(el);
  }
  function palHint(kind) {
    return `<div class="hint">Toca otra vez el color elegido para cambiarlo.${palEdited(kind) ? ` <button class="linklike small" data-act="palreset" data-pal="${kind}">Restaurar colores</button>` : ''}</div>`;
  }
  /* Abre el selector de color del sistema para reemplazar un color de la paleta */
  /* Selector de color propio: aparece abajo y a la derecha del puntero (PC y tableta) */
  function hexToHsv(hex) {
    const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
  }
  function hsvToHex(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function closeColorPicker() { const old = document.querySelector('.cpk'); if (old) { if (old._off) old._off(); old.remove(); } }
  function openColorPicker(x, y, value, onPick) {
    closeColorPicker();
    let hsv = hexToHsv(/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000');
    const el = document.createElement('div');
    el.className = 'cpk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Elegir color');
    el.innerHTML = '<div class="cpk-sv"><div class="cpk-dot"></div></div><div class="cpk-hue"><div class="cpk-knob"></div></div>' +
      '<div class="cpk-row"><span class="cpk-old" title="Color actual"></span><span class="cpk-new" title="Color nuevo"></span><input class="cpk-hex" maxlength="7" spellcheck="false" aria-label="Código del color"></div>' +
      '<div class="cpk-btns"><button class="btn" data-cpk="cancel">Cancelar</button><button class="btn primary" data-cpk="ok">Aceptar</button></div>';
    document.body.appendChild(el);
    const sv = el.querySelector('.cpk-sv'), dot = el.querySelector('.cpk-dot'), hue = el.querySelector('.cpk-hue'), knob = el.querySelector('.cpk-knob');
    const hex = el.querySelector('.cpk-hex'), nw = el.querySelector('.cpk-new');
    el.querySelector('.cpk-old').style.background = value;
    const paint = (fromInput) => {
      const c = hsvToHex(hsv.h, hsv.s, hsv.v);
      sv.style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${hsv.h},100%,50%))`;
      dot.style.left = hsv.s * 100 + '%'; dot.style.top = (1 - hsv.v) * 100 + '%'; dot.style.background = c;
      knob.style.left = hsv.h / 360 * 100 + '%';
      nw.style.background = c;
      if (!fromInput) hex.value = c;
    };
    const drag = (area, fn) => {
      area.addEventListener('pointerdown', (e) => {
        e.preventDefault(); area.setPointerCapture(e.pointerId);
        const mv = (ev) => { const r = area.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); paint(); };
        mv(e);
        area.onpointermove = mv;
        area.onpointerup = area.onpointercancel = () => { area.onpointermove = area.onpointerup = area.onpointercancel = null; };
      });
    };
    drag(sv, (fx, fy) => { hsv.s = fx; hsv.v = 1 - fy; });
    drag(hue, (fx) => { hsv.h = Math.min(359.9, fx * 360); });
    hex.addEventListener('input', () => {
      let v = hex.value.trim(); if (!v.startsWith('#')) v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) { const k = hexToHsv(v); hsv = k.s || k.v === 0 || k.v === 1 ? k : { ...k, h: hsv.h }; paint(true); }
    });
    const done = (ok) => { const c = hsvToHex(hsv.h, hsv.s, hsv.v); closeColorPicker(); if (ok) onPick(c); };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-cpk]'); if (b) done(b.dataset.cpk === 'ok'); });
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    // Tocar fuera lo cierra sin cambiar nada
    const outside = (e) => { if (!el.contains(e.target)) done(false); };
    const esc = (e) => { if (e.key === 'Escape') done(false); };
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
    el._off = () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
    paint();
    // Abajo y a la derecha del puntero; si no cabe, se acomoda dentro de la pantalla
    const W = el.offsetWidth, H = el.offsetHeight, M = 8;
    let left = x + 12, top = y + 12;
    if (left + W > innerWidth - M) left = Math.max(M, innerWidth - W - M);
    if (top + H > innerHeight - M) top = Math.max(M, y - H - 12 >= M ? y - H - 12 : innerHeight - H - M);
    el.style.left = left + 'px'; el.style.top = top + 'px';
  }
  function editPalette(kind, i, key, x, y) {
    openColorPicker(x, y, palOf(kind)[i][0], (c) => { palSet(kind, i, c); setPath(key, c); renderPanel(); });
  }
  function seg(key, cur, opts) {
    return '<div class="seg">' + opts.map(([v, l]) => `<button class="${cur === v ? 'on' : ''}" data-set="${key}" data-val="${v}">${l}</button>`).join('') + '</div>';
  }
  function check(key, on, label) {
    return `<label class="row-check"><span>${label}</span><input type="checkbox" data-check="${key}" ${on ? 'checked' : ''}></label>`;
  }

  /* Íconos del lápiz y del resaltador con el color que tienen ahora */
  function paintToolIcons() {
    const st = S();
    const pen = $('#toolbar .tool[data-tool="pen"] svg'), hl = $('#toolbar .tool[data-tool="hl"] svg');
    if (pen) pen.style.color = st.pen.color;
    if (hl) hl.style.color = st.hl.color;
  }
  function renderPanel() {
    paintToolIcons();
    const p = $('#panel');
    const st = S();
    const hide = '<button class="hide" data-act="hidepanel"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>Ocultar</button>';
    let h = '';
    if (st.tool === 'select') {
      const has = !!E.sel;
      h = `<h3>Seleccionar</h3>${seg('select.mode', st.select.mode, [['rect', 'Rectángulo'], ['lasso', 'Lazo']])}
        <label class="toggle-row"><span>Incluir objetos parcialmente seleccionados</span><input type="checkbox" class="toggle" data-chk="select.partial" ${st.select.partial !== false ? 'checked' : ''}></label>
        <div class="hint">Rodea lo que quieras. Luego arrástralo para moverlo, tira de las esquinas para cambiar su tamaño (con Mayús, sin mantener la proporción) o de los lados para estirarlo. El círculo de abajo lo gira (con Mayús, de 15° en 15°). Un toque sobre un trazo lo selecciona.</div>
        <div class="label">Con la selección</div>
        <div class="shape-grid" style="grid-template-columns:1fr 1fr">
          <button class="btn full" data-act="dup" ${has ? '' : 'disabled'}>Duplicar</button>
          <button class="btn full" data-act="color" ${has ? '' : 'disabled'}>Cambiar color</button>
          <button class="btn full" data-act="copy" ${has ? '' : 'disabled'}>Copiar</button>
          <button class="btn full" data-act="cut" ${has ? '' : 'disabled'}>Cortar</button>
          <button class="btn full" data-act="paste" ${E.clip ? '' : 'disabled'}>Pegar</button>
          <button class="btn full danger" data-act="del" ${has ? '' : 'disabled'}>Eliminar</button>
        </div>`;
    } else if (st.tool === 'text') {
      const ts = txtSt();
      const sizes = [['s', 'Pequeño', 12], ['m', 'Mediano', 16], ['l', 'Grande', 24], ['xl', 'Muy grande', 36]];
      h = `<h3>Texto</h3><div class="label">Color</div><div class="swatches">${sw(palOf('pen'), ts.color, 'text.color')}${customSw('text.color', ts.color, palOf('pen'))}</div>
        <div class="label">Tamaño</div><div class="opts opts4">${sizes.map(([k, n, px]) => `<button class="opt${ts.size === k ? ' on' : ''}" data-set="text.size" data-val="${k}" title="${n} (${px} pt)" aria-label="${n}"><span style="font-size:${Math.round(11 + px / 3)}px;font-weight:600">A</span></button>`).join('')}</div>
        <button class="btn full" data-act="paste-text" style="margin-top:14px">Pegar texto del portapapeles</button>
        <div class="hint">Toca la hoja donde quieras escribir; toca fuera para terminar. Toca un texto para corregirlo. Ctrl+V pega texto o imágenes. Los enlaces (https://… o www.…) se abren tocándolos con Seleccionar.</div>`;
    } else if (st.tool === 'pen') {
      h = `<h3>Lápiz</h3><div class="label">Color</div><div class="swatches">${sw(palOf('pen'), st.pen.color, 'pen.color')}${customSw('pen.color', st.pen.color, palOf('pen'))}</div>${palHint('pen')}
        <div class="label">Grosor</div>${slider('pen.w', st.pen.w, st.pen.color)}
        ${check('pressure', st.pressure, 'Sensible a la presión del lápiz')}
        <div class="label">Dibujar con el dedo</div>${seg('finger', st.finger, [['auto', 'Automático'], ['on', 'Sí'], ['off', 'No']])}
        <div class="hint">En «Automático», el dedo dibuja hasta que uses un lápiz; desde entonces, el dedo solo desplaza la página (así la palma no deja marcas).</div>`;
    } else if (st.tool === 'hl') {
      h = `<h3>Resaltador</h3><div class="label">Color</div><div class="swatches">${sw(palOf('hl'), st.hl.color, 'hl.color')}${customSw('hl.color', st.hl.color, palOf('hl'))}</div>${palHint('hl')}
        <div class="label">Grosor</div>${slider('hl.w', st.hl.w, st.hl.color)}
        <div class="label">Intensidad</div>${slider('hl.a', st.hl.a, st.hl.color)}
        <label class="toggle-row"><span>Enderezar líneas</span><input type="checkbox" class="toggle" data-chk="hl.straight" ${st.hl.straight ? 'checked' : ''}></label>
        <label class="toggle-row"><span>Ajustar el grosor al texto</span><input type="checkbox" class="toggle" data-chk="hl.fit" ${st.hl.fit ? 'checked' : ''}></label>
        ${st.hl.fit ? `<div class="opts">${[['mid', 'Franja central', 10, 5], ['most', 'Casi toda la letra', 8.5, 8], ['full', 'Letra completa', 4, 16]].map(([k, n, y, ht]) => `<button class="opt${st.hl.fitMode === k ? ' on' : ''}" data-set="hl.fitMode" data-val="${k}" title="${n}" aria-label="${n}"><svg viewBox="0 0 24 24" width="26" height="26"><rect x="4" y="${y}" width="16" height="${ht}" fill="${st.hl.color}" stroke="none"/><path d="M6 8V6h12v2M12 6v12M9.5 18h5" fill="none" stroke="#111827" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`).join('')}</div>
        <div class="hint">Al soltar, la línea toma la altura del renglón. Si no hay texto debajo, usa el grosor de la barra.</div>` : ''}
        <div class="hint">El resaltador no tapa el texto. Si resaltas sobre una forma con relleno, se ve encima de ella.</div>`;
    } else if (st.tool === 'eraser') {
      const zone = st.eraser.mode === 'zone';
      h = `<h3>Borrador</h3>${seg('eraser.mode', st.eraser.mode, [['stroke', 'Trazo completo'], ['zone', 'Por zona']])}
        <div class="hint">${zone ? 'Borra solo la parte por donde pasas, como un borrador de verdad.' : 'Toca cualquier trazo y se borra completo, de una sola vez.'}</div>
        ${zone ? '<div class="label">Tamaño del borrador</div><div class="opts">' + ['s', 'm', 'l'].map((k) => `<button class="opt${st.eraser.size === k ? ' on' : ''}" data-set="eraser.size" data-val="${k}" aria-label="Tamaño ${k}"><span class="ring" style="width:${{ s: 14, m: 24, l: 36 }[k]}px;height:${{ s: 14, m: 24, l: 36 }[k]}px"></span></button>`).join('') + '</div>' : ''}
        ${check('eraser.hlOnly', st.eraser.hlOnly, 'Borrar solo resaltador')}
        <button class="btn full danger" data-act="clearpage">Borrar todo en esta página</button>
        ${penBtnSeen() ? `<div class="label">Botón lateral del lápiz</div>${seg('penButton', st.penButton, [['stroke', 'Borra trazos'], ['zone', 'Borra por zona'], ['off', 'Nada']])}
        <div class="hint">Mantén presionado el botón del lápiz mientras escribes con cualquier herramienta y borrarás. Si tu lápiz tiene goma atrás, también borra.</div>` : ''}`;
    } else if (st.tool === 'shapes') {
      const sh = st.shape;
      const icon = { line: '<path d="M5 19L19 5"/>', arrow: '<path d="M5 19L19 5M10 5h9v9"/>', rect: '<rect x="4" y="6" width="16" height="12"/>', ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>', tri: '<path d="M12 4l9 16H3z"/>', axes: '<path d="M5 3v16h16M5 3L3 6M5 3l2 3M21 19l-3-2M21 19l-3 2"/>',
        cube: '<path d="M3 8h12v12H3zM3 8l5-5h12v12l-5 5M15 8l5-5"/>', cyl: '<ellipse cx="12" cy="5.5" rx="7" ry="2.5"/><path d="M5 5.5v13M19 5.5v13M5 18.5a7 2.5 0 0 0 14 0"/>', cone: '<path d="M12 3L5 18.5M12 3l7 15.5M5 18.5a7 2.5 0 0 0 14 0"/>' };
      const names = { line: 'Línea', arrow: 'Flecha', rect: 'Rectángulo', ellipse: 'Elipse', tri: 'Triángulo', axes: 'Ejes X e Y', cube: 'Cubo (estíralo para un paralelepípedo)', cyl: 'Cilindro', cone: 'Cono' };
      h = `<h3>Formas</h3><div class="shape-grid">${Object.keys(icon).map((k) => `<button class="opt${sh.kind === k ? ' on' : ''}" data-set="shape.kind" data-val="${k}" title="${names[k]}${A.K['shape.' + k] ? ' (' + A.K['shape.' + k] + ')' : ''}" aria-label="${names[k]}"><svg viewBox="0 0 24 24">${icon[k]}</svg></button>`).join('')}</div>
        <div class="label">Color del borde</div><div class="swatches">${sw(palOf('pen'), sh.stroke, 'shape.stroke')}${customSw('shape.stroke', sh.stroke === 'none' ? (sh.lastStroke || '#1F2937') : sh.stroke, sh.stroke === 'none' ? [[sh.lastStroke || '#1F2937']] : palOf('pen'))}<button class="sw none${sh.stroke === 'none' ? ' on' : ''}" data-set="shape.stroke" data-val="none" title="Sin borde" aria-label="Sin borde"></button></div>
        <div class="label">Relleno</div><div class="swatches">${sw(FILLS, sh.fill, 'shape.fill')}</div>
        <div class="label">Grosor</div>${widths('shape.w', sh.w, { s: 2, m: 3, l: 5 })}
        <div class="label">Trazo</div>${seg('shape.dashed', sh.dashed ? '1' : '0', [['0', 'Continuo'], ['1', 'Discontinuo']])}
        <div class="hint">Con Mayús: líneas a 15° y figuras proporcionadas. «Sin borde» se aplica a las figuras con relleno.</div>`;
    }
    p.innerHTML = hide + h;
    p.querySelectorAll('.wslider').forEach(paintSlider);
    updateCursor();
  }

  function setPath(path, val) {
    const parts = path.split('.');
    let o = S();
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
    A.saveSettings();
  }

  function onPanelClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.wstep) { const el = b.closest('.wslider'); setWidth(el, getPath(el.dataset.w) + b.dataset.wstep * W_LIM[el.dataset.w][3]); return; }
    if (b.dataset.pick) {
      let x = e.clientX, y = e.clientY;
      if (!x && !y) { const r = b.getBoundingClientRect(); x = r.left + r.width / 2; y = r.bottom; }
      const key = b.dataset.pick;
      openColorPicker(x, y, b.dataset.cur, (c) => { setPath(key, c); renderPanel(); });
      return;
    }
    if (b.dataset.set) {
      let val = b.dataset.val;
      const pk = { 'pen.color': 'pen', 'hl.color': 'hl', 'shape.stroke': 'pen' }[b.dataset.set];
      if (pk && b.classList.contains('on')) {
        const i = palOf(pk).findIndex(([c]) => c === val);
        if (i >= 0) {
          let x = e.clientX, y = e.clientY;
          if (!x && !y) { const r = b.getBoundingClientRect(); x = r.left + r.width / 2; y = r.bottom; }
          editPalette(pk, i, b.dataset.set, x, y); return;
        }
      }
      if (b.dataset.set === 'shape.dashed') val = val === '1';
      if (b.dataset.set === 'shape.stroke' || b.dataset.set === 'shape.fill') {
        const sh = S().shape;
        if (sh.stroke !== 'none') sh.lastStroke = sh.stroke;
        if (sh.fill !== 'none') sh.lastFill = sh.fill;
        if (b.dataset.set === 'shape.stroke' && val === 'none' && sh.fill === 'none') { sh.fill = sh.lastFill || '#DBEAFE'; A.toast('Sin borde: se aplicó un relleno para que la figura se vea.', 2600); }
        if (b.dataset.set === 'shape.fill' && val === 'none' && sh.stroke === 'none') sh.stroke = sh.lastStroke || '#1F2937';
      }
      setPath(b.dataset.set, val);
      if (E.txt && (b.dataset.set === 'text.color' || b.dataset.set === 'text.size')) {
        // cambia el texto que se está escribiendo
        const t = E.txt, ns = TXT_SIZES[txtSt().size] || 16;
        if (b.dataset.set === 'text.size' && t.o.size !== ns) { t.o.wrap = t.o.wrap ? t.o.wrap * (ns / t.o.size) : 0; t.o.size = ns; }
        t.o.color = txtSt().color;
        layoutTextEditor(); renderPanel(); t.ta.focus({ preventScroll: true });
        return;
      }
      if (b.dataset.set === 'finger') updateTouchMode();
      if (b.dataset.set === 'select.mode') clearSel();
      renderPanel();
      return;
    }
    const act = b.dataset.act;
    if (act === 'hidepanel') togglePanel();
    else if (act === 'dup') dupSel();
    else if (act === 'color') showColorPop(b);
    else if (act === 'copy') copySel();
    else if (act === 'cut') cutSel();
    else if (act === 'paste') paste();
    else if (act === 'paste-text') pasteTextFromClipboard();
    else if (act === 'edit') editSelText();
    else if (act === 'del') deleteSel();
    else if (act === 'clearpage') clearPage();
    else if (act === 'palreset') { palReset(b.dataset.pal); renderPanel(); }
  }
  function onPanelChange(e) {
    const t = e.target;
    if (t.dataset.check) { setPath(t.dataset.check, t.checked); return; }
    if (t.dataset.color) { setPath(t.dataset.color, t.value); renderPanel(); }
  }

  async function clearPage() {
    const v = E.views[E.cur];
    if (!v || !annOf(v.page.id).length) { A.toast('Esta página no tiene anotaciones.'); return; }
    const ok = await A.dialog({ kind: 'confirm', title: 'Borrar todo en esta página', text: 'Se borrarán todas las anotaciones de la página ' + (E.cur + 1) + '. Podrás recuperarlas con Deshacer.', ok: 'Borrar', danger: true });
    if (ok) setAnn(v.page.id, []);
  }

  function applyPanelVisibility() {
    const show = S().panel;
    $('#panel').classList.toggle('hidden', !show);
    $('#panel-label').textContent = show ? 'Ocultar panel' : 'Ver panel';
  }
  function togglePanel() {
    S().panel = !S().panel; A.saveSettings(); applyPanelVisibility();
    if (E.sel) setTimeout(positionSelMenu, 0);
  }

  /* ================= miniaturas ================= */
  function renderThumbs() {
    const host = $('#thumbs');
    host.innerHTML = '';
    const n = E.doc.pages.length;
    E.doc.pages.forEach((pg, i) => {
      const b = document.createElement('button');
      b.className = 'thumb' + (i === E.cur ? ' on' : '');
      b.dataset.i = i;
      b.setAttribute('aria-label', 'Ir a la página ' + (i + 1));
      const c = document.createElement('canvas');
      const tw = window.innerWidth <= 1100 ? 70 : 84;
      c.width = tw * 2; c.height = Math.round((pg.h / pg.w) * tw * 2);
      c.style.width = tw + 'px'; c.style.height = Math.round((pg.h / pg.w) * tw) + 'px';
      b.appendChild(c);
      host.appendChild(b);
      const lab = document.createElement('div');
      lab.className = 'thumb-n';
      lab.innerHTML = `<button data-pmove="${i}" data-dir="-1" title="Subir" aria-label="Subir página ${i + 1}" ${i === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button><span>${i + 1}</span><button data-pmove="${i}" data-dir="1" title="Bajar" aria-label="Bajar página ${i + 1}" ${i === n - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button><button data-pdel="${i}" title="Eliminar página" aria-label="Eliminar página ${i + 1}"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button>`;
      host.appendChild(lab);
      drawThumb(pg, c);
    });
    const add = document.createElement('button');
    add.className = 'add-page'; add.textContent = '+ Página'; add.dataset.act = 'insert';
    host.appendChild(add);
  }
  const thumbBase = new Map();
  async function drawThumb(pg, c) {
    const ctx = c.getContext('2d');
    const s = c.width / pg.w;
    let base = thumbBase.get(pg.kind === 'pdf' ? 'p' + pg.pdfIndex : pg.id);
    if (!base) {
      base = document.createElement('canvas'); base.width = c.width; base.height = c.height;
      const bc = base.getContext('2d');
      bc.fillStyle = '#fff'; bc.fillRect(0, 0, base.width, base.height);
      try {
        if (pg.kind === 'pdf' && E.pdf) { const p = await pdfPage(pg.pdfIndex); await p.render({ canvasContext: bc, viewport: p.getViewport({ scale: s * (pg.w / p.getViewport({ scale: 1 }).width) }) }).promise; }
        else { bc.setTransform(s, 0, 0, s, 0, 0); A.drawTemplate(bc, pg); }
      } catch (e) { /* nada */ }
      if (pg.kind === 'pdf') thumbBase.set('p' + pg.pdfIndex, base); else thumbBase.set(pg.id, base);
    }
    if (!E.doc) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0, c.width, c.height);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    const objs = annOf(pg.id);
    await A.ink.preloadImages(objs);
    if (!E.doc) return;
    A.ink.renderImages(ctx, objs); ctx.globalCompositeOperation = 'multiply'; A.ink.renderPage(ctx, null, objs);
    ctx.globalCompositeOperation = 'source-over'; A.ink.renderPage(null, ctx, objs);
  }
  function scheduleThumb(pageId) {
    clearTimeout(E.thumbTimers[pageId]);
    E.thumbTimers[pageId] = setTimeout(() => {
      if (!E.doc) return;
      const i = E.doc.pages.findIndex((p) => p.id === pageId);
      const btn = $('#thumbs .thumb[data-i="' + i + '"]');
      if (btn) drawThumb(E.doc.pages[i], btn.querySelector('canvas'));
    }, 500);
  }
  function setCurrent(i) {
    if (i === E.cur && $('#page-ind').textContent) return;
    E.cur = i;
    $('#page-ind').textContent = 'Página ' + (i + 1) + ' de ' + E.doc.pages.length;
    $$('#thumbs .thumb').forEach((t) => t.classList.toggle('on', +t.dataset.i === i));
    const t = $('#thumbs .thumb[data-i="' + i + '"]');
    if (t) { const h = $('#thumbs'); const r = t.getBoundingClientRect(), hr = h.getBoundingClientRect(); if (r.top < hr.top || r.bottom > hr.bottom) t.scrollIntoView({ block: 'nearest' }); }
  }
  function scrollToPage(i, onlyIfHidden) {
    const v = E.views[i];
    if (!v) return;
    const vp = $('#viewport');
    if (onlyIfHidden) {
      const r = v.el.getBoundingClientRect(), vr = vp.getBoundingClientRect();
      if (r.bottom > vr.top && r.top < vr.bottom) return;
    }
    vp.scrollTop += v.el.getBoundingClientRect().top - vp.getBoundingClientRect().top - 12;
  }
  function onScroll() {
    if (E.scrollRaf) return;
    E.scrollRaf = requestAnimationFrame(() => {
      E.scrollRaf = 0;
      if (!E.doc) return;
      const vr = $('#viewport').getBoundingClientRect();
      const mid = vr.top + vr.height * 0.4;
      let best = 0;
      for (let i = 0; i < E.views.length; i++) { const r = E.views[i].el.getBoundingClientRect(); if (r.top <= mid) best = i; else break; }
      setCurrent(best);
      if (E.sel) positionSelMenu();
    });
  }

  async function movePage(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= E.doc.pages.length) return;
    const before = snapshotPages();
    const pages = E.doc.pages.slice();
    [pages[i], pages[j]] = [pages[j], pages[i]];
    E.doc.pages = pages;
    commitPages(before);
    setCurrent(j); scrollToPage(j);
  }
  async function deletePage(i) {
    if (E.doc.pages.length <= 1) { A.toast('El documento necesita al menos una página.'); return; }
    const ok = await A.dialog({ kind: 'confirm', title: 'Eliminar página', text: 'Se quitará la página ' + (i + 1) + ' con sus anotaciones. Podrás recuperarla con Deshacer.', ok: 'Eliminar', danger: true });
    if (!ok) return;
    const before = snapshotPages();
    const pages = E.doc.pages.slice();
    const [gone] = pages.splice(i, 1);
    E.doc.pages = pages;
    const ann = Object.assign({}, E.doc.ann); delete ann[gone.id]; E.doc.ann = ann;
    commitPages(before);
  }

  /* ================= insertar página ================= */
  const INS = { mode: 'insert', tpl: 'grid', pos: 'after', paper: '#FFFFFF', sp: 'm', count: 1, ann: true };
  function openInsert() {
    if (E.ptr) cancelPointer();
    Object.assign(INS, { mode: 'insert', tpl: S().insert.tpl, paper: S().insert.paper, sp: S().insert.sp, count: 1, pos: 'after', ann: true });
    renderInsert();
    $('#dlg-insert').classList.remove('hidden');
  }
  /* Cuaderno nuevo: la misma ventana de diseños, con nombre y cantidad de páginas */
  A.openNewNotebook = function () {
    const t = S().insert.tpl;
    Object.assign(INS, { mode: 'new', tpl: !t || t === 'same' ? 'grid' : t, paper: S().insert.paper, sp: S().insert.sp, count: 1, pos: 'end', ann: false });
    if (INS.tpl.startsWith('custom:') && !(A.customTemplates || []).some((x) => 'custom:' + x.id === INS.tpl)) INS.tpl = 'grid';
    $('#nb-name').value = 'Cuaderno sin título';
    renderInsert();
    $('#dlg-insert').classList.remove('hidden');
    setTimeout(() => { const i = $('#nb-name'); i.focus(); i.select(); }, 40);
  };
  function tplPage(tpl) {
    if (tpl === 'same') {
      const cur = E.doc.pages[E.cur];
      return { ...cur };
    }
    // Mismo tamaño que la hoja actual. Los diseños propios conservan su orientación.
    const cur = (E.doc && E.doc.pages[E.cur]) || A.PAGE_A4;
    let w = cur.w || A.PAGE_A4.w, h = cur.h || A.PAGE_A4.h;
    if (tpl.startsWith('custom:')) {
      const img = A.customImages && A.customImages[tpl.slice(7)];
      if (img && img.naturalWidth && img.naturalHeight) {
        const long = Math.max(w, h), short = Math.min(w, h);
        if (img.naturalWidth > img.naturalHeight) { w = long; h = short; } else { w = short; h = long; }
      }
    }
    return { kind: 'tpl', tpl, paper: INS.paper, sp: INS.sp, w, h };
  }
  async function paintTplCanvas(c, pg, boxW, boxH) {
    const s = Math.min(boxW * 2 / pg.w, boxH * 2 / pg.h);
    c.width = Math.round(pg.w * s); c.height = Math.round(pg.h * s);
    c.style.width = c.width / 2 + 'px'; c.style.height = c.height / 2 + 'px';
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    if (pg.kind === 'pdf') {
      if (E.pdf) { try { const p = await pdfPage(pg.pdfIndex); await p.render({ canvasContext: ctx, viewport: p.getViewport({ scale: s * (pg.w / p.getViewport({ scale: 1 }).width) }) }).promise; } catch (e) { /* nada */ } }
    } else { ctx.setTransform(s, 0, 0, s, 0, 0); A.drawTemplate(ctx, pg); }
    if (pg.withAnn) {
      ctx.setTransform(s, 0, 0, s, 0, 0);
      const objs = annOf(pg.srcId);
      A.ink.renderImages(ctx, objs); ctx.globalCompositeOperation = 'multiply'; A.ink.renderPage(ctx, null, objs);
      ctx.globalCompositeOperation = 'source-over'; A.ink.renderPage(null, ctx, objs);
    }
  }
  function renderInsert() {
    const tile = (key, name, del) => `<button class="tpl${INS.tpl === key ? ' on' : ''}" data-tpl="${A.esc(key)}"><span class="thumb"><canvas></canvas></span><span>${A.esc(name)}</span>${del ? `<span class="tdel" role="button" data-deltpl="${A.esc(del)}" title="Eliminar diseño" aria-label="Eliminar diseño">×</span>` : ''}</button>`;
    $('#tpl-grid').innerHTML = A.TEMPLATES.map(([k, n]) => tile(k, n)).join('');
    const isNew = INS.mode === 'new';
    $('#ins-title').textContent = isNew ? 'Cuaderno nuevo' : 'Insertar página';
    $('#ins-sub').textContent = isNew ? 'Elige el diseño de las hojas y cuántas tendrá' : 'Elige el diseño de la hoja nueva';
    $('#opt-name').classList.toggle('hidden', !isNew);
    $('#opt-pos').classList.toggle('hidden', isNew);
    $('#tpl-other').innerHTML = (isNew ? '' : tile('same', 'Igual a la actual')) + (A.customTemplates || []).map((t) => tile('custom:' + t.id, t.name, t.id)).join('') +
      '<button class="tpl" data-act="newtpl"><span class="newtpl"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Importar diseño desde PDF o imagen</span><span>Nuevo diseño</span></button>';
    $$('#dlg-insert .tpl[data-tpl]').forEach((b) => {
      const k = b.dataset.tpl;
      const pg = k === 'same' ? { ...tplPage('same'), withAnn: true, srcId: E.doc.pages[E.cur].id } : tplPage(k);
      paintTplCanvas(b.querySelector('canvas'), pg, 90, 127);
    });
    const same = INS.tpl === 'same';
    const prev = same ? { ...tplPage('same'), withAnn: INS.ann, srcId: E.doc.pages[E.cur].id } : tplPage(INS.tpl);
    paintTplCanvas($('#tpl-preview'), prev, 170, 240);
    $('#tpl-name').textContent = same ? (INS.ann ? 'Copia de la página actual' : 'Igual a la actual, sin anotaciones') : A.templateName(INS.tpl);
    $('#opt-ann').classList.toggle('hidden', !same);
    $('#chk-ann').checked = INS.ann;
    $('#opt-paper').classList.toggle('hidden', same || INS.tpl.startsWith('custom:'));
    $('#seg-pos').innerHTML = [['before', 'Antes'], ['after', 'Después'], ['end', 'Al final']].map(([v, l]) => `<button class="${INS.pos === v ? 'on' : ''}" data-pos="${v}">${l}</button>`).join('');
    $('#sw-paper').innerHTML = A.PAPERS.map(([c, n]) => `<button class="sw${INS.paper === c ? ' on' : ''}" style="background:${c}" data-paper="${c}" title="${n}" aria-label="${n}"></button>`).join('');
    $('#seg-sp').innerHTML = A.SPACING_LABELS.map(([v, l]) => `<button class="${INS.sp === v ? 'on' : ''}" data-sp="${v}">${l}</button>`).join('');
    $('#cnt').textContent = INS.count;
    $('#btn-do-insert').textContent = isNew ? (INS.count === 1 ? 'Crear cuaderno (1 página)' : 'Crear cuaderno (' + INS.count + ' páginas)')
      : INS.count === 1 ? 'Insertar 1 página' : 'Insertar ' + INS.count + ' páginas';
  }
  function onInsertClick(e) {
    const del = e.target.closest('[data-deltpl]');
    if (del) { e.preventDefault(); e.stopPropagation(); deleteTemplate(del.dataset.deltpl); return; }
    const t = e.target.closest('button, [data-close]');
    if (!t) return;
    if (t.hasAttribute('data-close')) { $('#dlg-insert').classList.add('hidden'); return; }
    if (t.dataset.tpl) { INS.tpl = t.dataset.tpl; renderInsert(); }
    else if (t.dataset.act === 'newtpl') $('#file-tpl').click();
    else if (t.dataset.pos) { INS.pos = t.dataset.pos; renderInsert(); }
    else if (t.dataset.paper) { INS.paper = t.dataset.paper; renderInsert(); }
    else if (t.dataset.sp) { INS.sp = t.dataset.sp; renderInsert(); }
    else if (t.id === 'cnt-minus') { INS.count = Math.max(1, INS.count - 1); renderInsert(); }
    else if (t.id === 'cnt-plus') { INS.count = Math.min(INS.mode === 'new' ? 200 : 30, INS.count + 1); renderInsert(); }
    else if (t.id === 'btn-do-insert') doInsert();
  }
  function doInsert() {
    $('#dlg-insert').classList.add('hidden');
    if ($('#chk-default').checked) { S().insert = { tpl: INS.tpl, paper: INS.paper, sp: INS.sp }; A.saveSettings(); }
    if (INS.mode === 'new') {
      const pages = [];
      for (let k = 0; k < INS.count; k++) pages.push({ ...tplPage(INS.tpl), id: A.uid() });
      A.createNotebook($('#nb-name').value, pages);
      return;
    }
    const before = snapshotPages();
    const pages = E.doc.pages.slice();
    const ann = Object.assign({}, E.doc.ann);
    const cur = pages[E.cur];
    const newPages = [];
    for (let k = 0; k < INS.count; k++) {
      const pg = { ...tplPage(INS.tpl), id: A.uid() };
      delete pg.withAnn; delete pg.srcId;
      if (INS.tpl === 'same' && INS.ann) ann[pg.id] = (ann[cur.id] || []).map((o) => ({ ...o, id: A.uid() }));
      newPages.push(pg);
    }
    const at = INS.pos === 'before' ? E.cur : INS.pos === 'after' ? E.cur + 1 : pages.length;
    pages.splice(at, 0, ...newPages);
    E.doc.pages = pages; E.doc.ann = ann;
    if (!E.doc.hasPdf && INS.tpl !== 'same') { /* cuaderno: nada especial */ }
    commitPages(before);
    setTimeout(() => { scrollToPage(at); setCurrent(at); }, 50);
    A.toast(newPages.length === 1 ? 'Página insertada.' : newPages.length + ' páginas insertadas.');
  }

  /* Diseño propio a partir de una imagen o de la primera página de un PDF */
  async function importTemplate(file) {
    try {
      // Se conserva la forma del original (vertical u horizontal); el lado largo mide 1684 px.
      const LONG = 1684;
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d');
      const setSize = (w, h) => { const s = LONG / Math.max(w, h); c.width = Math.round(w * s); c.height = Math.round(h * s); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); return s; };
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        const pdf = await A.loadPdf(await file.arrayBuffer());
        const p = await pdf.getPage(1);
        const vp1 = p.getViewport({ scale: 1 });
        const s = setSize(vp1.width, vp1.height);
        await p.render({ canvasContext: ctx, viewport: p.getViewport({ scale: s }) }).promise;
        pdf.destroy();
      } else {
        const url = URL.createObjectURL(file);
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
        setSize(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
      }
      const name = await A.dialog({ kind: 'prompt', title: 'Nuevo diseño', text: 'Nombre del diseño', value: file.name.replace(/\.[^.]+$/, '') });
      if (name === null) return;
      const t = { id: A.uid(), name: name.trim() || 'Mi diseño', png: c.toDataURL('image/png') };
      A.customTemplates = (A.customTemplates || []).concat([t]);
      await A.store.setMeta('customTemplates', A.customTemplates);
      await A.loadCustomTemplates();
      if (A.sync) A.sync.schedule();
      INS.tpl = 'custom:' + t.id;
      renderInsert();
      A.toast('Diseño guardado.');
    } catch (e) { console.error(e); A.toast('No se pudo usar ese archivo como diseño.'); }
  }

  async function deleteTemplate(id) {
    const t = (A.customTemplates || []).find((x) => x.id === id);
    if (!t) return;
    const ok = await A.dialog({ kind: 'confirm', title: 'Eliminar diseño', text: 'Se eliminará el diseño «' + t.name + '» de todos tus equipos. Las páginas que ya lo usan quedarán en blanco.', ok: 'Eliminar', danger: true });
    if (!ok) return;
    A.customTemplates = A.customTemplates.filter((x) => x.id !== id);
    await A.store.setMeta('customTemplates', A.customTemplates);
    const gone = await A.store.getMeta('deletedTemplates', []);
    if (!gone.includes(id)) { gone.push(id); await A.store.setMeta('deletedTemplates', gone); }
    await A.loadCustomTemplates();
    if (INS.tpl === 'custom:' + id) INS.tpl = 'blank';
    if (S().insert.tpl === 'custom:' + id) { S().insert.tpl = 'grid'; A.saveSettings(); }
    if (A.sync) A.sync.schedule();
    renderInsert();
    A.toast('Diseño eliminado.');
  }

  /* ================= atajos de teclado ================= */
  let keyWait = null;
  function renderKeys() {
    $('#keys-list').innerHTML = A.ACTIONS.map(([id, label]) => `<div class="krow"><span>${label}</span><span class="cap${keyWait === id ? ' wait' : ''}">${keyWait === id ? 'Pulsa una tecla…' : A.esc(A.K[id] || '—')}</span><button data-key="${id}">${keyWait === id ? 'Cancelar' : 'Cambiar'}</button></div>`).join('');
  }
  function pickColor(i) {
    const st = S();
    let t = st.tool;
    if (t === 'select' && E.sel) { const c = palOf('pen')[i]; if (c) { recolorSel(c[0]); A.toast('Color: ' + c[1], 1200); } return; }
    if (t === 'eraser' || t === 'select') { setTool('pen'); t = 'pen'; }
    const c = palOf(t === 'hl' ? 'hl' : 'pen')[i];
    if (!c) return;
    if (t === 'pen') st.pen.color = c[0]; else if (t === 'hl') st.hl.color = c[0]; else st.shape.stroke = c[0];
    A.saveSettings(); renderPanel();
    A.toast('Color: ' + c[1], 1200);
  }
  function applyThumbs() {
    const show = S().thumbs;
    $('#thumbs').classList.toggle('hidden', !show);
    const b = $('#btn-thumbs');
    b.classList.toggle('on', show);
    b.title = (show ? 'Ocultar las hojas' : 'Mostrar las hojas') + (A.K.thumbs ? ' (' + A.K.thumbs + ')' : '');
    b.setAttribute('aria-pressed', show ? 'true' : 'false');
    if (E.sel) setTimeout(positionSelMenu, 0);
  }
  function toggleThumbs() { S().thumbs = !S().thumbs; A.saveSettings(); applyThumbs(); }
  function runAction(id) {
    if (id.startsWith('color.')) { pickColor(+id.slice(6) - 1); return; }
    if (id.startsWith('shape.')) { S().shape.kind = id.slice(6); A.saveSettings(); if (S().tool !== 'shapes') setTool('shapes'); else renderPanel(); return; }
    switch (id) {
      case 'thumbs': toggleThumbs(); break;
      case 'fullscreen': A.toggleFullscreen(); break;
      case 'tool.select': setTool('select'); break;
      case 'tool.pen': setTool('pen'); break;
      case 'tool.hl': setTool('hl'); break;
      case 'tool.eraser': setTool('eraser'); break;
      case 'tool.shapes': setTool('shapes'); break;
      case 'tool.text': setTool('text'); break;
      case 'eraser.mode': S().eraser.mode = S().eraser.mode === 'zone' ? 'stroke' : 'zone'; A.saveSettings(); setTool('eraser'); A.toast(S().eraser.mode === 'zone' ? 'Borrador por zona' : 'Borrador de trazo completo', 1400); break;
      case 'select.mode': S().select.mode = S().select.mode === 'lasso' ? 'rect' : 'lasso'; A.saveSettings(); setTool('select'); A.toast(S().select.mode === 'lasso' ? 'Selección con lazo' : 'Selección rectangular', 1400); break;
      case 'panel': togglePanel(); break;
      case 'insert': openInsert(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'dup': dupSel(); break;
      case 'copy': copySel(); break;
      case 'cut': cutSel(); break;
      case 'paste': paste(); break;
      case 'delete': deleteSel(); break;
      case 'zoomin': setZoom(E.zoom * 1.2); break;
      case 'zoomout': setZoom(E.zoom / 1.2); break;
      case 'export': exportDoc(); break;
    }
  }
  function updateKbds() {
    $$('#toolbar .tool[data-tool]').forEach((b) => { const k = A.K['tool.' + b.dataset.tool]; b.querySelector('kbd').textContent = k && k.length <= 7 ? k : ''; });
  }
  function onKey(e) {
    if (A.view !== 'editor') return;
    if (keyWait) {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { keyWait = null; renderKeys(); return; }
      const combo = A.comboFromEvent(e);
      if (!combo) return;
      for (const k of Object.keys(A.K)) if (A.K[k] === combo && k !== keyWait) A.K[k] = '';
      A.K[keyWait] = combo; keyWait = null; A.saveKeys(); renderKeys(); updateKbds(); renderPanel(); applyThumbs();
      return;
    }
    const modalOpen = $$('.modal').some((m) => !m.classList.contains('hidden'));
    if (modalOpen) { if (e.key === 'Escape') { $$('.modal').forEach((m) => m.classList.add('hidden')); } return; }
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.key === 'Escape') { if (E.ptr) cancelPointer(); clearSel(); return; }
    const combo = A.comboFromEvent(e);
    if (!combo) return;
    let id = Object.keys(A.K).find((k) => A.K[k] === combo);
    if (!id && combo === 'Backspace') id = 'delete';
    if (!id && combo === 'Ctrl+Shift+Z') id = 'redo';
    if (!id) return;
    if (['dup', 'copy', 'cut', 'delete'].includes(id) && !E.sel) return;
    if (id === 'paste' && /^(Ctrl|Meta)\+V$/i.test(combo)) return; // lo atiende el evento «paste» (imágenes o elementos)
    e.preventDefault();
    runAction(id);
  }

  /* ================= exportar ================= */
  async function exportDoc() {
    if (!E.doc) return;
    await saveNow();
    A.toast('Preparando el PDF…', 60000);
    try {
      const out = await A.exportPdf(E.doc, E.bytes);
      A.download(out, E.doc.name + ' (anotado).pdf');
      A.toast('PDF exportado.');
    } catch (e) { console.error(e); A.toast('No se pudo exportar el PDF.'); }
  }

  /* ================= gestos con dos dedos (zoom y desplazamiento) ================= */
  function bindTouchGestures() {
    const vp = $('#viewport');
    let g = null;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
    vp.addEventListener('touchstart', (e) => {
      E.touches = e.touches.length;
      if (e.touches.length === 2) {
        if (E.ptr && E.ptr.type === 'touch') cancelPointer();
        const [mx, my] = mid(e.touches);
        g = { d0: dist(e.touches), z0: E.zoom, mx, my };
        e.preventDefault();
      }
    }, { passive: false });
    vp.addEventListener('touchmove', (e) => {
      if (!g || e.touches.length !== 2) return;
      e.preventDefault();
      const [mx, my] = mid(e.touches);
      vp.scrollLeft -= mx - g.mx; vp.scrollTop -= my - g.my;
      g.mx = mx; g.my = my;
      const z = g.z0 * (dist(e.touches) / g.d0);
      if (Math.abs(z - E.zoom) / E.zoom > 0.01) setZoom(z, mx, my);
    }, { passive: false });
    const end = (e) => { E.touches = e.touches.length; if (e.touches.length < 2) g = null; };

    /* Desplazamiento con un dedo hecho a mano. No se usa touch-action del navegador porque en Android
       Chrome también lo aplica al lápiz: el S Pen terminaría moviendo la hoja en vez de escribir. */
    let pan = null, inertia = 0;
    const stopInertia = () => { if (inertia) { cancelAnimationFrame(inertia); inertia = 0; } };
    vp.addEventListener('pointerdown', (e) => {
      stopInertia();
      if (e.pointerType !== 'touch' || fingerDraws() || E.touches >= 2) return;
      pan = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 };
      try { vp.setPointerCapture(e.pointerId); } catch (er) { /* nada */ }
    });
    vp.addEventListener('pointermove', (e) => {
      if (!pan || pan.id !== e.pointerId) return;
      if (g || E.touches >= 2) { pan = null; return; }
      const now = performance.now(), dt = Math.max(1, now - pan.t);
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      vp.scrollLeft -= dx; vp.scrollTop -= dy;
      pan.vx = 0.8 * (dx / dt) + 0.2 * pan.vx; pan.vy = 0.8 * (dy / dt) + 0.2 * pan.vy;
      pan.x = e.clientX; pan.y = e.clientY; pan.t = now;
    });
    const panEnd = (e) => {
      if (!pan || pan.id !== e.pointerId) return;
      let vx = pan.vx, vy = pan.vy, last = performance.now();
      pan = null;
      if (e.type === 'pointercancel' || Math.hypot(vx, vy) < 0.15) return;
      const step = (now) => {
        const dt = Math.min(40, now - last); last = now;
        vp.scrollLeft -= vx * dt; vp.scrollTop -= vy * dt;
        const k = Math.pow(0.995, dt); vx *= k; vy *= k;
        inertia = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
      };
      inertia = requestAnimationFrame(step);
    };
    vp.addEventListener('pointerup', panEnd); vp.addEventListener('pointercancel', panEnd);
    vp.addEventListener('touchend', end); vp.addEventListener('touchcancel', end);
    vp.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(E.zoom * Math.pow(1.0015, -e.deltaY), e.clientX, e.clientY);
    }, { passive: false });
  }

  /* Botón central del ratón: arrastrar la hoja con una mano (en vez del deslizador de Windows) */
  function bindMiddlePan() {
    const vp = $('#viewport');
    let drag = null;
    // evita el «autoscroll» del navegador al pulsar la rueda
    vp.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    vp.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
    vp.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 1) return;
      e.preventDefault(); e.stopPropagation();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: vp.scrollLeft, st: vp.scrollTop };
      try { vp.setPointerCapture(e.pointerId); } catch (er) { /* nada */ }
      document.body.classList.add('grabbing');
    }, true);
    vp.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      vp.scrollLeft = drag.sl - (e.clientX - drag.x);
      vp.scrollTop = drag.st - (e.clientY - drag.y);
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      try { vp.releasePointerCapture(drag.id); } catch (er) { /* nada */ }
      drag = null; document.body.classList.remove('grabbing');
    };
    vp.addEventListener('pointerup', end); vp.addEventListener('pointercancel', end);
  }

  /* ================= enlaces ================= */
  A.initEditor = function () {
    const pages = $('#pages');
    pages.addEventListener('pointerdown', onDown);
    pages.addEventListener('pointermove', onMove);
    pages.addEventListener('pointerup', onUp);
    pages.addEventListener('pointercancel', onUp);
    pages.addEventListener('pointerleave', (e) => { if (!E.ptr && hoverV) { liveCtx(hoverV); hoverV = null; } });
    pages.addEventListener('contextmenu', (e) => e.preventDefault());
    $('#viewport').addEventListener('scroll', onScroll, { passive: true });
    $('#viewport').addEventListener('pointerdown', (e) => { if (!e.target.closest('.page') && S().tool === 'select') clearSel(); });
    bindMiddlePan();
    bindTouchGestures();

    $('#toolbar').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.tool) { if (b.dataset.tool === S().tool) togglePanel(); else setTool(b.dataset.tool); }
      else if (b.id === 'btn-insert') openInsert();
      else if (b.id === 'btn-image') toggleImgMenu(b);
      else if (b.id === 'btn-panel') togglePanel();
      else if (b.id === 'btn-keys') { keyWait = null; renderKeys(); $('#dlg-keys').classList.remove('hidden'); }
    });
    $('#toolbar').addEventListener('dblclick', (e) => { const b = e.target.closest('[data-tool]'); if (b && !S().panel) togglePanel(); });
    document.addEventListener('paste', onPaste);
    $('#img-menu').addEventListener('click', (e) => {
      const b = e.target.closest('[data-img]'); if (!b) return;
      if (b.dataset.img === 'clip') pasteFromClipboard();
      else { hideImgMenu(); $('#file-img').click(); }
    });
    $('#file-img').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) insertImageBlob(f); };
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#img-menu, #btn-image')) hideImgMenu(); });
    let imgRedraw = 0;
    A.ink.onImageLoad = () => {
      if (imgRedraw) return;
      imgRedraw = requestAnimationFrame(() => { imgRedraw = 0; for (const v of E.views) if (v.rendered) drawInk(v); if (E.sel) drawSelOverlay(); });
    };
    $('#panel').addEventListener('click', onPanelClick);
    $('#panel').addEventListener('change', (e) => {
      const c = e.target.closest('[data-chk]'); if (!c) return;
      setPath(c.dataset.chk, c.checked);
      if (c.dataset.chk === 'hl.fit') renderPanel();
      else c.blur();
    });
    $('#panel').addEventListener('input', (e) => { const el = e.target.closest('.wslider'); if (el) setWidth(el, +e.target.value); });
    $('#panel').addEventListener('change', (e) => { if (e.target.closest('.wslider')) e.target.blur(); }); // que los atajos del teclado sigan funcionando
    // al elegir color o tamaño mientras se escribe, no se pierde el foco del texto
    $('#panel').addEventListener('mousedown', (e) => { if (E.txt && e.target.closest('[data-set^="text."]')) e.preventDefault(); });
    $('#pages').addEventListener('dblclick', (e) => {
      if (S().tool !== 'select') return;
      const pageEl = e.target.closest('.page'); if (!pageEl) return;
      const v = pageEl._v, [x, y] = local(v, e);
      const o = annOf(v.page.id).slice().reverse().find((q) => q.type === 'text' && A.ink.hit(q, x, y, 4 / E.zoom));
      if (o) { clearSel(); openTextEditor(v, o); }
    });
    // con el dedo (si el dedo no escribe), un toque simple también crea texto
    $('#pages').addEventListener('click', (e) => {
      if (S().tool !== 'text' || e.pointerType !== 'touch' || fingerDraws()) return;
      if (e.target.closest('.txt-edit')) return;
      const pageEl = e.target.closest('.page'); if (!pageEl) return;
      const v = pageEl._v, [x, y] = local(v, e);
      textTap(v, x, y);
    });
    if (document.fonts && document.fonts.load) document.fonts.load('16px "SN Sans"').then(() => { A.ink.clearTextCache(); if (A.ink.onImageLoad) A.ink.onImageLoad(); }).catch(() => {});
    $('#panel').addEventListener('change', onPanelChange);
    $('#selmenu').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const a = b.dataset.act;
      if (a === 'edit') editSelText(); else if (a === 'link') { const u = selObjs().flatMap((o) => A.ink.links(o)); if (u.length) openLink(u[0]); }
      else if (a === 'dup') dupSel(); else if (a === 'del') deleteSel(); else if (a === 'copy') copySel(); else if (a === 'cut') cutSel(); else if (a === 'color') showColorPop(b);
    });
    $('#colorpop').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { recolorSel(b.dataset.c); hideColorPop(); } });
    $('#thumbs').addEventListener('click', (e) => {
      const mv = e.target.closest('[data-pmove]'); if (mv) { movePage(+mv.dataset.pmove, +mv.dataset.dir); return; }
      const dl = e.target.closest('[data-pdel]'); if (dl) { deletePage(+dl.dataset.pdel); return; }
      const t = e.target.closest('.thumb'); if (t) { scrollToPage(+t.dataset.i); setCurrent(+t.dataset.i); return; }
      if (e.target.closest('[data-act="insert"]')) openInsert();
    });
    $('#btn-back').onclick = closeDoc;
    $('#btn-undo').onclick = undo;
    $('#btn-redo').onclick = redo;
    $('#btn-zoom-in').onclick = () => setZoom(E.zoom * 1.2);
    $('#btn-zoom-out').onclick = () => setZoom(E.zoom / 1.2);
    $('#btn-zoom-fit').onclick = fitWidth;
    $('#btn-zoom-menu').onclick = toggleZoomMenu;
    $('#zoom-form').addEventListener('submit', (e) => { e.preventDefault(); applyZoomInput(); });
    $('#zoom-input').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d.,]/g, ''); });
    $('#zoom-menu').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-z], button[data-fit]'); if (!b) return;
      if (b.dataset.fit) fitWidth(); else zoomOnCurrent(+b.dataset.z / 100);
      hideZoomMenu();
    });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#zoom-menu, #btn-zoom-menu')) hideZoomMenu(); });
    $('#btn-export').onclick = exportDoc;
    $('#btn-thumbs').onclick = toggleThumbs;
    $('#doc-name').onclick = async () => {
      const n = await A.dialog({ kind: 'prompt', title: 'Cambiar el nombre', value: E.doc.name });
      if (n && n.trim()) { E.doc.name = n.trim(); $('#doc-name').textContent = E.doc.name; dirty(); }
    };
    $('#dlg-insert').addEventListener('click', onInsertClick);
    $('#nb-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doInsert(); } });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && A.view !== 'editor' && !$('#dlg-insert').classList.contains('hidden')) $('#dlg-insert').classList.add('hidden'); });
    $('#chk-ann').onchange = (e) => { INS.ann = e.target.checked; renderInsert(); };
    $('#file-tpl').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importTemplate(f); };
    $('#dlg-keys').addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { keyWait = null; $('#dlg-keys').classList.add('hidden'); return; }
      const b = e.target.closest('[data-key]');
      if (b) { keyWait = keyWait === b.dataset.key ? null : b.dataset.key; renderKeys(); }
    });
    $('#btn-keys-reset').onclick = () => { A.K = A.defaultKeys(); A.saveKeys(); keyWait = null; renderKeys(); updateKbds(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', () => { if (E.sel) positionSelMenu(); });
    updateKbds();
  };
})(window.A = window.A || {});
