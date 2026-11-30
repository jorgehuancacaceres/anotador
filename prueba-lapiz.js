(function () {
  'use strict';
  const z = document.getElementById('zona');
  const $ = (id) => document.getElementById(id);
  const seen = {};
  let ctx = null, last = null;
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  z.appendChild(cv);
  function fit() { const r = z.getBoundingClientRect(); cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio; ctx = cv.getContext('2d'); ctx.scale(devicePixelRatio, devicePixelRatio); ctx.lineCap = 'round'; }
  fit(); addEventListener('resize', fit);
  function show(e) {
    $('t').textContent = e.pointerType || '(vacío)';
    $('p').textContent = e.pressure.toFixed(3);
    $('wh').textContent = e.width.toFixed(1) + ' × ' + e.height.toFixed(1);
    $('b').textContent = e.buttons;
    $('ti').textContent = (e.tiltX || 0) + ' / ' + (e.tiltY || 0);
    const k = e.pointerType + (e.buttons & 2 ? ' + botón' : '') + (e.buttons & 32 ? ' + borrador' : '');
    seen[k] = (seen[k] || 0) + 1;
    $('seen').textContent = Object.keys(seen).join(', ');
    $('res').textContent = e.pointerType === 'pen' ? '✔ Se detecta como LÁPIZ' : e.pointerType === 'touch' ? '✖ Se detecta como DEDO' : 'Tipo: ' + e.pointerType;
  }
  z.addEventListener('pointerdown', (e) => { e.preventDefault(); show(e); const r = z.getBoundingClientRect(); last = [e.clientX - r.left, e.clientY - r.top]; z.setPointerCapture(e.pointerId); });
  z.addEventListener('pointermove', (e) => {
    if (e.buttons) show(e);
    else if (e.pointerType === 'pen') { $('hv').textContent = 'sí (botones ' + e.buttons + ')'; }
    if (!last || !e.buttons) return;
    const r = z.getBoundingClientRect(); const p = [e.clientX - r.left, e.clientY - r.top];
    ctx.strokeStyle = e.pointerType === 'pen' ? '#1D4ED8' : '#DC2626';
    ctx.lineWidth = 1 + 4 * (e.pressure || 0.5);
    ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p;
  });
  z.addEventListener('contextmenu', (e) => { e.preventDefault(); seen['menú contextual'] = 1; $('seen').textContent = Object.keys(seen).join(', '); });
  z.addEventListener('pointerup', () => { last = null; });
  $('ua').textContent = navigator.userAgent;
})();
