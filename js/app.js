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
    pen: { color: '#1D4ED8', w: 2.2 },
    hl: { color: '#FACC15', w: 13, a: 100, straight: true, fit: false, fitMode: 'full' },
    eraser: { mode: 'zone', size: 'm', hlOnly: false },
    shape: { kind: 'rect', stroke: '#DC2626', fill: 'none', w: 'm', dashed: false },
    select: { mode: 'rect', partial: true },
    text: { color: '#111827', size: 'm' },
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
  // versiones anteriores guardaban el grosor como fino / medio / grueso
  if (typeof A.S.pen.w !== 'number') A.S.pen.w = { s: 1.2, m: 2.2, l: 3.8 }[A.S.pen.w] || 2.2;
  if (typeof A.S.hl.w !== 'number') A.S.hl.w = { s: 8, m: 13, l: 20 }[A.S.hl.w] || 13;
  A.saveSettings = function () { try { localStorage.setItem('anotador.settings', JSON.stringify(A.S)); } catch (e) { /* sin almacenamiento */ } };

  A.ACTIONS = [
    ['tool.select', 'Seleccionar', 'V'], ['tool.pen', 'Lápiz', 'P'], ['tool.hl', 'Resaltador', 'H'],
    ['tool.eraser', 'Borrador', 'E'], ['tool.shapes', 'Formas', 'S'], ['tool.text', 'Texto', 'T'],
    ['eraser.mode', 'Borrador: trazo completo / por zona', 'Shift+E'], ['select.mode', 'Selección: rectángulo / lazo', 'Shift+V'],
    ['panel', 'Mostrar u ocultar el panel', 'Tab'], ['thumbs', 'Mostrar u ocultar las hojas (derecha)', 'M'], ['fullscreen', 'Pantalla completa', 'F'], ['insert', 'Insertar página', 'N'],
    ['undo', 'Deshacer', 'Ctrl+Z'], ['redo', 'Rehacer', 'Ctrl+Y'],
    ['dup', 'Duplicar selección', 'Ctrl+D'], ['copy', 'Copiar selección', 'Ctrl+C'], ['cut', 'Cortar selección', 'Ctrl+X'], ['paste', 'Pegar', 'Ctrl+V'],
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
  const L = { folder: '__all', all: [], docs: [], trash: [], folders: [], query: '', sel: new Set(), selecting: false };

  A.showLibrary = async function () {
    A.view = 'library';
    $('#editor').classList.add('hidden');
    $('#library').classList.remove('hidden');
    await refreshLibrary();
  };

  A.refreshLibrary = () => refreshLibrary();
  const changed = () => A.sync && A.sync.schedule();
  const TRASH_DAYS = 30;
  const TRASH_ICON = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
  async function refreshLibrary() {
    let all = await A.store.listDocs();
    // la papelera se vacía sola: más de 30 días → se elimina definitivamente
    const old = all.filter((d) => d.trashed && Date.now() - d.trashed > TRASH_DAYS * 864e5);
    if (old.length) { await purge(old.map((d) => d.id)); all = await A.store.listDocs(); }
    L.all = all;
    L.docs = all.filter((d) => !d.trashed);
    L.trash = all.filter((d) => d.trashed).sort((a, b) => b.trashed - a.trashed);
    L.folders = await A.store.getMeta('folders', []);
    for (const d of L.docs) if (d.folder && !L.folders.includes(d.folder)) L.folders.push(d.folder);
    // Toda subcarpeta necesita a sus carpetas superiores en la lista
    for (const f of L.folders.slice()) for (let p = parentOf(f); p; p = parentOf(p)) if (!L.folders.includes(p)) L.folders.push(p);
    for (const id of [...L.sel]) if (!all.some((d) => d.id === id)) L.sel.delete(id);
    renderFolders(); renderDocs();
  }

  /* ---------- carpetas y subcarpetas: la ruta usa «/» («5.° A/Semana 1») ---------- */
  const SEP = '/';
  function parentOf(p) { const i = (p || '').lastIndexOf(SEP); return i > 0 ? p.slice(0, i) : ''; }
  function baseOf(p) { return (p || '').slice((p || '').lastIndexOf(SEP) + 1); }
  function depthOf(p) { return p ? p.split(SEP).length - 1 : 0; }
  function childrenOf(p) { return L.folders.filter((f) => parentOf(f) === p); }
  function isUnder(f, p) { return f === p || f.startsWith(p + SEP); }
  function pathLabel(p) { return p ? p.split(SEP).join(' › ') : 'Sin carpeta'; }
  function folderTree() { const out = []; const walk = (p) => { for (const f of childrenOf(p)) { out.push(f); walk(f); } }; walk(''); return out; }
  const OPEN_KEY = 'anotador.openFolders';
  let openSet; try { openSet = new Set(JSON.parse(localStorage.getItem(OPEN_KEY)) || []); } catch (e) { openSet = new Set(); }
  function saveOpen() { try { localStorage.setItem(OPEN_KEY, JSON.stringify([...openSet])); } catch (e) { /* nada */ } }
  function goFolder(f) {
    L.folder = f; L.sel.clear(); L.selecting = false;
    if (f && f !== '__all' && f !== '__trash') { for (let p = parentOf(f); p; p = parentOf(p)) openSet.add(p); saveOpen(); }
    renderFolders(); renderDocs();
  }
  async function newFolder(parent) {
    const n = await A.dialog({ kind: 'prompt', title: parent ? 'Nueva subcarpeta' : 'Nueva carpeta', text: parent ? 'Dentro de «' + pathLabel(parent) + '». Nombre:' : 'Nombre de la carpeta', value: '' });
    const name = (n || '').trim().replace(/\//g, '-');
    if (!name) return;
    const path = parent ? parent + SEP + name : name;
    if (L.folders.includes(path)) { A.toast('Ya existe una carpeta con ese nombre.'); goFolder(path); return; }
    L.folders.push(path); await saveFolders([path], []);
    if (parent) { openSet.add(parent); saveOpen(); }
    goFolder(path); changed();
  }
  /* Guarda la lista de carpetas con la hora de creación/eliminación de cada ruta, para que la sincronización
     sepa si una carpeta se creó o se eliminó en otro equipo. */
  async function saveFolders(created, removed) {
    const now = Date.now();
    const times = await A.store.getMeta('folderTimes', {}), del = await A.store.getMeta('deletedFolders', {});
    for (const p of created) times[p] = now;
    for (const p of removed) del[p] = now;
    await A.store.setMeta('folderTimes', times); await A.store.setMeta('deletedFolders', del);
    await A.store.setMeta('folders', L.folders);
  }
  async function folderMenu(f) {
    if (!f || f === '__all' || f === '__trash') return;
    const act = await A.dialog({ kind: 'choose', title: pathLabel(f), text: '¿Qué quieres hacer con esta carpeta?', ok: 'Continuar', options: [['sub', 'Nueva subcarpeta'], ['rename', 'Cambiar el nombre'], ['delete', 'Eliminar carpeta']], value: 'rename' });
    if (act === 'sub') newFolder(f); else if (act === 'rename') renameFolder(f); else if (act === 'delete') deleteFolder(f);
  }
  async function renameFolder(f) {
    const n = await A.dialog({ kind: 'prompt', title: 'Cambiar el nombre de la carpeta', text: 'Nuevo nombre', value: baseOf(f) });
    const name = (n || '').trim().replace(/\//g, '-');
    if (!name || name === baseOf(f)) return;
    const parent = parentOf(f), to = parent ? parent + SEP + name : name;
    if (L.folders.includes(to)) { A.toast('Ya existe una carpeta con ese nombre aquí.'); return; }
    const map = (p) => to + p.slice(f.length);
    const olds = L.folders.filter((p) => isUnder(p, f));
    L.folders = L.folders.map((p) => (isUnder(p, f) ? map(p) : p));
    await saveFolders(olds.map(map), olds);
    for (const d of L.all) if (d.folder && isUnder(d.folder, f)) { const doc = await A.store.getDoc(d.id); if (doc) { doc.folder = map(doc.folder); await A.store.putDoc(doc); } }
    openSet = new Set([...openSet].map((p) => (isUnder(p, f) ? map(p) : p))); saveOpen();
    if (L.folder !== '__all' && L.folder !== '__trash' && L.folder && isUnder(L.folder, f)) L.folder = map(L.folder);
    A.toast('Carpeta renombrada.');
    await refreshLibrary(); changed();
  }
  async function deleteFolder(f) {
    const subs = L.folders.filter((p) => isUnder(p, f) && p !== f);
    const docs = L.docs.filter((d) => d.folder && isUnder(d.folder, f));
    const what = '«' + pathLabel(f) + '»' + (subs.length ? ' y sus ' + subs.length + (subs.length === 1 ? ' subcarpeta' : ' subcarpetas') : '');
    const dest = parentOf(f);
    let mode = 'move';
    if (docs.length) {
      mode = await A.dialog({
        kind: 'choose', title: 'Eliminar carpeta', ok: 'Eliminar', danger: true,
        text: 'Se eliminará ' + what + '. Contiene ' + (docs.length === 1 ? '1 documento' : docs.length + ' documentos') + '. ¿Qué hacemos con ' + (docs.length === 1 ? 'él' : 'ellos') + '?',
        options: [['move', 'Pasarlos a ' + (dest ? '«' + pathLabel(dest) + '»' : '«Sin carpeta»')], ['trash', 'Enviarlos a la papelera']], value: 'move'
      });
    } else {
      mode = (await A.dialog({ kind: 'confirm', title: 'Eliminar carpeta', text: 'Se eliminará ' + what + '. No tiene documentos.', ok: 'Eliminar', danger: true })) ? 'move' : null;
    }
    if (!mode) return;
    const gone = L.folders.filter((p) => isUnder(p, f));
    L.folders = L.folders.filter((p) => !isUnder(p, f));
    await saveFolders([], gone);
    const now = Date.now();
    for (const d of docs) {
      const doc = await A.store.getDoc(d.id); if (!doc) continue;
      if (mode === 'trash') { doc.trashed = now; doc.folder = dest; } else doc.folder = dest;
      await A.store.putDoc(doc);
    }
    for (const p of gone) openSet.delete(p); saveOpen();
    if (L.folder !== '__all' && L.folder !== '__trash' && L.folder && isUnder(L.folder, f)) L.folder = dest || '__all';
    A.toast(mode === 'trash' && docs.length ? 'Carpeta eliminada; sus documentos están en la papelera.' : 'Carpeta eliminada.', 3500);
    await refreshLibrary(); changed();
  }
  function folderOptions() { return [['', 'Sin carpeta']].concat(folderTree().map((f) => [f, pathLabel(f)])); }

  function renderFolders() {
    const nav = $('#folders');
    const count = (f) => L.docs.filter((d) => d.folder && isUnder(d.folder, f)).length;
    let h = '<div class="fcap">CARPETAS</div>';
    const FOLDER_SVG = '<svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg>';
    const item = (key, label, n, icon, depth, tog) => `<button class="folder${L.folder === key ? ' active' : ''}${key === '__trash' ? ' trash' : ''}" data-folder="${A.esc(key)}"${depth ? ` style="padding-left:${12 + depth * 18}px"` : ''}>${tog || ''}${icon || FOLDER_SVG}<span class="fn">${A.esc(label)}</span><span class="n">${n === '' ? '' : n}</span></button>`;
    h += item('__all', 'Recientes', '');
    const walk = (p) => {
      for (const f of childrenOf(p)) {
        const kids = childrenOf(f).length > 0, open = openSet.has(f);
        const tog = kids ? `<span class="ftog${open ? ' open' : ''}" data-toggle="${A.esc(f)}" role="button" aria-label="${open ? 'Ocultar' : 'Mostrar'} subcarpetas"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></span>` : '<span class="ftog none"></span>';
        h += item(f, baseOf(f), count(f), '', depthOf(f), tog);
        if (kids && open) walk(f);
      }
    };
    walk('');
    if (L.docs.some((d) => !d.folder)) h += item('', 'Sin carpeta', count(''));
    h += '<button class="folder add" id="btn-new-folder"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Nueva carpeta</span></button>';
    h += '<div class="fspacer"></div>' + item('__trash', 'Papelera', L.trash.length || '', TRASH_ICON);
    nav.innerHTML = h;
  }

  function visibleDocs() {
    const q = L.query.trim().toLowerCase();
    let docs = L.folder === '__trash' ? L.trash : L.folder === '__all' ? L.docs : L.docs.filter((d) => (d.folder || '') === L.folder);
    if (q) docs = docs.filter((d) => d.name.toLowerCase().includes(q));
    return docs;
  }

  function renderDocs() {
    const docs = visibleDocs();
    const inTrash = L.folder === '__trash';
    const realFolder = !inTrash && L.folder !== '__all' && L.folder !== '';
    if (realFolder) {
      const parts = L.folder.split(SEP);
      $('#lib-title').innerHTML = parts.map((p, i) => i < parts.length - 1 ? `<button class="crumb" data-folder="${A.esc(parts.slice(0, i + 1).join(SEP))}">${A.esc(p)}</button><span class="crumb-sep">›</span>` : `<span>${A.esc(p)}</span>`).join('');
    } else $('#lib-title').textContent = inTrash ? 'Papelera' : L.folder === '__all' ? 'Recientes' : 'Sin carpeta';
    $('#btn-new-sub').classList.toggle('hidden', !realFolder);
    $('#btn-folder-more').classList.toggle('hidden', !realFolder);
    const subs = realFolder && !L.query.trim() ? childrenOf(L.folder) : [];
    const sg = $('#sub-grid');
    sg.classList.toggle('hidden', !subs.length);
    sg.innerHTML = subs.map((f) => { const n = L.docs.filter((d) => d.folder && isUnder(d.folder, f)).length; return `<button class="subf" data-folder="${A.esc(f)}"><svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg><span class="fn">${A.esc(baseOf(f))}</span><span class="n">${n}</span></button>`; }).join('');
    $('#lib-sub').textContent = inTrash ? 'Los documentos se eliminan definitivamente después de ' + TRASH_DAYS + ' días' : 'Ordenado por última edición';
    $('#btn-empty-trash').classList.toggle('hidden', !inTrash || !L.trash.length);
    $('#btn-select').classList.toggle('hidden', !docs.length || L.sel.size > 0);
    const grid = $('#doc-grid');
    grid.classList.toggle('selecting', L.sel.size > 0);
    grid.innerHTML = docs.map((d) => `
      <div class="doc${L.sel.has(d.id) ? ' picked' : ''}" data-id="${d.id}" role="button" tabindex="0">
        <span class="th" ${d.thumb ? `style="background-image:url('${d.thumb}')"` : ''}></span>
        <span class="nm">${A.esc(d.name)}</span>
        <span class="mt">${inTrash ? 'Eliminado ' + A.fmtDate(d.trashed) : A.fmtDate(d.updatedAt)} · ${d.pageCount} pág.</span>
        <button class="pick" data-pick="${d.id}" role="checkbox" aria-checked="${L.sel.has(d.id)}" aria-label="Seleccionar ${A.esc(d.name)}"><svg viewBox="0 0 24 24"><path d="M5 12l4 4 10-10"/></svg></button>
        <button class="more" data-more="${d.id}" aria-label="Opciones de ${A.esc(d.name)}"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></button>
      </div>`).join('');
    const empty = $('#lib-empty');
    empty.classList.toggle('hidden', docs.length > 0 || subs.length > 0);
    empty.innerHTML = inTrash ? '<p><b>La papelera está vacía.</b></p>' : '<p><b>Aún no hay documentos aquí.</b></p><p>Importa un PDF o arrástralo a esta ventana. También puedes crear un cuaderno en blanco.</p>';
    renderSelBar();
  }

  /* ---------- selección múltiple ---------- */
  function renderSelBar() {
    const n = L.sel.size, inTrash = L.folder === '__trash';
    $('#sel-bar').classList.toggle('hidden', n === 0 && !L.selecting);
    $('#sel-count').textContent = n === 1 ? '1 seleccionado' : n + ' seleccionados';
    const all = visibleDocs();
    $('#sel-all').textContent = n && all.every((d) => L.sel.has(d.id)) ? 'Quitar la selección' : 'Seleccionar todo';
    $('#sel-move').classList.toggle('hidden', inTrash);
    $('#sel-restore').classList.toggle('hidden', !inTrash);
    $('#sel-delete').querySelector('span').textContent = inTrash ? 'Eliminar definitivamente' : 'Eliminar';
    for (const id of ['#sel-move', '#sel-restore', '#sel-delete']) $(id).disabled = n === 0;
  }
  function togglePick(id) {
    if (L.sel.has(id)) L.sel.delete(id); else L.sel.add(id);
    const el = $('#doc-grid').querySelector(`.doc[data-id="${id}"]`);
    if (el) { el.classList.toggle('picked', L.sel.has(id)); el.querySelector('.pick').setAttribute('aria-checked', L.sel.has(id)); }
    $('#doc-grid').classList.toggle('selecting', L.sel.size > 0 || L.selecting);
    $('#btn-select').classList.toggle('hidden', L.sel.size > 0 || L.selecting || !visibleDocs().length);
    renderSelBar();
  }
  function clearSelection() { L.sel.clear(); L.selecting = false; renderDocs(); }

  async function moveSelected() {
    const ids = [...L.sel];
    const opts = folderOptions();
    const f = await A.dialog({ kind: 'choose', title: 'Mover ' + (ids.length === 1 ? '1 documento' : ids.length + ' documentos'), text: '¿A qué carpeta?', options: opts, value: L.folder !== '__all' && L.folder !== '__trash' ? L.folder : '' });
    if (f === null) return;
    for (const id of ids) { const doc = await A.store.getDoc(id); if (doc && (doc.folder || '') !== f) { doc.folder = f; await A.store.putDoc(doc); } }
    A.toast(ids.length === 1 ? 'Documento movido.' : ids.length + ' documentos movidos.');
    L.sel.clear(); L.selecting = false; await refreshLibrary(); changed();
  }

  /* ---------- papelera ---------- */
  async function toTrash(ids) {
    const now = Date.now();
    for (const id of ids) { const doc = await A.store.getDoc(id); if (doc) { doc.trashed = now; await A.store.putDoc(doc); } }
    L.lastTrashed = ids;
    A.toast(ids.length === 1 ? 'Enviado a la papelera.' : ids.length + ' documentos enviados a la papelera.', 3500);
    await refreshLibrary(); changed();
  }
  async function restore(ids) {
    for (const id of ids) { const doc = await A.store.getDoc(id); if (doc) { doc.trashed = 0; await A.store.putDoc(doc); } }
    A.toast(ids.length === 1 ? 'Documento restaurado.' : ids.length + ' documentos restaurados.');
    await refreshLibrary(); changed();
  }
  async function purge(ids) {
    for (const id of ids) { if (A.sync) await A.sync.recordDelete(id); await A.store.deleteDoc(id); }
  }
  async function purgeAsk(ids) {
    const n = ids.length;
    const ok = await A.dialog({ kind: 'confirm', title: 'Eliminar definitivamente', text: (n === 1 ? 'Este documento y sus anotaciones' : 'Estos ' + n + ' documentos y sus anotaciones') + ' se borrarán de todos tus equipos. No se puede deshacer' + (A.auth.signedIn() ? ' desde Smart Notes (en Google Drive quedarán 30 días en su papelera).' : '.'), ok: 'Eliminar', danger: true });
    if (!ok) return false;
    await purge(ids);
    A.toast(n === 1 ? 'Documento eliminado.' : n + ' documentos eliminados.');
    await refreshLibrary(); changed();
    return true;
  }

  async function importFiles(files) {
    const pdfs = Array.from(files).filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (!pdfs.length) { A.toast('Solo se pueden importar archivos PDF.'); return; }
    let last = null;
    for (const f of pdfs) {
      A.toast('Importando «' + f.name + '»…', 60000);
      try {
        const bytes = await f.arrayBuffer();
        last = await A.importPdfBytes(bytes, f.name.replace(/\.pdf$/i, ''), L.folder === '__all' || L.folder === '__trash' ? '' : L.folder);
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

  /* ---------- importar: menú y Google Drive ---------- */
  function toggleImportMenu(show) {
    const m = $('#import-menu'); if (!m) return;
    const on = show === undefined ? m.classList.contains('hidden') : show;
    m.classList.toggle('hidden', !on);
    $('#btn-import').setAttribute('aria-expanded', on ? 'true' : 'false');
  }
  let pickerP = null;
  function loadPicker() {
    if (pickerP) return pickerP;
    pickerP = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://apis.google.com/js/api.js'; s.async = true;
      s.onload = () => gapi.load('picker', { callback: resolve, onerror: () => { pickerP = null; reject(new Error('picker')); } });
      s.onerror = () => { pickerP = null; reject(new Error('offline')); };
      document.head.appendChild(s);
    });
    return pickerP;
  }
  async function importFromDrive() {
    if (!A.auth.configured()) { A.toast('La conexión con Google Drive aún no está configurada en esta versión.', 4000); return; }
    if (!navigator.onLine) { A.toast('No hay conexión a internet.'); return; }
    if (!A.auth.signedIn()) { await A.sync.connect(); if (!A.auth.signedIn()) return; }
    if (!A.auth.token() && !(await A.auth.refresh(true))) { A.toast('No se pudo conectar con Google. Inténtalo de nuevo.'); return; }
    try { await loadPicker(); } catch (e) { A.toast('No se pudo abrir Google Drive. Revisa tu conexión.'); return; }
    const P = google.picker;
    const view = new P.DocsView(P.ViewId.DOCS).setMimeTypes('application/pdf').setIncludeFolders(true).setSelectFolderEnabled(false).setMode(P.DocsViewMode.LIST);
    const b = new P.PickerBuilder()
      .addView(view)
      .enableFeature(P.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(A.auth.token())
      .setAppId(A.CONFIG.googleAppId)
      .setLocale('es')
      .setTitle('Elige uno o varios PDF')
      .setCallback((data) => { if (data[P.Response.ACTION] === P.Action.PICKED) importDriveFiles(data[P.Response.DOCUMENTS] || []); });
    if (A.CONFIG.googleApiKey) b.setDeveloperKey(A.CONFIG.googleApiKey);
    b.build().setVisible(true);
  }
  async function importDriveFiles(docs) {
    const files = docs.filter((d) => (d[google.picker.Document.MIME_TYPE] || '') === 'application/pdf' || /\.pdf$/i.test(d[google.picker.Document.NAME] || ''));
    if (!files.length) { A.toast('Solo se pueden importar archivos PDF.'); return; }
    let last = null, ok = 0;
    for (const f of files) {
      const id = f[google.picker.Document.ID], name = (f[google.picker.Document.NAME] || 'Documento').replace(/\.pdf$/i, '');
      A.toast('Descargando «' + name + '» de Google Drive…', 60000);
      try {
        if (!A.auth.token() && !(await A.auth.refresh(true))) throw new Error('auth');
        const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + A.auth.token() } });
        if (!r.ok) throw new Error('drive ' + r.status);
        last = await A.importPdfBytes(await r.arrayBuffer(), name, L.folder === '__all' || L.folder === '__trash' ? '' : L.folder);
        ok++;
      } catch (e) {
        console.error(e);
        A.toast(e && e.name === 'PasswordException' ? '«' + name + '» tiene contraseña y no se puede abrir.' : 'No se pudo traer «' + name + '» de Google Drive.', 5000);
      }
    }
    if (!ok) return;
    A.toast(ok === 1 ? 'PDF importado desde Google Drive.' : ok + ' PDF importados desde Google Drive.');
    await refreshLibrary(); changed();
    if (ok === 1 && last) A.openDoc(last);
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

  function newNotebook() { A.openNewNotebook(); }
  A.createNotebook = async function (name, pages) {
    const now = Date.now();
    const doc = {
      id: A.uid(), name: (name || '').trim() || 'Cuaderno sin título', folder: L.folder === '__all' || L.folder === '__trash' ? '' : L.folder,
      pages, ann: {}, hasPdf: false, createdAt: now, updatedAt: now, thumb: ''
    };
    doc.thumb = await A.makeThumb(doc, null);
    await A.store.putDoc(doc);
    changed();
    A.openDoc(doc.id);
  };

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
      await A.ink.preloadImages(objs);
      A.ink.renderImages(ctx, objs);
      ctx.globalCompositeOperation = 'multiply';
      A.ink.renderPage(ctx, null, objs);
      ctx.globalCompositeOperation = 'source-over';
      A.ink.renderPage(null, ctx, objs);
    } catch (e) { console.warn('miniatura', e); }
    return c.toDataURL('image/jpeg', 0.75);
  };

  async function docMenu(id) {
    const d = L.all.find((x) => x.id === id);
    if (!d) return;
    if (d.trashed) {
      const act = await A.dialog({ kind: 'choose', title: d.name, text: 'Este documento está en la papelera.', ok: 'Continuar', options: [['restore', 'Restaurar'], ['purge', 'Eliminar definitivamente']], value: 'restore' });
      if (act === 'restore') restore([id]); else if (act === 'purge') purgeAsk([id]);
      return;
    }
    const act = await A.dialog({
      kind: 'choose', title: d.name, text: '¿Qué quieres hacer con este documento?', ok: 'Continuar',
      options: [['open', 'Abrir'], ['rename', 'Cambiar el nombre'], ['move', 'Mover a otra carpeta'], ['export', 'Exportar PDF con anotaciones'], ['delete', 'Enviar a la papelera']], value: 'open'
    });
    if (!act) return;
    if (act === 'open') A.openDoc(id);
    else if (act === 'rename') {
      const n = await A.dialog({ kind: 'prompt', title: 'Cambiar el nombre', value: d.name });
      if (n && n.trim()) { const doc = await A.store.getDoc(id); doc.name = n.trim(); doc.updatedAt = Date.now(); await A.store.putDoc(doc); refreshLibrary(); changed(); }
    } else if (act === 'move') {
      const opts = folderOptions();
      const f = await A.dialog({ kind: 'choose', title: 'Mover a carpeta', options: opts, value: d.folder });
      if (f !== null) { const doc = await A.store.getDoc(id); doc.folder = f; await A.store.putDoc(doc); refreshLibrary(); changed(); }
    } else if (act === 'export') {
      A.toast('Preparando el PDF…', 60000);
      const doc = await A.store.getDoc(id);
      const bytes = doc.hasPdf ? await A.store.getFile(id) : null;
      try { A.download(await A.exportPdf(doc, bytes), doc.name + ' (anotado).pdf'); A.toast('PDF exportado.'); }
      catch (e) { console.error(e); A.toast('No se pudo exportar el PDF.'); }
    } else if (act === 'delete') toTrash([id]);
  }

  function bindLibrary() {
    $('#btn-import').onclick = (e) => { e.stopPropagation(); toggleImportMenu(); };
    $('#import-menu').onclick = (e) => {
      const b = e.target.closest('[data-src]'); if (!b) return;
      toggleImportMenu(false);
      if (b.dataset.src === 'device') $('#file-pdf').click(); else importFromDrive();
    };
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.drop-wrap')) toggleImportMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleImportMenu(false); });
    $('#file-pdf').onchange = (e) => { const f = e.target.files; if (f && f.length) importFiles(f); e.target.value = ''; };
    $('#btn-new-notebook').onclick = newNotebook;
    $('#lib-search').oninput = (e) => { L.query = e.target.value; renderDocs(); };
    $('#folders').onclick = async (e) => {
      const add = e.target.closest('#btn-new-folder');
      if (add) { newFolder(''); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) { e.stopPropagation(); const f = tg.dataset.toggle; if (openSet.has(f)) openSet.delete(f); else openSet.add(f); saveOpen(); renderFolders(); return; }
      const b = e.target.closest('[data-folder]');
      if (b) goFolder(b.dataset.folder);
    };
    $('#btn-new-sub').onclick = () => newFolder(L.folder);
    $('#btn-folder-more').onclick = () => folderMenu(L.folder);
    // Clic derecho (PC) o pulsación larga (tableta) sobre una carpeta: sus opciones
    const folderAt = (e) => { const b = e.target.closest('[data-folder]'); const f = b && b.dataset.folder; return f && f !== '__all' && f !== '__trash' ? f : null; };
    for (const el of [$('#folders'), $('#sub-grid')]) {
      el.addEventListener('contextmenu', (e) => { const f = folderAt(e); if (f) { e.preventDefault(); folderMenu(f); } });
      let lp = null;
      el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; const f = folderAt(e); if (!f) return; lp = setTimeout(() => { lp = 'done'; folderMenu(f); }, 550); });
      const cancel = () => { if (lp && lp !== 'done') clearTimeout(lp); };
      el.addEventListener('pointerup', cancel); el.addEventListener('pointercancel', cancel); el.addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) cancel(); });
      el.addEventListener('click', (e) => { if (lp === 'done') { lp = null; e.stopPropagation(); e.preventDefault(); } }, true);
    }
    $('#sub-grid').onclick = (e) => { const b = e.target.closest('[data-folder]'); if (b) goFolder(b.dataset.folder); };
    $('#lib-title').onclick = (e) => { const b = e.target.closest('[data-folder]'); if (b) goFolder(b.dataset.folder); };
    $('#doc-grid').onclick = (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) { e.stopPropagation(); togglePick(pick.dataset.pick); return; }
      const more = e.target.closest('[data-more]');
      if (more) { e.stopPropagation(); docMenu(more.dataset.more); return; }
      const d = e.target.closest('.doc');
      if (!d) return;
      if (L.sel.size || L.selecting) togglePick(d.dataset.id);
      else if (L.folder === '__trash') docMenu(d.dataset.id);
      else A.openDoc(d.dataset.id);
    };
    $('#btn-select').onclick = () => { L.selecting = true; $('#doc-grid').classList.add('selecting'); $('#btn-select').classList.add('hidden'); renderSelBar(); };
    $('#sel-close').onclick = clearSelection;
    $('#sel-all').onclick = () => {
      const docs = visibleDocs();
      if (docs.every((d) => L.sel.has(d.id))) L.sel.clear(); else docs.forEach((d) => L.sel.add(d.id));
      renderDocs();
    };
    $('#sel-move').onclick = moveSelected;
    $('#sel-restore').onclick = async () => { const ids = [...L.sel]; L.sel.clear(); L.selecting = false; await restore(ids); };
    $('#sel-delete').onclick = async () => {
      const ids = [...L.sel];
      if (!ids.length) return;
      if (L.folder === '__trash') { if (await purgeAsk(ids)) { L.sel.clear(); L.selecting = false; renderDocs(); } return; }
      L.sel.clear(); L.selecting = false; await toTrash(ids);
    };
    $('#btn-empty-trash').onclick = async () => { if (L.trash.length) await purgeAsk(L.trash.map((d) => d.id)); };
    window.addEventListener('keydown', (e) => { if (A.view === 'library' && e.key === 'Escape' && (L.sel.size || L.selecting)) clearSelection(); });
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
        const ok = await A.dialog({ kind: 'confirm', title: 'Permiso para abrir el PDF', text: 'Para traer este PDF, Smart Notes necesita permiso para leer ' + site + '. Chrome te lo preguntará una sola vez.', ok: 'Dar permiso' });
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
