/* Anotador — almacenamiento local (IndexedDB).
   En la etapa 2 este módulo se complementa con la sincronización con Google Drive. */
(function (A) {
  'use strict';
  const DB_NAME = 'anotador';
  const DB_VER = 1;
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  function tx(store, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function reqP(r) {
    return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  }

  A.store = {
    listDocs() {
      return tx('docs', 'readonly', (s) => reqP(s.getAll())).then((docs) =>
        docs.map((d) => ({ id: d.id, name: d.name, folder: d.folder || '', updatedAt: d.updatedAt, pageCount: d.pages.length, thumb: d.thumb || '', trashed: d.trashed || 0 }))
          .sort((a, b) => b.updatedAt - a.updatedAt));
    },
    allDocs() { return tx('docs', 'readonly', (s) => reqP(s.getAll())); },
    getDoc(id) { return tx('docs', 'readonly', (s) => reqP(s.get(id))); },
    putDoc(doc) { return tx('docs', 'readwrite', (s) => reqP(s.put(doc))); },
    deleteDoc(id) {
      return tx('docs', 'readwrite', (s) => reqP(s.delete(id))).then(() => tx('files', 'readwrite', (s) => reqP(s.delete(id))));
    },
    getFile(id) { return tx('files', 'readonly', (s) => reqP(s.get(id))).then((r) => (r ? r.bytes : null)); },
    putFile(id, bytes) { return tx('files', 'readwrite', (s) => reqP(s.put({ id, bytes }))); },
    getMeta(key, def) { return tx('meta', 'readonly', (s) => reqP(s.get(key))).then((r) => (r ? r.value : def)); },
    setMeta(key, value) { return tx('meta', 'readwrite', (s) => reqP(s.put({ key, value }))); }
  };

  A.uid = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };
})(window.A = window.A || {});
