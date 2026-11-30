/* Anotador — motor de tinta: dibujo, cajas, selección, borrado y transformaciones.
   Coordenadas en puntos PDF, origen arriba a la izquierda.
   Objetos (inmutables: cada cambio crea un objeto nuevo):
     trazo: {id, type:'stroke', tool:'pen'|'hl', color, width, pts:[[x,y,ancho_rel],...]}
     forma: {id, type:'shape', shape, x1, y1, x2, y2, stroke, fill, width, dashed}
     imagen: {id, type:'image', x1, y1, x2, y2, src (data URL), iw, ih} */
(function (A) {
  'use strict';
  const I = (A.ink = {});

  /* ---------- geometría ---------- */
  function distSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = ax + t * dx, qy = ay + t * dy;
    return Math.hypot(px - qx, py - qy);
  }
  I.distSeg = distSeg;

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  I.pointInPoly = pointInPoly;

  function arrowHead(x1, y1, x2, y2, w) {
    const len = Math.max(8, w * 4 + 5);
    const a = Math.atan2(y2 - y1, x2 - x1);
    return [
      [x2 - len * Math.cos(a - 0.45), y2 - len * Math.sin(a - 0.45)],
      [x2, y2],
      [x2 - len * Math.cos(a + 0.45), y2 - len * Math.sin(a + 0.45)]
    ];
  }

  /* Contornos de una forma como polilíneas [[x,y],...] (para pintar, tocar y exportar) */
  I.shapePolylines = function (o, dense) {
    const x1 = Math.min(o.x1, o.x2), x2 = Math.max(o.x1, o.x2), y1 = Math.min(o.y1, o.y2), y2 = Math.max(o.y1, o.y2);
    const step = dense ? 2 : 0;
    const densify = (pl) => {
      if (!step) return pl;
      const out = [pl[0]];
      for (let i = 1; i < pl.length; i++) {
        const [ax, ay] = pl[i - 1], [bx, by] = pl[i];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
        for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
      }
      return out;
    };
    switch (o.shape) {
      case 'line': return [densify([[o.x1, o.y1], [o.x2, o.y2]])];
      case 'arrow': return [densify([[o.x1, o.y1], [o.x2, o.y2]]), densify(arrowHead(o.x1, o.y1, o.x2, o.y2, o.width))];
      case 'rect': return [densify([[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]])];
      case 'tri': return [densify([[(x1 + x2) / 2, y1], [x2, y2], [x1, y2], [(x1 + x2) / 2, y1]])];
      case 'ellipse': {
        const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = (x2 - x1) / 2, ry = (y2 - y1) / 2;
        const n = Math.max(24, Math.ceil((Math.PI * (rx + ry)) / (dense ? 2 : 6)));
        const pl = [];
        for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI * 2; pl.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); }
        return [pl];
      }
      case 'axes': return [
        densify([[x1, y1], [x1, y2], [x2, y2]]),
        densify(arrowHead(x1, y2, x1, y1, o.width)),
        densify(arrowHead(x1, y2, x2, y2, o.width))
      ];
    }
    return [];
  };

  function imgRect(o) { return { x1: Math.min(o.x1, o.x2), y1: Math.min(o.y1, o.y2), x2: Math.max(o.x1, o.x2), y2: Math.max(o.y1, o.y2) }; }
  I.imgRect = imgRect;
  I.points = function (o) {
    if (o.type === 'stroke') return o.pts;
    if (o.type === 'image') {
      const r = imgRect(o), pts = [];
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) pts.push([r.x1 + ((r.x2 - r.x1) * i) / 6, r.y1 + ((r.y2 - r.y1) * j) / 6]);
      return pts;
    }
    const pts = [];
    for (const pl of I.shapePolylines(o, true)) for (const p of pl) pts.push(p);
    return pts;
  };

  I.bbox = function (o) {
    if (o.type === 'image') return imgRect(o);
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    const pts = o.type === 'stroke' ? o.pts : I.shapePolylines(o).flat();
    for (const p of pts) { if (p[0] < x1) x1 = p[0]; if (p[0] > x2) x2 = p[0]; if (p[1] < y1) y1 = p[1]; if (p[1] > y2) y2 = p[1]; }
    const m = (o.width || 1) / 2;
    return { x1: x1 - m, y1: y1 - m, x2: x2 + m, y2: y2 + m };
  };

  I.unionBox = function (objs) {
    let b = null;
    for (const o of objs) {
      const c = I.bbox(o);
      if (!b) b = { ...c };
      else { b.x1 = Math.min(b.x1, c.x1); b.y1 = Math.min(b.y1, c.y1); b.x2 = Math.max(b.x2, c.x2); b.y2 = Math.max(b.y2, c.y2); }
    }
    return b;
  };

  /* ¿El objeto pasa a menos de r del punto? */
  I.hit = function (o, x, y, r) {
    const b = I.bbox(o);
    if (x < b.x1 - r || x > b.x2 + r || y < b.y1 - r || y > b.y2 + r) return false;
    if (o.type === 'image') return true;
    const rr = r + (o.width || 1) / 2;
    const lines = o.type === 'stroke' ? [o.pts] : I.shapePolylines(o);
    for (const pl of lines) {
      if (pl.length === 1 && Math.hypot(pl[0][0] - x, pl[0][1] - y) <= rr) return true;
      for (let i = 1; i < pl.length; i++) if (distSeg(x, y, pl[i - 1][0], pl[i - 1][1], pl[i][0], pl[i][1]) <= rr) return true;
    }
    if (o.type === 'shape' && o.fill && o.fill !== 'none' && ['rect', 'ellipse', 'tri'].includes(o.shape)) {
      if (pointInPoly(x, y, I.shapePolylines(o)[0])) return true;
    }
    return false;
  };

  /* Selección: objetos con algún punto dentro del rectángulo o del lazo */
  I.selectIn = function (objs, sel) {
    const ids = new Set();
    for (const o of objs) {
      const pts = I.points(o);
      let hitIt = false;
      if (sel.rect) {
        const r = sel.rect;
        const x1 = Math.min(r.x1, r.x2), x2 = Math.max(r.x1, r.x2), y1 = Math.min(r.y1, r.y2), y2 = Math.max(r.y1, r.y2);
        const b = I.bbox(o);
        if (b.x2 < x1 || b.x1 > x2 || b.y2 < y1 || b.y1 > y2) continue;
        for (const p of pts) if (p[0] >= x1 && p[0] <= x2 && p[1] >= y1 && p[1] <= y2) { hitIt = true; break; }
      } else if (sel.lasso && sel.lasso.length > 2) {
        for (const p of pts) if (pointInPoly(p[0], p[1], sel.lasso)) { hitIt = true; break; }
      }
      if (hitIt) ids.add(o.id);
    }
    return ids;
  };

  /* ---------- transformaciones ---------- */
  I.transform = function (o, f) {
    if (o.type === 'stroke') return { ...o, pts: o.pts.map((p) => { const q = f(p[0], p[1]); return [q[0], q[1], p[2]]; }) };
    const a = f(o.x1, o.y1), b = f(o.x2, o.y2);
    return { ...o, x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
  };
  I.move = (o, dx, dy) => I.transform(o, (x, y) => [x + dx, y + dy]);
  I.scale = (o, ax, ay, sx, sy) => I.transform(o, (x, y) => [ax + (x - ax) * sx, ay + (y - ay) * sy]);

  /* ---------- borrado por zona ----------
     Quita la parte de cada trazo que cae dentro del círculo (x,y,r).
     Una forma tocada se convierte en trazos para poder borrarla en parte. */
  I.eraseZone = function (objs, x, y, r, hlOnly) {
    let changed = false;
    const out = [];
    for (const o of objs) {
      if (o.type === 'image' || (hlOnly && !(o.type === 'stroke' && o.tool === 'hl'))) { out.push(o); continue; }
      if (!I.hit(o, x, y, r)) { out.push(o); continue; }
      changed = true;
      let strokes;
      if (o.type === 'stroke') strokes = [o];
      else strokes = I.shapePolylines(o, true).map((pl) => ({ id: A.uid(), type: 'stroke', tool: 'pen', color: o.stroke, width: o.width, pts: pl.map((p) => [p[0], p[1], 1]) }));
      for (const s of strokes) {
        const rr = r + s.width / 2;
        let run = [];
        const flush = () => { if (run.length > 1) out.push({ ...s, id: A.uid(), pts: run }); run = []; };
        const pts = densifyStroke(s.pts, Math.max(1, s.width / 2));
        for (const p of pts) {
          if (Math.hypot(p[0] - x, p[1] - y) <= rr) flush();
          else run.push(p);
        }
        flush();
      }
    }
    return changed ? out : null;
  };

  function densifyStroke(pts, step) {
    if (pts.length < 2) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
      for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]);
      out.push(b);
    }
    return out;
  }

  /* ---------- trazos: suavizado y contorno con presión ---------- */
  function hasPressure(o) {
    if (o.tool === 'hl') return false;
    for (const p of o.pts) if (Math.abs((p[2] || 1) - 1) > 0.05) return true;
    return false;
  }
  I.hasPressure = hasPressure;

  /* Contorno (polígono) de un trazo de ancho variable */
  I.outline = function (o) {
    const pts = o.pts;
    const left = [], right = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      const hw = (o.width * (p[2] || 1)) / 2;
      left.push([p[0] - dy * hw, p[1] + dx * hw]);
      right.push([p[0] + dy * hw, p[1] - dx * hw]);
    }
    return left.concat(right.reverse());
  };

  /* Traza una polilínea suave (curvas por los puntos medios) en ctx */
  function smoothPath(ctx, pts) {
    ctx.moveTo(pts[0][0], pts[0][1]);
    if (pts.length < 3) { for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); return; }
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
  }

  /* SVG de una polilínea suave (para exportar) */
  I.smoothSvg = function (pts, close) {
    const f = (v) => Math.round(v * 100) / 100;
    let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    if (pts.length < 3) { for (let i = 1; i < pts.length; i++) d += 'L' + f(pts[i][0]) + ' ' + f(pts[i][1]); }
    else {
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        d += 'Q' + f(pts[i][0]) + ' ' + f(pts[i][1]) + ' ' + f(mx) + ' ' + f(my);
      }
      const last = pts[pts.length - 1];
      d += 'L' + f(last[0]) + ' ' + f(last[1]);
    }
    return close ? d + 'Z' : d;
  };

  I.polySvg = function (pl, close) {
    const f = (v) => Math.round(v * 100) / 100;
    return pl.map((p, i) => (i ? 'L' : 'M') + f(p[0]) + ' ' + f(p[1])).join('') + (close ? 'Z' : '');
  };

  /* ---------- pintar ---------- */
  I.drawStroke = function (ctx, o) {
    const pts = o.pts;
    if (!pts.length) return;
    ctx.save();
    if (pts.length === 1) {
      ctx.fillStyle = o.color;
      ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], (o.width * (pts[0][2] || 1)) / 2, 0, Math.PI * 2); ctx.fill();
    } else if (hasPressure(o)) {
      ctx.fillStyle = o.color;
      const ol = I.outline(o);
      ctx.beginPath(); smoothPath(ctx, ol); ctx.closePath(); ctx.fill();
      const a = pts[0], b = pts[pts.length - 1];
      ctx.beginPath(); ctx.arc(a[0], a[1], (o.width * (a[2] || 1)) / 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(b[0], b[1], (o.width * (b[2] || 1)) / 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.strokeStyle = o.color; ctx.lineWidth = o.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); smoothPath(ctx, pts); ctx.stroke();
    }
    ctx.restore();
  };

  I.drawShape = function (ctx, o) {
    ctx.save();
    ctx.lineWidth = o.width; ctx.strokeStyle = o.stroke; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (o.dashed) ctx.setLineDash([o.width * 3 + 2, o.width * 2 + 3]);
    const pls = I.shapePolylines(o);
    if (o.fill && o.fill !== 'none' && ['rect', 'ellipse', 'tri'].includes(o.shape)) {
      ctx.fillStyle = o.fill; ctx.beginPath();
      pls[0].forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath(); ctx.fill();
    }
    pls.forEach((pl, k) => {
      if (k > 0) ctx.setLineDash([]);
      ctx.beginPath(); pl.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
    });
    ctx.restore();
  };

  /* Imágenes: se cargan una vez y se avisa (onImageLoad) para volver a pintar */
  const imgCache = new Map();
  I.imageFor = function (src) {
    let im = imgCache.get(src);
    if (!im) {
      im = new Image();
      im.onload = () => { if (I.onImageLoad) I.onImageLoad(); };
      im.src = src; imgCache.set(src, im);
    }
    return im.complete && im.naturalWidth ? im : null;
  };
  I.preloadImages = function (objs) {
    return Promise.all(objs.filter((o) => o.type === 'image').map((o) => new Promise((res) => {
      if (I.imageFor(o.src)) return res();
      const im = imgCache.get(o.src);
      im.addEventListener('load', res, { once: true }); im.addEventListener('error', res, { once: true });
    })));
  };
  I.drawImage = function (ctx, o) {
    const im = I.imageFor(o.src);
    if (!im) return;
    const r = imgRect(o);
    ctx.drawImage(im, r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1);
  };
  /* Las imágenes van debajo de la tinta y del resaltador (como si fueran parte de la hoja) */
  I.renderImages = function (ctx, objs, hideIds) {
    for (const o of objs) if (o.type === 'image' && !(hideIds && hideIds.has(o.id))) I.drawImage(ctx, o);
  };

  I.draw = function (ctx, o) { if (o.type === 'stroke') I.drawStroke(ctx, o); else if (o.type === 'image') I.drawImage(ctx, o); else I.drawShape(ctx, o); };

  /* Pinta una página: resaltador en hlCtx (se mezcla con «multiplicar»), el resto en inkCtx.
     Las imágenes solo se pintan aquí si se da imgCtx; si no, usar renderImages antes. */
  I.renderPage = function (hlCtx, inkCtx, objs, hideIds, imgCtx) {
    for (const o of objs) {
      if (hideIds && hideIds.has(o.id)) continue;
      if (o.type === 'image') { if (imgCtx) I.drawImage(imgCtx, o); continue; }
      if (o.type === 'stroke' && o.tool === 'hl') { if (hlCtx) I.drawStroke(hlCtx, o); }
      else if (inkCtx) I.draw(inkCtx, o);
    }
  };
})(window.A = window.A || {});
