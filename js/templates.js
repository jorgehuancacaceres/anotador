/* Anotador — diseños de página. Cada diseño se describe como una lista de primitivas
   (líneas, puntos, textos, imagen) en puntos PDF, origen arriba a la izquierda.
   La misma lista se dibuja en pantalla (canvas) y al exportar (pdf-lib). */
(function (A) {
  'use strict';
  const MM = 72 / 25.4;
  A.PAGE_A4 = { w: 595.28, h: 841.89 };
  A.SPACINGS = { s: 5 * MM, m: 7 * MM, l: 10 * MM };
  A.SPACING_LABELS = [['s', '5 mm'], ['m', '7 mm'], ['l', '1 cm']];
  A.PAPERS = [['#FFFFFF', 'Blanco'], ['#FBF6E9', 'Crema'], ['#EEF5EC', 'Verde suave'], ['#EDF2FA', 'Azul suave']];

  A.TEMPLATES = [
    ['blank', 'En blanco'], ['grid', 'Cuadriculado'], ['lined', 'Rayado'], ['dots', 'Puntos'],
    ['mm', 'Milimetrado'], ['cart', 'Plano cartesiano'], ['ejer', 'Datos y desarrollo'], ['cols', 'Dos columnas']
  ];

  function hLines(out, x1, x2, y0, y1, step, color, w) {
    for (let y = y0; y <= y1 + 0.01; y += step) out.push({ t: 'line', x1, y1: y, x2, y2: y, c: color, w });
  }
  function vLines(out, y1, y2, x0, x1, step, color, w) {
    for (let x = x0; x <= x1 + 0.01; x += step) out.push({ t: 'line', x1: x, y1, x2: x, y2, c: color, w });
  }
  function grid(out, x0, y0, x1, y1, step, color, w) {
    hLines(out, x0, x1, y0, y1, step, color, w);
    vLines(out, y0, y1, x0, x1, step, color, w);
  }

  /* page: {tpl, sp, w, h} -> primitivas (sin el color de fondo) */
  A.templatePrims = function (page) {
    const w = page.w, h = page.h;
    const s = A.SPACINGS[page.sp || 'm'];
    const out = [];
    const tpl = page.tpl || 'blank';
    if (tpl === 'grid') {
      const nx = Math.floor(w / s), ny = Math.floor(h / s);
      const ox = (w - nx * s) / 2, oy = (h - ny * s) / 2;
      grid(out, ox, oy, ox + nx * s, oy + ny * s, s, '#C9D7EE', 0.5);
    } else if (tpl === 'lined') {
      const g = s * 1.25;
      hLines(out, 0, w, g * 4, h - g, g, '#BFD1EA', 0.6);
      out.push({ t: 'line', x1: 64, y1: 0, x2: 64, y2: h, c: '#F87171', w: 0.8 });
    } else if (tpl === 'dots') {
      const nx = Math.floor(w / s), ny = Math.floor(h / s);
      const ox = (w - nx * s) / 2, oy = (h - ny * s) / 2;
      for (let x = ox; x <= ox + nx * s + 0.01; x += s) for (let y = oy; y <= oy + ny * s + 0.01; y += s) out.push({ t: 'dot', x, y, r: 0.9, c: '#8B93A1' });
    } else if (tpl === 'mm') {
      const m = 28.346, x0 = 28.346, y0 = 28.346;
      const nx = Math.floor((w - 2 * x0) / m), ny = Math.floor((h - 2 * y0) / m);
      const x1 = x0 + nx * m, y1 = y0 + ny * m;
      grid(out, x0, y0, x1, y1, MM, '#FAE1E1', 0.25);
      grid(out, x0, y0, x1, y1, 5 * MM, '#F3BDBD', 0.45);
      grid(out, x0, y0, x1, y1, m, '#EFA3A3', 0.8);
    } else if (tpl === 'cart') {
      const nx = Math.floor(w / s), ny = Math.floor(h / s);
      const ox = (w - nx * s) / 2, oy = (h - ny * s) / 2;
      grid(out, ox, oy, ox + nx * s, oy + ny * s, s, '#D3DDEE', 0.5);
      const cx = ox + Math.round(nx / 2) * s, cy = oy + Math.round(ny / 2) * s;
      const ax = '#374151';
      out.push({ t: 'line', x1: ox, y1: cy, x2: ox + nx * s, y2: cy, c: ax, w: 1.2 });
      out.push({ t: 'line', x1: cx, y1: oy, x2: cx, y2: oy + ny * s, c: ax, w: 1.2 });
      const ex = ox + nx * s, ey = oy;
      out.push({ t: 'line', x1: ex, y1: cy, x2: ex - 7, y2: cy - 4, c: ax, w: 1.2 }, { t: 'line', x1: ex, y1: cy, x2: ex - 7, y2: cy + 4, c: ax, w: 1.2 });
      out.push({ t: 'line', x1: cx, y1: ey, x2: cx - 4, y2: ey + 7, c: ax, w: 1.2 }, { t: 'line', x1: cx, y1: ey, x2: cx + 4, y2: ey + 7, c: ax, w: 1.2 });
      out.push({ t: 'text', x: ex - 10, y: cy + 14, s: 10, c: ax, text: 'x' }, { t: 'text', x: cx + 8, y: ey + 10, s: 10, c: ax, text: 'y' });
    } else if (tpl === 'ejer') {
      const m = 28;
      const nx = Math.floor((w - 2 * m) / s), ny = Math.floor((h - 2 * m) / s);
      const x1 = m + nx * s, y1 = m + ny * s;
      grid(out, m, m, x1, y1, s, '#E1E7F1', 0.4);
      const div = m + Math.round(nx * 0.34) * s;
      const head = m + 2 * s;
      out.push({ t: 'line', x1: m, y1: head, x2: x1, y2: head, c: '#6B7280', w: 0.9 });
      out.push({ t: 'line', x1: div, y1: m, x2: div, y2: y1, c: '#6B7280', w: 0.9 });
      out.push({ t: 'text', x: (m + div) / 2, y: m + 1.3 * s, s: 10, c: '#374151', text: 'DATOS', bold: true, center: true });
      out.push({ t: 'text', x: (div + x1) / 2, y: m + 1.3 * s, s: 10, c: '#374151', text: 'DESARROLLO', bold: true, center: true });
    } else if (tpl === 'cols') {
      const g = s * 1.25;
      hLines(out, 28, w - 28, g * 3, h - g, g, '#D3DDEE', 0.5);
      out.push({ t: 'line', x1: w / 2, y1: g * 2, x2: w / 2, y2: h - g, c: '#6B7280', w: 0.8 });
    } else if (tpl.startsWith('custom:')) {
      out.push({ t: 'image', key: tpl.slice(7) });
    }
    return out;
  };

  /* Rectángulo donde cabe una imagen iw×ih dentro de w×h sin deformarla, centrada */
  A.fitRect = function (iw, ih, w, h) {
    if (!iw || !ih) return { x: 0, y: 0, w, h };
    const s = Math.min(w / iw, h / ih);
    const fw = iw * s, fh = ih * s;
    return { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh };
  };

  /* Tamaño A4 de una hoja nueva: horizontal si el diseño propio es horizontal */
  A.tplSize = function (tpl) {
    const img = tpl && tpl.startsWith('custom:') && A.customImages && A.customImages[tpl.slice(7)];
    if (img && img.naturalWidth > img.naturalHeight) return { w: A.PAGE_A4.h, h: A.PAGE_A4.w };
    return { w: A.PAGE_A4.w, h: A.PAGE_A4.h };
  };

  A.templateName = function (tpl) {
    const f = A.TEMPLATES.find((t) => t[0] === tpl);
    if (f) return f[1];
    if (tpl && tpl.startsWith('custom:')) {
      const c = (A.customTemplates || []).find((t) => 'custom:' + t.id === tpl);
      return c ? c.name : 'Diseño propio';
    }
    return 'Página';
  };

  /* Dibuja fondo + primitivas en un contexto 2D ya escalado a puntos PDF */
  A.drawTemplate = function (ctx, page) {
    ctx.fillStyle = page.paper || '#FFFFFF';
    ctx.fillRect(0, 0, page.w, page.h);
    const prims = A.templatePrims(page);
    for (const p of prims) {
      if (p.t === 'line') {
        ctx.strokeStyle = p.c; ctx.lineWidth = p.w; ctx.beginPath(); ctx.moveTo(p.x1, p.y1); ctx.lineTo(p.x2, p.y2); ctx.stroke();
      } else if (p.t === 'dot') {
        ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      } else if (p.t === 'text') {
        ctx.fillStyle = p.c; ctx.font = (p.bold ? 'bold ' : '') + p.s + 'px Helvetica, Arial, sans-serif';
        ctx.textAlign = p.center ? 'center' : 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(p.text, p.x, p.y);
      } else if (p.t === 'image') {
        const img = A.customImages && A.customImages[p.key];
        if (img) { const r = A.fitRect(img.naturalWidth, img.naturalHeight, page.w, page.h); ctx.drawImage(img, r.x, r.y, r.w, r.h); }
      }
    }
  };
})(window.A = window.A || {});
