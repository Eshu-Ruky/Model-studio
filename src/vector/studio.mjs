// Interactive Vector & Embroidery Stitch Studio for Cap Studio.
// Zero dependencies — mounts inside #vectorOverlay in src/editor.html.

import {traceImageData, polygonToSvgPath, simplifyClosedPolygon} from './tracer.mjs';
import {
  buildStitchPlan,
  renderStitchPlanToCanvas,
  exportDST,
  exportPES,
  exportEXP,
  exportJEF,
  parseDST,
  parsePES,
  matchThreadInfo,
  layerToPolygons,
  offsetRing,
} from './stitch.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CANVAS_W = 512;
const CANVAS_H = 512;
const THREAD_SWATCHES = [
  '#ffffff', '#111315', '#c81d25', '#1c2538', '#1f5940',
  '#e5b82e', '#ff5500', '#06b6d4', '#0ea5e9', '#a855f7',
];

function uid(prefix = 'layer') {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function defaultStitch(mode = 'tatami', angle = 45) {
  return {
    mode,
    angle,
    density: 4.5,
    stitchLength: 4.0,
    satinWidth: 3.5,
    sheen: 'rayon',
    underlay: 'none',
    pullComp: 0.2,
    insetMm: 0,
    roundCornersMm: 0,
    featherMm: 0,
    handStitch: 0,
    splitSatin: true,
    splitMaxMm: 7.0,
  };
}

function cloneLayers(layers) {
  return JSON.parse(JSON.stringify(layers));
}

function escXml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function layerBounds(layer) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const add = (x, y) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  if (layer.type === 'stitches' && Array.isArray(layer.runs)) {
    for (const r of layer.runs) for (const [x, y] of r) add(x, y);
  } else if (layer.type === 'satin_block' && Array.isArray(layer.leftRail) && Array.isArray(layer.rightRail)) {
    for (const [x, y] of layer.leftRail) add(x, y);
    for (const [x, y] of layer.rightRail) add(x, y);
  } else if (Array.isArray(layer.loops) && layer.loops.length) {
    for (const l of layer.loops) for (const [x, y] of l) add(x, y);
  } else if (layer.type === 'rect') {
    add(layer.x, layer.y); add(layer.x + layer.w, layer.y + layer.h);
  } else if (layer.type === 'ellipse') {
    add(layer.cx - layer.rx, layer.cy - layer.ry); add(layer.cx + layer.rx, layer.cy + layer.ry);
  } else if (layer.type === 'star') {
    add(layer.cx - layer.outerR, layer.cy - layer.outerR); add(layer.cx + layer.outerR, layer.cy + layer.outerR);
  } else if (layer.type === 'shield') {
    add(layer.cx - layer.w * 0.5, layer.cy - layer.h * 0.52); add(layer.cx + layer.w * 0.5, layer.cy + layer.h * 0.5);
  } else if (layer.type === 'text') {
    const w = Math.max(40, (layer.text || 'CAP').length * (layer.fontSize || 48) * 0.62);
    const h = (layer.fontSize || 48) * 1.1;
    add((layer.cx ?? 256) - w * 0.5, (layer.cy ?? 256) - h * 0.5);
    add((layer.cx ?? 256) + w * 0.5, (layer.cy ?? 256) + h * 0.5);
  } else if (Array.isArray(layer.points) && layer.points.length) {
    for (const [x, y] of layer.points) add(x, y);
  }
  if (!Number.isFinite(minX)) return {x: 156, y: 156, w: 200, h: 200, cx: 256, cy: 256};
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
  const w = Math.max(8, (maxX - minX) * Math.abs(layer.scaleX ?? 1));
  const h = Math.max(8, (maxY - minY) * Math.abs(layer.scaleY ?? 1));
  const tcx = cx + (layer.tx || 0), tcy = cy + (layer.ty || 0);
  return {x: tcx - w * 0.5, y: tcy - h * 0.5, w, h, cx: tcx, cy: tcy, rawCx: cx, rawCy: cy};
}

function layerTransformAttr(layer) {
  const tx = layer.tx || 0, ty = layer.ty || 0;
  const sx = layer.scaleX ?? 1, sy = layer.scaleY ?? 1;
  const rot = layer.rotation || 0;
  if (tx === 0 && ty === 0 && sx === 1 && sy === 1 && rot === 0) return '';
  const b = layerBounds({...layer, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0});
  return `translate(${(b.cx + tx).toFixed(2)} ${(b.cy + ty).toFixed(2)}) rotate(${rot.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(${(-b.cx).toFixed(2)} ${(-b.cy).toFixed(2)})`;
}

function layerToSvgElementString(layer) {
  if (layer.visible === false) return '';
  const tf = layerTransformAttr(layer);
  const tfAttr = tf ? ` transform="${tf}"` : '';
  const opAttr = (layer.opacity ?? 1) < 1 ? ` opacity="${layer.opacity}"` : '';
  const fill = layer.fill || 'none';
  const stroke = layer.stroke || 'none';
  const sw = layer.strokeWidth || 0;
  const common = `fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"${opAttr}${tfAttr}`;

  if (layer.type === 'rect') {
    return `<rect x="${layer.x}" y="${layer.y}" width="${layer.w}" height="${layer.h}" rx="${layer.rx || 0}" ${common}/>`;
  }
  if (layer.type === 'ellipse') {
    return `<ellipse cx="${layer.cx}" cy="${layer.cy}" rx="${layer.rx}" ry="${layer.ry}" ${common}/>`;
  }
  if (layer.type === 'star') {
    const pts = [];
    for (let i = 0; i < (layer.spikes || 5) * 2; i++) {
      const r = i % 2 === 0 ? (layer.outerR || 75) : (layer.innerR || 32);
      const a = (i / ((layer.spikes || 5) * 2)) * Math.PI * 2 - Math.PI / 2;
      pts.push(`${(layer.cx + Math.cos(a) * r).toFixed(2)},${(layer.cy + Math.sin(a) * r).toFixed(2)}`);
    }
    return `<polygon points="${pts.join(' ')}" ${common}/>`;
  }
  if (layer.type === 'shield') {
    const cx = layer.cx ?? 256, cy = layer.cy ?? 256, w = layer.w ?? 120, h = layer.h ?? 140;
    const d = `M ${(cx - w * 0.5).toFixed(1)} ${(cy - h * 0.45).toFixed(1)} Q ${cx} ${(cy - h * 0.56).toFixed(1)} ${(cx + w * 0.5).toFixed(1)} ${(cy - h * 0.45).toFixed(1)} L ${(cx + w * 0.46).toFixed(1)} ${(cy + h * 0.08).toFixed(1)} Q ${(cx + w * 0.28).toFixed(1)} ${(cy + h * 0.36).toFixed(1)} ${cx} ${(cy + h * 0.5).toFixed(1)} Q ${(cx - w * 0.28).toFixed(1)} ${(cy + h * 0.36).toFixed(1)} ${(cx - w * 0.46).toFixed(1)} ${(cy + h * 0.08).toFixed(1)} Z`;
    return `<path d="${d}" ${common}/>`;
  }
  if (layer.type === 'text') {
    const fs = layer.fontSize || 52;
    const ff = escXml(layer.fontFamily || 'Oswald, sans-serif');
    const fw = String(layer.fontWeight || (layer.bold ? 800 : 600));
    const fst = layer.italic ? 'italic' : 'normal';
    const ls = layer.letterSpacing || 2;
    const txt = escXml(layer.text || 'CAP STUDIO');
    const boostPx = Math.max(0, Number(layer.thicknessBoostMm || 0) * 3.2);
    const extraStroke = (boostPx > 0.2 && (!layer.stroke || layer.stroke === 'none'))
      ? ` stroke="${escXml(layer.fill && layer.fill !== 'none' ? layer.fill : '#ffffff')}" stroke-width="${boostPx.toFixed(2)}" paint-order="stroke fill"`
      : '';
    const curve = layer.curve || 0;
    const cx = layer.cx ?? layer.x ?? 256, cy = layer.cy ?? layer.y ?? 256;
    if (Math.abs(curve) >= 5) {
      const pid = `arc_${layer.id}`;
      const r = Math.max(70, 340 - Math.abs(curve) * 2.4);
      const sweep = curve > 0 ? 1 : 0;
      const yOff = curve > 0 ? r * 0.35 : -r * 0.35;
      const d = `M ${(cx - r).toFixed(1)} ${(cy + yOff).toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweep} ${(cx + r).toFixed(1)} ${(cy + yOff).toFixed(1)}`;
      return `<g${tfAttr}><defs><path id="${pid}" d="${d}"/></defs><text font-family="${ff}" font-size="${fs}" font-weight="${fw}" font-style="${fst}" letter-spacing="${ls}" text-anchor="middle" ${common.replace(tfAttr, '')}${extraStroke}><textPath href="#${pid}" startOffset="50%">${txt}</textPath></text></g>`;
    }
    return `<text x="${cx}" y="${cy + fs * 0.34}" font-family="${ff}" font-size="${fs}" font-weight="${fw}" font-style="${fst}" letter-spacing="${ls}" text-anchor="middle" ${common}${extraStroke}>${txt}</text>`;
  }
  if (layer.type === 'satin_block' && Array.isArray(layer.leftRail) && Array.isArray(layer.rightRail)) {
    const poly = [...layer.leftRail, ...[...layer.rightRail].reverse()];
    if (poly.length >= 3) {
      const pts = poly.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      return `<polygon points="${pts}" ${common}/>`;
    }
  }
  if (layer.type === 'path') {
    const d = layer.d || (Array.isArray(layer.loops) ? layer.loops.map(l => polygonToSvgPath(l, layer.smoothness ?? 0.45)).join(' ') : '');
    const rule = layer.loops && layer.loops.length > 1 ? ' fill-rule="evenodd"' : '';
    return `<path d="${d}"${rule} ${common}/>`;
  }
  return '';
}

export function buildStandaloneSvg(layers, width = CANVAS_W, height = CANVAS_H) {
  const body = layers.map(layerToSvgElementString).filter(Boolean).join('\n  ');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">\n  ${body}\n</svg>\n`;
}

export function serializeVectorProject(layers, hoopMm = 70) {
  return JSON.stringify({
    version: 1,
    app: 'cap-studio-vector',
    hoopMm: Math.max(30, Number(hoopMm) || 70),
    layers: cloneLayers(Array.isArray(layers) ? layers : []),
  }, null, 2);
}

/** What an Ink/Stitch render depends on. When it differs from the key kept with a render,
 *  the drawing has changed since and that render's files are out of date. */
export function inkRenderKey(layers, {hoopMm = 70, embroideryStyle = 'puff', capStyle = 'structured'} = {}) {
  const drawn = (Array.isArray(layers) ? layers : [])
    .filter(l => l.visible !== false)
    .map(({name, locked, visible, ...rest}) => rest);
  return JSON.stringify([hoopMm, embroideryStyle, capStyle, drawn]);
}

export function parseVectorProject(jsonText) {
  const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  if (!parsed || !Array.isArray(parsed.layers)) throw new Error('Invalid Cap Studio vector project file');
  const layers = parsed.layers.filter(l => l && typeof l === 'object' && typeof l.type === 'string');
  const hoopMm = Math.max(30, Math.min(200, Number(parsed.hoopMm) || 70));
  return {hoopMm, layers};
}

function parseHexRgb(hex) {
  if (!hex || typeof hex !== 'string') return null;
  let h = hex.trim().toLowerCase();
  if (h.startsWith('#')) h = h.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-f]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbDist(a, b) {
  if (!a || !b) return 999;
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function bboxOfLoops(loops) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pts of loops) {
    for (const [x, y] of pts) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  return {x0, y0, x1, y1};
}

function bboxesOverlap(a, b) {
  return !(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0);
}

/**
 * Split a compound SVG path `d` string into independent absolute-start subpaths,
 * preserving holes (`M...Z M...Z` and VTracer's relative `M...Zm...Z` syntax).
 */
export function splitSvgSubpaths(d, getEndPoint = null) {
  if (!d || typeof d !== 'string') return [];
  const raw = d.trim();
  if (!raw) return [];
  const starts = [];
  const re = /[Mm]/g;
  let m;
  while ((m = re.exec(raw)) !== null) starts.push(m.index);
  if (starts.length <= 1) return [raw];

  const numRe = /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
  const out = [];
  let prevStart = [0, 0];
  let prevEnd = [0, 0];

  for (let i = 0; i < starts.length; i++) {
    const seg = raw.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : raw.length).trim();
    if (!seg) continue;
    const cmd = seg[0];
    const rest = seg.slice(1);
    const nm = numRe.exec(rest);
    if (!nm) {
      out.push(seg);
      continue;
    }
    const xVal = parseFloat(nm[1]);
    const yVal = parseFloat(nm[2]);
    const afterPair = rest.slice(nm[0].length);
    let absX = xVal;
    let absY = yVal;
    let normalized = seg;

    if (cmd === 'm' && i > 0) {
      absX = prevEnd[0] + xVal;
      absY = prevEnd[1] + yVal;
      const tail = afterPair.trim();
      const needsL = tail.length > 0 && /^[+-.\d]/.test(tail);
      normalized = `M${Number(absX.toFixed(3))},${Number(absY.toFixed(3))}${needsL ? 'l' + tail : afterPair}`;
    } else if (cmd === 'm' && i === 0) {
      const tail = afterPair.trim();
      const needsL = tail.length > 0 && /^[+-.\d]/.test(tail);
      normalized = `M${Number(absX.toFixed(3))},${Number(absY.toFixed(3))}${needsL ? 'l' + tail : afterPair}`;
    }

    out.push(normalized);
    prevStart = [absX, absY];
    if (/[Zz]\s*$/.test(normalized)) {
      prevEnd = prevStart;
    } else if (typeof getEndPoint === 'function') {
      const pt = getEndPoint(normalized);
      prevEnd = pt ? [pt.x, pt.y] : prevStart;
    } else {
      prevEnd = prevStart;
    }
  }
  return out;
}

function getElementTranslate(el, rootSvg) {
  let tx = 0, ty = 0;
  let cur = el;
  while (cur && cur !== rootSvg) {
    const tf = cur.getAttribute?.('transform') || '';
    const m = /translate\(\s*([+-]?[\d.]+)(?:[\s,]+([+-]?[\d.]+))?\s*\)/i.exec(tf);
    if (m) {
      tx += parseFloat(m[1]) || 0;
      ty += parseFloat(m[2]) || 0;
    }
    cur = cur.parentNode;
  }
  return [tx, ty];
}

/**
 * Parse an uploaded or sidecar SVG string into editable Vector Studio layers.
 */
