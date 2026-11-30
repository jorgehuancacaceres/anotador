/* Anotador — inicio de sesión con Google.
   Extensión de Chrome: chrome.identity.launchWebAuthFlow (puede renovar el permiso sin ventanas).
   App web: Google Identity Services (ventana emergente de Google). */
(function (A) {
  'use strict';
  const TOKEN_KEY = 'anotador.token', ACC_KEY = 'anotador.account';
  const isExt = !!(window.chrome && chrome.identity && chrome.runtime && chrome.runtime.id);

  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const write = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) { /* nada */ } };

  let tok = read(TOKEN_KEY);           // { token, exp }
  let account = read(ACC_KEY);         // { email, name, photo }

  /* ---------- extensión ---------- */
  async function extRequest(interactive, hint) {
    const p = new URLSearchParams({
      client_id: A.CONFIG.googleClientId, response_type: 'token',
      redirect_uri: chrome.identity.getRedirectURL(), scope: A.CONFIG.driveScope, include_granted_scopes: 'true'
    });
    if (!interactive) p.set('prompt', 'none'); else if (!hint) p.set('prompt', 'select_account');
    if (hint) p.set('login_hint', hint);
    const res = await chrome.identity.launchWebAuthFlow({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + p, interactive });
    const h = new URLSearchParams(new URL(res).hash.slice(1));
    if (h.get('error')) throw new Error(h.get('error'));
    if (!(h.get('scope') || '').includes(A.CONFIG.driveScope)) throw new Error('scope_denied');
    return { token: h.get('access_token'), exp: Date.now() + (Number(h.get('expires_in') || 3600) - 120) * 1000 };
  }

  /* ---------- app web ---------- */
  let gisP = null;
  function loadGis() {
    if (gisP) return gisP;
    gisP = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => resolve(); s.onerror = () => { gisP = null; reject(new Error('offline')); };
      document.head.appendChild(s);
    });
    return gisP;
  }
  async function webRequest(interactive, hint) {
    await loadGis();
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: A.CONFIG.googleClientId, scope: A.CONFIG.driveScope, login_hint: hint || undefined,
        callback: (r) => {
          if (r.error) { reject(new Error(r.error)); return; }
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, A.CONFIG.driveScope)) { reject(new Error('scope_denied')); return; }
          resolve({ token: r.access_token, exp: Date.now() + (Number(r.expires_in || 3600) - 120) * 1000 });
        },
        error_callback: (e) => reject(new Error((e && e.type) || 'popup_closed'))
      });
      client.requestAccessToken({ prompt: interactive && !hint ? 'select_account' : '' });
    });
  }

  const request = (interactive, hint) => (isExt ? extRequest(interactive, hint) : webRequest(interactive, hint));

  async function fetchAccount(token) {
    const r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('about ' + r.status);
    const u = (await r.json()).user || {};
    return { email: (u.emailAddress || '').toLowerCase(), name: u.displayName || u.emailAddress || 'Cuenta de Google', photo: u.photoLink || '' };
  }

  A.auth = {
    isExt,
    configured: () => !!A.CONFIG.googleClientId,
    account: () => account,
    signedIn: () => !!account,
    hasToken: () => !!(tok && tok.token && tok.exp > Date.now()),
    token: () => (tok && tok.exp > Date.now() ? tok.token : null),
    // La app web solo puede pedir el permiso tras un toque del usuario; la extensión lo renueva sola.
    canRefreshSilently: () => isExt,
    preload() { if (!isExt && A.auth.configured()) loadGis().catch(() => {}); },

    /* Botón «Conectar con Google Drive». Devuelve la cuenta. */
    async signIn() {
      const t = await request(true, '');
      const acc = await fetchAccount(t.token);
      tok = t; account = acc;
      write(TOKEN_KEY, tok); write(ACC_KEY, account);
      return account;
    },

    /* Renueva el permiso (dura una hora). interactive=true solo desde un toque del usuario. */
    async refresh(interactive) {
      if (!account) return false;
      try {
        tok = await request(!!interactive, account.email);
        write(TOKEN_KEY, tok);
        return true;
      } catch (e) {
        console.warn('auth', e.message);
        return false;
      }
    },

    invalidate() { tok = null; write(TOKEN_KEY, null); },

    // Solo olvida la sesión en este equipo (no revoca el permiso: eso desconectaría también tus otros equipos).
    signOut() {
      tok = null; account = null;
      write(TOKEN_KEY, null); write(ACC_KEY, null);
    }
  };
})(window.A = window.A || {});
