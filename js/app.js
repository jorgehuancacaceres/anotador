/* Anotador — arranque, ajustes, utilidades de interfaz y biblioteca. */
(function (A) {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  A.$ = $; A.$$ = $$;
  A.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /* ---------- pdf.js ---------- */
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = A.workerSrc || 'lib/pdf.worker.min.js';
  }
  A.loadPdf = function (bytes) {
    // isEvalSupported:false cierra la vía de ejecución de código de pdf.js 3.x (CVE-2024-4367)
    return pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false, disableFontFace: false }).promise;
  };

  /* ---------- ajustes ---------- */
  const DEF = {
    tool: 'pen',
    pen: { color: '#1D4ED8', w: 'm' },
    hl: { color: '#FACC15', w: 'm', straight: true },
    eraser: { mode: 'zone', size: 'm', hlOnly: false },
    shape: { kind: 'rect', stroke: '#DC2626', fill: 'none', w: 'm', dashed: false },
    select: { mode: 'rect' },
    pressure: true, finger: 'auto', panel: true, thumbs: true, penButton: 'stroke',
    insert: { tpl: 'grid', paper: '#FFFFFF', sp: 'm' },
    customColors: []
  };
  function load(key, def) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' ? deepMerge(def, v) : JSON.parse(JSON.stringify(def)); }
    catch (e) { return JSON.parse(JSON.stringify(def)); }
  }
  function deepMerge(a, b) {
    const out = JSON.parse(JSON.stringify(a));
    for (const k of Object.keys(b)) out[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && out[k] && typeof out[k] === 'object' ? deepMerge(out[k], b[k]) : b[k];
    return out;
  }
  A.S = load('anotador.settings', DEF);
  A.saveSettings = function () { try { localStorage.setItem('anotador.settings', JSON.stringify(A.S)); } catch (e) { /* sin almacenamiento */ } };

  A.ACTIONS = [
    ['tool.select', 'Seleccionar', 'V'], ['tool.pen', 'Lápiz', 'P'], ['tool.hl', 'Resaltador', 'H'],
    ['tool.eraser', 'Borrador', 'E'], ['tool.shapes', 'Formas', 'S'],
    ['eraser.mode', 'Borrador: trazo completo / por zona', 'Shift+E'], ['select.mode', 'Selección: rectángulo / lazo', 'Shift+V'],
    ['panel', 'Mostrar u ocultar el panel', 'Tab'], ['thumbs', 'Mostrar u ocultar las hojas (derecha)', 'M'], ['fullscreen', 'Pantalla completa', 'F'], ['insert', 'Insertar página', 'N'],
    ['undo', 'Deshacer', 'Ctrl+Z'], ['redo', 'Rehacer', 'Ctrl+Y'],
    ['dup', 'Duplicar selección', 'Ctrl+D'], ['copy', 'Copiar selección', 'Ctrl+C'], ['paste', 'Pegar', 'Ctrl+V'],
    ['delete', 'Eliminar selección', 'Delete'], ['zoomin', 'Acercar', 'Ctrl+='], ['zoomout', 'Alejar', 'Ctrl+-'],
    ['export', 'Exportar PDF', 'Ctrl+Shift+S'],
    ['shape.line', 'Forma: línea', ''], ['shape.arrow', 'Forma: flecha', ''], ['shape.rect', 'Forma: rectángulo', ''],
    ['shape.ellipse', 'Forma: elipse', ''], ['shape.tri', 'Forma: triángulo', ''], ['shape.axes', 'Forma: ejes X e Y', '']
  ].concat([1, 2, 3, 4, 5, 6, 7, 8].map((n) => ['color.' + n, 'Color ' + n + ' de la herramienta', String(n)]));
  A.defaultKeys = () => Object.fromEntries(A.ACTIONS.map((a) => [a[0], a[2]]));
  A.K = (function () { try { return Object.assign(A.defaultKeys(), JSON.parse(localStorage.getItem('anotador.keys')) || {}); } catch (e) { return A.defaultKeys(); } })();
  A.saveKeys = function () { try { localStorage.setItem('anotador.keys', JSON.stringify(A.K)); } catch (e) { /* nada */ } };
  A.comboFromEvent = function (e) {
    const k = e.key;
    if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(k)) return null;
    let name = k === ' ' ? 'Espacio' : k.length === 1 ? k.toUpperCase() : k;
    if (name === '+') name = '=';
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey && (k.length !== 1 || /[a-zA-Z0-9]/.test(k))) parts.push('Shift');
    parts.push(name);
    return parts.join('+');
  };

  /* ---------- utilidades de interfaz ---------- */
  let toastTimer = null;
  A.toast = function (msg, ms) {
    const t = $('#toast') || $('#lib-toast');
    const host = A.view === 'editor' ? $('#toast') : null;
    if (!host) { libToast(msg, ms); return; }
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms || 2600);
  };
  function libToast(msg, ms) {
    let t = $('#lib-toast');
    if (!t) { t = document.createElement('div'); t.id = 'lib-toast'; t.className = 'toast'; t.style.position = 'fixed'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms || 2600);
  }

  /* Diálogo genérico: kind 'prompt' | 'confirm' | 'choose' */
  A.dialog = function (opts) {
    return new Promise((resolve) => {
      const m = $('#dlg-generic');
      $('#gen-title').textContent = opts.title;
      const body = $('#gen-body');
      body.innerHTML = '';
      if (opts.text) { const p = document.createElement('p'); p.style.margin = '0'; p.textContent = opts.text; body.appendChild(p); }
      let input = null;
      if (opts.kind === 'prompt') {
        input = document.createElement('input'); input.type = 'text'; input.value = opts.value || ''; body.appendChild(input);
      } else if (opts.kind === 'choose') {
        input = document.createElement('select');
        for (const [v, l] of opts.options) { const o = document.createElement('option'); o.value = v; o.textContent = l; if (v === opts.value) o.selected = true; input.appendChild(o); }
        body.appendChild(input);
      }
      const ok = $('#gen-ok'), cancel = $('#gen-cancel');
      ok.textContent = opts.ok || 'Aceptar';
      ok.className = 'btn primary' + (opts.danger ? ' danger-fill' : '');
      if (opts.danger) { ok.style.background = '#B91C1C'; ok.style.borderColor = '#B91C1C'; } else { ok.style.background = ''; ok.style.borderColor = ''; }
      m.classList.remove('hidden');
      if (input) setTimeout(() => { input.focus(); if (input.select) input.select(); }, 30);
      const done = (val) => { m.classList.add('hidden'); ok.onclick = cancel.onclick = null; m.onkeydown = null; resolve(val); };
      ok.onclick = () => done(input ? input.value : true);
      cancel.onclick = () => done(null);
      m.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } else if (e.key === 'Escape') { e.preventDefault(); done(null); } e.stopPropagation(); };
    });
  };

  A.download = function (bytes, filename) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  A.fmtDate = function (t) {
    const d = new Date(t), now = new Date();
    const hm = d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'Hoy, ' + hm;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Ayer, ' + hm;
    return d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };

  /* ---------- diseños propios ---------- */
  A.loadCustomTemplates = async function () {
    A.customTemplates = await A.store.getMeta('customTemplates', []);
    A.customImages = {};
    await Promise.all(A.customTemplates.map((t) => new Promise((res) => {
      const img = new Image(); img.onload = () => { A.customImages[t.id] = img; res(); }; img.onerror = res; img.src = t.png;
    })));
  };

  /* ---------- biblioteca ---------- */
  const L = { folder: '__all', docs: [], folders: [], query: '' };

  A.showLibrary = async function () {
    A.view = 'library';
    $('#editor').classList.add('hidden');
    $('#library').classList.remove('hidden');
    await refreshLibrary();
  };

  A.refreshLibrary = () => refreshLibrary();
  const changed = () => A.sync && A.sync.schedule();
  async function refreshLibrary() {
    L.docs = await A.store.listDocs();
    L.folders = await A.store.getMeta('folders', []);
    for (const d of L.docs) if (d.folder && !L.folders.includes(d.folder)) L.folders.push(d.folder);
    renderFolders(); renderDocs();
  }

  function renderFolders() {
    const nav = $('#folders');
    const count = (f) => L.docs.filter((d) => d.folder === f).length;
    let h = '<div class="fcap">CARPETAS</div>';
    const item = (key, label, n) => `<button class="folder${L.folder === key ? ' active' : ''}" data-folder="${A.esc(key)}"><svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg><span>${A.esc(label)}</span><span class="n">${n === '' ? '' : n}</span></button>`;
    h += item('__all', 'Recientes', '');
    for (const f of L.folders) h += item(f, f, count(f));
    if (L.docs.some((d) => !d.folder)) h += item('', 'Sin carpeta', count(''));
    h += '<button class="folder add" id="btn-new-folder"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Nueva carpeta</span></button>';
    nav.innerHTML = h;
  }

  function renderDocs() {
    const q = L.query.trim().toLowerCase();
    let docs = L.folder === '__all' ? L.docs : L.docs.filter((d) => d.folder === L.folder);
    if (q) docs = docs.filter((d) => d.name.toLowerCase().includes(q));
    $('#lib-title').textContent = L.folder === '__all' ? 'Recientes' : (L.folder || 'Sin carpeta');
    const grid = $('#doc-grid');
    grid.innerHTML = docs.map((d) => `
      <div class="doc" data-id="${d.id}" role="button" tabindex="0">
        <span class="th" ${d.thumb ? `style="background-image:url('${d.thumb}')"` : ''}></span>
        <span class="nm">${A.esc(d.name)}</span>
        <span class="mt">${A.fmtDate(d.updatedAt)} · ${d.pageCount} pág.</span>
        <button class="more" data-more="${d.id}" aria-label="Opciones de ${A.esc(d.name)}"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></button>
      </div>`).join('');
    $('#lib-empty').classList.toggle('hidden', docs.length > 0);
  }

  async function importFiles(files) {
    const pdfs = Array.from(files).filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (!pdfs.length) { A.toast('Solo se pueden importar archivos PDF.'); return; }
    let last = null;
    for (const f of pdfs) {
      A.toast('Importando «' + f.name + '»…', 60000);
      try {
        const bytes = await f.arrayBuffer();
        last = await A.importPdfBytes(bytes, f.name.replace(/\.pdf$/i, ''), L.folder === '__all' ? '' : L.folder);
      } catch (e) {
        console.error(e);
        A.toast(e && e.name === 'PasswordException' ? '«' + f.name + '» tiene contraseña y no se puede abrir.' : 'No se pudo importar «' + f.name + '».', 4000);
        return;
      }
    }
    A.toast(pdfs.length === 1 ? 'PDF importado.' : pdfs.length + ' PDF importados.');
    await refreshLibrary();
    if (pdfs.length === 1 && last) A.openDoc(last);
  }

  A.importPdfBytes = async function (bytes, name, folder) {
    const pdf = await A.loadPdf(bytes);
    const pages = [];
    for (let i = 0; i < pdf.numPages; i++) {
      const p = await pdf.getPage(i + 1);
      const vp = p.getViewport({ scale: 1 });
      pages.push({ id: A.uid(), kind: 'pdf', pdfIndex: i, w: vp.width, h: vp.height });
    }
    const id = A.uid();
    const now = Date.now();
    const doc = { id, name, folder: folder || '', pages, ann: {}, hasPdf: true, createdAt: now, updatedAt: now, thumb: '' };
    doc.thumb = await A.makeThumb(doc, pdf);
    await A.store.putFile(id, bytes);
    await A.store.putDoc(doc);
    pdf.destroy();
    changed();
    return id;
  };

  async function newNotebook() {
    const name = await A.dialog({ kind: 'prompt', title: 'Cuaderno nuevo', text: 'Nombre del cuaderno', value: 'Cuaderno sin título', ok: 'Crear' });
    if (name === null) return;
    const ins = A.S.insert;
    const now = Date.now();
    const doc = {
      id: A.uid(), name: name.trim() || 'Cuaderno sin título', folder: L.folder === '__all' ? '' : L.folder,
      pages: [{ id: A.uid(), kind: 'tpl', tpl: ins.tpl === 'same' ? 'grid' : ins.tpl, paper: ins.paper, sp: ins.sp, w: A.PAGE_A4.w, h: A.PAGE_A4.h }],
      ann: {}, hasPdf: false, createdAt: now, updatedAt: now, thumb: ''
    };
    doc.thumb = await A.makeThumb(doc, null);
    await A.store.putDoc(doc);
    changed();
    A.openDoc(doc.id);
  }

  /* Miniatura de la primera página (imagen JPEG) */
  A.makeThumb = async function (doc, pdf, renderInk) {
    const pg = doc.pages[0];
    if (!pg) return '';
    const W = 240, sc = W / pg.w;
    const c = document.createElement('canvas');
    c.width = W; c.height = Math.round(pg.h * sc);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    try {
      if (pg.kind === 'pdf' && pdf) {
        const p = await pdf.getPage(pg.pdfIndex + 1);
        await p.render({ canvasContext: ctx, viewport: p.getViewport({ scale: sc }) }).promise;
      } else if (pg.kind === 'tpl') {
        ctx.setTransform(sc, 0, 0, sc, 0, 0); A.drawTemplate(ctx, pg);
      }
      ctx.setTransform(sc, 0, 0, sc, 0, 0);
      const objs = (doc.ann && doc.ann[pg.id]) || [];
      ctx.globalCompositeOperation = 'multiply';
      A.ink.renderPage(ctx, null, objs);
      ctx.globalCompositeOperation = 'source-over';
      A.ink.renderPage(null, ctx, objs);
    } catch (e) { console.warn('miniatura', e); }
    return c.toDataURL('image/jpeg', 0.75);
  };

  async function docMenu(id) {
    const d = L.docs.find((x) => x.id === id);
    if (!d) return;
    const act = await A.dialog({
      kind: 'choose', title: d.name, text: '¿Qué quieres hacer con este documento?', ok: 'Continuar',
      options: [['open', 'Abrir'], ['rename', 'Cambiar el nombre'], ['move', 'Mover a otra carpeta'], ['export', 'Exportar PDF con anotaciones'], ['delete', 'Eliminar']], value: 'open'
    });
    if (!act) return;
    if (act === 'open') A.openDoc(id);
    else if (act === 'rename') {
      const n = await A.dialog({ kind: 'prompt', title: 'Cambiar el nombre', value: d.name });
      if (n && n.trim()) { const doc = await A.store.getDoc(id); doc.name = n.trim(); doc.updatedAt = Date.now(); await A.store.putDoc(doc); refreshLibrary(); changed(); }
    } else if (act === 'move') {
      const opts = [['', 'Sin carpeta']].concat(L.folders.map((f) => [f, f]));
      const f = await A.dialog({ kind: 'choose', title: 'Mover a carpeta', options: opts, value: d.folder });
      if (f !== null) { const doc = await A.store.getDoc(id); doc.folder = f; await A.store.putDoc(doc); refreshLibrary(); changed(); }
    } else if (act === 'export') {
      A.toast('Preparando el PDF…', 60000);
      const doc = await A.store.getDoc(id);
      const bytes = doc.hasPdf ? await A.store.getFile(id) : null;
      try { A.download(await A.exportPdf(doc, bytes), doc.name + ' (anotado).pdf'); A.toast('PDF exportado.'); }
      catch (e) { console.error(e); A.toast('No se pudo exportar el PDF.'); }
    } else if (act === 'delete') {
      const inDrive = A.auth.signedIn();
      const ok = await A.dialog({ kind: 'confirm', title: 'Eliminar documento', text: '«' + d.name + '» y sus anotaciones se borrarán de este equipo' + (inDrive ? ' y de tus otros equipos. En Google Drive irá a la papelera, donde podrás recuperarlo durante 30 días.' : '. No se puede deshacer.'), ok: 'Eliminar', danger: true });
      if (ok) { await A.sync.recordDelete(id); await A.store.deleteDoc(id); A.toast('Documento eliminado.'); refreshLibrary(); changed(); }
    }
  }

  function bindLibrary() {
    $('#btn-import').onclick = () => $('#file-pdf').click();
    $('#file-pdf').onchange = (e) => { const f = e.target.files; if (f && f.length) importFiles(f); e.target.value = ''; };
    $('#btn-new-notebook').onclick = newNotebook;
    $('#lib-search').oninput = (e) => { L.query = e.target.value; renderDocs(); };
    $('#folders').onclick = async (e) => {
      const add = e.target.closest('#btn-new-folder');
      if (add) {
        const n = await A.dialog({ kind: 'prompt', title: 'Nueva carpeta', text: 'Nombre de la carpeta', value: '' });
        if (n && n.trim() && !L.folders.includes(n.trim())) { L.folders.push(n.trim()); await A.store.setMeta('folders', L.folders); L.folder = n.trim(); renderFolders(); renderDocs(); changed(); }
        return;
      }
      const b = e.target.closest('[data-folder]');
      if (b) { L.folder = b.dataset.folder; renderFolders(); renderDocs(); }
    };
    $('#doc-grid').onclick = (e) => {
      const more = e.target.closest('[data-more]');
      if (more) { e.stopPropagation(); docMenu(more.dataset.more); return; }
      const d = e.target.closest('.doc');
      if (d) A.openDoc(d.dataset.id);
    };
    $('#doc-grid').onkeydown = (e) => { if (e.key === 'Enter') { const d = e.target.closest('.doc'); if (d) A.openDoc(d.dataset.id); } };
    // arrastrar y soltar PDF en la ventana
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => { if (A.view !== 'library') return; e.preventDefault(); dragDepth++; document.body.classList.add('dragging'); });
    window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
      if (A.view === 'library' && e.dataTransfer && e.dataTransfer.files.length) importFiles(e.dataTransfer.files);
    });
  }

  /* ---------- abrir un PDF recibido ----------
     Extensión: «Abrir con Anotador» llega como ?src=URL.
     App instalada: Windows puede abrir PDF con «Abrir con → Anotador» (launchQueue). */
  async function openFromParams() {
    const p = new URLSearchParams(location.search);
    const src = p.get('src');
    if (!src || !/^(https?|file):\/\//i.test(src)) return false;
    history.replaceState(null, '', location.pathname);
    const isExt = !!(window.chrome && chrome.permissions && chrome.runtime && chrome.runtime.id);
    if (isExt) {
      const origin = /^file:/i.test(src) ? 'file:///*' : new URL(src).origin + '/*';
      const has = await chrome.permissions.contains({ origins: [origin] });
      if (!has) {
        const site = /^file:/i.test(src) ? 'los archivos de tu equipo' : new URL(src).hostname;
        const ok = await A.dialog({ kind: 'confirm', title: 'Permiso para abrir el PDF', text: 'Para traer este PDF, Anotador necesita permiso para leer ' + site + '. Chrome te lo preguntará una sola vez.', ok: 'Dar permiso' });
        if (!ok) return false;
        let granted = false;
        try { granted = await chrome.permissions.request({ origins: [origin] }); } catch (e) { granted = false; }
        if (!granted) { A.toast('Sin ese permiso no se puede abrir el PDF. Descárgalo e impórtalo desde la biblioteca.', 5000); return false; }
      }
    }
    try {
      A.toast('Descargando el PDF…', 60000);
      const res = await fetch(src, { credentials: 'include' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const bytes = await res.arrayBuffer();
      const name = decodeURIComponent((new URL(src).pathname.split('/').pop() || 'Documento').replace(/\.pdf$/i, '')) || 'Documento';
      const id = await A.importPdfBytes(bytes, name, '');
      await A.openDoc(id);
      return true;
    } catch (e) {
      console.error(e);
      const fileHint = /^file:/i.test(src) ? ' Si es un archivo de tu equipo, activa «Permitir acceso a URLs de archivo» en los detalles de la extensión.' : '';
      A.toast('No se pudo abrir ese PDF.' + fileHint + ' También puedes importarlo desde la biblioteca.', 7000);
      return false;
    }
  }

  function bindLaunchQueue() {
    if (!('launchQueue' in window)) return;
    window.launchQueue.setConsumer(async (params) => {
      if (!params.files || !params.files.length) return;
      const files = await Promise.all(params.files.map((h) => h.getFile()));
      importFiles(files);
    });
  }

  async function start() {
    bindLibrary();
    await A.loadCustomTemplates();
    A.initEditor();
    await A.showLibrary();
    A.sync.init();
    bindLaunchQueue();
    await openFromParams();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !A.noServiceWorker) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  /* ---------- pantalla completa ---------- */
  const FS_ON = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  const FS_OFF = '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>';
  A.isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  A.toggleFullscreen = function () {
    const d = document, el = d.documentElement;
    try {
      if (A.isFullscreen()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else { const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => A.toast('Este navegador no permite la pantalla completa aquí.')); }
    } catch (e) { A.toast('Este navegador no permite la pantalla completa aquí.'); }
  };
  function renderFs() {
    const on = A.isFullscreen();
    const k = A.K && A.K.fullscreen ? ' (' + A.K.fullscreen + ')' : '';
    document.querySelectorAll('.btn-fs').forEach((b) => {
      b.innerHTML = '<svg viewBox="0 0 24 24">' + (on ? FS_OFF : FS_ON) + '</svg>';
      b.title = (on ? 'Salir de pantalla completa' : 'Pantalla completa') + k;
      b.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
    });
  }
  function initFs() {
    const ok = document.fullscreenEnabled || document.webkitFullscreenEnabled;
    document.querySelectorAll('.btn-fs').forEach((b) => { if (!ok) b.classList.add('hidden'); else b.addEventListener('click', A.toggleFullscreen); });
    renderFs();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFs); else initFs();
  document.addEventListener('fullscreenchange', renderFs);
  document.addEventListener('webkitfullscreenchange', renderFs);
})(window.A = window.A || {});