export function parseSvgToLayers(svgText) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return [];
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const vw = vb.length === 4 && vb[2] > 0 ? vb[2] : (parseFloat(svg.getAttribute('width')) || CANVAS_W);
  const vh = vb.length === 4 && vb[3] > 0 ? vb[3] : (parseFloat(svg.getAttribute('height')) || CANVAS_H);
  const scale = Math.min((CANVAS_W * 0.85) / vw, (CANVAS_H * 0.85) / vh);
  const ox = (CANVAS_W - vw * scale) * 0.5 - (vb[0] || 0) * scale;
  const oy = (CANVAS_H - vh * scale) * 0.5 - (vb[1] || 0) * scale;

  const rawLayers = [];
  let idx = 1;
  const els = [...svg.querySelectorAll('path,rect,circle,ellipse,polygon,polyline')];
  for (const el of els) {
    const fillAttr = el.getAttribute('fill');
    const fill = fillAttr && fillAttr !== 'none' ? fillAttr : (fillAttr === 'none' ? 'none' : '#ffffff');
    const stroke = el.getAttribute('stroke') || 'none';
    const sw = parseFloat(el.getAttribute('stroke-width')) || 0;
    const tag = el.tagName.toLowerCase();
    const [etx, ety] = getElementTranslate(el, svg);
    if (tag === 'rect') {
      rawLayers.push({
        id: uid('svg'), name: `Rect ${idx++}`, type: 'rect',
        x: ((parseFloat(el.getAttribute('x')) || 0) + etx) * scale + ox,
        y: ((parseFloat(el.getAttribute('y')) || 0) + ety) * scale + oy,
        w: (parseFloat(el.getAttribute('width')) || 80) * scale,
        h: (parseFloat(el.getAttribute('height')) || 80) * scale,
        rx: (parseFloat(el.getAttribute('rx')) || 0) * scale,
        fill, stroke, strokeWidth: sw * scale, opacity: 1, visible: true, locked: false,
        tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami', (idx * 35) % 180),
      });
    } else if (tag === 'circle' || tag === 'ellipse') {
      const rx = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'rx')) || 40;
      const ry = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'ry')) || rx;
      rawLayers.push({
        id: uid('svg'), name: `Ellipse ${idx++}`, type: 'ellipse',
        cx: ((parseFloat(el.getAttribute('cx')) || 0) + etx) * scale + ox,
        cy: ((parseFloat(el.getAttribute('cy')) || 0) + ety) * scale + oy,
        rx: rx * scale, ry: ry * scale,
        fill, stroke, strokeWidth: sw * scale, opacity: 1, visible: true, locked: false,
        tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami', (idx * 35) % 180),
      });
    } else if (tag === 'polygon' || tag === 'polyline') {
      const nums = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const pts = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([(nums[i] + etx) * scale + ox, (nums[i + 1] + ety) * scale + oy]);
      if (pts.length >= 2) {
        rawLayers.push({
          id: uid('svg'), name: `Polygon ${idx++}`, type: 'path',
          loops: [pts], d: polygonToSvgPath(pts, 0), closed: tag === 'polygon',
          fill: tag === 'polygon' ? fill : 'none', stroke, strokeWidth: sw * scale, opacity: 1, visible: true, locked: false,
          tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch(tag === 'polygon' ? 'tatami' : 'running', (idx * 35) % 180),
        });
      }
    } else if (tag === 'path') {
      const d = el.getAttribute('d');
      if (!d) continue;
      if (fill === 'none' && (stroke === 'none' || sw <= 0)) continue;
      const getEnd = segD => {
        try {
          const t = document.createElementNS(SVG_NS, 'path');
          t.setAttribute('d', segD);
          const len = t.getTotalLength();
          return len > 0 ? t.getPointAtLength(len) : null;
        } catch { return null; }
      };
      const subpaths = splitSvgSubpaths(d, getEnd);
      const loops = [];
      for (const sub of subpaths) {
        try {
          const tmp = document.createElementNS(SVG_NS, 'path');
          tmp.setAttribute('d', sub);
          const total = tmp.getTotalLength();
          if (!Number.isFinite(total) || total < 2) continue;
          const steps = Math.min(120, Math.max(12, Math.round(total / 6)));
          const pts = [];
          for (let i = 0; i < steps; i++) {
            const p = tmp.getPointAtLength((i / steps) * total);
            pts.push([Number(((p.x + etx) * scale + ox).toFixed(2)), Number(((p.y + ety) * scale + oy).toFixed(2))]);
          }
          if (pts.length >= 3) {
            const bb = bboxOfLoops([pts]);
            if (Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) >= 1.0) loops.push(pts);
          }
        } catch {}
      }
      if (!loops.length) continue;
      rawLayers.push({
        id: uid('svg'), name: `Layer ${idx++}`, type: 'path',
        loops,
        d: loops.map(pts => polygonToSvgPath(pts, 0.35)).join(' '),
        fill, stroke, strokeWidth: sw * scale, opacity: 1, visible: true, locked: false,
        tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami', (idx * 35) % 180),
      });
    }
  }

  // Group consecutive non-overlapping same/near-colour path elements for cleaner VTracer thread layers
  if (rawLayers.length <= 14) return rawLayers;
  const merged = [];
  for (const layer of rawLayers) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.type === 'path' && layer.type === 'path' &&
      prev.stroke === 'none' && layer.stroke === 'none' &&
      prev.loops.length > 0 && layer.loops.length > 0 &&
      rgbDist(parseHexRgb(prev.fill), parseHexRgb(layer.fill)) <= 16 &&
      !bboxesOverlap(bboxOfLoops(prev.loops), bboxOfLoops(layer.loops))
    ) {
      prev.loops = prev.loops.concat(layer.loops);
      prev.d = prev.loops.map(pts => polygonToSvgPath(pts, 0.35)).join(' ');
    } else {
      merged.push(layer);
    }
  }
  merged.forEach((l, i) => { l.name = `Thread ${i + 1}`; });
  return merged;
}

/**
 * Mount the full Vector & Stitch Studio inside `container`.
 * callbacks: { onClose, onApplyToCap(dataUrl, slot, label), getActiveCapLogoUrl(), toast(msg) }
 */
