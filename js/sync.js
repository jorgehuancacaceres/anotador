/* Anotador — sincronización con Google Drive.
   Cada equipo trabaja con su copia local (IndexedDB) y la sincroniza con una carpeta «Smart Notes» del Drive del usuario:
     «Nombre.pdf»                    el PDF original (no cambia)
     «Nombre · anotaciones.json»     páginas, anotaciones, carpeta, miniatura
     «Smart Notes · biblioteca.json»    carpetas y diseños de página propios
   Solo se usa el permiso drive.file: la app ve únicamente los archivos que ella misma creó. */
(function (A) {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const API = 'https://www.googleapis.com/drive/v3/files';
  const UP = 'https://www.googleapis.com/upload/drive/v3/files';
  const FIELDS = 'id,name,version,appProperties';

  const Y = (A.sync = { state: 'off', lastError: '', lastSync: 0 });
  let timer = null, running = null, again = false;

  class AuthError extends Error {}
  class NetError extends Error {}

  /* ================= llamadas a Drive ================= */
  async function api(method, url, opts) {
    opts = opts || {};
    for (let attempt = 0; ; attempt++) {
      let token = A.auth.token();
      if (!token) {
        if (A.auth.canRefreshSilently() && (await A.auth.refresh(false))) token = A.auth.token();
        if (!token) throw new AuthError('sin permiso');
      }
      const headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
      let r;
      try { r = await fetch(url, { method, headers, body: opts.body }); }
      catch (e) { throw new NetError('sin conexión'); }
      if (r.status === 401) {
        A.auth.invalidate();
        if (attempt === 0 && A.auth.canRefreshSilently()) continue;
        throw new AuthError('permiso vencido');
      }
      if ((r.status === 429 || r.status >= 500 || (r.status === 403 && /rate|limit/i.test(await r.clone().text()))) && attempt < 4) {
        await new Promise((res) => setTimeout(res, 800 * Math.pow(2, attempt) + Math.random() * 400));
        continue;
      }
      if (!r.ok) {
        const t = await r.text().catch(() => '');
        const err = new Error('Drive ' + r.status + ' ' + t.slice(0, 200)); err.status = r.status; throw err;
      }
      if (opts.raw) return r;
      const ct = r.headers.get('content-type') || '';
      return ct.includes('json') ? r.json() : r.text();
    }
  }

  function multipart(meta, content, type) {
    const b = 'anotador' + Math.random().toString(36).slice(2);
    const body = new Blob([
      '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n',
      '--' + b + '\r\nContent-Type: ' + type + '\r\n\r\n', content, '\r\n--' + b + '--'
    ]);
    return { body, headers: { 'Content-Type': 'multipart/related; boundary=' + b } };
  }
  const createJson = (meta, obj) => { const m = multipart(meta, JSON.stringify(obj), 'application/json'); return api('POST', UP + '?uploadType=multipart&fields=' + FIELDS, m); };
  const updateJson = (id, meta, obj) => { const m = multipart(meta, JSON.stringify(obj), 'application/json'); return api('PATCH', UP + '/' + id + '?uploadType=multipart&fields=' + FIELDS, m); };
  async function createPdf(meta, bytes) {
    const r = await api('POST', UP + '?uploadType=resumable', { raw: true, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/pdf' }, body: JSON.stringify(meta) });
    const loc = r.headers.get('Location');
    if (!loc) { const m = multipart(meta, new Blob([bytes]), 'application/pdf'); return api('POST', UP + '?uploadType=multipart&fields=' + FIELDS, m); }
    return api('PUT', loc + (loc.includes('?') ? '&' : '?') + 'fields=' + FIELDS, { headers: { 'Content-Type': 'application/pdf' }, body: new Blob([bytes], { type: 'application/pdf' }) });
  }
  const patchMeta = (id, meta) => api('PATCH', API + '/' + id + '?fields=' + FIELDS, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) });
  const download = (id, asBytes) => api('GET', API + '/' + id + '?alt=media', { raw: true }).then((r) => (asBytes ? r.arrayBuffer() : r.json()));
  async function trash(id) {
    try { await patchMeta(id, { trashed: true }); } catch (e) { if (e.status !== 404) throw e; }
  }
  async function listAll(q) {
    const out = [];
    let page = '';
    do {
      const r = await api('GET', API + '?pageSize=1000&spaces=drive&q=' + encodeURIComponent(q) + '&fields=' + encodeURIComponent('nextPageToken,files(' + FIELDS + ')') + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
      out.push(...(r.files || []));
      page = r.nextPageToken || '';
    } while (page);
    return out;
  }

  /* ================= estado local de la sincronización ================= */
  const acctKey = (k) => k + ':' + ((A.auth.account() && A.auth.account().email) || '');
  const getState = (id) => A.store.getMeta(acctKey('sync') + ':' + id, null);
  const setState = (id, v) => A.store.setMeta(acctKey('sync') + ':' + id, v);
  const clearState = (id) => { A.store.setMeta(acctKey('base') + ':' + id, null); return A.store.setMeta(acctKey('sync') + ':' + id, null); };
  /* «base»: el contenido que este equipo y Drive tenían en común la última vez (para combinar cambios) */
  const getBase = (id) => A.store.getMeta(acctKey('base') + ':' + id, null);
  const setBase = (d) => A.store.setMeta(acctKey('base') + ':' + d.id, { pages: d.pages, ann: d.ann || {}, name: d.name, folder: d.folder || '', trashed: d.trashed || 0 });

  /* Combina tres versiones (base, este equipo, otro equipo) objeto por objeto y página por página. */
  const J = (x) => JSON.stringify(x === undefined ? null : x);
  function mergeList(base, mine, theirs, key) {
    const B = new Map(base.map((o) => [key(o), o])), M = new Map(mine.map((o) => [key(o), o])), T = new Map(theirs.map((o) => [key(o), o]));
    const out = [];
    for (const o of mine) {
      const k = key(o), b = B.get(k), t = T.get(k);
      if (b && !t) { if (J(o) !== J(b)) out.push(o); continue; } // borrado en el otro equipo (salvo que aquí se cambiara)
      if (b && t && J(o) === J(b) && J(t) !== J(b)) { out.push(t); continue; } // solo cambió allá
      out.push(o);
    }
    // lo nuevo del otro equipo, cerca de su vecino anterior
    theirs.forEach((t, i) => {
      const k = key(t);
      if (M.has(k) || B.has(k)) return;
      let at = out.length;
      for (let j = i - 1; j >= 0; j--) { const pk = key(theirs[j]); const pos = out.findIndex((x) => key(x) === pk); if (pos >= 0) { at = pos + 1; break; } }
      if (i === 0) at = 0;
      out.splice(at, 0, t);
    });
    return out;
  }
  function mergeDocs(base, mine, theirs) {
    base = base || { pages: [], ann: {} };
    const pick = (f) => (J(mine[f]) === J(base[f]) ? theirs[f] : mine[f]);
    const pages = mergeList(base.pages || [], mine.pages || [], theirs.pages || [], (p) => p.id);
    const ann = {};
    for (const p of pages) {
      const a = mergeList((base.ann || {})[p.id] || [], (mine.ann || {})[p.id] || [], (theirs.ann || {})[p.id] || [], (o) => o.id);
      if (a.length) ann[p.id] = a;
    }
    return Object.assign({}, mine, { pages, ann, name: pick('name'), folder: pick('folder') || '', trashed: pick('trashed') || 0 });
  }
  A.mergeDocs = mergeDocs;
  const sameContent = (a, b) => J(a.pages) === J(b.pages) && J(a.ann || {}) === J(b.ann || {}) && a.name === b.name && (a.folder || '') === (b.folder || '') && (a.trashed || 0) === (b.trashed || 0);

  const safeName = (n) => String(n || 'Documento').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);
  const jsonName = (d) => safeName(d.name) + ' · anotaciones.json';
  const pdfName = (d) => safeName(d.name) + '.pdf';

  function docPayload(d) {
    return { format: 'anotador-doc', v: 1, id: d.id, name: d.name, folder: d.folder || '', pages: d.pages, ann: d.ann || {}, hasPdf: !!d.hasPdf, createdAt: d.createdAt, updatedAt: d.updatedAt, thumb: d.thumb || '', trashed: d.trashed || 0 };
  }
  function docFromPayload(p) {
    return { id: p.id, name: p.name, folder: p.folder || '', pages: p.pages, ann: p.ann || {}, hasPdf: !!p.hasPdf, createdAt: p.createdAt || Date.now(), updatedAt: p.updatedAt || Date.now(), thumb: p.thumb || '', trashed: p.trashed || 0 };
  }
  const openId = () => (A.view === 'editor' && A.E && A.E.doc ? A.E.doc.id : null);

  /* ================= carpeta raíz ================= */
  // La app se llama ahora Smart Notes; la carpeta y la biblioteca se reconocen por appProperties, así que renombrarlas es seguro.
  const ROOT_NAME = 'Smart Notes', LIB_NAME = 'Smart Notes · biblioteca.json';
  async function renameRoot(f) {
    if (f && f.name && f.name !== ROOT_NAME) { try { await api('PATCH', API + '/' + f.id + '?fields=id', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: ROOT_NAME }) }); } catch (e) { /* no es grave */ } }
  }
  async function rootFolder() {
    const key = acctKey('driveRoot');
    const cached = await A.store.getMeta(key, null);
    if (cached) {
      try { const f = await api('GET', API + '/' + cached + '?fields=id,name,trashed'); if (!f.trashed) { await renameRoot(f); return cached; } } catch (e) { if (!(e.status === 404)) throw e; }
    }
    const found = await listAll("mimeType='application/vnd.google-apps.folder' and appProperties has { key='anotadorRoot' and value='1' } and trashed=false");
    let id = found.length ? found[0].id : null;
    if (id) await renameRoot(found[0]);
    if (!id) {
      const f = await api('POST', API + '?fields=id', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: ROOT_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { anotadorRoot: '1' } }) });
      id = f.id;
    }
    await A.store.setMeta(key, id);
    return id;
  }

  /* ================= una pasada de sincronización ================= */
  async function pass() {
    const root = await rootFolder();
    const files = await listAll("'" + root + "' in parents and trashed=false");
    const remoteDoc = new Map(), remotePdf = new Map();
    let libFile = null;
    for (const f of files) {
      const ap = f.appProperties || {};
      if (ap.anotadorKind === 'doc' && ap.anotadorId) remoteDoc.set(ap.anotadorId, f);
      else if (ap.anotadorKind === 'pdf' && ap.anotadorId) remotePdf.set(ap.anotadorId, f);
      else if (ap.anotadorKind === 'library') libFile = f;
    }
    let changedLocal = false;
    if (openId() && A.editorFlush) await A.editorFlush();
    const openNow = openId();

    // 1) documentos borrados en este equipo → a la papelera de Drive
    const tombs = await A.store.getMeta(acctKey('tombstones'), []);
    for (const t of tombs) {
      if (t.jsonId) await trash(t.jsonId);
      if (t.pdfId) await trash(t.pdfId);
      remoteDoc.delete(t.id); remotePdf.delete(t.id);
      await clearState(t.id);
    }
    if (tombs.length) await A.store.setMeta(acctKey('tombstones'), []);

    // 2) documentos de este equipo
    const local = await A.store.allDocs();
    const seen = new Set();
    for (const d of local) {
      seen.add(d.id);
      const st = await getState(d.id);
      const rem = remoteDoc.get(d.id);
      const localChanged = !st || d.updatedAt !== st.updatedAt || d.name !== st.name || (d.folder || '') !== (st.folder || '') || (d.trashed || 0) !== (st.trashed || 0);
      if (st && st.jsonId && !rem) {
        // se eliminó en otro equipo
        if (d.id === openNow) continue;
        if (!localChanged) { await A.store.deleteDoc(d.id); await clearState(d.id); changedLocal = true; continue; }
        await clearState(d.id);
        await upload(d, null, null, remotePdf.get(d.id), root);
        continue;
      }
      if (!rem) { await upload(d, null, null, remotePdf.get(d.id), root); continue; }
      let remoteChanged = !st || rem.version !== st.version;
      let payload = null;
      if (remoteChanged && st && st.jsonId === rem.id) {
        // Drive cambia el número de versión también por motivos propios: se mira si el contenido es el que este equipo subió.
        payload = await download(rem.id, false);
        if (payload.updatedAt === st.updatedAt && payload.name === st.name && (payload.folder || '') === (st.folder || '') && (payload.trashed || 0) === (st.trashed || 0)) {
          st.version = rem.version; await setState(d.id, st); remoteChanged = false;
        }
      }
      if (!remoteChanged && !localChanged) continue;
      if (!remoteChanged && localChanged) { await upload(d, st, rem, remotePdf.get(d.id), root); continue; }
      if (!payload) payload = await download(rem.id, false);
      if (!st && sameDoc(d, payload)) { await setState(d.id, stateFrom(d, rem, remotePdf.get(d.id))); await setBase(d); continue; }
      const base = await getBase(d.id);
      if (localChanged && (base || d.id === openNow)) {
        // cambiado en los dos lados: se combinan las dos versiones objeto por objeto
        const theirs = docFromPayload(payload);
        const m = mergeDocs(base, d, theirs);
        m.updatedAt = Math.max(Date.now(), (d.updatedAt || 0) + 1, (theirs.updatedAt || 0) + 1);
        if (theirs.hasPdf) m.hasPdf = true;
        if (m.hasPdf && !(await A.store.getFile(d.id))) { const pf = remotePdf.get(d.id); if (pf) await A.store.putFile(d.id, await download(pf.id, true)); }
        await A.store.putDoc(m);
        await upload(m, st, rem, remotePdf.get(d.id), root);
        if (d.id === openNow && A.applyRemoteDoc) A.applyRemoteDoc(d, m);
        changedLocal = true;
        continue;
      }
      if (localChanged && sameInk(d, payload)) {
        // mismas anotaciones en los dos lados: no hace falta una copia; queda el nombre, carpeta y estado de este equipo
        await upload(d, st, rem, remotePdf.get(d.id), root);
        continue;
      }
      if (localChanged) {
        // cambiado en los dos lados: se conservan ambas versiones
        const copy = docFromPayload(payload);
        copy.id = A.uid(); copy.name = payload.name + ' (versión de otro equipo)'; copy.updatedAt = Date.now();
        if (copy.hasPdf) { const b = await A.store.getFile(d.id); if (b) await A.store.putFile(copy.id, b); else copy.hasPdf = false; }
        await A.store.putDoc(copy);
        await upload(d, st || { pdfId: remotePdf.get(d.id) ? remotePdf.get(d.id).id : null, name: d.name }, rem, remotePdf.get(d.id), root);
        await upload(copy, null, null, null, root);
        changedLocal = true;
        continue;
      }
      // solo cambió en Drive: traer la versión de Drive
      const nd = docFromPayload(payload);
      if (nd.hasPdf && !(await A.store.getFile(d.id))) { const pf = remotePdf.get(d.id); if (pf) await A.store.putFile(d.id, await download(pf.id, true)); }
      await A.store.putDoc(nd);
      await setBase(nd);
      if (d.id === openNow && A.applyRemoteDoc) A.applyRemoteDoc(d, nd);
      await setState(d.id, stateFrom(nd, rem, remotePdf.get(d.id) || (st && { id: st.pdfId })));
      changedLocal = true;
    }

    // 3) documentos que solo están en Drive → traerlos
    for (const [id, rem] of remoteDoc) {
      if (seen.has(id)) continue;
      const payload = await download(rem.id, false);
      const d = docFromPayload(payload);
      if (d.hasPdf) {
        const pf = remotePdf.get(id);
        if (!pf) continue; // el PDF aún se está subiendo desde el otro equipo
        await A.store.putFile(id, await download(pf.id, true));
      }
      await A.store.putDoc(d);
      await setState(id, stateFrom(d, rem, remotePdf.get(id)));
      await setBase(d);
      changedLocal = true;
    }

    // 4) carpetas y diseños propios
    if (await syncLibrary(libFile, root)) changedLocal = true;
    return changedLocal;
  }

  function sameInk(d, p) { return JSON.stringify(d.ann || {}) === JSON.stringify(p.ann || {}) && JSON.stringify(d.pages) === JSON.stringify(p.pages); }
  function sameDoc(d, p) { return d.updatedAt === p.updatedAt && JSON.stringify(d.ann || {}) === JSON.stringify(p.ann || {}); }
  function stateFrom(d, rem, pdf) {
    return { jsonId: rem.id, version: rem.version, pdfId: pdf ? pdf.id : null, updatedAt: d.updatedAt, name: d.name, folder: d.folder || '', trashed: d.trashed || 0 };
  }

  async function upload(d, st, rem, remPdf, root) {
    let pdf = remPdf || (st && st.pdfId ? { id: st.pdfId } : null);
    if (d.hasPdf && !pdf) {
      const bytes = await A.store.getFile(d.id);
      if (bytes) pdf = await createPdf({ name: pdfName(d), parents: [root], mimeType: 'application/pdf', appProperties: { anotadorId: d.id, anotadorKind: 'pdf' } }, bytes);
    } else if (pdf && st && st.name !== d.name) {
      await patchMeta(pdf.id, { name: pdfName(d) });
    }
    const body = docPayload(d);
    const res = rem
      ? await updateJson(rem.id, { name: jsonName(d) }, body)
      : await createJson({ name: jsonName(d), parents: [root], mimeType: 'application/json', appProperties: { anotadorId: d.id, anotadorKind: 'doc' } }, body);
    await setState(d.id, stateFrom(d, res, pdf));
    await setBase(d);
  }

  async function syncLibrary(file, root) {
    const key = acctKey('libState');
    const st = await A.store.getMeta(key, null);
    const folders = await A.store.getMeta('folders', []);
    const fTimes = await A.store.getMeta('folderTimes', {}), fDel = await A.store.getMeta('deletedFolders', {});
    let rTimes = {}, rFDel = {};
    const tpls = await A.store.getMeta('customTemplates', []);
    const lDel = await A.store.getMeta('deletedTemplates', []);
    let rFolders = [], rTpls = [], rIds = [], rPal = null, rDel = [];
    if (file && file.name && file.name !== LIB_NAME) { try { await patchMeta(file.id, { name: LIB_NAME }); } catch (e) { /* no es grave */ } }
    if (file && (!st || st.version !== file.version)) {
      const p = await download(file.id, false);
      rFolders = p.folders || []; rTpls = (p.templates || []).filter((t) => t && t.id); rIds = rTpls.map((t) => t.id); rPal = p.palette || null; rDel = p.deletedTemplates || []; rTimes = p.folderTimes || {}; rFDel = p.deletedFolders || {};
    } else if (file) { rFolders = st.folders || []; rIds = st.tplIds || []; rPal = st.palette || null; rDel = st.delIds || []; rTimes = st.folderTimes || {}; rFDel = st.deletedFolders || {}; }
    // Paletas de colores: gana la última modificada (en cualquier equipo).
    let lPal = null; try { lPal = JSON.parse(localStorage.getItem('anotador.palette')); } catch (e) { /* nada */ }
    const lt = (lPal && lPal.t) || 0, rt = (rPal && rPal.t) || 0;
    let mPal = lPal && lt >= rt ? lPal : rPal;
    if (rPal && rt > lt) { try { localStorage.setItem('anotador.palette', JSON.stringify(rPal)); } catch (e) { /* nada */ } if (A.onPaletteSync) A.onPaletteSync(); }
    // Carpetas: una ruta sigue existiendo salvo que se haya eliminado después de crearse (en cualquier equipo).
    const maxMap = (a, b) => { const o = Object.assign({}, a); for (const k in b) o[k] = Math.max(o[k] || 0, b[k] || 0); return o; };
    const mTimes = maxMap(fTimes, rTimes), mFDel = maxMap(fDel, rFDel);
    const alive = (p) => !mFDel[p] || (mTimes[p] || 0) > mFDel[p];
    const mFolders = Array.from(new Set(folders.concat(rFolders))).filter(alive);
    const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const sameMap = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => a[k] === b[k]); };
    const mDel = Array.from(new Set(lDel.concat(rDel)));
    const have = new Set(tpls.map((t) => t.id));
    const mTpls = tpls.concat(rTpls.filter((t) => !have.has(t.id))).filter((t) => !mDel.includes(t.id));
    let changedLocal = false;
    if (!sameSet(mFolders, folders)) { await A.store.setMeta('folders', mFolders); changedLocal = true; }
    if (!sameMap(mTimes, fTimes)) await A.store.setMeta('folderTimes', mTimes);
    if (!sameMap(mFDel, fDel)) { await A.store.setMeta('deletedFolders', mFDel); changedLocal = true; }
    if (!sameSet(mDel, lDel)) await A.store.setMeta('deletedTemplates', mDel);
    if (!sameSet(mTpls.map((t) => t.id), tpls.map((t) => t.id))) { await A.store.setMeta('customTemplates', mTpls); await A.loadCustomTemplates(); changedLocal = true; }
    const mIds = mTpls.map((t) => t.id);
    let version = file ? file.version : null;
    if (!file || !sameSet(mFolders, rFolders) || !sameSet(mIds, rIds) || !sameSet(mDel, rDel) || !sameMap(mTimes, rTimes) || !sameMap(mFDel, rFDel) || ((mPal && mPal.t) || 0) !== rt) {
      const body = { format: 'anotador-library', v: 1, folders: mFolders, folderTimes: mTimes, deletedFolders: mFDel, templates: mTpls, deletedTemplates: mDel, palette: mPal || null };
      const res = file ? await updateJson(file.id, {}, body) : await createJson({ name: LIB_NAME, parents: [root], mimeType: 'application/json', appProperties: { anotadorKind: 'library' } }, body);
      version = res.version;
    }
    await A.store.setMeta(key, { version, folders: mFolders, folderTimes: mTimes, deletedFolders: mFDel, tplIds: mIds, delIds: mDel, palette: mPal || null });
    return changedLocal;
  }

  /* ================= programación ================= */
  function setStateUI(s, err) { Y.state = s; Y.lastError = err || ''; A.renderStatus(); }

  async function run() {
    if (!A.auth.signedIn() || !A.auth.configured()) { setStateUI('off'); return; }
    if (running) { again = true; return running; }
    if (!navigator.onLine) { setStateUI('offline'); return; }
    if (!A.auth.token() && !A.auth.canRefreshSilently()) { setStateUI('auth'); return; }
    setStateUI('syncing');
    running = (async () => {
      try {
        const changed = await pass();
        Y.lastSync = Date.now();
        setStateUI('idle');
        if (changed && A.view === 'library' && A.refreshLibrary) A.refreshLibrary();
      } catch (e) {
        if (e instanceof AuthError) setStateUI('auth');
        else if (e instanceof NetError) setStateUI('offline');
        else { console.error('sync', e); setStateUI('error', e.message); }
      } finally {
        running = null;
        if (again) { again = false; schedule(1500); }
      }
    })();
    return running;
  }

  function schedule(ms) {
    if (!A.auth.signedIn()) { A.renderStatus(); return; }
    clearTimeout(timer);
    if (Y.state === 'idle' || Y.state === 'off') Y.state = 'pending';
    A.renderStatus();
    timer = setTimeout(run, ms === undefined ? 4000 : ms);
  }

  Y.schedule = schedule;
  Y.now = () => { clearTimeout(timer); return run(); };

  /* Llamar antes de borrar un documento en este equipo. */
  Y.recordDelete = async function (id) {
    if (!A.auth.signedIn()) return;
    const st = await getState(id);
    if (!st || !st.jsonId) return;
    const t = await A.store.getMeta(acctKey('tombstones'), []);
    t.push({ id, jsonId: st.jsonId, pdfId: st.pdfId });
    await A.store.setMeta(acctKey('tombstones'), t);
    await clearState(id);
  };

  /* ¿Quedan cambios de este equipo sin subir? */
  Y.hasPending = async function () {
    if (!A.auth.signedIn()) return false;
    if ((await A.store.getMeta(acctKey('tombstones'), [])).length) return true;
    for (const d of await A.store.allDocs()) {
      const st = await getState(d.id);
      if (!st || d.updatedAt !== st.updatedAt || d.name !== st.name || (d.folder || '') !== (st.folder || '') || (d.trashed || 0) !== (st.trashed || 0)) return true;
    }
    return false;
  };

  /* ================= cuenta ================= */
  Y.connect = async function () {
    if (!A.auth.configured()) { A.toast('La conexión con Google Drive aún no está configurada en esta versión.', 4000); return; }
    let acc;
    try { acc = await A.auth.signIn(); }
    catch (e) {
      const m = e.message || '';
      if (/scope_denied/.test(m)) A.toast('Para sincronizar, marca la casilla que permite a Smart Notes usar tu Google Drive.', 6000);
      else if (/popup|closed|access_denied|user|canceled|cancelled/i.test(m)) A.toast('No se completó el inicio de sesión.');
      else if (!navigator.onLine) A.toast('No hay conexión a internet.', 4000);
      else if (/Authorization page|could not be loaded|redirect/i.test(m)) A.toast('Google no aceptó esta instalación de la extensión. Quítala en chrome://extensions y vuelve a cargarla (ver LEEME.txt).', 9000);
      else A.toast('No se pudo conectar con Google (' + m.slice(0, 80) + ').', 8000);
      return;
    }
    const prev = await A.store.getMeta('lastAccount', null);
    const docs = await A.store.listDocs();
    if (prev && prev !== acc.email && docs.length) {
      const choice = await A.dialog({
        kind: 'choose', title: 'Documentos de otra cuenta',
        text: 'Los documentos de este equipo se sincronizaban con ' + prev + '. ¿Qué hacemos con ellos?', ok: 'Continuar',
        options: [['clear', 'Quitarlos de este equipo (siguen en el Drive de ' + prev + ')'], ['upload', 'Subirlos también al Drive de ' + acc.email]], value: 'clear'
      });
      if (choice === null) { A.auth.signOut(); A.renderStatus(); return; }
      if (choice === 'clear') { for (const d of docs) await A.store.deleteDoc(d.id); }
    }
    await A.store.setMeta('lastAccount', acc.email);
    A.toast('Conectado como ' + acc.email + '.');
    A.renderStatus();
    if (A.refreshLibrary && A.view === 'library') A.refreshLibrary();
    await Y.now();
  };

  Y.reconnect = async function () {
    if (await A.auth.refresh(true)) { A.renderStatus(); Y.now(); }
    else A.toast('No se pudo reconectar con Google. Inténtalo de nuevo.');
  };

  Y.accountMenu = async function () {
    if (!A.auth.signedIn()) { Y.connect(); return; }
    const acc = A.auth.account();
    const when = Y.lastSync ? 'Última sincronización: ' + A.fmtDate(Y.lastSync) : '';
    const act = await A.dialog({
      kind: 'choose', title: acc.name, text: acc.email + '. Tus documentos se guardan en la carpeta «Smart Notes» de tu Google Drive. ' + when, ok: 'Continuar',
      options: [['sync', 'Sincronizar ahora'], ['out', 'Cerrar sesión en este equipo']], value: 'sync'
    });
    if (act === 'sync') { if (!A.auth.token() && !A.auth.canRefreshSilently()) await Y.reconnect(); else await Y.now(); }
    else if (act === 'out') {
      const pending = await Y.hasPending();
      const choice = await A.dialog({
        kind: 'choose', title: 'Cerrar sesión',
        text: pending ? 'Atención: hay cambios de este equipo que todavía no se subieron a Drive.' : 'Tus documentos están a salvo en tu Drive.', ok: 'Cerrar sesión',
        options: [['keep', 'Conservar los documentos en este equipo'], ['clear', 'Quitar los documentos de este equipo' + (pending ? ' (se perderán los cambios sin subir)' : '')]], value: 'keep', danger: pending
      });
      if (choice === null) return;
      if (choice === 'clear') { for (const d of await A.store.listDocs()) await A.store.deleteDoc(d.id); }
      A.auth.signOut(); clearTimeout(timer); Y.state = 'off';
      A.renderStatus();
      if (A.refreshLibrary) A.refreshLibrary();
      A.toast('Sesión cerrada.');
    }
  };

  /* ================= indicadores ================= */
  const ICON = {
    ok: '<path d="M5 12l4 4 10-10"/>',
    cloud: '<path d="M7 18h10a4 4 0 00.6-7.95A6 6 0 006.2 9.1 4.5 4.5 0 007 18z"/><path d="M9.5 13.5l2 2 3.5-3.5"/>',
    sync: '<path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4"/>',
    warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
    off: '<path d="M3 3l18 18M7 18h10M17.6 10.05A6 6 0 008.4 7.6"/>'
  };
  function info() {
    const save = A.view === 'editor' && A.E ? A.E.saveState || 'saved' : 'saved';
    if (save === 'saving') return ['busy', 'sync', 'Guardando…', false];
    if (save === 'dirty') return ['busy', 'sync', 'Cambios sin guardar', false];
    if (!A.auth.signedIn()) return ['ok', 'ok', 'Guardado en este equipo', false];
    switch (Y.state) {
      case 'syncing': return ['busy', 'sync', 'Sincronizando con Drive…', false];
      case 'pending': return ['busy', 'ok', 'Guardado · se sube a Drive en un momento', false];
      case 'offline': return ['warn', 'off', 'Sin internet · se subirá luego', true];
      case 'auth': return ['warn', 'warn', 'Toca aquí para reconectar con Drive', true];
      case 'error': return ['warn', 'warn', 'No se pudo sincronizar · toca para reintentar', true];
      default: return ['ok', 'cloud', 'Guardado en Drive', false];
    }
  }
  A.renderStatus = function () {
    const [cls, icon, text, clickable] = info();
    for (const el of [$('#lib-status'), $('#save-status')]) {
      if (!el) continue;
      el.className = 'chip ' + cls + (clickable ? ' clickable' : '') + (Y.state === 'auth' && icon === 'warn' ? ' solo' : '');
      el.innerHTML = '<svg viewBox="0 0 24 24">' + ICON[icon] + '</svg><span>' + text + '</span>';
      el.title = Y.lastError ? text + ' (' + Y.lastError + ')' : text;
      el.setAttribute('aria-label', text); el.setAttribute('role', 'status');
    }
    const b = $('#btn-account');
    if (b) {
      const acc = A.auth.account();
      if (acc) {
        b.className = 'account on';
        b.innerHTML = acc.photo ? '<img alt="" referrerpolicy="no-referrer" src="' + A.esc(acc.photo) + '">' : '<span>' + A.esc((acc.name || acc.email).trim().charAt(0).toUpperCase()) + '</span>';
        b.title = acc.name + ' · ' + acc.email;
      } else {
        b.className = 'btn account';
        b.innerHTML = '<svg viewBox="0 0 24 24">' + ICON.cloud + '</svg><span>Conectar con Drive</span>';
        b.title = 'Guardar y sincronizar tus documentos en Google Drive';
      }
    }
    const banner = $('#sync-banner');
    if (banner) banner.classList.toggle('hidden', A.auth.signedIn() || !A.auth.configured() || localStorage.getItem('anotador.bannerOff') === '1');
  };

  function onStatusClick() {
    if (Y.state === 'auth') Y.reconnect();
    else if (Y.state === 'error' || Y.state === 'offline') Y.now();
  }

  Y.init = function () {
    for (const id of ['#lib-status', '#save-status']) { const el = $(id); if (el) el.addEventListener('click', onStatusClick); }
    const b = $('#btn-account'); if (b) b.addEventListener('click', Y.accountMenu);
    const bc = $('#banner-connect'); if (bc) bc.addEventListener('click', Y.connect);
    const bx = $('#banner-close'); if (bx) bx.addEventListener('click', () => { try { localStorage.setItem('anotador.bannerOff', '1'); } catch (e) { /* nada */ } A.renderStatus(); });
    window.addEventListener('online', () => schedule(500));
    window.addEventListener('offline', () => { if (A.auth.signedIn()) setStateUI('offline'); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && A.auth.signedIn() && Date.now() - Y.lastSync > 20000) schedule(300); });
    let lastTick = 0;
    setInterval(() => {
      if (document.hidden || !A.auth.signedIn() || running || Y.state === 'auth') return;
      const every = openId() ? 20000 : 90000; // con un documento abierto se buscan cambios del otro equipo más seguido
      if (Date.now() - Math.max(lastTick, Y.lastSync || 0) < every) return;
      lastTick = Date.now(); run();
    }, 5000);
    A.auth.preload();
    A.renderStatus();
    if (A.auth.signedIn()) schedule(600);
  };
})(window.A = window.A || {});
