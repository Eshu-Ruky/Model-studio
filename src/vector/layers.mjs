// Turns an SVG into the shapes the cap page digitizes itself (logos that were not opened in
// the Embroidery Studio), and reads the drawing the first Embroidery Studio kept.

import {polygonToSvgPath} from './tracer.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CANVAS_W = 512;
const CANVAS_H = 512;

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

/** The drawing the first Embroidery Studio kept in the browser. */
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
