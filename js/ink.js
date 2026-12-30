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

  /* Geometría de una forma: rellenos (polígonos, con sombra k) y líneas (ocultas = aristas de atrás).
     Todo ya girado según o.rot (radianes, alrededor del centro del rectángulo x1..y2). */
  function rotFn(o) {
    if (!o.rot) return null;
    const cx = (o.x1 + o.x2) / 2, cy = (o.y1 + o.y2) / 2, c = Math.cos(o.rot), s = Math.sin(o.rot);
    return (p) => [cx + (p[0] - cx) * c - (p[1] - cy) * s, cy + (p[0] - cx) * s + (p[1] - cy) * c];
  }
  function arc(cx, cy, rx, ry, t0, t1) {
    const n = Math.max(12, Math.ceil((Math.abs(t1 - t0) * (rx + ry)) / 6)), pl = [];
    for (let i = 0; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n; pl.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); }
    return pl;
  }
  const SOLIDS = ['rect', 'ellipse', 'tri', 'cube', 'cyl', 'cone'];
  I.SOLIDS = SOLIDS;
  I.shapeGeom = function (o) {
    const x1 = Math.min(o.x1, o.x2), x2 = Math.max(o.x1, o.x2), y1 = Math.min(o.y1, o.y2), y2 = Math.max(o.y1, o.y2);
    const w = x2 - x1, h = y2 - y1, cx = (x1 + x2) / 2;
    const fills = [], lines = [];
    const L = (pl, extra) => lines.push(Object.assign({ pl }, extra || {}));
    switch (o.shape) {
      case 'line': L([[o.x1, o.y1], [o.x2, o.y2]]); break;
      case 'arrow': L([[o.x1, o.y1], [o.x2, o.y2]]); L(arrowHead(o.x1, o.y1, o.x2, o.y2, o.width), { head: true }); break;
      case 'rect': { const p = [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]; fills.push({ poly: p, k: 0 }); L(p); break; }
      case 'tri': { const p = [[cx, y1], [x2, y2], [x1, y2], [cx, y1]]; fills.push({ poly: p, k: 0 }); L(p); break; }
      case 'ellipse': { const p = arc(cx, (y1 + y2) / 2, w / 2, h / 2, 0, Math.PI * 2); fills.push({ poly: p, k: 0 }); L(p); break; }
      case 'axes':
        L([[x1, y1], [x1, y2], [x2, y2]]);
        L(arrowHead(x1, y2, x1, y1, o.width), { head: true });
        L(arrowHead(x1, y2, x2, y2, o.width), { head: true });
        break;
      case 'cube': {
        // prisma en perspectiva caballera: estirándolo se vuelve un paralelepípedo
        const d = Math.min(w, h) * 0.28;
        const A1 = [x1, y1 + d], B = [x2 - d, y1 + d], C = [x2 - d, y2], D = [x1, y2];
        const A2 = [x1 + d, y1], B2 = [x2, y1], C2 = [x2, y2 - d], D2 = [x1 + d, y2 - d];
        fills.push({ poly: [A1, B, C, D, A1], k: 0 }, { poly: [A1, A2, B2, B, A1], k: 0.35 }, { poly: [B, B2, C2, C, B], k: -0.14 });
        L([A1, B, C, D, A1]); L([A1, A2, B2, B]); L([B2, C2, C]);
        L([A2, D2], { hidden: true }); L([D2, C2], { hidden: true }); L([D2, D], { hidden: true });
        break;
      }
      case 'cyl': {
        const rx = w / 2, ry = Math.min(w * 0.18, h / 4), ty = y1 + ry, by = y2 - ry;
        const front = arc(cx, by, rx, ry, Math.PI, 0);
        fills.push({ poly: [[x1, ty], ...front.map((p) => p), [x2, ty], ...arc(cx, ty, rx, ry, 0, Math.PI)], k: 0 });
        fills.push({ poly: arc(cx, ty, rx, ry, 0, Math.PI * 2), k: 0.35 });
        L(arc(cx, ty, rx, ry, 0, Math.PI * 2));
        L([[x1, ty], [x1, by]]); L([[x2, ty], [x2, by]]);
        L(arc(cx, by, rx, ry, 0, Math.PI));
        L(arc(cx, by, rx, ry, Math.PI, Math.PI * 2), { hidden: true });
        break;
      }
      case 'cone': {
        const rx = w / 2, ry = Math.min(w * 0.18, h / 4), by = y2 - ry, apex = [cx, y1];
        fills.push({ poly: [apex, ...arc(cx, by, rx, ry, Math.PI, 0), apex], k: 0 });
        L([[x1, by], apex, [x2, by]]);
        L(arc(cx, by, rx, ry, 0, Math.PI));
        L(arc(cx, by, rx, ry, Math.PI, Math.PI * 2), { hidden: true });
        break;
      }
    }
    const r = rotFn(o);
    if (r) { for (const f of fills) f.poly = f.poly.map(r); for (const l of lines) l.pl = l.pl.map(r); }
    return { fills, lines };
  };
  I.hasFill = (o) => o.type === 'shape' && !!o.fill && o.fill !== 'none' && SOLIDS.includes(o.shape);
  I.hasStroke = (o) => o.stroke && o.stroke !== 'none';
  /* Tono de relleno: k>0 aclara, k<0 oscurece */
  I.shade = function (hex, k) {
    if (!k || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
    const n = parseInt(hex.slice(1), 16), t = k > 0 ? 255 : 0, a = Math.abs(k);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (t - v) * a));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  };

  /* Contornos de una forma como polilíneas [[x,y],...] (para tocar, borrar y calcular el recuadro) */
  I.shapePolylines = function (o, dense) {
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
    const g = I.shapeGeom(o);
    const pls = g.lines.map((l) => densify(l.pl));
    if (!pls.length && g.fills.length) pls.push(densify(g.fills[0].poly));
    return pls;
  };

  /* ================= texto ================= */
  const FONT = '"SN Sans", "Liberation Sans", Arial, Helvetica, sans-serif';
  const LH = 1.25;
  I.TEXT_FONT = FONT; I.TEXT_LH = LH;
  let mctx = null;
  function measure(t, size) {
    if (!mctx) mctx = document.createElement('canvas').getContext('2d');
    mctx.font = size + 'px ' + FONT;
    return mctx.measureText(t).width;
  }
  I.measureText = measure;
  const URL_RE = /(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+\.[^\s<>"]+)/gi;
  function cleanUrl(u) { return u.replace(/[.,;:!?)\]}'"»]+$/, ''); }
  I.urlHref = (u) => (/^https?:\/\//i.test(u) ? u : 'https://' + u);
  function splitLinks(line) {
    const segs = []; let last = 0, m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(line))) {
      const u = cleanUrl(m[0]);
      if (m.index > last) segs.push({ t: line.slice(last, m.index) });
      segs.push({ t: u, url: I.urlHref(u) });
      last = m.index + u.length; URL_RE.lastIndex = last;
    }
    if (last < line.length) segs.push({ t: line.slice(last) });
    return segs.length ? segs : [{ t: '' }];
  }
  function wrapPara(p, size, wrap) {
    if (!wrap || measure(p, size) <= wrap) return [p];
    const out = []; let cur = '';
    const tokens = p.split(/(\s+)/);
    for (const tk of tokens) {
      const test = cur + tk;
      if (measure(test, size) <= wrap || !cur.trim()) {
        if (measure(test, size) > wrap && !cur.trim() && !/^\s+$/.test(tk)) {
          // palabra (o enlace) más larga que el ancho: se corta por letras
          let piece = cur;
          for (const ch of tk) { if (measure(piece + ch, size) > wrap && piece) { out.push(piece); piece = ch; } else piece += ch; }
          cur = piece;
        } else cur = test;
      } else { out.push(cur.replace(/\s+$/, '')); cur = /^\s+$/.test(tk) ? '' : tk; }
    }
    out.push(cur.replace(/\s+$/, ''));
    return out;
  }
  const layoutCache = new Map();
  I.clearTextCache = () => layoutCache.clear();
  I.textLayout = function (o) {
    const key = o.size + '|' + (o.wrap || 0) + '|' + o.text;
    let L = layoutCache.get(key);
    if (L) return L;
    const lines = [];
    for (const para of String(o.text).split('\n')) for (const ln of wrapPara(para, o.size, o.wrap)) lines.push(ln);
    let w = 0;
    const out = lines.map((ln, i) => {
      let x = 0;
      const segs = splitLinks(ln).map((s) => { const sw = measure(s.t, o.size); const r = { ...s, x, w: sw }; x += sw; return r; });
      w = Math.max(w, x);
      return { text: ln, base: o.size * 0.95 + i * o.size * LH, top: i * o.size * LH, segs };
    });
    L = { lines: out, w: Math.max(w, o.size * 0.5), h: Math.max(1, lines.length) * o.size * LH };
    if (layoutCache.size > 400) layoutCache.clear();
    layoutCache.set(key, L);
    return L;
  };
  /* Ajusta el recuadro del texto a su contenido (esquina superior izquierda fija) */
  I.fitText = function (o) {
    const L = I.textLayout(o), x1 = Math.min(o.x1, o.x2), y1 = Math.min(o.y1, o.y2);
    return { ...o, x1, y1, x2: x1 + L.w, y2: y1 + L.h };
  };
  I.hasLink = (o) => o.type === 'text' && I.textLayout(o).lines.some((l) => l.segs.some((s) => s.url));
  I.links = (o) => (o.type === 'text' ? I.textLayout(o).lines.flatMap((l) => l.segs.filter((s) => s.url).map((s) => s.url)) : []);
  /* Enlace bajo el punto (x, y), o null */
  I.linkAt = function (o, x, y) {
    if (o.type !== 'text') return null;
    const r = imgRect(o);
    if (o.rot) { const cx = (r.x1 + r.x2) / 2, cy = (r.y1 + r.y2) / 2, c = Math.cos(-o.rot), s = Math.sin(-o.rot); [x, y] = [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]; }
    const L = I.textLayout(o), pad = o.size * 0.15;
    for (const ln of L.lines) {
      if (y < r.y1 + ln.top - pad || y > r.y1 + ln.top + o.size * LH + pad) continue;
      for (const s of ln.segs) if (s.url && x >= r.x1 + s.x - pad && x <= r.x1 + s.x + s.w + pad) return s.url;
    }
    return null;
  };
  I.LINK_COLOR = '#2563EB';
  I.drawText = function (ctx, o) {
    const L = I.textLayout(o), r = imgRect(o);
    ctx.save();
    if (o.rot) { const cx = (r.x1 + r.x2) / 2, cy = (r.y1 + r.y2) / 2; ctx.translate(cx, cy); ctx.rotate(o.rot); ctx.translate(-cx, -cy); }
    ctx.font = o.size + 'px ' + FONT; ctx.textBaseline = 'alphabetic';
    for (const ln of L.lines) for (const s of ln.segs) {
      if (!s.t) continue;
      ctx.fillStyle = s.url ? I.LINK_COLOR : o.color;
      ctx.fillText(s.t, r.x1 + s.x, r.y1 + ln.base);
      if (s.url) ctx.fillRect(r.x1 + s.x, r.y1 + ln.base + o.size * 0.1, s.w, Math.max(0.6, o.size * 0.06));
    }
    ctx.restore();
  };
  const isBox = (o) => o.type === 'image' || o.type === 'text';
  I.isBox = isBox;

  function imgRect(o) { return { x1: Math.min(o.x1, o.x2), y1: Math.min(o.y1, o.y2), x2: Math.max(o.x1, o.x2), y2: Math.max(o.y1, o.y2) }; }
  I.imgRect = imgRect;
  function imgCorners(o) {
    const r = imgRect(o), p = [[r.x1, r.y1], [r.x2, r.y1], [r.x2, r.y2], [r.x1, r.y2]], f = rotFn(o);
    return f ? p.map(f) : p;
  }
  I.imgCorners = imgCorners;
  I.points = function (o) {
    if (o.type === 'stroke') return o.pts;
    if (isBox(o)) {
      const r = imgRect(o), pts = [], f = rotFn(o);
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) pts.push([r.x1 + ((r.x2 - r.x1) * i) / 6, r.y1 + ((r.y2 - r.y1) * j) / 6]);
      return f ? pts.map(f) : pts;
    }
    const pts = [];
    for (const pl of I.shapePolylines(o, true)) for (const p of pl) pts.push(p);
    return pts;
  };

  I.bbox = function (o) {
    if (isBox(o)) {
      if (!o.rot) return imgRect(o);
      const c = imgCorners(o), xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
      return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
    }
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
    if (isBox(o)) {
      if (!o.rot) return true;
      const r = imgRect(o), cx = (r.x1 + r.x2) / 2, cy = (r.y1 + r.y2) / 2, c = Math.cos(-o.rot), s = Math.sin(-o.rot);
      const lx = cx + (x - cx) * c - (y - cy) * s, ly = cy + (x - cx) * s + (y - cy) * c;
      return lx >= r.x1 - r && lx <= r.x2 + r && ly >= r.y1 - r && ly <= r.y2 + r;
    }
    const rr = r + (o.width || 1) / 2;
    const lines = o.type === 'stroke' ? [o.pts] : I.shapePolylines(o);
    for (const pl of lines) {
      if (pl.length === 1 && Math.hypot(pl[0][0] - x, pl[0][1] - y) <= rr) return true;
      for (let i = 1; i < pl.length; i++) if (distSeg(x, y, pl[i - 1][0], pl[i - 1][1], pl[i][0], pl[i][1]) <= rr) return true;
    }
    if (I.hasFill(o)) for (const f of I.shapeGeom(o).fills) if (pointInPoly(x, y, f.poly)) return true;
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
        const inR = (p) => p[0] >= x1 && p[0] <= x2 && p[1] >= y1 && p[1] <= y2;
        hitIt = sel.full ? pts.every(inR) : pts.some(inR);
      } else if (sel.lasso && sel.lasso.length > 2) {
        const inL = (p) => pointInPoly(p[0], p[1], sel.lasso);
        hitIt = sel.full ? pts.every(inL) : pts.some(inL);
      }
      if (hitIt) ids.add(o.id);
    }
    return ids;
  };

  /* ---------- transformaciones ---------- */
  I.transform = function (o, f) {
    if (o.type === 'stroke') return { ...o, pts: o.pts.map((p) => { const q = f(p[0], p[1]); return [q[0], q[1], p[2]]; }) };
    const a = f(o.x1, o.y1), b = f(o.x2, o.y2);
    if (o.type === 'text') {
      const w0 = Math.abs(o.x2 - o.x1) || 1, h0 = Math.abs(o.y2 - o.y1) || 1;
      const k = Math.sqrt((Math.abs(b[0] - a[0]) * Math.abs(b[1] - a[1])) / (w0 * h0)) || 1;
      if (Math.abs(k - 1) < 1e-6) return { ...o, x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
      const size = Math.max(4, Math.min(300, o.size * k));
      return I.fitText({ ...o, size, wrap: o.wrap ? o.wrap * (size / o.size) : 0, x1: Math.min(a[0], b[0]), y1: Math.min(a[1], b[1]), x2: Math.max(a[0], b[0]), y2: Math.max(a[1], b[1]) });
    }
    return { ...o, x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
  };
  I.move = (o, dx, dy) => I.transform(o, (x, y) => [x + dx, y + dy]);
  I.scale = (o, ax, ay, sx, sy) => {
    const t = I.transform(o, (x, y) => [ax + (x - ax) * sx, ay + (y - ay) * sy]);
    if (t.rot && sx * sy < 0) t.rot = -t.rot;
    return t;
  };
  /* Girar a radianes alrededor de (cx, cy). Trazos y líneas se giran punto por punto;
     las figuras e imágenes guardan el giro en «rot». */
  I.rotate = function (o, cx, cy, a) {
    const c = Math.cos(a), s = Math.sin(a);
    const f = (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
    if (o.type === 'stroke' || (o.type === 'shape' && (o.shape === 'line' || o.shape === 'arrow'))) return I.transform(o, f);
    const mx = (o.x1 + o.x2) / 2, my = (o.y1 + o.y2) / 2, [nx, ny] = f(mx, my);
    let rot = (o.rot || 0) + a;
    rot = Math.atan2(Math.sin(rot), Math.cos(rot));
    const out = { ...o, x1: o.x1 + nx - mx, x2: o.x2 + nx - mx, y1: o.y1 + ny - my, y2: o.y2 + ny - my, rot };
    if (Math.abs(rot) < 1e-4) delete out.rot;
    return out;
  };

  /* ---------- borrado por zona ----------
     Quita la parte de cada trazo que cae dentro del círculo (x,y,r).
     Una forma tocada se convierte en trazos para poder borrarla en parte. */
  I.eraseZone = function (objs, x, y, r, hlOnly) {
    let changed = false;
    const out = [];
    for (const o of objs) {
      if (isBox(o) || (hlOnly && !(o.type === 'stroke' && o.tool === 'hl'))) { out.push(o); continue; }
      if (!I.hit(o, x, y, r)) { out.push(o); continue; }
      changed = true;
      if (o.type === 'shape' && !I.hasStroke(o)) continue; // sin borde: se quita completa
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
    if (o.alpha) ctx.globalAlpha *= o.alpha; // intensidad del resaltador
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
      ctx.strokeStyle = o.color; ctx.lineWidth = o.width; ctx.lineCap = o.cap || 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); smoothPath(ctx, pts); ctx.stroke();
    }
    ctx.restore();
  };

  /* Qué líneas se pintan y con qué guiones (las aristas ocultas solo se ven sin relleno) */
  I.shapeStrokes = function (o, g) {
    const fill = I.hasFill(o), out = [];
    for (const l of g.lines) {
      if (l.hidden && fill) continue;
      const dash = l.hidden ? [o.width * 2 + 2, o.width * 2 + 2] : o.dashed && !l.head ? [o.width * 3 + 2, o.width * 2 + 3] : null;
      out.push({ pl: l.pl, dash, thin: !!l.hidden });
    }
    return out;
  };
  I.drawShape = function (ctx, o) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const g = I.shapeGeom(o);
    if (I.hasFill(o)) for (const f of g.fills) {
      ctx.fillStyle = I.shade(o.fill, f.k); ctx.beginPath();
      f.poly.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath(); ctx.fill();
    }
    if (I.hasStroke(o)) for (const l of I.shapeStrokes(o, g)) {
      ctx.strokeStyle = o.stroke; ctx.lineWidth = l.thin ? Math.max(1, o.width * 0.7) : o.width;
      ctx.setLineDash(l.dash || []);
      ctx.beginPath(); l.pl.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
    }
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
    if (!o.rot) { ctx.drawImage(im, r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1); return; }
    const w = r.x2 - r.x1, h = r.y2 - r.y1;
    ctx.save(); ctx.translate(r.x1 + w / 2, r.y1 + h / 2); ctx.rotate(o.rot);
    ctx.drawImage(im, -w / 2, -h / 2, w, h); ctx.restore();
  };
  /* Las imágenes van debajo de la tinta y del resaltador (como si fueran parte de la hoja) */
  I.renderImages = function (ctx, objs, hideIds) {
    for (const o of objs) if (o.type === 'image' && !(hideIds && hideIds.has(o.id))) I.drawImage(ctx, o);
  };

  I.draw = function (ctx, o) { if (o.type === 'stroke') I.drawStroke(ctx, o); else if (o.type === 'image') I.drawImage(ctx, o); else if (o.type === 'text') I.drawText(ctx, o); else I.drawShape(ctx, o); };

  /* Pinta una página: resaltador en hlCtx (se mezcla con «multiplicar»), el resto en inkCtx.
     Las imágenes solo se pintan aquí si se da imgCtx; si no, usar renderImages antes. */
  I.renderPage = function (hlCtx, inkCtx, objs, hideIds, imgCtx) {
    for (const [o, under] of I.paintOrder(hideIds ? objs.filter((q) => !hideIds.has(q.id)) : objs)) {
      if (o.type === 'image') { if (imgCtx) I.drawImage(imgCtx, o); continue; }
      if (isHl(o)) {
        if (hlCtx) I.drawStroke(hlCtx, o);
        if (inkCtx && under) { // sobre el relleno de las figuras que ya estaban
          inkCtx.save();
          inkCtx.beginPath();
          for (const sh of under) for (const f of I.shapeGeom(sh).fills) {
            let area = 0;
            f.poly.forEach((p, i) => { const q = f.poly[(i + 1) % f.poly.length]; area += p[0] * q[1] - q[0] * p[1]; });
            (area < 0 ? f.poly.slice().reverse() : f.poly).forEach((p, i) => (i ? inkCtx.lineTo(p[0], p[1]) : inkCtx.moveTo(p[0], p[1]))); // mismo sentido: las caras se suman
            inkCtx.closePath();
          }
          inkCtx.clip();
          inkCtx.globalCompositeOperation = 'multiply';
          I.drawStroke(inkCtx, o);
          inkCtx.restore();
        }
      } else if (inkCtx) I.draw(inkCtx, o);
    }
  };
  const isHl = (o) => o.type === 'stroke' && o.tool === 'hl';
  /* Orden en que se pinta (pantalla y PDF). El resaltador va debajo de la tinta y del texto, salvo que
     se haya hecho después de una figura con relleno: entonces va justo encima de ella.
     Devuelve [objeto, figuras que quedan debajo del resaltador o null]. */
  I.paintOrder = function (objs) {
    if (!objs.some(isHl)) return objs.map((o) => [o, null]);
    const first = [], after = new Map(), filled = [];
    for (const o of objs) {
      if (o.type === 'shape' && I.hasFill(o)) { filled.push([o, I.bbox(o)]); continue; }
      if (!isHl(o) || !o.pts.length) continue;
      const b = I.bbox(o), m = o.width / 2;
      const under = filled.filter(([, f]) => b.x1 - m <= f.x2 && b.x2 + m >= f.x1 && b.y1 - m <= f.y2 && b.y2 + m >= f.y1).map((q) => q[0]);
      if (!under.length) { first.push([o, null]); continue; }
      const last = under[under.length - 1].id;
      if (!after.has(last)) after.set(last, []);
      after.get(last).push([o, under]);
    }
    const out = first;
    for (const o of objs) {
      if (!isHl(o)) out.push([o, null]);
      if (after.has(o.id)) out.push(...after.get(o.id));
    }
    return out;
  };
})(window.A = window.A || {});
