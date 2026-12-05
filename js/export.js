/* Anotador — exportar a PDF con las anotaciones como vectores (pdf-lib). */
(function (A) {
  'use strict';

  function rgb(hex) {
    const h = (hex || '#000000').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  }

  async function dataUrlBytes(url) {
    const res = await fetch(url);
    return new Uint8Array(await res.arrayBuffer());
  }

  /* doc: documento; srcBytes: PDF original (o null); devuelve Uint8Array */
  A.exportPdf = async function (doc, srcBytes) {
    const L = PDFLib;
    const out = await L.PDFDocument.create();
    out.setTitle(doc.name);
    out.setProducer('Smart Notes');
    let src = null;
    if (srcBytes) src = await L.PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const fontR = await out.embedFont(L.StandardFonts.Helvetica);
    const fontB = await out.embedFont(L.StandardFonts.HelveticaBold);
    const imgCache = {};

    for (const pg of doc.pages) {
      let page;
      if (pg.kind === 'pdf' && src) {
        const [cp] = await out.copyPages(src, [pg.pdfIndex]);
        page = out.addPage(cp);
      } else {
        page = out.addPage([pg.w, pg.h]);
        const H = pg.h;
        page.drawRectangle({ x: 0, y: 0, width: pg.w, height: pg.h, color: rgb(pg.paper || '#FFFFFF') });
        for (const p of A.templatePrims(pg)) {
          if (p.t === 'line') page.drawLine({ start: { x: p.x1, y: H - p.y1 }, end: { x: p.x2, y: H - p.y2 }, thickness: p.w, color: rgb(p.c) });
          else if (p.t === 'dot') page.drawCircle({ x: p.x, y: H - p.y, size: p.r, color: rgb(p.c) });
          else if (p.t === 'text') {
            const f = p.bold ? fontB : fontR;
            const tw = f.widthOfTextAtSize(p.text, p.s);
            page.drawText(p.text, { x: p.center ? p.x - tw / 2 : p.x, y: H - p.y, size: p.s, font: f, color: rgb(p.c) });
          } else if (p.t === 'image') {
            const ct = (A.customTemplates || []).find((t) => t.id === p.key);
            if (ct) {
              if (!imgCache[p.key]) imgCache[p.key] = await out.embedPng(await dataUrlBytes(ct.png));
              const im = imgCache[p.key], r = A.fitRect(im.width, im.height, pg.w, pg.h);
              page.drawImage(im, { x: r.x, y: H - r.y - r.h, width: r.w, height: r.h });
            }
          }
        }
      }
      const objs = doc.ann[pg.id] || [];
      const pics = {};
      for (const o of objs) {
        if (o.type !== 'image' || pics[o.src]) continue;
        try {
          if (!imgCache[o.src]) imgCache[o.src] = /^data:image\/jpe?g/i.test(o.src) ? await out.embedJpg(await dataUrlBytes(o.src)) : await out.embedPng(await dataUrlBytes(o.src));
          pics[o.src] = imgCache[o.src];
        } catch (e) { console.warn('imagen', e); }
      }
      drawAnnotations(page, pg, objs, pics);
    }
    return out.save();
  };

  /* Las anotaciones se guardan en el espacio de la página tal como se ve (y hacia abajo).
     drawSvgPath(x:0, y:alto) las lleva a un espacio «vista con y hacia arriba»;
     la matriz previa convierte ese espacio al del PDF (caja recortada y rotación). */
  function drawAnnotations(page, pg, objs, pics) {
    const L = PDFLib;
    if (!objs.length) return;
    const box = page.getCropBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const W = box.width, H = box.height, ox = box.x, oy = box.y;
    let m;
    if (rot === 90) m = [0, 1, -1, 0, ox + W, oy];
    else if (rot === 180) m = [-1, 0, 0, -1, ox + W, oy + H];
    else if (rot === 270) m = [0, -1, 1, 0, ox, oy + H];
    else m = [1, 0, 0, 1, ox, oy];
    const vh = rot === 90 || rot === 270 ? W : H;
    page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(m[0], m[1], m[2], m[3], m[4], m[5]), L.setLineJoin(L.LineJoinStyle.Round));
    const opt = (extra) => Object.assign({ x: 0, y: vh }, extra);
    // imágenes primero: quedan debajo de la tinta, igual que en el editor
    for (const o of objs) {
      if (o.type !== 'image' || !pics || !pics[o.src]) continue;
      const r = A.ink.imgRect(o);
      if (!o.rot) { page.drawImage(pics[o.src], { x: r.x1, y: vh - r.y2, width: r.x2 - r.x1, height: r.y2 - r.y1 }); continue; }
      const bl = A.ink.imgCorners(o)[3]; // esquina inferior izquierda de la imagen, ya girada
      page.drawImage(pics[o.src], { x: bl[0], y: vh - bl[1], width: r.x2 - r.x1, height: r.y2 - r.y1, rotate: L.degrees((-o.rot * 180) / Math.PI) });
    }
    for (const o of objs) {
      if (o.type === 'image') continue;
      if (o.type === 'stroke') {
        if (!o.pts.length) continue;
        const color = rgb(o.color);
        const blend = o.tool === 'hl' ? L.BlendMode.Multiply : undefined;
        if (o.pts.length === 1) {
          const p = o.pts[0];
          page.drawSvgPath(circleSvg(p[0], p[1], (o.width * (p[2] || 1)) / 2), opt({ color, blendMode: blend }));
        } else if (A.ink.hasPressure(o)) {
          page.drawSvgPath(A.ink.smoothSvg(A.ink.outline(o), true), opt({ color }));
          const a = o.pts[0], b = o.pts[o.pts.length - 1];
          page.drawSvgPath(circleSvg(a[0], a[1], (o.width * (a[2] || 1)) / 2), opt({ color }));
          page.drawSvgPath(circleSvg(b[0], b[1], (o.width * (b[2] || 1)) / 2), opt({ color }));
        } else {
          page.drawSvgPath(A.ink.smoothSvg(o.pts, false), opt({ borderColor: color, borderWidth: o.width, borderLineCap: L.LineCapStyle.Round, blendMode: blend }));
        }
      } else {
        const g = A.ink.shapeGeom(o);
        if (A.ink.hasFill(o)) for (const f of g.fills) page.drawSvgPath(A.ink.polySvg(f.poly, true), opt({ color: rgb(A.ink.shade(o.fill, f.k)) }));
        if (A.ink.hasStroke(o)) {
          const color = rgb(o.stroke);
          for (const l of A.ink.shapeStrokes(o, g)) {
            const dash = l.dash ? { borderDashArray: l.dash } : {};
            page.drawSvgPath(A.ink.polySvg(l.pl, false), opt(Object.assign({ borderColor: color, borderWidth: l.thin ? Math.max(1, o.width * 0.7) : o.width, borderLineCap: L.LineCapStyle.Round }, dash)));
          }
        }
      }
    }
    page.pushOperators(L.popGraphicsState());
  }

  function circleSvg(x, y, r) {
    const k = 0.5523 * r;
    return `M${x - r} ${y}C${x - r} ${y - k} ${x - k} ${y - r} ${x} ${y - r}C${x + k} ${y - r} ${x + r} ${y - k} ${x + r} ${y}C${x + r} ${y + k} ${x + k} ${y + r} ${x} ${y + r}C${x - k} ${y + r} ${x - r} ${y + k} ${x - r} ${y}Z`;
  }
})(window.A = window.A || {});