export function mountVectorStudio(container, callbacks = {}) {
  const toast = callbacks.toast || (() => {});

  // Starter crest so the user immediately sees an editable vector + stitch patch on first open
  const starterLayers = [
    {
      id: 'starter_shield', name: 'Crest Shield', type: 'shield',
      cx: 256, cy: 256, w: 260, h: 290,
      fill: '#1c2538', stroke: '#c8ff00', strokeWidth: 8, opacity: 1, visible: true, locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: defaultStitch('tatami_satin', 45),
    },
    {
      id: 'starter_star', name: 'Center Star', type: 'star',
      cx: 256, cy: 222, outerR: 64, innerR: 28, spikes: 5,
      fill: '#c8ff00', stroke: '#141518', strokeWidth: 3, opacity: 1, visible: true, locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: defaultStitch('tatami', 135),
    },
    {
      id: 'starter_text', name: 'Crest Text', type: 'text',
      cx: 256, cy: 310, text: 'CAP STUDIO', fontSize: 32, fontFamily: 'Barlow Condensed, sans-serif',
      bold: true, italic: false, letterSpacing: 3, curve: 0,
      fill: '#ffffff', stroke: 'none', strokeWidth: 0, opacity: 1, visible: true, locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: defaultStitch('satin', 0),
    },
  ];

  const AUTOSAVE_KEY = 'capStudio.vector.autosave.v1';
  let initialLayers = cloneLayers(starterLayers);
  let initialHoop = 70;
  try {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (saved) {
      const parsed = parseVectorProject(saved);
      if (parsed.layers.length) { initialLayers = parsed.layers; initialHoop = parsed.hoopMm; }
    }
  } catch {}

  const INKSTITCH_API_KEY = 'cap-studio-inkstitch-api-v1';
  const DEFAULT_INKSTITCH_API = 'https://api.voidhats.com';
  const FALLBACK_INKSTITCH_API = 'https://cap-studio-inkstitch-v4uffzwtza-ue.a.run.app';
  const inkFetch = async (apiUrl, path, init) => {
    try {
      return await fetch(`${apiUrl}${path}`, init);
    } catch (err) {
      if (apiUrl === DEFAULT_INKSTITCH_API && FALLBACK_INKSTITCH_API) {
        return await fetch(`${FALLBACK_INKSTITCH_API}${path}`, init);
      }
      throw err;
    }
  };
  const STUDIO_FONTS = [
    {id: 'archivo-black', family: 'Archivo Black, sans-serif', label: 'Archivo Black — Bold Block ★', variable: false, weights: [400], defaultWeight: 400},
    {id: 'alfa-slab-one', family: 'Alfa Slab One, serif', label: 'Alfa Slab One — Bold Slab ★', variable: false, weights: [400], defaultWeight: 400},
    {id: 'bungee', family: 'Bungee, sans-serif', label: 'Bungee — Bold Block ★', variable: false, weights: [400], defaultWeight: 400},
    {id: 'anton', family: 'Anton, sans-serif', label: 'Anton — Condensed Block ★', variable: false, weights: [400], defaultWeight: 400},
    {id: 'oswald', family: 'Oswald, sans-serif', label: 'Oswald — Condensed (Variable) ★', variable: true, weights: [300, 400, 500, 600, 700], defaultWeight: 700},
    {id: 'playfair-display', family: 'Playfair Display, serif', label: 'Playfair Display — Serif (Variable)', variable: true, weights: [400, 500, 600, 700, 800, 900], defaultWeight: 700},
    {id: 'dancing-script', family: 'Dancing Script, cursive', label: 'Dancing Script — Brush (Variable)', variable: true, weights: [400, 500, 600, 700], defaultWeight: 700},
    {id: 'plus-jakarta-sans', family: 'Plus Jakarta Sans, sans-serif', label: 'Plus Jakarta Sans — Modern (Variable) ★', variable: true, weights: [400, 500, 600, 700, 800], defaultWeight: 800},
    {id: 'graduate', family: 'Graduate, serif', label: 'Graduate — Collegiate', variable: false, weights: [400], defaultWeight: 400},
    {id: 'lobster', family: 'Lobster, cursive', label: 'Lobster — Retro Script', variable: false, weights: [400], defaultWeight: 400},
    {id: 'pacifico', family: 'Pacifico, cursive', label: 'Pacifico — Script', variable: false, weights: [400], defaultWeight: 400},
  ];
  const findStudioFont = familyOrId => {
    const low = String(familyOrId || '').toLowerCase();
    return STUDIO_FONTS.find(f => f.id === low || f.family.toLowerCase() === low || low.includes(f.family.split(',')[0].toLowerCase())) || STUDIO_FONTS[0];
  };
  let savedInkApi = DEFAULT_INKSTITCH_API;
  try { savedInkApi = localStorage.getItem(INKSTITCH_API_KEY) || DEFAULT_INKSTITCH_API; } catch {}

  const state = {
    layers: initialLayers,
    selectedId: initialLayers[0]?.id || null,
    tool: 'select', // select | node | pen | brush | rect | ellipse | star | shield | text
    viewMode: 'split', // vector | stitch | split
    embroideryStyle: 'puff', // puff | flat (caps almost always use 3D Puff by default)
    zoom: 1,
    showGrid: true,
    history: [],
    future: [],
    sourceImage: null, // { dataUrl, width, height, name }
    traceOpts: {colorCount: 6, smoothness: 0.65, simplify: 0.75, minArea: 10, removeBg: true, bgTolerance: 28},
    applySlot: 'front',
    hoopMm: initialHoop, // 70mm standard New Era front crown embroidery width (55mm side, 95mm oversized)
    unit: 'mm', // mm | in
    simPlaying: false,
    simFrac: 1,
    simSpeed: 1, // 1 | 4 | 10
    simRaf: 0,
    showJumps: false,
    showNeedlePoints: false,
    showHoop: false,
    centerOutCap: true, // Cap-driver center-out sew order optimization
    copiedStitch: null,
    measureLine: null, // [[x0,y0],[x1,y1]]
    satinBlockPts: [], // alternating [L0, R0, L1, R1, ...]
    layerSearch: '',
    layerFilter: 'all', // all | fills | outlines
    penPts: [],
    brushPts: [],
    stitchPlan: null,
    inkstitchApiUrl: savedInkApi,
    inkstitchKey: '', // inkRenderKey of the drawing inkstitchResult was made from
    inkstitchResult: null, // { preview_png, stitch_sim_png, stats, warnings, files }
    showInkRender: false,
  };

  container.innerHTML = `
  <div class="vs-shell">
    <div class="vs-topbar">
      <div class="vs-top-left">
        <span class="vs-title">EMBROIDERY STUDIO</span>
        <div class="vs-seg vs-cap-slots" id="vsCapSlots" role="group" aria-label="Switch cap patch slot">
          <button type="button" data-cap-slot="front" aria-pressed="true" title="Load Front cap patch">Front<i class="vs-slot-dot" hidden></i></button>
          <button type="button" data-cap-slot="side" aria-pressed="false" title="Load Side cap patch">Side<i class="vs-slot-dot" hidden></i></button>
          <button type="button" data-cap-slot="back" aria-pressed="false" title="Load Back cap patch">Back<i class="vs-slot-dot" hidden></i></button>
        </div>
        <label class="btn vs-btn" title="Upload PNG, JPG, WebP, SVG, .DST, .PES, or .JSON project">
          <input type="file" id="vsFileIn" accept="image/png,image/jpeg,image/webp,image/bmp,image/svg+xml,.svg,.json,.dst,.pes,application/json" hidden>
          Upload
        </label>
        <button type="button" class="btn vs-btn" id="vsPullLogo" title="Reload the active slot logo from Cap Studio">Reload</button>
        <button type="button" class="btn vs-btn" id="vsNewBtn" title="Clear canvas to start a blank patch">New</button>
      </div>
      <div class="vs-top-mid">
        <div class="vs-seg" role="group" aria-label="View mode">
          <button type="button" data-view="vector">Vector</button>
          <button type="button" data-view="split" aria-pressed="true">Split</button>
          <button type="button" data-view="stitch">Stitch</button>
        </div>
        <div class="vs-seg" role="group" aria-label="Embroidery relief style">
          <button type="button" data-emb-style="flat" aria-pressed="false" title="Flat stitched embroidery patch">Flat</button>
          <button type="button" data-emb-style="puff" aria-pressed="true" title="Raised 3D Puff Foam embroidery">3D Puff</button>
        </div>
        <div class="vs-ink-bar">
          <button type="button" class="btn vs-btn vs-ink-btn" id="vsInkRender" title="Render realistic stitch preview and machine files via your hosted cli-anything-inkstitch CLI">⚡ Ink/Stitch</button>
          <button type="button" class="btn vs-icon-btn" id="vsInkCfg" title="Configure hosted Ink/Stitch CLI API URL">⚙</button>
          <span class="vs-ink-pill" id="vsInkStatus" title="Ink/Stitch CLI status">${savedInkApi ? 'CLI READY' : 'LITE ENGINE'}</span>
        </div>
        <div class="vs-mini-group">
          <button type="button" class="btn vs-icon-btn" id="vsUndo" title="Undo (Ctrl+Z)" disabled>↶</button>
          <button type="button" class="btn vs-icon-btn" id="vsRedo" title="Redo (Ctrl+Shift+Z)" disabled>↷</button>
          <button type="button" class="btn vs-icon-btn" id="vsGridBtn" title="Toggle grid" aria-pressed="true">#</button>
          <button type="button" class="btn vs-icon-btn" id="vsZoomOut" title="Zoom out">−</button>
          <span class="vs-zoom-lbl" id="vsZoomLbl">100%</span>
          <button type="button" class="btn vs-icon-btn" id="vsZoomIn" title="Zoom in">+</button>
        </div>
      </div>
      <div class="vs-top-right">
        <button type="button" class="btn vs-btn" id="vsDlJson" title="Save editable Vector & Stitch project (.json)">.JSON</button>
        <button type="button" class="btn vs-btn" id="vsDlSvg" title="Download clean editable .SVG">.SVG</button>
        <select id="vsMachFmt" class="vs-select" aria-label="Embroidery machine format" title="Select embroidery machine file format">
          <option value="dst">.DST</option>
          <option value="pes">.PES</option>
          <option value="exp">.EXP</option>
          <option value="jef">.JEF</option>
        </select>
        <button type="button" class="btn vs-btn" id="vsDlMach" title="Download machine embroidery file">↓ Stitch</button>
        <button type="button" class="btn vs-btn" id="vsWorksheet" title="Open printable Production Worksheet & Sewing Sequence">Sheet</button>
        <button type="button" class="btn vs-btn" id="vsDlPng" title="Download high-res 2048px PNG">.PNG</button>
        <select id="vsSlotSel" class="vs-select" aria-label="Cap patch slot">
          <option value="front">Front</option>
          <option value="side">Side</option>
          <option value="back">Back</option>
        </select>
        <button type="button" class="btn pri vs-btn" id="vsApplyCap">Apply to Cap</button>
        <button type="button" class="btn vs-icon-btn" id="vsClose" title="Back to Custom Studio" aria-label="Close">✕</button>
      </div>
    </div>

    <div class="vs-body">
      <aside class="vs-tools" aria-label="Vector tools">
        <button type="button" class="vs-tool" data-tool="select" aria-pressed="true" title="Select & Transform (V)">↖<span>Select</span></button>
        <button type="button" class="vs-tool" data-tool="node" title="Node / Path Point Editor (A)">❖<span>Nodes</span></button>
        <button type="button" class="vs-tool" data-tool="pen" title="Pen Path Tool (P) — double-click to finish">✒<span>Pen</span></button>
        <button type="button" class="vs-tool" data-tool="satin_block" title="Satin Blocks (K) — click point, counterpoint pairs to draw custom satin columns">▤<span>Satin</span></button>
        <button type="button" class="vs-tool" data-tool="brush" title="Freehand Vector Brush (B)">✎<span>Brush</span></button>
        <button type="button" class="vs-tool" data-tool="measure" title="Measure Tool (M) — drag to measure mm & in">📏<span>Measure</span></button>
        <div class="vs-tool-sep"></div>
        <button type="button" class="vs-tool" data-tool="rect" title="Add Rectangle (R)">▭<span>Rect</span></button>
        <button type="button" class="vs-tool" data-tool="ellipse" title="Add Circle / Ellipse (O)">◯<span>Circle</span></button>
        <button type="button" class="vs-tool" data-tool="star" title="Add Star (S)">★<span>Star</span></button>
        <button type="button" class="vs-tool" data-tool="shield" title="Add Patch Crest Shield (H)">⛨<span>Crest</span></button>
        <button type="button" class="vs-tool" data-tool="text" title="Add Text / Curved Lettering (T)">T<span>Text</span></button>
      </aside>

      <section class="vs-canvas-wrap" id="vsCanvasWrap">
        <div class="vs-backing-bar" id="vsBackingBar" role="group" aria-label="Preview fabric backing">
          <span>Backing</span>
          <button type="button" class="vs-bg-dot" data-bg="#ffffff" style="background:#ffffff" title="Studio White (Default)" aria-pressed="true"></button>
          <button type="button" class="vs-bg-dot" data-bg="#15171c" style="background:#15171c" title="Dark Grid"></button>
          <button type="button" class="vs-bg-dot" data-bg="#1c2538" style="background:#1c2538" title="Navy Wool"></button>
          <button type="button" class="vs-bg-dot" data-bg="#121316" style="background:#121316" title="Black Wool"></button>
          <button type="button" class="vs-bg-dot" data-bg="#ece7db" style="background:#ece7db" title="Offwhite Wool"></button>
          <button type="button" class="vs-bg-dot" data-bg="#1f5940" style="background:#1f5940" title="Kelly Green"></button>
          <button type="button" class="vs-bg-dot" data-bg="#9e1b32" style="background:#9e1b32" title="Crimson Wool"></button>
          <button type="button" class="btn vs-xs" id="vsInkToggle" hidden title="Toggle between Ink/Stitch realistic render and live vector editor">Ink/Stitch View</button>
        </div>
        <div class="vs-mode-hint" id="vsModeHint" hidden></div>
        <div class="vs-artboard" id="vsArtboard">
          <svg id="vsSvg" viewBox="0 0 ${CANVAS_W} ${CANVAS_H}" width="${CANVAS_W}" height="${CANVAS_H}"></svg>
          <canvas id="vsStitchCanvas" width="${CANVAS_W * 2}" height="${CANVAS_H * 2}"></canvas>
          <img id="vsInkImg" class="vs-ink-preview-img" alt="Ink/Stitch realistic embroidery render" hidden>
          <svg id="vsOverlaySvg" viewBox="0 0 ${CANVAS_W} ${CANVAS_H}" width="${CANVAS_W}" height="${CANVAS_H}"></svg>
        </div>
        <div class="vs-statusbar" id="vsStatus">
          <span>Drop any PNG, JPG, WebP, SVG, .DST, .PES, or .JSON onto the canvas</span>
        </div>
      </section>

      <aside class="vs-inspector" id="vsInspector">
        <div class="vs-panel" id="vsTracePanel">
          <div class="vs-panel-hd">Image → Vector Trace</div>
          <div class="vs-trace-empty" id="vsTraceEmpty">Upload or drop a raster image (PNG/JPG/WebP) to auto-trace multi-color editable vector paths, or drop a .DST/.PES machine file to preview &amp; apply on the 3D cap.</div>
          <div id="vsTraceControls" hidden>
            <div class="vs-row"><span>Colors</span><input type="range" id="vsTrColors" min="2" max="16" value="6"><b id="vsTrColorsV">6</b></div>
            <div class="vs-row"><span>Smooth</span><input type="range" id="vsTrSmooth" min="0" max="100" value="65"><b id="vsTrSmoothV">65%</b></div>
            <div class="vs-row"><span>Detail</span><input type="range" id="vsTrSimp" min="3" max="30" value="8"><b id="vsTrSimpV">0.8</b></div>
            <div class="vs-row">
              <label class="vs-chk"><input type="checkbox" id="vsTrBg" checked> Remove background</label>
              <input type="range" id="vsTrTol" min="5" max="80" value="28" style="width:72px" title="Background tolerance">
            </div>
            <button type="button" class="btn pri vs-full" id="vsRetrace">Trace to Vector Paths</button>
            <button type="button" class="btn vs-full" id="vsVtraceBtn" style="margin-top:6px" title="Run Rust VTracer Bezier vectorization via your hosted Ink/Stitch Cloud Run API">⚡ VTracer SVG (Cloud)</button>
          </div>
        </div>

        <div class="vs-panel" id="vsStylePanel">
          <div class="vs-panel-hd">Style &amp; Transform</div>
          <div class="vs-swatches" id="vsSwatches"></div>
          <div class="vs-row">
            <span>Fill</span>
            <input type="color" id="vsFill" value="#1c2538">
            <input type="text" id="vsFillHex" class="vs-num" style="width:66px;font-family:var(--font-mono);font-size:11px" value="#1c2538" maxlength="7" aria-label="Fill hex color">
            <button type="button" class="btn vs-xs" id="vsNoFill">None</button>
            <input type="range" id="vsOpacity" min="10" max="100" value="100" style="width:52px" title="Opacity">
          </div>
          <div class="vs-row">
            <span>Stroke</span>
            <input type="color" id="vsStroke" value="#ff5500">
            <button type="button" class="btn vs-xs" id="vsNoStroke">None</button>
            <span>W</span>
            <input type="number" id="vsStrokeW" min="0" max="40" step="1" value="0" class="vs-num">
          </div>
          <div id="vsTextProps" hidden>
            <div class="vs-row"><span>Text</span><input type="text" id="vsTextVal" class="vs-input" value="CAP STUDIO"></div>
            <div class="vs-row">
              <span>Font</span>
              <select id="vsFontFamily" class="vs-select" style="flex:1">
                ${STUDIO_FONTS.map(f => `<option value="${f.family}">${f.label}</option>`).join('')}
              </select>
              <button type="button" class="btn vs-xs" id="vsBoldBtn" aria-pressed="true" title="Bold"><b>B</b></button>
              <button type="button" class="btn vs-xs" id="vsItalicBtn" aria-pressed="false" title="Italic"><i>I</i></button>
            </div>
            <div class="vs-row" id="vsFontWeightRow">
              <span>Thick</span><input type="range" id="vsFontWeight" min="300" max="900" step="100" value="700" title="Variable font weight / thickness"><b id="vsFontWeightV">700</b>
            </div>
            <div class="vs-row">
              <span>Boost</span><input type="range" id="vsFontBoost" min="0" max="14" step="1" value="3" title="Extra satin / puff stroke thickness (mm)"><b id="vsFontBoostV">+0.3mm</b>
            </div>
            <div class="vs-row">
              <span>Size</span><input type="number" id="vsFontSize" min="12" max="180" value="40" class="vs-num">
              <span>Arc</span><input type="range" id="vsTextCurve" min="-100" max="100" value="0" style="width:58px">
              <label class="btn vs-xs" title="Upload custom .TTF, .OTF, or .WOFF2 font">
                <input type="file" id="vsFontFile" accept=".ttf,.otf,.woff,.woff2" hidden>
                +Font
              </label>
            </div>
          </div>
          <div class="vs-row">
            <span>Scale</span><input type="range" id="vsScale" min="15" max="250" value="100"><b id="vsScaleV">100%</b>
          </div>
          <div class="vs-row">
            <span>Rotate</span><input type="range" id="vsRot" min="-180" max="180" value="0"><b id="vsRotV">0°</b>
          </div>
          <div class="vs-btn-grid">
            <button type="button" class="btn vs-xs" id="vsFlipH">Flip H</button>
            <button type="button" class="btn vs-xs" id="vsFlipV">Flip V</button>
            <button type="button" class="btn vs-xs" id="vsCenter">Center</button>
            <button type="button" class="btn vs-xs" id="vsDup">Duplicate</button>
            <button type="button" class="btn vs-xs vs-danger" id="vsDel">Delete</button>
          </div>
          <div class="vs-align-row" id="vsAlignBar" role="group" aria-label="Align selected layer">
            <button type="button" class="btn vs-xs" data-align="left" title="Align Left">⇤</button>
            <button type="button" class="btn vs-xs" data-align="cx" title="Center Horizontally">↔</button>
            <button type="button" class="btn vs-xs" data-align="right" title="Align Right">⇥</button>
            <button type="button" class="btn vs-xs" data-align="top" title="Align Top">⤒</button>
            <button type="button" class="btn vs-xs" data-align="cy" title="Center Vertically">↕</button>
            <button type="button" class="btn vs-xs" data-align="bottom" title="Align Bottom">⤓</button>
          </div>
        </div>

        <div class="vs-panel" id="vsStitchPanel">
          <div class="vs-panel-hd" style="display:flex;justify-content:space-between;align-items:center">
            <span>Embroidery Stitch Engine</span>
            <button type="button" class="btn vs-xs" id="vsUnitToggle" title="Toggle millimeters / inches">mm</button>
          </div>
          <div class="vs-stats" id="vsStitchStats">
            <div><small>STITCHES</small><b id="vsStatCount">0</b></div>
            <div><small>SIZE</small><b id="vsStatSize">0×0</b></div>
            <div><small>TIME · TRIMS</small><b id="vsStatTime">0m · 0</b></div>
          </div>
          <div class="vs-thread-list" id="vsThreadList"></div>
          <div class="vs-sim-bar" id="vsSimBar">
            <button type="button" class="btn vs-xs" id="vsSimPlay" title="Play live stitch-out simulator">▶</button>
            <button type="button" class="btn vs-xs" id="vsSimSpeed" title="Cycle playback speed (1× / 4× / 10×)">1×</button>
            <input type="range" id="vsSimScrub" min="0" max="100" value="100" aria-label="Stitch playback progress">
            <b id="vsSimPct">100%</b>
          </div>
          <div class="vs-row">
            <button type="button" class="btn vs-xs" id="vsShowHoop" aria-pressed="false" title="Show 59FIFTY physical cap sewing frame">Hoop</button>
            <button type="button" class="btn vs-xs" id="vsShowJumps" aria-pressed="false" title="Show travel jump threads">Jumps</button>
            <button type="button" class="btn vs-xs" id="vsShowNeedles" aria-pressed="false" title="Show needle penetration points">Needles</button>
            <button type="button" class="btn vs-xs" id="vsCapSewBtn" aria-pressed="true" title="Optimize sew order center-out for curved 59FIFTY caps">Cap Sew</button>
            <button type="button" class="btn vs-xs" id="vsPuffPreset" title="Apply 3D Puff Foam cap embroidery preset">3D Puff</button>
          </div>
          <div class="vs-row">
            <span>Hoop</span>
            <select id="vsHoopMm" class="vs-select" style="flex:1" title="Physical embroidery width for stitch density & machine export">
              <option value="55">55mm · Side Patch</option>
              <option value="70" selected>70mm · Front Crown</option>
              <option value="95">95mm · Oversized Crown</option>
            </select>
          </div>
          <div class="vs-row">
            <span>Pattern</span>
            <select id="vsStMode" class="vs-select" style="flex:1">
              <option value="tatami">Tatami Fill</option>
              <option value="brick">Brick Fill</option>
              <option value="gradient">Gradient Fill</option>
              <option value="hexagon">Hexagon Fill</option>
              <option value="contour">Contour Fill</option>
              <option value="meander">Meander Fill</option>
              <option value="cross">Cross Stitch Fill</option>
              <option value="satin">Satin Column</option>
              <option value="tatami_satin">Tatami + Satin Border</option>
              <option value="faux_merrow">Faux Merrow Patch Edge</option>
              <option value="running">Single Run</option>
              <option value="triple">Triple / Bean Run</option>
              <option value="zigzag">Zigzag Outline</option>
              <option value="double_zigzag">Double Zigzag</option>
              <option value="e_stitch">E-Stitch Appliqué</option>
              <option value="double_rope">Double Rope Run</option>
              <option value="triple_rope">Triple Rope Run</option>
              <option value="none">None (Flat Vector)</option>
            </select>
          </div>
          <div class="vs-row">
            <span>Underlay</span>
            <select id="vsStUnderlay" class="vs-select" style="flex:1">
              <option value="none">None</option>
              <option value="center">Center Run</option>
              <option value="contour">Contour / Edge Run</option>
              <option value="zigzag">Zig Zag Underlay</option>
              <option value="tatami">Perpendicular Tatami</option>
            </select>
          </div>
          <div class="vs-row"><span>Angle</span><input type="range" id="vsStAngle" min="0" max="180" value="45"><b id="vsStAngleV">45°</b></div>
          <div class="vs-row"><span>Density</span><input type="range" id="vsStDens" min="20" max="80" value="45"><b id="vsStDensV">4.5</b></div>
          <div class="vs-row"><span>Length</span><input type="range" id="vsStLen" min="20" max="80" value="40"><b id="vsStLenV">4.0</b></div>
          <div class="vs-row"><span>Satin W</span><input type="range" id="vsStSatW" min="15" max="80" value="35"><b id="vsStSatWV">3.5</b></div>
          <div class="vs-row"><span>Pull Cp</span><input type="range" id="vsStPull" min="0" max="15" value="2" title="Pull compensation (mm) to counter fabric draw-in"><b id="vsStPullV">0.2mm</b></div>
          <div class="vs-row"><span>Inset</span><input type="range" id="vsStInset" min="-40" max="40" value="0" title="Path inset / outset (mm)"><b id="vsStInsetV">0.0mm</b></div>
          <div class="vs-row"><span>Round</span><input type="range" id="vsStRound" min="0" max="80" value="0" title="Round sharp corners before stitching (mm)"><b id="vsStRoundV">0.0mm</b></div>
          <div class="vs-row"><span>Feather</span><input type="range" id="vsStFeather" min="0" max="40" value="0" title="Feather / ragged edge softening (mm)"><b id="vsStFeatherV">0.0mm</b></div>
          <div class="vs-row"><span>Hand</span><input type="range" id="vsStHand" min="0" max="100" value="0" title="Hand-stitched organic needle jitter (%)"><b id="vsStHandV">0%</b></div>
          <div class="vs-row">
            <label class="vs-chk"><input type="checkbox" id="vsStSplit" checked> Split Satin</label>
            <button type="button" class="btn vs-xs" id="vsInsertOutline" title="Insert exact-edge Satin outline around selected shape">Outline</button>
            <button type="button" class="btn vs-xs" id="vsInsertBorder" title="Insert 3mm offset Faux Merrow patch border around selected shape">Border</button>
          </div>
          <div class="vs-row">
            <span>Thread</span>
            <select id="vsStSheen" class="vs-select" style="flex:1">
              <option value="rayon">Rayon (Classic Sheen)</option>
              <option value="matte">Matte Cotton</option>
              <option value="metallic">Metallic Thread</option>
            </select>
            <button type="button" class="btn vs-xs" id="vsCopySt" title="Copy selected stitch style">Copy</button>
            <button type="button" class="btn vs-xs" id="vsPasteSt" title="Paste copied stitch style">Paste</button>
            <button type="button" class="btn vs-xs" id="vsStAll" title="Apply stitch style to all layers">All</button>
          </div>
        </div>

        <div class="vs-panel">
          <div class="vs-panel-hd" style="display:flex;justify-content:space-between;align-items:center">
            <span>Layers (<span id="vsLayerCount">0</span>)</span>
            <select id="vsLayerFilter" class="vs-select" style="height:24px;font-size:10.5px;padding:0 6px" aria-label="Filter layers">
              <option value="all">All</option>
              <option value="fills">Fills</option>
              <option value="outlines">Outlines</option>
            </select>
          </div>
          <input type="search" id="vsLayerSearch" class="vs-input" placeholder="Search layers…" aria-label="Search layers">
          <div class="vs-layers" id="vsLayers"></div>
        </div>
      </aside>
    </div>
  </div>`;

  const q = sel => container.querySelector(sel);
  const svgEl = q('#vsSvg');
  const stitchCanvas = q('#vsStitchCanvas');
  const stitchCtx = stitchCanvas.getContext('2d');
  const overlaySvg = q('#vsOverlaySvg');
  const artboard = q('#vsArtboard');

  // Populate thread swatches with commercial Madeira thread codes
  const swWrap = q('#vsSwatches');
  for (const hex of THREAD_SWATCHES) {
    const info = matchThreadInfo(hex);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vs-sw';
    b.style.background = hex;
    b.title = `${info.brand} ${info.code} · ${info.name} (${hex})`;
    b.onclick = () => {
      const l = getSelected(); if (!l) return;
      pushHistory();
      l.fill = hex;
      renderAll();
    };
    swWrap.appendChild(b);
  }

  function getSelected() {
    return state.layers.find(l => l.id === state.selectedId) || null;
  }

  function pushHistory() {
    state.history.push(cloneLayers(state.layers));
    if (state.history.length > 40) state.history.shift();
    state.future = [];
    syncHistoryBtns();
  }

  function syncHistoryBtns() {
    q('#vsUndo').disabled = state.history.length === 0;
    q('#vsRedo').disabled = state.future.length === 0;
  }

  function undo() {
    if (!state.history.length) return;
    state.future.push(cloneLayers(state.layers));
    state.layers = state.history.pop();
    if (!getSelected()) state.selectedId = state.layers[state.layers.length - 1]?.id || null;
    syncHistoryBtns();
    renderAll();
  }

  function redo() {
    if (!state.future.length) return;
    state.history.push(cloneLayers(state.layers));
    state.layers = state.future.pop();
    if (!getSelected()) state.selectedId = state.layers[state.layers.length - 1]?.id || null;
    syncHistoryBtns();
    renderAll();
  }

  const currentInkKey = () => inkRenderKey(state.layers, {
    hoopMm: state.hoopMm,
    embroideryStyle: state.embroideryStyle,
    capStyle: callbacks.getCapStyle?.() || 'structured',
  });
  // Every edit ends in renderStitches or an export: drop a render made before the edit.
  function dropStaleInkRender() {
    if (!state.inkstitchResult || state.inkstitchKey === currentInkKey()) return;
    state.inkstitchResult = null;
    state.showInkRender = false;
    syncInkPreview();
    inkStatus.textContent = 'EDITED';
    inkStatus.className = 'vs-ink-pill';
    toast('Design changed: press ⚡ Ink/Stitch again for new machine files');
  }

  function renderVectorSvg() {
    svgEl.innerHTML = state.layers.map(layerToSvgElementString).filter(Boolean).join('');
    svgEl.style.opacity = state.viewMode === 'stitch' ? '0' : state.viewMode === 'split' ? '0.28' : '1';
  }

  function drawStitchCanvasOnly() {
    if (!state.stitchPlan) return;
    if (state.viewMode === 'vector') {
      stitchCanvas.style.opacity = '0';
      return;
    }
    stitchCanvas.style.opacity = '1';
    const maxS = state.simFrac < 0.999
      ? Math.max(1, Math.round(state.stitchPlan.totalStitches * state.simFrac))
      : Infinity;
    stitchCtx.save();
    stitchCtx.setTransform(2, 0, 0, 2, 0, 0);
    renderStitchPlanToCanvas(stitchCtx, state.stitchPlan, CANVAS_W, CANVAS_H, {
      clear: true,
      threadWidth: 1.68,
      maxStitches: maxS,
      showJumps: state.showJumps,
      showNeedlePoints: state.showNeedlePoints,
      renderStyle: state.embroideryStyle,
    });
    // Render embroidered text layers (straight or curved arc) above underlying fill stitches
    if (state.simFrac >= 0.999) {
      for (const l of state.layers) {
        if (l.visible === false || l.type !== 'text') continue;
        const b = layerBounds(l);
        const txt = l.text || '';
        stitchCtx.save();
        stitchCtx.translate(b.cx, b.cy);
        stitchCtx.rotate(((l.rotation || 0) * Math.PI) / 180);
        stitchCtx.scale(l.scaleX ?? 1, l.scaleY ?? 1);
        const wgt = l.fontWeight || (l.bold ? 800 : 600);
        const boostPx = Math.max(0, Number(l.thicknessBoostMm || 0) * 3.8);
        stitchCtx.font = `${l.italic ? 'italic ' : ''}${wgt} ${l.fontSize || 40}px ${l.fontFamily || 'Oswald, sans-serif'}`;
        stitchCtx.textAlign = 'center';
        stitchCtx.textBaseline = 'middle';
        stitchCtx.lineJoin = 'round';
        stitchCtx.shadowColor = state.embroideryStyle === 'puff' ? 'rgba(0,0,0,0.58)' : 'rgba(0,0,0,0.35)';
        stitchCtx.shadowBlur = state.embroideryStyle === 'puff' ? 4 : 1.5;
        stitchCtx.shadowOffsetY = state.embroideryStyle === 'puff' ? 2.5 : 1;
        const fillCol = l.fill && l.fill !== 'none' ? l.fill : '#ffffff';
        stitchCtx.fillStyle = fillCol;
        stitchCtx.strokeStyle = fillCol;
        stitchCtx.lineWidth = boostPx;
        const curve = l.curve || 0;
        if (Math.abs(curve) >= 5 && txt.length > 1) {
          const r = Math.max(70, 340 - Math.abs(curve) * 2.4);
          const dir = curve > 0 ? 1 : -1;
          const widths = [...txt].map(ch => stitchCtx.measureText(ch).width + (l.letterSpacing || 2) + boostPx * 0.3);
          const totalW = widths.reduce((a, v) => a + v, 0);
          let cur = -totalW * 0.5;
          for (let i = 0; i < txt.length; i++) {
            const cw = widths[i];
            const ang = ((cur + cw * 0.5) / r) * dir;
            stitchCtx.save();
            stitchCtx.translate(0, r * dir);
            stitchCtx.rotate(ang);
            if (boostPx > 0.2) stitchCtx.strokeText(txt[i], 0, -r * dir);
            stitchCtx.fillText(txt[i], 0, -r * dir);
            stitchCtx.restore();
            cur += cw;
          }
        } else {
          if (boostPx > 0.2) stitchCtx.strokeText(txt, 0, 0);
          stitchCtx.fillText(txt, 0, 0);
        }
        stitchCtx.restore();
      }
    }
    stitchCtx.restore();
  }

  function formatDims(boundsMm) {
    const w = boundsMm?.width || 0;
    const h = boundsMm?.height || 0;
    if (state.unit === 'in') return `${(w / 25.4).toFixed(2)}×${(h / 25.4).toFixed(2)}″`;
    return `${w.toFixed(0)}×${h.toFixed(0)}mm`;
  }

  function renderStitches() {
    dropStaleInkRender();
    const pxPerMm = CANVAS_W / Math.max(25, state.hoopMm || 70);
    state.stitchPlan = buildStitchPlan(state.layers, pxPerMm, {autoRoute: true, centerOutCap: state.centerOutCap});
    q('#vsStatCount').textContent = state.stitchPlan.totalStitches.toLocaleString();
    const sizeEl = q('#vsStatSize');
    const hMm = state.stitchPlan.boundsMm?.height || 0;
    sizeEl.textContent = formatDims(state.stitchPlan.boundsMm) + (hMm > 57 ? ' ⚠' : '');
    sizeEl.style.color = hMm > 57 ? '#f59e0b' : '';
    sizeEl.title = hMm > 57
      ? `Height (${hMm.toFixed(1)}mm) exceeds standard 57mm (2.25″) 59FIFTY front crown sewing height`
      : 'Fits within standard 57mm (2.25″) 59FIFTY front crown sewing field';
    q('#vsStatTime').textContent = `${state.stitchPlan.estMinutes}m · ${state.stitchPlan.trims || 0}T`;

    // Render per-thread color stitch breakdown with commercial Madeira thread code
    const tl = q('#vsThreadList');
    if (tl) {
      tl.innerHTML = state.stitchPlan.blocks.map(b => {
        const ti = matchThreadInfo(b.color);
        return `<span class="vs-thread-chip" title="${escXml(ti.brand)} ${escXml(ti.code)} · ${escXml(ti.name)}"><i style="background:${escXml(b.color)}"></i>${escXml(ti.code)} · ${b.stitchCount.toLocaleString()}</span>`;
      }).join('');
    }
    drawStitchCanvasOnly();
  }

  function renderOverlay() {
    let html = '';
    // Physical 59FIFTY Cap Frame Hoop Overlay (Ember-style hoop guide tailored for structured caps)
    if (state.showHoop) {
      const pxPerMm = CANVAS_W / Math.max(25, state.hoopMm || 70);
      const fw = Math.min(CANVAS_W - 20, Math.round((state.hoopMm || 70) * 0.92 * pxPerMm));
      const fh = Math.min(CANVAS_H - 20, Math.round(57 * pxPerMm)); // 57mm (2.25") max 59FIFTY crown height
      const fx = (CANVAS_W - fw) * 0.5, fy = (CANVAS_H - fh) * 0.5;
      html += `<rect x="${fx.toFixed(1)}" y="${fy.toFixed(1)}" width="${fw.toFixed(1)}" height="${fh.toFixed(1)}" rx="12" fill="none" stroke="rgba(200,255,0,0.65)" stroke-width="1.6" stroke-dasharray="8 5"/>`;
      html += `<line x1="256" y1="${(fy - 8).toFixed(1)}" x2="256" y2="${(fy + 8).toFixed(1)}" stroke="rgba(200,255,0,0.75)" stroke-width="1.4"/>`;
      html += `<line x1="256" y1="${(fy + fh - 8).toFixed(1)}" x2="256" y2="${(fy + fh + 8).toFixed(1)}" stroke="rgba(200,255,0,0.75)" stroke-width="1.4"/>`;
      html += `<line x1="${(fx - 8).toFixed(1)}" y1="256" x2="${(fx + 8).toFixed(1)}" y2="256" stroke="rgba(200,255,0,0.75)" stroke-width="1.4"/>`;
      html += `<line x1="${(fx + fw - 8).toFixed(1)}" y1="256" x2="${(fx + fw + 8).toFixed(1)}" y2="256" stroke="rgba(200,255,0,0.75)" stroke-width="1.4"/>`;
      html += `<text x="${(fx + 8).toFixed(1)}" y="${(fy + 14).toFixed(1)}" fill="rgba(200,255,0,0.85)" font-size="10" font-family="JetBrains Mono, monospace">59FIFTY CAP FRAME · ${state.hoopMm}×57mm</text>`;
    }
    // Measure ruler preview
    if (state.tool === 'measure' && state.measureLine) {
      const [[x0, y0], [x1, y1]] = state.measureLine;
      const pxPerMm = CANVAS_W / Math.max(25, state.hoopMm || 70);
      const distMm = Math.hypot(x1 - x0, y1 - y0) / pxPerMm;
      const lbl = `${distMm.toFixed(1)}mm · ${(distMm / 25.4).toFixed(2)}″`;
      const mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
      html += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#ff5500" stroke-width="2" stroke-dasharray="6 3"/>`;
      html += `<circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="4" fill="#ff5500"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="4" fill="#ff5500"/>`;
      html += `<rect x="${(mx - 58).toFixed(1)}" y="${(my - 24).toFixed(1)}" width="116" height="20" rx="4" fill="#111315" stroke="#ff5500" stroke-width="1.2"/>`;
      html += `<text x="${mx.toFixed(1)}" y="${(my - 10.5).toFixed(1)}" fill="#ffffff" font-size="10.5" font-family="JetBrains Mono, monospace" text-anchor="middle">${lbl}</text>`;
    }
    // Satin Block (point, counterpoint) preview
    if (state.tool === 'satin_block' && state.satinBlockPts.length) {
      const left = state.satinBlockPts.filter((_, idx) => idx % 2 === 0);
      const right = state.satinBlockPts.filter((_, idx) => idx % 2 === 1);
      if (left.length > 1) html += `<polyline points="${left.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" fill="none" stroke="#ff5500" stroke-width="2"/>`;
      if (right.length > 1) html += `<polyline points="${right.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" fill="none" stroke="#06b6d4" stroke-width="2"/>`;
      const pairs = Math.min(left.length, right.length);
      for (let i = 0; i < pairs; i++) {
        html += `<line x1="${left[i][0].toFixed(1)}" y1="${left[i][1].toFixed(1)}" x2="${right[i][0].toFixed(1)}" y2="${right[i][1].toFixed(1)}" stroke="rgba(17,19,21,0.55)" stroke-width="1.2" stroke-dasharray="3 2"/>`;
      }
      for (let i = 0; i < state.satinBlockPts.length; i++) {
        const [x, y] = state.satinBlockPts[i];
        const col = i % 2 === 0 ? '#ff5500' : '#06b6d4';
        html += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="#111315" stroke="${col}" stroke-width="2"/>`;
      }
    }
    // Pen preview
    if (state.tool === 'pen' && state.penPts.length) {
      const pts = state.penPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      html += `<polyline points="${pts}" fill="none" stroke="#ff5500" stroke-width="2" stroke-dasharray="5 3"/>`;
      for (const [x, y] of state.penPts) html += `<circle cx="${x}" cy="${y}" r="4.5" fill="#111315" stroke="#ff5500" stroke-width="2"/>`;
    }
    // Brush preview
    if (state.tool === 'brush' && state.brushPts.length > 1) {
      const pts = state.brushPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      html += `<polyline points="${pts}" fill="none" stroke="#ff5500" stroke-width="3" stroke-linecap="round"/>`;
    }

    const sel = getSelected();
    if (sel && sel.visible !== false) {
      if (state.tool === 'node' && Array.isArray(sel.loops) && sel.loops.length) {
        // Draw editable anchor points on the primary loop
        const tx = sel.tx || 0, ty = sel.ty || 0;
        const loop = sel.loops[0];
        const pts = loop.map(([x, y]) => `${(x + tx).toFixed(1)},${(y + ty).toFixed(1)}`).join(' ');
        html += `<polygon points="${pts}" fill="none" stroke="#ff5500" stroke-width="1.2" stroke-dasharray="4 3"/>`;
        for (let i = 0; i < loop.length; i++) {
          const [x, y] = loop[i];
          html += `<circle class="vs-node-pt" data-nidx="${i}" cx="${(x + tx).toFixed(1)}" cy="${(y + ty).toFixed(1)}" r="5" fill="#ffffff" stroke="#ff5500" stroke-width="2" style="cursor:move;pointer-events:all"/>`;
        }
      } else if (state.tool === 'select') {
        const b = layerBounds(sel);
        html += `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" fill="none" stroke="#ff5500" stroke-width="1.5" stroke-dasharray="5 3"/>`;
        // 4 corner resize handles
        const corners = [
          ['nw', b.x, b.y], ['ne', b.x + b.w, b.y],
          ['sw', b.x, b.y + b.h], ['se', b.x + b.w, b.y + b.h],
        ];
        for (const [dir, hx, hy] of corners) {
          html += `<rect data-handle="${dir}" x="${(hx - 5).toFixed(1)}" y="${(hy - 5).toFixed(1)}" width="10" height="10" rx="1.5" fill="#ff5500" stroke="#111315" stroke-width="1.5" style="cursor:${dir}-resize;pointer-events:all"/>`;
        }
        // Rotate handle
        const rx = b.cx, ry = b.y - 22;
        html += `<line x1="${b.cx.toFixed(1)}" y1="${b.y.toFixed(1)}" x2="${rx.toFixed(1)}" y2="${ry.toFixed(1)}" stroke="#06b6d4" stroke-width="1.5"/>`;
        html += `<circle data-handle="rot" cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="6" fill="#ffffff" stroke="#06b6d4" stroke-width="2" style="cursor:grab;pointer-events:all"/>`;
      }
    }
    overlaySvg.innerHTML = html;
  }

  const FILL_MODES = new Set(['tatami', 'brick', 'gradient', 'hexagon', 'tatami_satin', 'contour', 'meander', 'cross']);
  function renderLayersList() {
    const list = q('#vsLayers');
    q('#vsLayerCount').textContent = String(state.layers.length);
    const term = (state.layerSearch || '').trim().toLowerCase();
    const flt = state.layerFilter || 'all';
    list.innerHTML = '';
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      const mode = l.stitch?.mode || 'none';
      if (term && !(l.name || '').toLowerCase().includes(term) && !mode.toLowerCase().includes(term)) continue;
      if (flt === 'fills' && !FILL_MODES.has(mode)) continue;
      if (flt === 'outlines' && (FILL_MODES.has(mode) || mode === 'none')) continue;
      const row = document.createElement('div');
      row.className = 'vs-layer-row' + (l.id === state.selectedId ? ' on' : '');
      const stLabel = mode !== 'none' ? mode.replace('_', '+') : 'vec';
      row.innerHTML = `
        <span class="vs-l-dot" style="background:${l.fill && l.fill !== 'none' ? l.fill : (l.stroke || '#fff')}"></span>
        <span class="vs-l-name" title="Double-click to rename">${escXml(l.name)}</span>
        <span class="vs-l-badge">${escXml(stLabel)}</span>
        <button type="button" class="vs-l-btn" data-act="up" title="Move up">↑</button>
        <button type="button" class="vs-l-btn" data-act="dn" title="Move down">↓</button>
        <button type="button" class="vs-l-btn" data-act="lock" title="${l.locked ? 'Unlock layer' : 'Lock layer'}">${l.locked ? '🔒' : '🔓'}</button>
        <button type="button" class="vs-l-btn" data-act="vis" title="Toggle visibility">${l.visible === false ? '○' : '●'}</button>
      `;
      row.ondblclick = e => {
        if (e.target.closest('button')) return;
        const next = prompt('Rename layer:', l.name);
        if (next && next.trim()) { pushHistory(); l.name = next.trim(); renderLayersList(); }
      };
      row.onclick = e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'vis') { pushHistory(); l.visible = l.visible === false; renderAll(); return; }
        if (act === 'lock') { pushHistory(); l.locked = !l.locked; renderLayersList(); return; }
        if (act === 'up' && i < state.layers.length - 1) {
          pushHistory();
          [state.layers[i], state.layers[i + 1]] = [state.layers[i + 1], state.layers[i]];
          renderAll(); return;
        }
        if (act === 'dn' && i > 0) {
          pushHistory();
          [state.layers[i], state.layers[i - 1]] = [state.layers[i - 1], state.layers[i]];
          renderAll(); return;
        }
        state.selectedId = l.id;
        renderAll();
      };
      list.appendChild(row);
    }
  }

  function syncInspector() {
    const l = getSelected();
    const disabled = !l;
    q('#vsStylePanel').style.opacity = disabled ? '0.45' : '1';
    if (!l) return;
    if (l.fill && l.fill !== 'none' && l.fill.startsWith('#')) {
      q('#vsFill').value = l.fill;
      q('#vsFillHex').value = l.fill;
    } else {
      q('#vsFillHex').value = 'none';
    }
    q('#vsHoopMm').value = String(state.hoopMm || 70);
    if (l.stroke && l.stroke !== 'none' && l.stroke.startsWith('#')) q('#vsStroke').value = l.stroke;
    q('#vsStrokeW').value = String(l.strokeWidth || 0);
    q('#vsOpacity').value = String(Math.round((l.opacity ?? 1) * 100));
    const sc = Math.round((l.scaleX ?? 1) * 100);
    q('#vsScale').value = String(sc);
    q('#vsScaleV').textContent = `${sc}%`;
    const rot = Math.round(l.rotation || 0);
    q('#vsRot').value = String(rot);
    q('#vsRotV').textContent = `${rot}°`;

    const isText = l.type === 'text';
    q('#vsTextProps').hidden = !isText;
    if (isText) {
      q('#vsTextVal').value = l.text || '';
      const fMeta = findStudioFont(l.fontId || l.fontFamily);
      q('#vsFontFamily').value = l.fontFamily || fMeta.family;
      q('#vsBoldBtn').setAttribute('aria-pressed', String(!!l.bold));
      q('#vsItalicBtn').setAttribute('aria-pressed', String(!!l.italic));
      const wRow = q('#vsFontWeightRow');
      if (fMeta.variable) {
        wRow.hidden = false;
        const wEl = q('#vsFontWeight');
        wEl.min = String(fMeta.weights[0]);
        wEl.max = String(fMeta.weights[fMeta.weights.length - 1]);
        const curW = l.fontWeight || fMeta.defaultWeight;
        wEl.value = String(curW);
        q('#vsFontWeightV').textContent = String(curW);
      } else {
        wRow.hidden = true;
      }
      const boost = Number(l.thicknessBoostMm ?? 0.3);
      q('#vsFontBoost').value = String(Math.round(boost * 10));
      q('#vsFontBoostV').textContent = boost > 0 ? `+${boost.toFixed(1)}mm` : '0mm';
      q('#vsFontSize').value = String(l.fontSize || 40);
      q('#vsTextCurve').value = String(l.curve || 0);
    }

    const st = l.stitch || defaultStitch();
    q('#vsStMode').value = st.mode || 'tatami';
    q('#vsStUnderlay').value = st.underlay === 'edge' ? 'contour' : (st.underlay || 'none');
    q('#vsStAngle').value = String(Math.round(st.angle ?? 45));
    q('#vsStAngleV').textContent = `${Math.round(st.angle ?? 45)}°`;
    q('#vsStDens').value = String(Math.round((st.density ?? 4.5) * 10));
    q('#vsStDensV').textContent = (st.density ?? 4.5).toFixed(1);
    q('#vsStLen').value = String(Math.round((st.stitchLength ?? 4.0) * 10));
    q('#vsStLenV').textContent = (st.stitchLength ?? 4.0).toFixed(1);
    q('#vsStSatW').value = String(Math.round((st.satinWidth ?? 3.5) * 10));
    q('#vsStSatWV').textContent = (st.satinWidth ?? 3.5).toFixed(1);
    const pull = Number(st.pullComp ?? 0.2);
    q('#vsStPull').value = String(Math.round(pull * 10));
    q('#vsStPullV').textContent = `${pull.toFixed(1)}mm`;
    const inset = Number(st.insetMm ?? 0);
    q('#vsStInset').value = String(Math.round(inset * 10));
    q('#vsStInsetV').textContent = `${inset >= 0 ? '+' : ''}${inset.toFixed(1)}mm`;
    const rnd = Number(st.roundCornersMm ?? 0);
    q('#vsStRound').value = String(Math.round(rnd * 10));
    q('#vsStRoundV').textContent = `${rnd.toFixed(1)}mm`;
    const fth = Number(st.featherMm ?? 0);
    q('#vsStFeather').value = String(Math.round(fth * 10));
    q('#vsStFeatherV').textContent = `${fth.toFixed(1)}mm`;
    const hnd = Math.round(Number(st.handStitch ?? 0));
    q('#vsStHand').value = String(hnd);
    q('#vsStHandV').textContent = `${hnd}%`;
    q('#vsStSplit').checked = st.splitSatin !== false;
    q('#vsStSheen').value = st.sheen || 'rayon';
  }

  let saveTimer = 0;
  function scheduleAutosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(AUTOSAVE_KEY, serializeVectorProject(state.layers, state.hoopMm)); } catch {}
    }, 350);
  }

  function renderAll() {
    artboard.style.transform = `scale(${state.zoom})`;
    artboard.classList.toggle('no-grid', !state.showGrid);
    q('#vsZoomLbl').textContent = `${Math.round(state.zoom * 100)}%`;
    renderVectorSvg();
    renderStitches();
    renderOverlay();
    renderLayersList();
    syncInspector();
    scheduleAutosave();
  }

  // ---- Sidecar SVG & Raster Image Loading / Tracing ----
  async function loadSvgUrl(svgUrl, name = 'logo', fallbackImageUrl = null) {
    try {
      const res = await fetch(svgUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const svgText = await res.text();
      const parsed = parseSvgToLayers(svgText);
      if (!parsed.length) throw new Error('Empty SVG vector');
      pushHistory();
      state.layers = parsed;
      state.selectedId = parsed[parsed.length - 1].id;
      if (fallbackImageUrl) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          state.sourceImage = {img, name};
          q('#vsTraceEmpty').hidden = true;
          q('#vsTraceControls').hidden = false;
        };
        img.src = fallbackImageUrl;
      } else {
        state.sourceImage = null;
        q('#vsTraceEmpty').hidden = false;
        q('#vsTraceControls').hidden = true;
      }
      q('#vsStatus').textContent = `Loaded crisp SVG vector "${name}" · ${parsed.length} thread layers (zero raster loss)`;
      renderAll();
      toast(`Loaded crisp SVG vector (${parsed.length} thread layers)`);
      return;
    } catch (e) {
      if (fallbackImageUrl) return loadImageUrlForTrace(fallbackImageUrl, name);
      toast(`Could not load SVG vector: ${e.message}`);
    }
  }

  async function runCloudVtracer() {
    if (!state.sourceImage?.img) {
      toast('Load or drop a PNG/JPG logo first to vectorize');
      return;
    }
    const apiUrl = (state.inkstitchApiUrl || '').trim().replace(/\/+$/, '');
    if (!apiUrl) {
      toast('Configure your hosted Ink/Stitch API URL (⚙ API) to use Rust VTracer SVG');
      return;
    }
    const btn = q('#vsVtraceBtn');
    const prevTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Vectorizing…';
    try {
      const img = state.sourceImage.img;
      const maxDim = 1024;
      const sc = Math.min(maxDim / Math.max(1, img.naturalWidth), maxDim / Math.max(1, img.naturalHeight), 1);
      const w = Math.max(16, Math.round(img.naturalWidth * sc));
      const h = Math.max(16, Math.round(img.naturalHeight * sc));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      const pngDataUrl = c.toDataURL('image/png');
      const res = await inkFetch(apiUrl, '/api/vectorize', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({png_data_url: pngDataUrl}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.svg) throw new Error(data.detail || `HTTP ${res.status}`);
      const parsed = parseSvgToLayers(data.svg);
      if (!parsed.length) throw new Error('VTracer returned no vector paths');
      pushHistory();
      state.layers = parsed;
      state.selectedId = parsed[parsed.length - 1].id;
      q('#vsStatus').textContent = `VTracer SVG "${state.sourceImage.name}" · ${parsed.length} crisp vector layers`;
      renderAll();
      toast(`VTracer SVG ready (${parsed.length} vector layers)`);
    } catch (e) {
      toast(`VTracer API error: ${e.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = prevTxt;
    }
  }

  async function loadImageUrlForTrace(url, name = 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    state.sourceImage = {img, name};
    q('#vsTraceEmpty').hidden = true;
    q('#vsTraceControls').hidden = false;
    runTrace();
  }

  function runTrace() {
    if (!state.sourceImage?.img) return;
    const img = state.sourceImage.img;
    const maxDim = 384; // high-detail contour tracing mapped to 512x512 vector artboard
    const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight, 1);
    const w = Math.max(16, Math.round(img.naturalWidth * scale));
    const h = Math.max(16, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);

    // Keep aspect ratio centered inside 512x512
    const pad = 32;
    const fit = Math.min((CANVAS_W - pad * 2) / w, (CANVAS_H - pad * 2) / h);
    const tw = Math.round(w * fit), th = Math.round(h * fit);
    const ox = (CANVAS_W - tw) * 0.5, oy = (CANVAS_H - th) * 0.5;

    const result = traceImageData(imgData, {
      ...state.traceOpts,
      targetWidth: tw,
      targetHeight: th,
    });
    if (!result.layers.length) { toast('No vector shapes detected — try adjusting tolerance'); return; }
    for (const l of result.layers) {
      l.tx = ox;
      l.ty = oy;
    }
    pushHistory();
    state.layers = result.layers;
    state.selectedId = state.layers[state.layers.length - 1].id;
    q('#vsStatus').textContent = `Traced "${state.sourceImage.name}" → ${result.layers.length} vector color layers`;
    renderAll();
    toast(`Vectorized into ${result.layers.length} editable layers`);
  }

  async function handleFile(file) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.dst') || lower.endsWith('.pes')) {
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const res = lower.endsWith('.dst') ? parseDST(buf) : parsePES(buf);
        if (!res.layers.length) { toast(`No stitches found in ${file.name}`); return; }
        pushHistory();
        state.layers = res.layers;
        state.selectedId = res.layers[res.layers.length - 1].id;
        state.viewMode = 'stitch';
        for (const x of container.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x.dataset.view === 'stitch'));
        q('#vsStatus').textContent = `Imported ${res.format} "${file.name}" · ${res.totalStitches.toLocaleString()} stitches · ${res.layers.length} thread steps`;
        renderAll();
        toast(`Imported ${file.name} (${res.totalStitches.toLocaleString()} stitches) — ready to apply to 3D cap!`);
      } catch (e) { toast(`Could not parse ${file.name}: ${e.message}`); }
      return;
    }
    if (lower.endsWith('.json') || file.type === 'application/json') {
      try {
        const {hoopMm, layers} = parseVectorProject(await file.text());
        pushHistory();
        state.hoopMm = hoopMm;
        state.layers = layers;
        state.selectedId = layers[layers.length - 1]?.id || null;
        renderAll();
        toast(`Loaded ${layers.length} layers from ${file.name}`);
      } catch (e) { toast('Invalid vector project: ' + e.message); }
      return;
    }
    if (lower.endsWith('.svg') || file.type === 'image/svg+xml') {
      const txt = await file.text();
      const parsed = parseSvgToLayers(txt);
      if (!parsed.length) { toast('Could not parse SVG shapes'); return; }
      pushHistory();
      state.layers = parsed;
      state.selectedId = parsed[parsed.length - 1].id;
      renderAll();
      toast(`Loaded ${parsed.length} vector layers from ${file.name}`);
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      await loadImageUrlForTrace(url, file.name);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---- High-res PNG / Cap Patch Rasterization ----
  async function renderToPngDataUrl(size = 2048, includeStitches = state.viewMode !== 'vector') {
    const out = document.createElement('canvas');
    out.width = size; out.height = size;
    const ctx = out.getContext('2d');
    const sc = size / CANVAS_W;

    if (state.viewMode !== 'stitch') {
      const svgStr = buildStandaloneSvg(state.layers, CANVAS_W, CANVAS_H);
      const blob = new Blob([svgStr], {type: 'image/svg+xml;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
        ctx.save();
        if (includeStitches && state.viewMode === 'split') ctx.globalAlpha = 0.28;
        ctx.drawImage(img, 0, 0, size, size);
        ctx.restore();
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    if (includeStitches && state.stitchPlan) {
      ctx.save();
      ctx.scale(sc, sc);
      renderStitchPlanToCanvas(ctx, state.stitchPlan, CANVAS_W, CANVAS_H, {
        clear: false,
        threadWidth: 1.68,
        renderStyle: state.embroideryStyle,
      });
      ctx.restore();
    }
    return out.toDataURL('image/png');
  }

  function triggerDownload(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---- Tool Switching & Shape Creation ----
  const TOOL_HINTS = {
    pen: 'Pen Path — Click to place points, click first point or double-click to finish, Esc to cancel',
    satin_block: 'Satin Blocks — Click alternating Left (lime) & Right (cyan) rail points; double-click or Enter to finish',
    brush: 'Freehand Brush — Click & drag on the canvas to draw an embroidered vector shape',
    node: 'Node Editor — Drag any lime anchor handle to reshape the selected vector path',
    measure: 'Measure Tool — Click & drag anywhere on the canvas to measure real mm & inches',
  };
  function updateModeHint() {
    const el = q('#vsModeHint');
    if (!el) return;
    const msg = TOOL_HINTS[state.tool];
    el.hidden = !msg;
    if (msg) el.textContent = msg;
  }

  function setTool(tool) {
    state.tool = tool;
    state.penPts = [];
    state.brushPts = [];
    state.satinBlockPts = [];
    if (tool !== 'measure') state.measureLine = null;
    for (const b of container.querySelectorAll('.vs-tool')) {
      b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
    }
    // Instant-add tools
    if (['rect', 'ellipse', 'star', 'shield', 'text'].includes(tool)) {
      pushHistory();
      let layer;
      if (tool === 'rect') {
        layer = {id: uid('rect'), name: 'Rectangle', type: 'rect', x: 176, y: 176, w: 160, h: 160, rx: 12, fill: '#c81d25', stroke: '#ffffff', strokeWidth: 4, opacity: 1, visible: true, locked: false, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami_satin', 45)};
      } else if (tool === 'ellipse') {
        layer = {id: uid('circle'), name: 'Circle', type: 'ellipse', cx: 256, cy: 256, rx: 85, ry: 85, fill: '#1f5940', stroke: '#ffffff', strokeWidth: 4, opacity: 1, visible: true, locked: false, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami_satin', 45)};
      } else if (tool === 'star') {
        layer = {id: uid('star'), name: 'Star', type: 'star', cx: 256, cy: 256, outerR: 84, innerR: 36, spikes: 5, fill: '#e5b82e', stroke: '#141518', strokeWidth: 3, opacity: 1, visible: true, locked: false, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami', 90)};
      } else if (tool === 'shield') {
        layer = {id: uid('crest'), name: 'Crest Shield', type: 'shield', cx: 256, cy: 256, w: 220, h: 250, fill: '#1c2538', stroke: '#c8ff00', strokeWidth: 6, opacity: 1, visible: true, locked: false, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami_satin', 45)};
      } else {
        layer = {id: uid('text'), name: 'Lettering', type: 'text', cx: 256, cy: 256, text: 'NEW ERA', fontSize: 54, fontFamily: 'Barlow Condensed, sans-serif', bold: true, italic: false, letterSpacing: 3, curve: 0, fill: '#ffffff', stroke: '#141518', strokeWidth: 2, opacity: 1, visible: true, locked: false, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('satin', 0)};
      }
      state.layers.push(layer);
      state.selectedId = layer.id;
      state.tool = 'select';
      for (const b of container.querySelectorAll('.vs-tool')) b.setAttribute('aria-pressed', String(b.dataset.tool === 'select'));
      updateModeHint();
      renderAll();
      return;
    }
    updateModeHint();
    renderOverlay();
  }

  // ---- Interactive Canvas Pointer Handling (Move, Resize, Rotate, Node Drag, Pen, Brush, Measure, Satin Block) ----
  function svgCoords(e) {
    const r = artboard.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * CANVAS_W, ((e.clientY - r.top) / r.height) * CANVAS_H];
  }

  let drag = null;
  artboard.addEventListener('pointerdown', e => {
    const [x, y] = svgCoords(e);

    if (state.tool === 'measure') {
      state.measureLine = [[x, y], [x, y]];
      drag = {mode: 'measure'};
      artboard.setPointerCapture(e.pointerId);
      renderOverlay();
      return;
    }

    if (state.tool === 'satin_block') {
      state.satinBlockPts.push([Number(x.toFixed(1)), Number(y.toFixed(1))]);
      renderOverlay();
      return;
    }

    if (state.tool === 'pen') {
      if (state.penPts.length >= 3 && Math.hypot(x - state.penPts[0][0], y - state.penPts[0][1]) < 14) {
        finishPen(true);
        return;
      }
      state.penPts.push([Number(x.toFixed(1)), Number(y.toFixed(1))]);
      renderOverlay();
      return;
    }

    if (state.tool === 'brush') {
      state.brushPts = [[x, y]];
      drag = {mode: 'brush'};
      artboard.setPointerCapture(e.pointerId);
      return;
    }

    // Node point drag
    const nodeEl = e.target.closest('.vs-node-pt');
    if (state.tool === 'node' && nodeEl) {
      const sel = getSelected();
      if (sel && sel.loops?.[0]) {
        pushHistory();
        drag = {mode: 'node', nidx: +nodeEl.dataset.nidx, layer: sel};
        artboard.setPointerCapture(e.pointerId);
      }
      return;
    }

    // Transform handles
    const handleEl = e.target.closest('[data-handle]');
    if (state.tool === 'select' && handleEl) {
      const sel = getSelected();
      if (sel) {
        pushHistory();
        const b = layerBounds(sel);
        drag = {
          mode: handleEl.dataset.handle === 'rot' ? 'rot' : 'resize',
          layer: sel, cx: b.cx, cy: b.cy,
          startDist: Math.max(10, Math.hypot(x - b.cx, y - b.cy)),
          startScaleX: sel.scaleX ?? 1, startScaleY: sel.scaleY ?? 1,
          startAng: Math.atan2(y - b.cy, x - b.cx) * 180 / Math.PI,
          startRot: sel.rotation || 0,
        };
        artboard.setPointerCapture(e.pointerId);
      }
      return;
    }

    // Select & move topmost layer whose bounding box contains (x, y)
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      if (l.visible === false || l.locked) continue;
      const b = layerBounds(l);
      if (x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6) {
        state.selectedId = l.id;
        pushHistory();
        drag = {mode: 'move', layer: l, x0: x, y0: y, tx0: l.tx || 0, ty0: l.ty || 0};
        artboard.setPointerCapture(e.pointerId);
        renderAll();
        return;
      }
    }
    state.selectedId = null;
    renderAll();
  });

  artboard.addEventListener('pointermove', e => {
    if (!drag) return;
    const [x, y] = svgCoords(e);
    if (drag.mode === 'measure') {
      state.measureLine = [state.measureLine[0], [x, y]];
      renderOverlay();
      return;
    }
    if (drag.mode === 'move') {
      drag.layer.tx = drag.tx0 + (x - drag.x0);
      drag.layer.ty = drag.ty0 + (y - drag.y0);
      renderVectorSvg(); renderOverlay();
    } else if (drag.mode === 'resize') {
      const ratio = Math.max(0.15, Math.min(4, Math.hypot(x - drag.cx, y - drag.cy) / drag.startDist));
      drag.layer.scaleX = drag.startScaleX * ratio;
      drag.layer.scaleY = drag.startScaleY * ratio;
      renderVectorSvg(); renderOverlay(); syncInspector();
    } else if (drag.mode === 'rot') {
      const ang = Math.atan2(y - drag.cy, x - drag.cx) * 180 / Math.PI;
      drag.layer.rotation = Math.round(drag.startRot + (ang - drag.startAng));
      renderVectorSvg(); renderOverlay(); syncInspector();
    } else if (drag.mode === 'node') {
      const l = drag.layer;
      const tx = l.tx || 0, ty = l.ty || 0;
      l.loops[0][drag.nidx] = [Number((x - tx).toFixed(1)), Number((y - ty).toFixed(1))];
      l.d = l.loops.map(lp => polygonToSvgPath(lp, l.smoothness ?? 0.45)).join(' ');
      renderVectorSvg(); renderOverlay();
    } else if (drag.mode === 'brush') {
      const last = state.brushPts[state.brushPts.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 4) {
        state.brushPts.push([Number(x.toFixed(1)), Number(y.toFixed(1))]);
        renderOverlay();
      }
    }
  });

  artboard.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.mode === 'measure') { drag = null; return; }
    if (drag.mode === 'brush' && state.brushPts.length >= 3) {
      const simp = simplifyClosedPolygon(state.brushPts, 2.2);
      pushHistory();
      const layer = {
        id: uid('brush'), name: 'Brush Path', type: 'path',
        loops: [simp], d: polygonToSvgPath(simp, 0.7), closed: true,
        fill: '#c8ff00', stroke: '#141518', strokeWidth: 2, opacity: 1, visible: true, locked: false,
        tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stitch: defaultStitch('tatami', 45),
      };
      state.layers.push(layer);
      state.selectedId = layer.id;
      state.brushPts = [];
    }
    drag = null;
    renderAll();
  });

  artboard.addEventListener('dblclick', () => {
    if (state.tool === 'pen' && state.penPts.length >= 3) finishPen(true);
    if (state.tool === 'satin_block' && state.satinBlockPts.length >= 4) finishSatinBlock();
  });

  function finishSatinBlock() {
    const pts = state.satinBlockPts.slice();
    const pairs = Math.floor(pts.length / 2);
    if (pairs < 2) { state.satinBlockPts = []; renderOverlay(); return; }
    const leftRail = [], rightRail = [];
    for (let i = 0; i < pairs; i++) {
      leftRail.push(pts[i * 2]);
      rightRail.push(pts[i * 2 + 1]);
    }
    pushHistory();
    const layer = {
      id: uid('satinblk'),
      name: 'Satin Block',
      type: 'satin_block',
      leftRail,
      rightRail,
      fill: '#c8ff00',
      stroke: 'none',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: {...defaultStitch('satin', 0), underlay: 'center'},
    };
    state.layers.push(layer);
    state.selectedId = layer.id;
    state.satinBlockPts = [];
    setTool('select');
    renderAll();
    toast('Created variable-width Satin Block');
  }

  function finishPen(closed = true) {
    if (state.penPts.length < 2) { state.penPts = []; renderOverlay(); return; }
    pushHistory();
    const pts = state.penPts.slice();
    const layer = {
      id: uid('pen'), name: 'Pen Path', type: 'path',
      loops: [pts], d: polygonToSvgPath(pts, 0.35), closed,
      fill: closed ? '#c8ff00' : 'none', stroke: '#ffffff', strokeWidth: closed ? 2 : 5,
      opacity: 1, visible: true, locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: defaultStitch(closed ? 'tatami_satin' : 'running', 45),
    };
    state.layers.push(layer);
    state.selectedId = layer.id;
    state.penPts = [];
    setTool('select');
    renderAll();
  }

  // ---- Wire Controls ----
  for (const b of container.querySelectorAll('.vs-tool')) b.onclick = () => setTool(b.dataset.tool);
  for (const b of container.querySelectorAll('[data-view]')) {
    b.onclick = () => {
      state.viewMode = b.dataset.view;
      for (const x of container.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x === b));
      renderAll();
    };
  }
  const setEmbroideryStyle = style => {
    state.embroideryStyle = style === 'puff' ? 'puff' : 'flat';
    for (const x of container.querySelectorAll('[data-emb-style]')) {
      x.setAttribute('aria-pressed', String(x.dataset.embStyle === state.embroideryStyle));
    }
    if (state.viewMode === 'vector') {
      state.viewMode = 'split';
      for (const x of container.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x.dataset.view === 'split'));
    }
    renderAll();
  };
  for (const b of container.querySelectorAll('[data-emb-style]')) {
    b.onclick = () => {
      setEmbroideryStyle(b.dataset.embStyle);
      toast(state.embroideryStyle === 'puff' ? '3D Puff Foam embroidery mode' : 'Flat stitched embroidery mode');
    };
  }
  q('#vsUndo').onclick = undo;
  q('#vsRedo').onclick = redo;
  q('#vsGridBtn').onclick = () => {
    state.showGrid = !state.showGrid;
    q('#vsGridBtn').setAttribute('aria-pressed', String(state.showGrid));
    renderAll();
  };
  q('#vsZoomIn').onclick = () => { state.zoom = Math.min(2.5, +(state.zoom + 0.15).toFixed(2)); renderAll(); };
  q('#vsZoomOut').onclick = () => { state.zoom = Math.max(0.4, +(state.zoom - 0.15).toFixed(2)); renderAll(); };
  q('#vsFileIn').onchange = e => { handleFile(e.target.files?.[0]); e.target.value = ''; };
  const syncCapSlots = activeSlot => {
    if (activeSlot && ['front', 'side', 'back'].includes(activeSlot)) {
      state.applySlot = activeSlot;
      const selEl = q('#vsSlotSel');
      if (selEl) selEl.value = activeSlot;
    }
    const status = callbacks.getCapSlotsStatus?.() || {};
    for (const b of container.querySelectorAll('[data-cap-slot]')) {
      const s = b.dataset.capSlot;
      b.setAttribute('aria-pressed', String(s === state.applySlot));
      const dot = b.querySelector('.vs-slot-dot');
      if (dot) dot.hidden = !status[s];
    }
  };
  for (const b of container.querySelectorAll('[data-cap-slot]')) {
    b.onclick = async () => {
      const s = b.dataset.capSlot;
      syncCapSlots(s);
      const patch = callbacks.getCapSlotPatch?.(s);
      if (!patch?.url && !patch?.svgUrl) {
        toast(`No patch placed on ${s} slot yet — pick one in Patch Studio or Upload an image`);
        return;
      }
      setEmbroideryStyle(patch.embroideryStyle || 'puff');
      if (patch.textSpec) openWithTextSpec(patch.textSpec, {slot: s, embroideryStyle: patch.embroideryStyle || 'puff'});
      else if (patch.svgUrl) await loadSvgUrl(patch.svgUrl, patch.label || `${s} Patch`, patch.url);
      else await loadImageUrlForTrace(patch.url, patch.label || `${s} Patch`);
      toast(`Switched to ${s} patch: ${patch.label || 'Cap Patch'}`);
    };
  }
  q('#vsPullLogo').onclick = async () => {
    const patch = callbacks.getCapSlotPatch?.(state.applySlot);
    if (patch?.url || patch?.svgUrl) {
      setEmbroideryStyle(patch.embroideryStyle || 'puff');
      if (patch.textSpec) openWithTextSpec(patch.textSpec, {slot: state.applySlot, embroideryStyle: patch.embroideryStyle || 'puff'});
      else if (patch.svgUrl) await loadSvgUrl(patch.svgUrl, patch.label || `${state.applySlot} Patch`, patch.url);
      else await loadImageUrlForTrace(patch.url, patch.label || `${state.applySlot} Patch`);
      return;
    }
    const url = callbacks.getActiveCapLogoUrl?.();
    if (!url) { toast('Pick a logo in Patch Studio first, or upload any image'); return; }
    await loadImageUrlForTrace(url, 'Cap Logo');
  };
  q('#vsClose').onclick = () => callbacks.onClose?.();

  // Drag & drop onto canvas
  const wrap = q('#vsCanvasWrap');
  wrap.ondragover = e => { e.preventDefault(); wrap.classList.add('drag'); };
  wrap.ondragleave = () => wrap.classList.remove('drag');
  wrap.ondrop = e => {
    e.preventDefault(); wrap.classList.remove('drag');
    handleFile(e.dataTransfer?.files?.[0]);
  };

  // Trace controls
  q('#vsTrColors').oninput = e => { state.traceOpts.colorCount = +e.target.value; q('#vsTrColorsV').textContent = e.target.value; };
  q('#vsTrSmooth').oninput = e => { state.traceOpts.smoothness = +e.target.value / 100; q('#vsTrSmoothV').textContent = `${e.target.value}%`; };
  q('#vsTrSimp').oninput = e => { state.traceOpts.simplify = +e.target.value / 10; q('#vsTrSimpV').textContent = (+e.target.value / 10).toFixed(1); };
  q('#vsTrBg').onchange = e => { state.traceOpts.removeBg = e.target.checked; };
  q('#vsTrTol').oninput = e => { state.traceOpts.bgTolerance = +e.target.value; };
  q('#vsRetrace').onclick = runTrace;
  q('#vsVtraceBtn').onclick = runCloudVtracer;

  // Style & Transform controls
  q('#vsNewBtn').onclick = () => {
    pushHistory();
    state.layers = [];
    state.selectedId = null;
    state.sourceImage = null;
    state.inkstitchResult = null;
    state.showInkRender = false;
    syncInkPreview();
    q('#vsTraceEmpty').hidden = false;
    q('#vsTraceControls').hidden = true;
    renderAll();
    toast('Started blank vector canvas');
  };
  q('#vsFill').oninput = e => { const l = getSelected(); if (!l) return; l.fill = e.target.value; renderAll(); };
  q('#vsFillHex').onchange = e => {
    const l = getSelected(); if (!l) return;
    const raw = e.target.value.trim();
    if (/^#[0-9a-f]{6}$/i.test(raw)) { pushHistory(); l.fill = raw.toLowerCase(); renderAll(); }
    else if (raw.toLowerCase() === 'none') { pushHistory(); l.fill = 'none'; renderAll(); }
    else syncInspector();
  };
  q('#vsNoFill').onclick = () => { const l = getSelected(); if (!l) return; pushHistory(); l.fill = 'none'; renderAll(); };
  q('#vsStroke').oninput = e => { const l = getSelected(); if (!l) return; l.stroke = e.target.value; if (!l.strokeWidth) l.strokeWidth = 3; renderAll(); };
  q('#vsNoStroke').onclick = () => { const l = getSelected(); if (!l) return; pushHistory(); l.stroke = 'none'; l.strokeWidth = 0; renderAll(); };
  q('#vsStrokeW').oninput = e => { const l = getSelected(); if (!l) return; l.strokeWidth = Math.max(0, +e.target.value || 0); if (l.strokeWidth > 0 && (!l.stroke || l.stroke === 'none')) l.stroke = q('#vsStroke').value; renderAll(); };
  q('#vsOpacity').oninput = e => { const l = getSelected(); if (!l) return; l.opacity = +e.target.value / 100; renderAll(); };
  q('#vsTextVal').oninput = e => { const l = getSelected(); if (!l || l.type !== 'text') return; l.text = e.target.value; renderAll(); };
  q('#vsFontFamily').onchange = e => {
    const l = getSelected(); if (!l || l.type !== 'text') return;
    pushHistory();
    const fMeta = findStudioFont(e.target.value);
    l.fontFamily = e.target.value;
    l.fontId = fMeta.id;
    l.fontWeight = fMeta.defaultWeight;
    renderAll();
  };
  q('#vsFontWeight').oninput = e => {
    const l = getSelected(); if (!l || l.type !== 'text') return;
    l.fontWeight = +e.target.value;
    q('#vsFontWeightV').textContent = e.target.value;
    renderAll();
  };
  q('#vsFontBoost').oninput = e => {
    const l = getSelected(); if (!l || l.type !== 'text') return;
    l.thicknessBoostMm = +e.target.value / 10;
    q('#vsFontBoostV').textContent = l.thicknessBoostMm > 0 ? `+${l.thicknessBoostMm.toFixed(1)}mm` : '0mm';
    renderAll();
  };
  q('#vsBoldBtn').onclick = () => { const l = getSelected(); if (!l || l.type !== 'text') return; pushHistory(); l.bold = !l.bold; l.fontWeight = l.bold ? 800 : 400; renderAll(); };
  q('#vsItalicBtn').onclick = () => { const l = getSelected(); if (!l || l.type !== 'text') return; pushHistory(); l.italic = !l.italic; renderAll(); };
  q('#vsFontSize').oninput = e => { const l = getSelected(); if (!l || l.type !== 'text') return; l.fontSize = Math.max(10, +e.target.value || 40); renderAll(); };
  q('#vsTextCurve').oninput = e => { const l = getSelected(); if (!l || l.type !== 'text') return; l.curve = +e.target.value; renderAll(); };
  q('#vsFontFile').onchange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const fam = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9 _-]/g, '').trim() || `CustomFont_${Date.now()}`;
      const buf = await file.arrayBuffer();
      const face = new FontFace(fam, buf);
      await face.load();
      document.fonts.add(face);
      const sel = q('#vsFontFamily');
      const opt = document.createElement('option');
      opt.value = `"${fam}", sans-serif`;
      opt.textContent = `${fam} (Custom)`;
      sel.appendChild(opt);
      sel.value = opt.value;
      const l = getSelected();
      if (l && l.type === 'text') { pushHistory(); l.fontFamily = opt.value; renderAll(); }
      toast(`Loaded custom font "${fam}"`);
    } catch { toast('Could not load font file — use .TTF, .OTF, or .WOFF2'); }
  };
  q('#vsScale').oninput = e => { const l = getSelected(); if (!l) return; const s = +e.target.value / 100; l.scaleX = (l.scaleX < 0 ? -1 : 1) * s; l.scaleY = (l.scaleY < 0 ? -1 : 1) * s; q('#vsScaleV').textContent = `${e.target.value}%`; renderAll(); };
  q('#vsRot').oninput = e => { const l = getSelected(); if (!l) return; l.rotation = +e.target.value; q('#vsRotV').textContent = `${e.target.value}°`; renderAll(); };
  q('#vsFlipH').onclick = () => { const l = getSelected(); if (!l) return; pushHistory(); l.scaleX = -(l.scaleX ?? 1); renderAll(); };
  q('#vsFlipV').onclick = () => { const l = getSelected(); if (!l) return; pushHistory(); l.scaleY = -(l.scaleY ?? 1); renderAll(); };
  q('#vsCenter').onclick = () => { const l = getSelected(); if (!l) return; pushHistory(); const b = layerBounds(l); l.tx = (l.tx || 0) + (256 - b.cx); l.ty = (l.ty || 0) + (256 - b.cy); renderAll(); };
  q('#vsAlignBar').onclick = e => {
    const mode = e.target.closest('[data-align]')?.dataset.align;
    const l = getSelected(); if (!mode || !l) return;
    pushHistory();
    const b = layerBounds(l), pad = 24;
    if (mode === 'left') l.tx = (l.tx || 0) + (pad - b.x);
    if (mode === 'cx') l.tx = (l.tx || 0) + (CANVAS_W * 0.5 - b.cx);
    if (mode === 'right') l.tx = (l.tx || 0) + (CANVAS_W - pad - (b.x + b.w));
    if (mode === 'top') l.ty = (l.ty || 0) + (pad - b.y);
    if (mode === 'cy') l.ty = (l.ty || 0) + (CANVAS_H * 0.5 - b.cy);
    if (mode === 'bottom') l.ty = (l.ty || 0) + (CANVAS_H - pad - (b.y + b.h));
    renderAll();
  };
  q('#vsBackingBar').onclick = e => {
    const b = e.target.closest('.vs-bg-dot'); if (!b) return;
    artboard.style.backgroundColor = b.dataset.bg;
    for (const x of container.querySelectorAll('.vs-bg-dot')) x.setAttribute('aria-pressed', String(x === b));
  };
  q('#vsDup').onclick = () => {
    const l = getSelected(); if (!l) return;
    pushHistory();
    const copy = JSON.parse(JSON.stringify(l));
    copy.id = uid('copy'); copy.name = `${l.name} Copy`; copy.tx = (copy.tx || 0) + 18; copy.ty = (copy.ty || 0) + 18;
    state.layers.push(copy); state.selectedId = copy.id; renderAll();
  };
  q('#vsDel').onclick = () => {
    const l = getSelected(); if (!l) return;
    pushHistory();
    state.layers = state.layers.filter(x => x.id !== l.id);
    state.selectedId = state.layers[state.layers.length - 1]?.id || null;
    renderAll();
  };

  // Stitch controls
  const updateStitch = fn => {
    const l = getSelected(); if (!l) return;
    if (!l.stitch) l.stitch = defaultStitch();
    fn(l.stitch);
    renderAll();
  };
  q('#vsUnitToggle').onclick = () => {
    state.unit = state.unit === 'mm' ? 'in' : 'mm';
    q('#vsUnitToggle').textContent = state.unit;
    if (state.stitchPlan) q('#vsStatSize').textContent = formatDims(state.stitchPlan.boundsMm);
  };
  q('#vsShowHoop').onclick = () => {
    state.showHoop = !state.showHoop;
    q('#vsShowHoop').setAttribute('aria-pressed', String(state.showHoop));
    renderOverlay();
  };
  q('#vsShowJumps').onclick = () => {
    state.showJumps = !state.showJumps;
    q('#vsShowJumps').setAttribute('aria-pressed', String(state.showJumps));
    drawStitchCanvasOnly();
  };
  q('#vsShowNeedles').onclick = () => {
    state.showNeedlePoints = !state.showNeedlePoints;
    q('#vsShowNeedles').setAttribute('aria-pressed', String(state.showNeedlePoints));
    drawStitchCanvasOnly();
  };
  q('#vsCapSewBtn').onclick = () => {
    state.centerOutCap = !state.centerOutCap;
    q('#vsCapSewBtn').setAttribute('aria-pressed', String(state.centerOutCap));
    renderStitches();
    toast(state.centerOutCap ? 'Cap Driver Center-Out sew order ON' : 'Standard linear sew order');
  };
  q('#vsPuffPreset').onclick = () => {
    const l = getSelected(); if (!l) return;
    pushHistory();
    l.stitch = {
      ...(l.stitch || defaultStitch()),
      mode: 'satin',
      density: 7.2,
      satinWidth: 4.8,
      pullComp: 0.4,
      underlay: 'center',
      splitSatin: false,
      sheen: 'rayon',
    };
    setEmbroideryStyle('puff');
    toast('Applied 3D Puff Foam cap embroidery preset');
  };
  q('#vsStMode').onchange = e => updateStitch(s => { s.mode = e.target.value; });
  q('#vsStUnderlay').onchange = e => updateStitch(s => { s.underlay = e.target.value; });
  q('#vsStAngle').oninput = e => updateStitch(s => { s.angle = +e.target.value; q('#vsStAngleV').textContent = `${e.target.value}°`; });
  q('#vsStDens').oninput = e => updateStitch(s => { s.density = +e.target.value / 10; q('#vsStDensV').textContent = s.density.toFixed(1); });
  q('#vsStLen').oninput = e => updateStitch(s => { s.stitchLength = +e.target.value / 10; q('#vsStLenV').textContent = s.stitchLength.toFixed(1); });
  q('#vsStSatW').oninput = e => updateStitch(s => { s.satinWidth = +e.target.value / 10; q('#vsStSatWV').textContent = s.satinWidth.toFixed(1); });
  q('#vsStPull').oninput = e => updateStitch(s => { s.pullComp = +e.target.value / 10; q('#vsStPullV').textContent = `${s.pullComp.toFixed(1)}mm`; });
  q('#vsStInset').oninput = e => updateStitch(s => { s.insetMm = +e.target.value / 10; q('#vsStInsetV').textContent = `${s.insetMm >= 0 ? '+' : ''}${s.insetMm.toFixed(1)}mm`; });
  q('#vsStRound').oninput = e => updateStitch(s => { s.roundCornersMm = +e.target.value / 10; q('#vsStRoundV').textContent = `${s.roundCornersMm.toFixed(1)}mm`; });
  q('#vsStFeather').oninput = e => updateStitch(s => { s.featherMm = +e.target.value / 10; q('#vsStFeatherV').textContent = `${s.featherMm.toFixed(1)}mm`; });
  q('#vsStHand').oninput = e => updateStitch(s => { s.handStitch = +e.target.value; q('#vsStHandV').textContent = `${s.handStitch}%`; });
  q('#vsLayerSearch').oninput = e => { state.layerSearch = e.target.value; renderLayersList(); };
  q('#vsLayerFilter').onchange = e => { state.layerFilter = e.target.value; renderLayersList(); };
  q('#vsStSplit').onchange = e => updateStitch(s => { s.splitSatin = e.target.checked; });
  q('#vsInsertOutline').onclick = () => {
    const l = getSelected(); if (!l) return;
    const rings = layerToPolygons(l);
    if (!rings.length) { toast('Select a vector shape first'); return; }
    pushHistory();
    const outLayer = {
      id: uid('outline'),
      name: `${l.name} Outline`,
      type: 'path',
      loops: rings,
      d: rings.map(r => polygonToSvgPath(r, 0.25)).join(' '),
      closed: true,
      fill: 'none',
      stroke: l.stroke && l.stroke !== 'none' ? l.stroke : '#ffffff',
      strokeWidth: 3,
      opacity: 1,
      visible: true,
      locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: {...defaultStitch('satin', 0), satinWidth: 3.0, density: 4.5},
    };
    state.layers.push(outLayer);
    state.selectedId = outLayer.id;
    renderAll();
    toast('Inserted exact-edge Satin outline');
  };
  q('#vsInsertBorder').onclick = () => {
    const l = getSelected(); if (!l) return;
    const rings = layerToPolygons(l);
    if (!rings.length) { toast('Select a vector shape first'); return; }
    const pxPerMm = CANVAS_W / Math.max(25, state.hoopMm || 70);
    const expanded = rings.map(r => offsetRing(r, 3.0 * pxPerMm));
    pushHistory();
    const borderLayer = {
      id: uid('border'),
      name: `${l.name} Border`,
      type: 'path',
      loops: expanded,
      d: expanded.map(r => polygonToSvgPath(r, 0.25)).join(' '),
      closed: true,
      fill: 'none',
      stroke: l.stroke && l.stroke !== 'none' ? l.stroke : '#c8ff00',
      strokeWidth: 4,
      opacity: 1,
      visible: true,
      locked: false,
      tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
      stitch: {...defaultStitch('faux_merrow', 0), satinWidth: 3.8, density: 4.8},
    };
    state.layers.push(borderLayer);
    state.selectedId = borderLayer.id;
    renderAll();
    toast('Inserted 3mm offset Faux Merrow patch border');
  };
  q('#vsCopySt').onclick = () => {
    const l = getSelected(); if (!l?.stitch) return;
    state.copiedStitch = JSON.parse(JSON.stringify(l.stitch));
    toast('Copied stitch properties');
  };
  q('#vsPasteSt').onclick = () => {
    const l = getSelected();
    if (!l || !state.copiedStitch) { toast('Copy a layer stitch style first'); return; }
    pushHistory();
    l.stitch = JSON.parse(JSON.stringify(state.copiedStitch));
    renderAll();
    toast('Pasted stitch properties');
  };
  q('#vsStSheen').onchange = e => updateStitch(s => { s.sheen = e.target.value; });
  q('#vsStAll').onclick = () => {
    const l = getSelected(); if (!l?.stitch) return;
    pushHistory();
    for (const x of state.layers) x.stitch = {...l.stitch};
    renderAll();
    toast('Applied stitch pattern to all layers');
  };
  q('#vsHoopMm').onchange = e => {
    state.hoopMm = Math.max(30, +e.target.value || 70);
    renderStitches();
    renderOverlay();
    toast(`Hoop calibrated to ${state.hoopMm}mm width`);
  };

  function stopSim() {
    state.simPlaying = false;
    cancelAnimationFrame(state.simRaf);
    q('#vsSimPlay').textContent = '▶';
  }
  function syncSimUI() {
    const pct = Math.round(state.simFrac * 100);
    q('#vsSimScrub').value = String(pct);
    q('#vsSimPct').textContent = `${pct}%`;
  }
  function stepSim() {
    if (!state.simPlaying) return;
    state.simFrac = Math.min(1, state.simFrac + 0.008 * state.simSpeed);
    syncSimUI();
    drawStitchCanvasOnly();
    if (state.simFrac >= 1) { stopSim(); return; }
    state.simRaf = requestAnimationFrame(stepSim);
  }
  q('#vsSimPlay').onclick = () => {
    if (state.simPlaying) { stopSim(); return; }
    if (state.viewMode === 'vector') {
      state.viewMode = 'stitch';
      for (const x of container.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x.dataset.view === 'stitch'));
      renderVectorSvg();
    }
    if (state.simFrac >= 0.999) state.simFrac = 0.02;
    state.simPlaying = true;
    q('#vsSimPlay').textContent = '⏸';
    stepSim();
  };
  q('#vsSimSpeed').onclick = () => {
    state.simSpeed = state.simSpeed === 1 ? 4 : state.simSpeed === 4 ? 10 : 1;
    q('#vsSimSpeed').textContent = `${state.simSpeed}×`;
  };
  q('#vsSimScrub').oninput = e => {
    stopSim();
    state.simFrac = Math.max(0, Math.min(1, +e.target.value / 100));
    syncSimUI();
    drawStitchCanvasOnly();
  };

  // Hosted Ink/Stitch CLI integration (Eshu-Ruky/cli-anything-inkstitch)
  const inkImg = q('#vsInkImg');
  const inkStatus = q('#vsInkStatus');
  const inkToggleBtn = q('#vsInkToggle');
  function syncInkPreview() {
    const has = Boolean(state.inkstitchResult?.preview_png);
    inkToggleBtn.hidden = !has;
    inkToggleBtn.setAttribute('aria-pressed', String(has && state.showInkRender));
    inkToggleBtn.textContent = state.showInkRender ? '✓ Ink/Stitch View' : 'Show Ink/Stitch';
    inkImg.hidden = !(has && state.showInkRender);
    if (has) inkImg.src = state.inkstitchResult.preview_png;
    svgEl.style.opacity = (has && state.showInkRender) ? '0' : (state.viewMode === 'stitch' ? '0' : '1');
    stitchCanvas.style.opacity = (has && state.showInkRender) ? '0' : (state.viewMode === 'vector' ? '0' : (state.viewMode === 'split' ? '0.88' : '1'));
  }
  inkToggleBtn.onclick = () => {
    if (!state.inkstitchResult?.preview_png) return;
    state.showInkRender = !state.showInkRender;
    syncInkPreview();
  };
  q('#vsInkCfg').onclick = async () => {
    const next = window.prompt(
      'Hosted Ink/Stitch CLI API URL (e.g. https://cap-studio-inkstitch-xxx.run.app or http://localhost:8080):',
      state.inkstitchApiUrl || 'http://localhost:8080',
    );
    if (next === null) return;
    const clean = next.trim().replace(/\/+$/, '');
    state.inkstitchApiUrl = clean;
    try { localStorage.setItem(INKSTITCH_API_KEY, clean); } catch {}
    if (!clean) {
      inkStatus.textContent = 'LITE ENGINE';
      inkStatus.className = 'vs-ink-pill';
      toast('Switched to built-in browser stitch engine');
      return;
    }
    inkStatus.textContent = 'CHECKING…';
    inkStatus.className = 'vs-ink-pill';
    try {
      const r = await inkFetch(clean, '/health');
      const d = await r.json();
      if (r.ok && d.status === 'ok') {
        inkStatus.textContent = 'CLI ONLINE';
        inkStatus.className = 'vs-ink-pill ok';
        toast('Connected to hosted cli-anything-inkstitch engine');
      } else {
        inkStatus.textContent = 'CLI DEGRADED';
        inkStatus.className = 'vs-ink-pill err';
        toast('Ink/Stitch API responded but doctor reported warnings');
      }
    } catch {
      inkStatus.textContent = 'CLI OFFLINE';
      inkStatus.className = 'vs-ink-pill err';
      toast('Could not reach Ink/Stitch API URL — check server & CORS');
    }
  };
  async function runInkstitchRender() {
    let apiUrl = (state.inkstitchApiUrl || '').trim().replace(/\/+$/, '');
    if (!apiUrl) {
      q('#vsInkCfg').click();
      apiUrl = (state.inkstitchApiUrl || '').trim().replace(/\/+$/, '');
      if (!apiUrl) return;
    }
    const btn = q('#vsInkRender');
    btn.disabled = true;
    btn.textContent = '⏳ Rendering…';
    inkStatus.textContent = 'INK/STITCH…';
    inkStatus.className = 'vs-ink-pill';
    try {
      const sentKey = currentInkKey();
      const textLayer = state.layers.find(l => l.visible !== false && l.type === 'text');
      const nonTextLayers = state.layers.filter(l => l.visible !== false && l.type !== 'text');
      const body = {
        style: state.embroideryStyle === 'flat' ? 'flat' : 'puff',
        width_mm: Number(state.hoopMm || 70),
        height_mm: Math.min(54, Math.round(Number(state.hoopMm || 70) * 0.75)),
        cap_style: callbacks.getCapStyle?.() || 'structured',
        formats: ['dst', 'pes', 'jef', 'exp'],
      };
      if (nonTextLayers.length) {
        body.svg = buildStandaloneSvg(nonTextLayers, CANVAS_W, CANVAS_H);
      } else if (!textLayer && state.sourceImage?.dataUrl) {
        body.png_data_url = state.sourceImage.dataUrl;
      }
      if (textLayer && (textLayer.text || '').trim()) {
        const fMeta = findStudioFont(textLayer.fontId || textLayer.fontFamily);
        body.text = textLayer.text.trim();
        body.font_id = fMeta.id;
        body.font_weight = Number(textLayer.fontWeight || fMeta.defaultWeight || 700);
        body.text_color = (textLayer.fill && textLayer.fill !== 'none') ? textLayer.fill : '#ffffff';
      }
      const res = await inkFetch(apiUrl, '/api/render', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.preview_png) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      if (sentKey !== currentInkKey()) {
        inkStatus.textContent = 'EDITED';
        inkStatus.className = 'vs-ink-pill';
        toast('Design changed while rendering: press ⚡ Ink/Stitch again');
        return;
      }
      state.inkstitchKey = sentKey;
      state.inkstitchResult = data;
      state.showInkRender = true;
      syncInkPreview();
      if (data.stats?.stitches) q('#vsStatCount').textContent = Number(data.stats.stitches).toLocaleString();
      if (data.stats?.width_mm && data.stats?.height_mm) {
        q('#vsStatSize').textContent = `${data.stats.width_mm}×${data.stats.height_mm}mm`;
      }
      inkStatus.textContent = `INK/STITCH ✓`;
      inkStatus.className = 'vs-ink-pill ok';
      const warnNote = data.warnings?.length ? ` (${data.warnings[0]})` : '';
      toast(`Ink/Stitch ${state.embroideryStyle === 'puff' ? '3D Puff' : 'Flat'} render ready · ${Number(data.stats?.stitches || 0).toLocaleString()} stitches${warnNote}`);
    } catch (err) {
      inkStatus.textContent = 'CLI ERROR';
      inkStatus.className = 'vs-ink-pill err';
      toast(`Ink/Stitch render failed: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '⚡ Ink/Stitch';
    }
  }
  q('#vsInkRender').onclick = runInkstitchRender;

  function downloadBase64(b64, filename, mime = 'application/octet-stream') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    triggerDownload(new Blob([bytes], {type: mime}), filename);
  }

  function openWithTextSpec(spec, opts = {}) {
    if (opts.slot) syncCapSlots(opts.slot);
    if (opts.embroideryStyle || spec?.embroideryStyle) setEmbroideryStyle(opts.embroideryStyle || spec.embroideryStyle || 'puff');
    const fMeta = findStudioFont(spec?.fontId || spec?.fontFamily);
    pushHistory();
    state.inkstitchResult = null;
    state.showInkRender = false;
    state.layers = [{
      id: uid('text'),
      name: spec?.text || 'Custom Name',
      type: 'text',
      text: spec?.text || 'RUKY',
      fontId: fMeta.id,
      fontFamily: fMeta.family,
      fontWeight: spec?.fontWeight || fMeta.defaultWeight,
      thicknessBoostMm: Number(spec?.thicknessBoostMm ?? 0.3),
      fontSize: Math.max(36, Math.min(96, Math.round(380 / Math.max(3.6, (spec?.text || 'RUKY').length * 0.65)))),
      bold: (spec?.fontWeight || fMeta.defaultWeight) >= 600,
      italic: false,
      curve: Number(spec?.curve || 0),
      cx: 256,
      cy: 256,
      x: 256,
      y: 256,
      fill: spec?.color || '#ffffff',
      stroke: 'none',
      strokeWidth: 0,
      opacity: 1,
      stitch: defaultStitch('satin', 90),
    }];
    state.selectedId = state.layers[0].id;
    syncInkPreview();
    renderAll();
    toast(`Loaded "${spec?.text || 'Custom Name'}" (${fMeta.family.split(',')[0]}) in Embroidery Studio`);
  }

  // Exports & Apply to 3D Cap
  q('#vsDlJson').onclick = () => {
    const json = serializeVectorProject(state.layers, state.hoopMm);
    triggerDownload(new Blob([json], {type: 'application/json'}), 'cap-studio-vector-project.json');
    toast('Saved Vector & Stitch project (.json)');
  };
  q('#vsDlSvg').onclick = () => {
    dropStaleInkRender();
    if (state.inkstitchResult?.files?.svg) {
      downloadBase64(state.inkstitchResult.files.svg, `cap-studio-inkstitch-${state.hoopMm}mm.svg`, 'image/svg+xml');
      toast('Downloaded Ink/Stitch production .SVG');
      return;
    }
    const svgStr = buildStandaloneSvg(state.layers, CANVAS_W, CANVAS_H);
    triggerDownload(new Blob([svgStr], {type: 'image/svg+xml'}), 'cap-studio-vector.svg');
    toast('Downloaded editable .SVG');
  };
  q('#vsDlMach').onclick = () => {
    dropStaleInkRender();
    const fmt = q('#vsMachFmt').value || 'dst';
    if (state.inkstitchResult?.files?.[fmt]) {
      downloadBase64(state.inkstitchResult.files[fmt], `cap-studio-inkstitch-${state.hoopMm}mm.${fmt}`);
      toast(`Downloaded real Ink/Stitch .${fmt.toUpperCase()} (${Number(state.inkstitchResult.stats?.stitches || 0).toLocaleString()} stitches)`);
      return;
    }
    const pxPerMm = CANVAS_W / Math.max(25, state.hoopMm || 70);
    const plan = state.stitchPlan || buildStitchPlan(state.layers, pxPerMm);
    if (!plan.totalStitches) { toast('Enable a stitch pattern on at least one layer first (or click ⚡ Ink/Stitch)'); return; }
    const exporters = {
      dst: {fn: () => exportDST(plan, {label: 'CAP STUDIO', pxPerMm}), name: 'Tajima .DST'},
      pes: {fn: () => exportPES(plan, {label: 'CAP STUDIO', pxPerMm}), name: 'Brother .PES'},
      exp: {fn: () => exportEXP(plan, {pxPerMm}), name: 'Melco .EXP'},
      jef: {fn: () => exportJEF(plan, {pxPerMm}), name: 'Janome .JEF'},
    };
    const exp = exporters[fmt] || exporters.dst;
    triggerDownload(new Blob([exp.fn()], {type: 'application/octet-stream'}), `cap-studio-${state.hoopMm}mm.${fmt}`);
    toast(`Downloaded ${state.hoopMm}mm ${exp.name} (${plan.totalStitches.toLocaleString()} stitches)`);
  };
  q('#vsWorksheet').onclick = async () => {
    dropStaleInkRender();
    const pxPerMm = CANVAS_W / Math.max(25, state.hoopMm || 70);
    const plan = state.stitchPlan || buildStitchPlan(state.layers, pxPerMm);
    const previewUrl = (state.inkstitchResult?.preview_png && state.showInkRender)
      ? state.inkstitchResult.preview_png
      : await renderToPngDataUrl(768, true);
    const wMm = state.inkstitchResult?.stats?.width_mm || plan.boundsMm?.width || 0;
    const hMm = state.inkstitchResult?.stats?.height_mm || plan.boundsMm?.height || 0;
    const totalStitches = state.inkstitchResult?.stats?.stitches || plan.totalStitches;
    const rows = plan.blocks.map((b, idx) => {
      const ti = matchThreadInfo(b.color);
      return `<tr><td>${idx + 1}</td><td><span class="sw" style="background:${escXml(b.color)}"></span>${escXml(ti.brand)} ${escXml(ti.code)} · ${escXml(ti.name)}</td><td>${escXml(b.mode)}</td><td>${b.stitchCount.toLocaleString()}</td></tr>`;
    }).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Cap Studio — Production Worksheet</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;max-width:820px;margin:28px auto;padding:0 20px}
h1{margin:0 0 4px;font-size:22px;letter-spacing:.04em} .sub{color:#555;margin:0 0 18px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:20px}
.kpi{border:1px solid #ddd;border-radius:8px;padding:10px 12px}.kpi small{display:block;font-size:11px;color:#666;text-transform:uppercase}.kpi b{font-size:18px}
.grid{display:grid;grid-template-columns:280px 1fr;gap:20px;align-items:start}
.prev{border:1px solid #ddd;border-radius:8px;padding:12px;background:#f7f7f8;text-align:center}.prev img{max-width:100%;height:auto}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #e5e5e5;font-size:13px}
th{background:#f3f4f6;font-size:11px;text-transform:uppercase;color:#444}
.sw{display:inline-block;width:12px;height:12px;border-radius:3px;border:1px solid #999;margin-right:7px;vertical-align:-2px}
@media print{.noprint{display:none}}</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:center">
  <div><h1>CAP STUDIO · PRODUCTION WORKSHEET</h1><p class="sub">Hoop Calibration: ${state.hoopMm} mm · ${state.inkstitchResult ? 'Verified via cli-anything-inkstitch · ' : ''}Generated ${new Date().toLocaleDateString()}</p></div>
  <button class="noprint" onclick="window.print()" style="padding:8px 14px;font-weight:600;cursor:pointer">Print / Save PDF</button>
</div>
<div class="kpis">
  <div class="kpi"><small>Dimensions</small><b>${Number(wMm).toFixed(1)} × ${Number(hMm).toFixed(1)} mm</b><div style="font-size:11px;color:#666">${(wMm / 25.4).toFixed(2)} × ${(hMm / 25.4).toFixed(2)} in</div></div>
  <div class="kpi"><small>Stitch Count</small><b>${Number(totalStitches).toLocaleString()}</b></div>
  <div class="kpi"><small>Colors · Trims</small><b>${plan.blocks.length} · ${plan.trims || 0}</b></div>
  <div class="kpi"><small>Est. Sew Time</small><b>${plan.estMinutes} min</b><div style="font-size:11px;color:#666">@ 750 SPM</div></div>
</div>
<div class="grid">
  <div class="prev"><img src="${previewUrl}" alt="Stitch Preview"><div style="font-size:11px;color:#666;margin-top:6px">Stitch preview · not to scale</div></div>
  <div><h3 style="margin:0 0 8px">Sewing Sequence</h3><table><thead><tr><th>#</th><th>Thread</th><th>Pattern</th><th>Stitches</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No stitches</td></tr>'}</tbody></table></div>
</div></body></html>`;
    const w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(html); w.document.close(); }
    else triggerDownload(new Blob([html], {type: 'text/html'}), `cap-studio-worksheet-${state.hoopMm}mm.html`);
    toast('Opened Production Worksheet');
  };
  q('#vsDlPng').onclick = async () => {
    dropStaleInkRender();
    const url = (state.inkstitchResult?.preview_png && state.showInkRender)
      ? state.inkstitchResult.preview_png
      : await renderToPngDataUrl(2048, state.viewMode !== 'vector');
    const a = document.createElement('a'); a.href = url; a.download = 'cap-studio-patch.png'; a.click();
    toast('Downloaded patch PNG');
  };
  q('#vsSlotSel').onchange = e => { syncCapSlots(e.target.value); };
  q('#vsApplyCap').onclick = async () => {
    dropStaleInkRender();
    const useInk = Boolean(state.inkstitchResult?.preview_png);
    const url = useInk
      ? state.inkstitchResult.preview_png
      : await renderToPngDataUrl(1024, state.viewMode !== 'vector');
    const pxPerMm = CANVAS_W / Math.max(20, state.hoopMm || 70);
    const livePlan = state.stitchPlan || buildStitchPlan(state.layers, pxPerMm, {autoRoute: true, centerOutCap: state.centerOutCap});
    const textLayer = state.layers.find(l => l.visible !== false && l.type === 'text');
    const textSpec = textLayer ? {
      text: textLayer.text,
      fontId: findStudioFont(textLayer.fontId || textLayer.fontFamily).id,
      fontFamily: textLayer.fontFamily,
      fontWeight: textLayer.fontWeight || 700,
      thicknessBoostMm: Number(textLayer.thicknessBoostMm ?? 0.3),
      curve: Number(textLayer.curve || 0),
      color: textLayer.fill || '#ffffff',
      embroideryStyle: state.embroideryStyle,
    } : null;
    callbacks.onApplyToCap?.(
      url,
      state.applySlot,
      textLayer ? `"${textLayer.text}"` : (state.sourceImage?.name ? `Embroidered: ${state.sourceImage.name}` : 'Embroidered Patch'),
      {
        embroideryStyle: state.embroideryStyle,
        inkstitchVerified: useInk,
        inkstitchStats: useInk ? state.inkstitchResult.stats : null,
        inkstitchFiles: useInk ? state.inkstitchResult.files : null,
        stitchPlan: livePlan?.blocks?.length ? livePlan : null,
        textSpec,
      },
    );
  };

  // Keyboard shortcuts when Vector Studio overlay is active
  const TOOL_KEYS = {v: 'select', a: 'node', p: 'pen', k: 'satin_block', b: 'brush', m: 'measure', r: 'rect', o: 'ellipse', s: 'star', h: 'shield', t: 'text'};
  window.addEventListener('keydown', e => {
    if (container.hidden) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'd') { e.preventDefault(); q('#vsDup').click(); return; }
    if (k === 'enter') {
      if (state.tool === 'satin_block' && state.satinBlockPts.length >= 4) { e.preventDefault(); finishSatinBlock(); return; }
      if (state.tool === 'pen' && state.penPts.length >= 2) { e.preventDefault(); finishPen(state.penPts.length >= 3); return; }
    }
    if (k === 'escape') {
      if (state.simPlaying) { stopSim(); }
      else if (state.satinBlockPts.length) { state.satinBlockPts = []; renderOverlay(); }
      else if (state.penPts.length) { state.penPts = []; renderOverlay(); }
      else if (state.measureLine) { state.measureLine = null; renderOverlay(); }
      else if (state.tool !== 'select') { setTool('select'); }
      else callbacks.onClose?.();
      return;
    }
    if ((k === 'delete' || k === 'backspace') && getSelected()) { e.preventDefault(); q('#vsDel').click(); return; }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      const l = getSelected(); if (!l) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 2;
      if (k === 'arrowup') l.ty = (l.ty || 0) - step;
      if (k === 'arrowdown') l.ty = (l.ty || 0) + step;
      if (k === 'arrowleft') l.tx = (l.tx || 0) - step;
      if (k === 'arrowright') l.tx = (l.tx || 0) + step;
      renderAll();
      return;
    }
    if (!mod && TOOL_KEYS[k]) { e.preventDefault(); setTool(TOOL_KEYS[k]); }
  });

  // Auto-fit artboard cleanly on smaller tablet/mobile viewports
  if (wrap.clientWidth > 0 && wrap.clientWidth < CANVAS_W + 48) {
    state.zoom = Math.max(0.45, Number(((wrap.clientWidth - 36) / CANVAS_W).toFixed(2)));
  }

  syncCapSlots(state.applySlot);
  renderAll();
  return {
    openWithImageUrl: (url, name, opts = {}) => {
      state.inkstitchResult = null;
      state.showInkRender = false;
      syncInkPreview();
      if (opts.slot) syncCapSlots(opts.slot);
      if (opts.embroideryStyle) setEmbroideryStyle(opts.embroideryStyle);
      if (opts.svgUrl) return loadSvgUrl(opts.svgUrl, name, url);
      return loadImageUrlForTrace(url, name);
    },
    openWithTextSpec,
    syncCapSlots,
    refresh: renderAll,
  };
}
