// Pure client-side Stitch-to-PBR Texture Generator (Tier 2: .DST / SVG / Layers -> PBR Thread Maps).
// Inspired by manthrax/dst-format (Three.js PBR stitch binding) and davidmedeel/embroidery-render
// (analytical cylindrical thread cross-section shading, needle entry dimples, and overlap shadows).
// Zero external dependencies — runs identically in browser and Node.js unit tests.

import {
  buildStitchPlan,
  generateTatamiStitches,
  generateSatinBorderStitches,
  offsetRing,
  parseDST,
} from './stitch.mjs';
import {traceImageData, polygonArea} from './tracer.mjs';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function parseColorRgb(color) {
  if (!color || color === 'none') return null;
  const s = String(color).trim().toLowerCase();
  if (s[0] === '#') {
    const h = s.slice(1);
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    if (h.length >= 6) {
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
  }
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(s);
  if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
  if (s === 'white') return [255, 255, 255];
  if (s === 'black') return [12, 13, 16];
  return [235, 238, 244];
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}

// ============================================================================
// 1. Pure-JS SVG Path Flattener (zero DOM dependency, full VTracer + SVG support)
// ============================================================================

function flattenCubic(x0, y0, x1, y1, x2, y2, x3, y3, out, stepPx = 3.2) {
  const chord = Math.hypot(x3 - x0, y3 - y0);
  const poly = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
  if (poly < 0.25) return;
  if (poly - chord < 0.16 && chord <= stepPx * 2.5) {
    out.push([x3, y3]);
    return;
  }
  const steps = clamp(Math.ceil(poly / stepPx), 2, 18);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt, t2 = t * t;
    const x = mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3;
    const y = mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3;
    out.push([x, y]);
  }
}

function flattenQuad(x0, y0, x1, y1, x2, y2, out, stepPx = 3.2) {
  const cx1 = x0 + (2 / 3) * (x1 - x0);
  const cy1 = y0 + (2 / 3) * (y1 - y0);
  const cx2 = x2 + (2 / 3) * (x1 - x2);
  const cy2 = y2 + (2 / 3) * (y1 - y2);
  flattenCubic(x0, y0, cx1, cy1, cx2, cy2, x2, y2, out, stepPx);
}

/**
 * Sample an SVG path `d` attribute into closed/open polygon loops in raw SVG coordinates.
 * Handles M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t, A/a, Z/z and VTracer compound holes.
 */
export function sampleSvgPathToLoops(d, stepPx = 3.2) {
  if (!d || typeof d !== 'string') return [];
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!tokens || !tokens.length) return [];

  const loops = [];
  let curLoop = null;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let lastCpx = 0, lastCpy = 0, lastCmd = '';
  let cmd = '';
  let idx = 0;

  const isCmd = t => /^[A-Za-z]$/.test(t);
  const nextNum = () => (idx < tokens.length && !isCmd(tokens[idx]) ? parseFloat(tokens[idx++]) : NaN);
  const pushLoop = () => {
    if (curLoop && curLoop.length >= 3) {
      const first = curLoop[0], last = curLoop[curLoop.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.05) curLoop.pop();
      if (curLoop.length >= 3) loops.push(curLoop);
    }
    curLoop = null;
  };

  while (idx < tokens.length) {
    if (isCmd(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      idx++;
      continue;
    }

    if (cmd === 'Z' || cmd === 'z') {
      cx = sx;
      cy = sy;
      pushLoop();
      lastCmd = cmd;
      cmd = '';
      continue;
    }

    if (cmd === 'M' || cmd === 'm') {
      pushLoop();
      const x = nextNum(), y = nextNum();
      if (!Number.isFinite(x) || !Number.isFinite(y)) break;
      cx = cmd === 'm' ? cx + x : x;
      cy = cmd === 'm' ? cy + y : y;
      sx = cx;
      sy = cy;
      curLoop = [[cx, cy]];
      lastCmd = cmd;
      // Subsequent coordinate pairs after M/m are implicit L/l
      cmd = cmd === 'm' ? 'l' : 'L';
      continue;
    }

    if (!curLoop) curLoop = [[cx, cy]];

    if (cmd === 'L' || cmd === 'l') {
      const x = nextNum(), y = nextNum();
      if (!Number.isFinite(x) || !Number.isFinite(y)) break;
      const nx = cmd === 'l' ? cx + x : x;
      const ny = cmd === 'l' ? cy + y : y;
      curLoop.push([nx, ny]);
      cx = nx; cy = ny;
      lastCmd = cmd;
    } else if (cmd === 'H' || cmd === 'h') {
      const x = nextNum();
      if (!Number.isFinite(x)) break;
      cx = cmd === 'h' ? cx + x : x;
      curLoop.push([cx, cy]);
      lastCmd = cmd;
    } else if (cmd === 'V' || cmd === 'v') {
      const y = nextNum();
      if (!Number.isFinite(y)) break;
      cy = cmd === 'v' ? cy + y : y;
      curLoop.push([cx, cy]);
      lastCmd = cmd;
    } else if (cmd === 'C' || cmd === 'c') {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x3 = nextNum(), y3 = nextNum();
      if (!Number.isFinite(y3)) break;
      const rel = cmd === 'c';
      const ax1 = rel ? cx + x1 : x1, ay1 = rel ? cy + y1 : y1;
      const ax2 = rel ? cx + x2 : x2, ay2 = rel ? cy + y2 : y2;
      const ax3 = rel ? cx + x3 : x3, ay3 = rel ? cy + y3 : y3;
      flattenCubic(cx, cy, ax1, ay1, ax2, ay2, ax3, ay3, curLoop, stepPx);
      lastCpx = ax2; lastCpy = ay2;
      cx = ax3; cy = ay3;
      lastCmd = cmd;
    } else if (cmd === 'S' || cmd === 's') {
      const x2 = nextNum(), y2 = nextNum(), x3 = nextNum(), y3 = nextNum();
      if (!Number.isFinite(y3)) break;
      const rel = cmd === 's';
      const hasPrev = lastCmd === 'C' || lastCmd === 'c' || lastCmd === 'S' || lastCmd === 's';
      const ax1 = hasPrev ? 2 * cx - lastCpx : cx;
      const ay1 = hasPrev ? 2 * cy - lastCpy : cy;
      const ax2 = rel ? cx + x2 : x2, ay2 = rel ? cy + y2 : y2;
      const ax3 = rel ? cx + x3 : x3, ay3 = rel ? cy + y3 : y3;
      flattenCubic(cx, cy, ax1, ay1, ax2, ay2, ax3, ay3, curLoop, stepPx);
      lastCpx = ax2; lastCpy = ay2;
      cx = ax3; cy = ay3;
      lastCmd = cmd;
    } else if (cmd === 'Q' || cmd === 'q') {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum();
      if (!Number.isFinite(y2)) break;
      const rel = cmd === 'q';
      const ax1 = rel ? cx + x1 : x1, ay1 = rel ? cy + y1 : y1;
      const ax2 = rel ? cx + x2 : x2, ay2 = rel ? cy + y2 : y2;
      flattenQuad(cx, cy, ax1, ay1, ax2, ay2, curLoop, stepPx);
      lastCpx = ax1; lastCpy = ay1;
      cx = ax2; cy = ay2;
      lastCmd = cmd;
    } else if (cmd === 'T' || cmd === 't') {
      const x2 = nextNum(), y2 = nextNum();
      if (!Number.isFinite(y2)) break;
      const rel = cmd === 't';
      const hasPrev = lastCmd === 'Q' || lastCmd === 'q' || lastCmd === 'T' || lastCmd === 't';
      const ax1 = hasPrev ? 2 * cx - lastCpx : cx;
      const ay1 = hasPrev ? 2 * cy - lastCpy : cy;
      const ax2 = rel ? cx + x2 : x2, ay2 = rel ? cy + y2 : y2;
      flattenQuad(cx, cy, ax1, ay1, ax2, ay2, curLoop, stepPx);
      lastCpx = ax1; lastCpy = ay1;
      cx = ax2; cy = ay2;
      lastCmd = cmd;
    } else if (cmd === 'A' || cmd === 'a') {
      const rx = Math.abs(nextNum()), ry = Math.abs(nextNum()), rot = nextNum();
      const laf = nextNum(), sf = nextNum(), ex = nextNum(), ey = nextNum();
      if (!Number.isFinite(ey)) break;
      const ax = cmd === 'a' ? cx + ex : ex;
      const ay = cmd === 'a' ? cy + ey : ey;
      // Approximate arc with subdivided points along chord/ellipse
      const steps = clamp(Math.ceil(Math.hypot(ax - cx, ay - cy) / Math.max(2, stepPx)), 4, 16);
      if (rx < 1e-3 || ry < 1e-3) {
        curLoop.push([ax, ay]);
      } else {
        const phi = ((rot || 0) * Math.PI) / 180;
        const cosP = Math.cos(phi), sinP = Math.sin(phi);
        const dx2 = (cx - ax) * 0.5, dy2 = (cy - ay) * 0.5;
        const x1p = cosP * dx2 + sinP * dy2;
        const y1p = -sinP * dx2 + cosP * dy2;
        let rxS = rx, ryS = ry;
        const lam = (x1p * x1p) / (rxS * rxS) + (y1p * y1p) / (ryS * ryS);
        if (lam > 1) { const sl = Math.sqrt(lam); rxS *= sl; ryS *= sl; }
        const num = Math.max(0, rxS * rxS * ryS * ryS - rxS * rxS * y1p * y1p - ryS * ryS * x1p * x1p);
        const den = rxS * rxS * y1p * y1p + ryS * ryS * x1p * x1p || 1;
        const coef = (laf === sf ? -1 : 1) * Math.sqrt(num / den);
        const cxp = coef * (rxS * y1p) / ryS;
        const cyp = coef * -(ryS * x1p) / rxS;
        const mcx = cosP * cxp - sinP * cyp + (cx + ax) * 0.5;
        const mcy = sinP * cxp + cosP * cyp + (cy + ay) * 0.5;
        const ang = (ux, uy, vx, vy) => {
          const dot = ux * vx + uy * vy;
          const mag = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
          const a = Math.acos(clamp(dot / mag, -1, 1));
          return ux * vy - uy * vx < 0 ? -a : a;
        };
        const t1 = ang(1, 0, (x1p - cxp) / rxS, (y1p - cyp) / ryS);
        let dt = ang((x1p - cxp) / rxS, (y1p - cyp) / ryS, (-x1p - cxp) / rxS, (-y1p - cyp) / ryS);
        if (!sf && dt > 0) dt -= Math.PI * 2;
        if (sf && dt < 0) dt += Math.PI * 2;
        for (let i = 1; i <= steps; i++) {
          const a = t1 + (dt * i) / steps;
          const px = rxS * Math.cos(a), py = ryS * Math.sin(a);
          curLoop.push([cosP * px - sinP * py + mcx, sinP * px + cosP * py + mcy]);
        }
      }
      cx = ax; cy = ay;
      lastCmd = cmd;
    } else {
      idx++;
    }
  }
  pushLoop();
  return loops;
}

function getAttr(tagStr, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(tagStr);
  return m ? (m[1] ?? m[2] ?? '') : '';
}

/**
 * Parse an SVG string into vector layers mapped directly to target texture pixel space [0..outW, 0..outH],
 * optionally cropped to source content box `cropBox` (`{x0, y0, x1, y1}` in `srcW x srcH`).
 */
export function parseSvgForStitchPBR(svgText, {outW = 512, outH = 512, srcW = 0, srcH = 0, cropBox = null} = {}) {
  if (!svgText || typeof svgText !== 'string') return {layers: [], viewBox: [0, 0, outW, outH]};
  const svgTagMatch = /<svg\b[^>]*>/i.exec(svgText);
  if (!svgTagMatch) return {layers: [], viewBox: [0, 0, outW, outH]};
  const svgTag = svgTagMatch[0];
  const vbRaw = getAttr(svgTag, 'viewBox').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
  const wAttr = parseFloat(getAttr(svgTag, 'width')) || 0;
  const hAttr = parseFloat(getAttr(svgTag, 'height')) || 0;
  const vx = vbRaw.length === 4 ? vbRaw[0] : 0;
  const vy = vbRaw.length === 4 ? vbRaw[1] : 0;
  const vw = vbRaw.length === 4 && vbRaw[2] > 0 ? vbRaw[2] : (wAttr || srcW || outW);
  const vh = vbRaw.length === 4 && vbRaw[3] > 0 ? vbRaw[3] : (hAttr || srcH || outH);

  // Compute exact affine mapping from SVG coords -> cropped output texture coords
  let bx0 = 0, by0 = 0, bx1 = vw, by1 = vh;
  if (cropBox && srcW > 0 && srcH > 0) {
    bx0 = vx + (cropBox.x0 / srcW) * vw;
    by0 = vy + (cropBox.y0 / srcH) * vh;
    bx1 = vx + (cropBox.x1 / srcW) * vw;
    by1 = vy + (cropBox.y1 / srcH) * vh;
  }
  const bw = Math.max(1e-4, bx1 - bx0);
  const bh = Math.max(1e-4, by1 - by0);
  const sx = outW / bw;
  const sy = outH / bh;
  const stepSvg = Math.max(1.2, 3.2 / Math.max(sx, sy));

  const mapPt = ([x, y]) => [(x - bx0) * sx, (y - by0) * sy];
  const layers = [];
  let idx = 0;

  const elemRe = /<(path|rect|circle|ellipse|polygon|polyline)\b[^>]*\/?>/gi;
  let m;
  while ((m = elemRe.exec(svgText)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[0];
    const fillAttr = getAttr(attrs, 'fill');
    const strokeAttr = getAttr(attrs, 'stroke');
    const styleAttr = getAttr(attrs, 'style');
    const styleFill = /(?:^|;)\s*fill\s*:\s*([^;]+)/i.exec(styleAttr)?.[1]?.trim() || '';
    const fillRaw = fillAttr || styleFill;
    const fill = fillRaw === 'none' ? 'none' : (fillRaw || '#ffffff');
    if (fill === 'none' && (!strokeAttr || strokeAttr === 'none')) continue;

    let tx = 0, ty = 0;
    const tf = getAttr(attrs, 'transform');
    const tm = /translate\(\s*([+-]?[\d.]+)(?:[\s,]+([+-]?[\d.]+))?\s*\)/i.exec(tf);
    if (tm) { tx = parseFloat(tm[1]) || 0; ty = parseFloat(tm[2]) || 0; }

    let rawLoops = [];
    if (tag === 'path') {
      const d = getAttr(attrs, 'd');
      rawLoops = sampleSvgPathToLoops(d, stepSvg);
    } else if (tag === 'rect') {
      const x = parseFloat(getAttr(attrs, 'x')) || 0;
      const y = parseFloat(getAttr(attrs, 'y')) || 0;
      const w = parseFloat(getAttr(attrs, 'width')) || 0;
      const h = parseFloat(getAttr(attrs, 'height')) || 0;
      if (w > 0 && h > 0) rawLoops = [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
    } else if (tag === 'circle' || tag === 'ellipse') {
      const ecx = parseFloat(getAttr(attrs, 'cx')) || 0;
      const ecy = parseFloat(getAttr(attrs, 'cy')) || 0;
      const rx = parseFloat(getAttr(attrs, tag === 'circle' ? 'r' : 'rx')) || 0;
      const ry = parseFloat(getAttr(attrs, tag === 'circle' ? 'r' : 'ry')) || rx;
      if (rx > 0 && ry > 0) {
        const ring = [];
        for (let i = 0; i < 40; i++) {
          const a = (i / 40) * Math.PI * 2;
          ring.push([ecx + Math.cos(a) * rx, ecy + Math.sin(a) * ry]);
        }
        rawLoops = [ring];
      }
    } else if (tag === 'polygon' || tag === 'polyline') {
      const nums = getAttr(attrs, 'points').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const pts = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      if (pts.length >= 3) rawLoops = [pts];
    }

    if (!rawLoops.length) continue;
    const loops = rawLoops.map(r => r.map(([x, y]) => mapPt([x + tx, y + ty])));
    const rgb = parseColorRgb(fill !== 'none' ? fill : strokeAttr);
    if (!rgb) continue;
    layers.push({
      id: `svg_${idx++}`,
      type: 'path',
      loops,
      closed: tag !== 'polyline',
      fill: rgbToHex(rgb[0], rgb[1], rgb[2]),
      visible: true,
      sheen: 'rayon',
    });
  }
  return {layers, viewBox: [vx, vy, vw, vh]};
}

// ============================================================================
// 2. Smart Commercial Cap Stitch Planner (Satin Columns vs Tatami Fills)
// ============================================================================

function ringPerimeter(ring) {
  let p = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    p += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return p;
}

/**
 * Estimate dominant stroke orientation (degrees) from longest edges so satin stitches
 * cross perpendicular to lettering/ribbons, and classify narrow strokes vs broad fills.
 */
function analyzeLayerGeometry(loops) {
  let maxRingArea = 0;
  let totalAbsArea = 0;
  let totalPerim = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  // Structure tensor of edge directions (double-angle sum for 180-deg periodicity)
  let c2 = 0, s2 = 0;

  for (const r of loops) {
    if (r.length < 3) continue;
    const a = Math.abs(polygonArea(r));
    if (a > maxRingArea) maxRingArea = a;
    totalAbsArea += a;
    totalPerim += ringPerimeter(r);
    for (let i = 0; i < r.length; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
      if (x0 < minX) minX = x0; if (x0 > maxX) maxX = x0;
      if (y0 < minY) minY = y0; if (y0 > maxY) maxY = y0;
      const dx = x1 - x0, dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len > 0.5) {
        const ang = Math.atan2(dy, dx);
        c2 += Math.cos(2 * ang) * len;
        s2 += Math.sin(2 * ang) * len;
      }
    }
  }
  // Net area approximates outer minus holes
  const netArea = loops.length > 1 ? Math.max(maxRingArea * 0.15, 2 * maxRingArea - totalAbsArea) : totalAbsArea;
  const strokeW = (2 * netArea) / Math.max(1, totalPerim);
  const edgeAxisDeg = ((Math.atan2(s2, c2) * 0.5 * 180) / Math.PI + 180) % 180;
  return {
    netArea,
    totalPerim,
    strokeW,
    edgeAxisDeg,
    w: Number.isFinite(minX) ? maxX - minX : 0,
    h: Number.isFinite(minY) ? maxY - minY : 0,
    cx: Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0,
    cy: Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0,
  };
}

/**
 * Filter out background-card SVG layers (e.g. full-frame blue/white card rectangles on cap logos)
 * when a cutout alpha mask is supplied.
 */
function filterMaskedLayers(layers, alphaMask, outW, outH) {
  if (!alphaMask) return layers;
  const kept = [];
  for (const layer of layers) {
    if (!layer.loops?.length) continue;
    const g = analyzeLayerGeometry(layer.loops);
    // Sample points along loops + bbox center to see if this layer is mostly masked-out background
    let visible = 0, total = 0;
    const samplePt = (x, y) => {
      const ix = clamp(Math.round(x), 0, outW - 1);
      const iy = clamp(Math.round(y), 0, outH - 1);
      total++;
      if (alphaMask[iy * outW + ix] > 0.25) visible++;
    };
    samplePt(g.cx, g.cy);
    for (const r of layer.loops) {
      const step = Math.max(1, Math.floor(r.length / 16));
      for (let i = 0; i < r.length; i += step) samplePt(r[i][0], r[i][1]);
    }
    // Reject full-frame background card rectangles (covers >85% of image bounds & corners are transparent)
    const isFullFrame = g.w > outW * 0.92 && g.h > outH * 0.92;
    const cornerAlpha = (
      alphaMask[0] +
      alphaMask[outW - 1] +
      alphaMask[(outH - 1) * outW] +
      alphaMask[outH * outW - 1]
    ) * 0.25;
    if (isFullFrame && cornerAlpha < 0.2) continue;
    if (total > 0 && visible / total < 0.08) continue;
    kept.push(layer);
  }
  return kept;
}

/**
 * Build an embroidery-realistic stitch plan directly in texture pixel space [0..outW, 0..outH]
 * with automatic Satin Column vs Tatami Fill classification and alternating thread angles.
 */
export function buildPBRStitchPlan(layers, outW, outH, {embroideryStyle = 'puff', threadRadiusPx = null} = {}) {
  const maxDim = Math.max(outW, outH);
  const isPuff = embroideryStyle !== 'flat';
  // Calibrated so ~140-155 thread pitches span the patch width (authentic 40wt rayon look on 60mm cap logo)
  const R = threadRadiusPx ?? clamp(maxDim / 260, 1.45, 3.3);
  const rowSpacing = R * (isPuff ? 1.42 : 1.48); // tight commercial 40wt thread packing — zero gaps between rows
  const tatamiLen = R * (isPuff ? 15.0 : 12.5);
  const satinThreshold = R * 26; // strokes narrower than ~26*R (~5-6mm) stitch as clean satin columns!
  const thinBorderThreshold = R * 6.5;

  // Palette of pleasing commercial digitizer fill angles so adjacent regions catch studio light differently
  const FILL_ANGLES = [34, 124, 62, 152, 14, 104, 48, 138];

  const blocks = [];
  let totalStitches = 0;

  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    if (!layer || layer.visible === false || !layer.loops?.length) continue;
    const g = analyzeLayerGeometry(layer.loops);
    if (g.netArea < R * R * 1.2) continue;

    const color = layer.fill && layer.fill !== 'none' ? layer.fill : (layer.stroke || '#ffffff');
    const sheen = layer.stitch?.sheen || layer.sheen || 'rayon';
    let runs = [];
    let mode = 'tatami';

    const isFilled = Boolean(layer.fill && layer.fill !== 'none');
    const hairlineThreshold = isFilled ? R * 2.8 : thinBorderThreshold;

    if (g.strokeW < hairlineThreshold && g.totalPerim > R * 6) {
      // Hairline / unfilled outline stroke -> crisp satin column along contour
      mode = 'satin';
      const w = clamp(g.strokeW * (isFilled ? 0.9 : 1.1), R * 1.8, isFilled ? R * 3.4 : R * 6.2);
      runs = generateSatinBorderStitches(layer.loops, {
        width: w,
        spacing: Math.max(1.2, rowSpacing * 0.92),
        closed: layer.closed !== false,
      });
    } else if (g.strokeW <= satinThreshold) {
      // Lettering / bold bar / narrow emblem element -> Satin-style long-span stitches perpendicular to stroke!
      mode = 'satin_fill';
      const perpAngle = (g.edgeAxisDeg + 90) % 180;
      // Long stitchLen prevents artificial brick breaks across puff satin columns
      const longSpan = Math.max(g.strokeW * 2.4, tatamiLen * 3.5);
      runs = generateTatamiStitches(layer.loops, {
        angle: perpAngle,
        spacing: rowSpacing * 0.92,
        stitchLen: longSpan,
        stagger: 0.0,
      });
      // Add flush-inset perimeter satin trim on bolder puff shapes (inset outer loop by -edgeW*0.42, outset holes by +edgeW*0.42)
      if (g.strokeW > R * 12) {
        const edgeW = clamp(g.strokeW * 0.22, R * 1.8, R * 3.8);
        const insetLoops = layer.loops
          .map((r, idx) => (ringPerimeter(r) >= R * 28 ? offsetRing(r, idx === 0 ? -edgeW * 0.42 : edgeW * 0.42) : null))
          .filter(Boolean);
        if (insetLoops.length) {
          const borderRuns = generateSatinBorderStitches(insetLoops, {
            width: edgeW,
            spacing: Math.max(1.3, rowSpacing * 1.05),
            closed: true,
          });
          runs = runs.concat(borderRuns);
        }
      }
    } else {
      // Broad filled shape -> dense brick-staggered Tatami fill + flush-inset satin edge finish on major contours
      mode = 'tatami_satin';
      const fillAngle = FILL_ANGLES[li % FILL_ANGLES.length];
      const fillRuns = generateTatamiStitches(layer.loops, {
        angle: fillAngle,
        spacing: rowSpacing,
        stitchLen: tatamiLen,
        stagger: 0.33,
      });
      const edgeW = clamp(R * 3.4, 4.0, 9.5);
      const insetLoops = layer.loops
        .map((r, idx) => (ringPerimeter(r) >= R * 28 ? offsetRing(r, idx === 0 ? -edgeW * 0.42 : edgeW * 0.42) : null))
        .filter(Boolean);
      const borderRuns = insetLoops.length ? generateSatinBorderStitches(insetLoops, {
        width: edgeW,
        spacing: Math.max(1.3, rowSpacing * 1.02),
        closed: true,
      }) : [];
      runs = fillRuns.concat(borderRuns);
    }

    let count = 0;
    for (const r of runs) count += Math.max(0, r.length - 1);
    if (count > 0) {
      totalStitches += count;
      blocks.push({layerId: layer.id || `b_${li}`, color, mode, sheen, runs, stitchCount: count});
    }
  }

  return {blocks, totalStitches, threadRadiusPx: R};
}

// ============================================================================
// 3. Analytical Cylindrical Thread Rasterizer -> Albedo / Normal / Rough / Aniso / AO / Dome
// ============================================================================

function chamferDist2D(w, h, isSeed) {
  const N = w * h;
  const INF = 1e6;
  const d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = isSeed(i) ? 0 : INF;
  const DIAG = 1.41421356;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      let v = d[i];
      if (x > 0) { const t = d[i - 1] + 1; if (t < v) v = t; }
      if (y > 0) {
        const up = i - w;
        let t = d[up] + 1; if (t < v) v = t;
        if (x > 0) { t = d[up - 1] + DIAG; if (t < v) v = t; }
        if (x + 1 < w) { t = d[up + 1] + DIAG; if (t < v) v = t; }
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = row + x;
      let v = d[i];
      if (x + 1 < w) { const t = d[i + 1] + 1; if (t < v) v = t; }
      if (y + 1 < h) {
        const dn = i + w;
        let t = d[dn] + 1; if (t < v) v = t;
        if (x + 1 < w) { t = d[dn + 1] + DIAG; if (t < v) v = t; }
        if (x > 0) { t = d[dn - 1] + DIAG; if (t < v) v = t; }
      }
      d[i] = v;
    }
  }
  return d;
}

function boxBlur2D(src, w, h, radius) {
  const N = w * h;
  const r = Math.max(1, radius | 0);
  const tmp = new Float32Array(N);
  const out = new Float32Array(N);
  // O(N) separable sliding-window box blur
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    const initEnd = Math.min(w - 1, r);
    for (let x = 0; x <= initEnd; x++) sum += src[row + x];
    let cnt = initEnd + 1;
    tmp[row] = sum / cnt;
    for (let x = 1; x < w; x++) {
      const addX = x + r;
      if (addX < w) { sum += src[row + addX]; cnt++; }
      const remX = x - r - 1;
      if (remX >= 0) { sum -= src[row + remX]; cnt--; }
      tmp[row + x] = sum / cnt;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    const initEnd = Math.min(h - 1, r);
    for (let y = 0; y <= initEnd; y++) sum += tmp[y * w + x];
    let cnt = initEnd + 1;
    out[x] = sum / cnt;
    for (let y = 1; y < h; y++) {
      const addY = y + r;
      if (addY < h) { sum += tmp[addY * w + x]; cnt++; }
      const remY = y - r - 1;
      if (remY >= 0) { sum -= tmp[remY * w + x]; cnt--; }
      out[y * w + x] = sum / cnt;
    }
  }
  return out;
}

/**
 * Normalize/fit an arbitrary stitch plan (e.g. from .DST or Embroidery Studio 512x512 canvas)
 * into texture pixel coordinates [0..outW, 0..outH] if needed.
 */
function fitPlanToBounds(plan, outW, outH, {fitToTexture = false, padFrac = 0.04} = {}) {
  if (!fitToTexture) return plan;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const b of plan.blocks || []) {
    for (const run of b.runs || []) {
      for (const [x, y] of run) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (!Number.isFinite(minX) || maxX - minX < 1e-3 || maxY - minY < 1e-3) return plan;
  const padX = outW * padFrac, padY = outH * padFrac;
  const sc = Math.min((outW - padX * 2) / (maxX - minX), (outH - padY * 2) / (maxY - minY));
  const ox = (outW - (maxX - minX) * sc) * 0.5 - minX * sc;
  const oy = (outH - (maxY - minY) * sc) * 0.5 - minY * sc;
  return {
    ...plan,
    blocks: plan.blocks.map(b => ({
      ...b,
      runs: b.runs.map(r => r.map(([x, y]) => [x * sc + ox, y * sc + oy])),
    })),
  };
}

/**
 * Rasterize a stitch plan into matched PBR thread texture buffers:
 * - albedo (RGBA top-down Uint8ClampedArray) + baseRgba (unshaded thread RGB for instant Quick Recolour)
 * - shadeField (Float32Array) for instant Quick Recolour shading preservation
 * - normalFlat & normalPuff (RGBA bottom-up Uint8Array, Three.js tangent-space normal maps)
 * - roughness (RGBA bottom-up Uint8Array)
 * - anisotropy (RGBA bottom-up Uint8Array, Three.js anisotropyMap RG=cross-fiber axis, B=strength)
 * - ao (RGBA bottom-up Uint8Array)
 * - puffDome, puffShadow, mask (RGBA bottom-up Uint8Array)
 * - albedoGL (RGBA bottom-up Uint8Array, ready for THREE.DataTexture)
 */
export function bakeStitchPBRFromPlan(rawPlan, {
  width = 512,
  height = 512,
  threadRadiusPx = null,
  embroideryStyle = 'puff',
  fitToTexture = false,
  sourceRgba = null,
  sourceAlpha = null,
  sourceWidth = 0,
  sourceHeight = 0,
  cropBox = null,
} = {}) {
  const W = Math.max(32, Math.round(width));
  const H = Math.max(32, Math.round(height));
  const N = W * H;
  const maxDim = Math.max(W, H);
  const plan = fitPlanToBounds(rawPlan, W, H, {fitToTexture});
  const R = threadRadiusPx ?? plan.threadRadiusPx ?? clamp(maxDim / 260, 1.45, 3.3);
  const invR = 1 / R;
  const isPuff = embroideryStyle !== 'flat';

  // Sample cropped source alpha & RGB (if provided) for crisp logo silhouette clipping & micro-detail backfill
  let clipAlpha = null;
  let srcR = null, srcG = null, srcB = null;
  if (sourceRgba && sourceWidth > 0 && sourceHeight > 0) {
    clipAlpha = new Float32Array(N);
    srcR = new Uint8Array(N);
    srcG = new Uint8Array(N);
    srcB = new Uint8Array(N);
    const bx0 = cropBox ? cropBox.x0 : 0;
    const by0 = cropBox ? cropBox.y0 : 0;
    const bw = cropBox ? Math.max(1, cropBox.x1 - cropBox.x0) : sourceWidth;
    const bh = cropBox ? Math.max(1, cropBox.y1 - cropBox.y0) : sourceHeight;
    for (let y = 0; y < H; y++) {
      const sy = clamp(Math.floor(by0 + ((y + 0.5) / H) * bh), 0, sourceHeight - 1);
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const sx = clamp(Math.floor(bx0 + ((x + 0.5) / W) * bw), 0, sourceWidth - 1);
        const si = sy * sourceWidth + sx;
        const p = si * 4;
        const a = (sourceAlpha ? Math.min(sourceAlpha[si], sourceRgba[p + 3]) : sourceRgba[p + 3]) / 255;
        clipAlpha[row + x] = a;
        srcR[row + x] = sourceRgba[p];
        srcG[row + x] = sourceRgba[p + 1];
        srcB[row + x] = sourceRgba[p + 2];
      }
    }
  }

  // Per-pixel thread G-buffer
  const baseR = new Uint8Array(N);
  const baseG = new Uint8Array(N);
  const baseB = new Uint8Array(N);
  const shadeBuf = new Float32Array(N);
  const heightBuf = new Float32Array(N);
  const nxBuf = new Float32Array(N);
  const nyBuf = new Float32Array(N);
  const nzBuf = new Float32Array(N).fill(1);
  const txBuf = new Float32Array(N);
  const tyBuf = new Float32Array(N);
  const roughBuf = new Float32Array(N).fill(0.76);
  const aoBuf = new Float32Array(N).fill(1.0);
  const covBuf = new Float32Array(N);
  const blockIdBuf = new Int16Array(N).fill(-1);

  const maxStitchPx = Math.max(maxDim * 0.28, R * 68);
  const shadowMargin = R * 0.58;
  const shadowR = R + shadowMargin;
  const shadowR2 = shadowR * shadowR;
  const shadowInner = R * 0.55;
  const invShadowSpan = 1 / Math.max(1e-5, shadowR - shadowInner);
  const shadowGain = isPuff ? 0.22 : 0.16;
  const shadowOffX = R * 0.34;
  const shadowOffY = R * 0.50;
  const twistFreq = (Math.PI * 2) / Math.max(2.6, R * 2.45);
  const pinchLen = R * 1.45;
  const invPinchLen = 1 / pinchLen;
  const aaWidth = Math.max(0.55, R * 0.32);
  const outerR = R + aaWidth;
  const outerR2 = outerR * outerR;
  const aaStart = R - aaWidth * 0.65;
  const invAaSpan = 1 / Math.max(1e-5, (R + aaWidth * 0.55) - aaStart);

  let segGlobalIdx = 0;
  let renderedSegments = 0;
  const blocks = plan.blocks || [];

  for (let bi = 0; bi < blocks.length; bi++) {
    const block = blocks[bi];
    const rgb = parseColorRgb(block.color) || [235, 238, 244];
    const rCol = rgb[0], gCol = rgb[1], bCol = rgb[2];
    const sheen = block.sheen || 'rayon';
    const crestRough = sheen === 'metallic' ? 0.16 : sheen === 'matte' ? 0.58 : 0.24;
    const grooveRough = sheen === 'metallic' ? 0.52 : sheen === 'matte' ? 0.88 : 0.78;
    const roughSpan = grooveRough - crestRough;
    const blockBaseZ = (bi + 1) * 0.35; // later color layers physically stack over earlier ones
    const blockStart = segGlobalIdx;
    const perStitchZ = 0.18 / Math.max(1, (block.runs || []).reduce((n, r) => n + (r?.length || 0), 0)); // and later stitches over earlier

    for (const run of block.runs || []) {
      if (!run || run.length < 2) continue;
      for (let si = 0; si + 1 < run.length; si++) {
        const x0 = run[si][0], y0 = run[si][1];
        const x1 = run[si + 1][0], y1 = run[si + 1][1];
        const dx = x1 - x0, dy = y1 - y0;
        const len2 = dx * dx + dy * dy;
        if (len2 < 0.2025 || len2 > maxStitchPx * maxStitchPx) continue;
        const len = Math.sqrt(len2);

        renderedSegments++;
        const segIdx = segGlobalIdx++;
        const invLen = 1 / len;
        const tx = dx * invLen, ty = dy * invLen; // unit tangent along thread
        const px = -ty, py = tx;                   // unit normal across thread (2D top-down)

        // Subtle deterministic per-stitch sheen/dye variance so individual threads separate visually
        const stitchVar = 1.0 + (((segIdx * 1664525 + 1013904223) >>> 24) / 255 - 0.5) * 0.055;
        const orderZ = blockBaseZ + (segIdx - blockStart) * perStitchZ;
        const orderZShadowMax = orderZ + 0.15;

        // Tight oriented bounding box + scanline clipping
        const pad = shadowR + 1;
        const yMin = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
        const yMax = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + pad));
        const segXMin = Math.min(x0, x1) - pad;
        const segXMax = Math.max(x0, x1) + pad;
        const absDy = Math.abs(dy);
        const useSlope = absDy > 0.5;
        const slopeX = useSlope ? dx / dy : 0;
        const spanHalfX = useSlope ? pad * (len / absDy) : 0;

        for (let y = yMin; y <= yMax; y++) {
          let xStart = segXMin, xEnd = segXMax;
          if (useSlope) {
            const xOnLine = x0 + (y - y0) * slopeX;
            const s0 = xOnLine - spanHalfX;
            const s1 = xOnLine + spanHalfX;
            if (s0 > xStart) xStart = s0;
            if (s1 < xEnd) xEnd = s1;
          }
          const ix0 = xStart > 0 ? Math.floor(xStart) : 0;
          const ix1 = xEnd < W - 1 ? Math.ceil(xEnd) : W - 1;
          const row = y * W;
          const ry = y - y0;
          const sry = ry - shadowOffY;

          for (let x = ix0; x <= ix1; x++) {
            const i = row + x;
            if (clipAlpha && clipAlpha[i] < 0.04) continue;

            // 1. Cast micro-overlap shadow ONLY where an underlying thread already exists
            const prevH = heightBuf[i];
            if (prevH > 0 && prevH < orderZShadowMax) {
              const srx = (x - shadowOffX) - x0;
              let su = (srx * tx + sry * ty) * invLen;
              if (su < 0) su = 0; else if (su > 1) su = 1;
              const scx = srx - su * dx, scy = sry - su * dy;
              const sd2 = scx * scx + scy * scy;
              if (sd2 < shadowR2) {
                const sd = Math.sqrt(sd2);
                let st = (sd - shadowInner) * invShadowSpan;
                if (st < 0) st = 0; else if (st > 1) st = 1;
                const sw = 1 - st * st * (3 - 2 * st);
                const occ = 1 - sw * shadowGain;
                if (occ < 0.995) {
                  aoBuf[i] *= occ;
                  shadeBuf[i] *= (0.82 + 0.18 * occ);
                }
              }
            }

            // 2. Evaluate analytical cylindrical thread capsule at pixel (x, y)
            const rx = x - x0;
            const along = rx * tx + ry * ty;
            let u = along * invLen;
            if (u < 0) u = 0; else if (u > 1) u = 1;
            const cx = rx - u * dx;
            const cy = ry - u * dy;
            const d2 = cx * cx + cy * cy;
            if (d2 >= outerR2) continue;

            const d = Math.sqrt(d2);
            let at = (d - aaStart) * invAaSpan;
            if (at < 0) at = 0; else if (at > 1) at = 1;
            const edgeCov = 1 - at * at * (3 - 2 * at);
            if (edgeCov <= 0.01) continue;

            let rNorm = d * invR;
            if (rNorm > 0.995) rNorm = 0.995;
            const hCross = Math.sqrt(1 - rNorm * rNorm); // semicircular thread cross-section

            // Needle-entry pinch & arch along the thread span
            const rem = len - along;
            const endDist = along < rem ? (along > 0 ? along : 0) : (rem > 0 ? rem : 0);
            let pt = endDist * invPinchLen;
            if (pt > 1) pt = 1;
            const pinch = pt * pt * (3 - 2 * pt);
            const arch = 0.86 + 0.14 * (4 * u * (1 - u)); // smooth parabolic arch (fast sin approximation)
            const endProfile = (0.24 + 0.76 * pinch) * arch;

            // Helical 2-ply rayon fiber twist micro-relief
            const sAcross = rx * px + ry * py;
            const twistPhase = along * twistFreq + (sAcross * invR) * 1.85;
            const twistWave = Math.sin(twistPhase) * 0.075 * hCross;

            const zLocal = hCross * endProfile + twistWave;
            const zTotal = orderZ + zLocal * 0.65;

            const prevCov = covBuf[i];
            if (zTotal + 0.04 < prevH && prevCov > 0.85) continue;

            // Analytical tangent-space thread normal (+X right, +Y up = -y_down, +Z out)
            let nx = cx * invR;
            let ny = -cy * invR;
            let nz = hCross > 0.18 ? hCross : 0.18;

            // Longitudinal needle-entry dive slope at both ends of the stitch
            if (endDist < pinchLen) {
              const slopeSign = along < len * 0.5 ? -1 : 1;
              const pinchSlope = (1 - pinch) * 0.72 * slopeSign;
              nx += tx * pinchSlope;
              ny -= ty * pinchSlope;
            }
            // Helical ply normal ripple
            const twistCos = Math.cos(twistPhase) * 0.14 * hCross;
            nx -= (tx * 0.55 + px * 0.85) * twistCos;
            ny += (ty * 0.55 + py * 0.85) * twistCos;

            const nInv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
            nx *= nInv; ny *= nInv; nz *= nInv;

            // Cylindrical self-shading + subtle needle-entry dimple darkening (avoid double-darkening with PBR normal + AO maps!)
            const dimpleOcc = 0.78 + 0.22 * pinch;
            const grooveShade = 0.76 + 0.24 * Math.sqrt(hCross);
            let ndl = nx * -0.45 + ny * 0.58 + nz * 0.68;
            if (ndl < 0) ndl = 0; else if (ndl > 1) ndl = 1;
            const specBase = nz * 0.85 + (ny * 0.35 - nx * 0.25);
            const sb = specBase > 0 ? specBase : 0;
            const sb2 = sb * sb;
            const specBand = sb2 * sb2 * sb * 0.09 * pinch;
            let shadeVal = (grooveShade * (0.86 + 0.18 * ndl) * dimpleOcc + specBand) * stitchVar;
            if (shadeVal < 0.52) shadeVal = 0.52; else if (shadeVal > 1.12) shadeVal = 1.12;
            let aoVal = (0.50 + 0.50 * hCross) * (0.64 + 0.36 * pinch);
            if (aoVal < 0.36) aoVal = 0.36; else if (aoVal > 1) aoVal = 1;
            let roughVal = grooveRough - roughSpan * hCross * (0.35 + 0.65 * pinch);
            if (roughVal < 0.14) roughVal = 0.14; else if (roughVal > 0.90) roughVal = 0.90;

            const blend = prevCov > 0.05 && zTotal < prevH + 0.08 ? edgeCov * 0.65 : edgeCov;
            if (blend >= 0.94 || prevCov < 0.05) {
              baseR[i] = rCol;
              baseG[i] = gCol;
              baseB[i] = bCol;
              shadeBuf[i] = shadeVal;
              heightBuf[i] = zTotal;
              nxBuf[i] = nx;
              nyBuf[i] = ny;
              nzBuf[i] = nz;
              txBuf[i] = tx;
              tyBuf[i] = ty;
              roughBuf[i] = roughVal;
              aoBuf[i] = aoVal;
              covBuf[i] = edgeCov > prevCov ? edgeCov : prevCov;
              blockIdBuf[i] = bi;
            } else {
              const invB = 1 - blend;
              baseR[i] = (baseR[i] * invB + rCol * blend + 0.5) | 0;
              baseG[i] = (baseG[i] * invB + gCol * blend + 0.5) | 0;
              baseB[i] = (baseB[i] * invB + bCol * blend + 0.5) | 0;
              shadeBuf[i] = shadeBuf[i] * invB + shadeVal * blend;
              if (zTotal > prevH) heightBuf[i] = zTotal;
              const bnx = nxBuf[i] * invB + nx * blend;
              const bny = nyBuf[i] * invB + ny * blend;
              const bnz = nzBuf[i] * invB + nz * blend;
              const biLen = 1 / Math.sqrt(bnx * bnx + bny * bny + bnz * bnz + 1e-8);
              nxBuf[i] = bnx * biLen; nyBuf[i] = bny * biLen; nzBuf[i] = bnz * biLen;
              txBuf[i] = tx; tyBuf[i] = ty;
              roughBuf[i] = roughBuf[i] * invB + roughVal * blend;
              aoBuf[i] = aoBuf[i] * invB + aoVal * blend;
              if (edgeCov > prevCov) covBuf[i] = edgeCov;
              if (blend > 0.45) blockIdBuf[i] = bi;
            }
          }
        }
      }
    }
  }

  // Seamless micro-detail backfill: if sourceRgba has tiny 1px details (e.g. eye glints, fine serifs)
  // not hit by vector stitch runs, backfill with fine satin underlay using exact logo RGB so ZERO detail is lost!
  const finalAlpha = new Float32Array(N);
  const fineFreq = Math.PI / Math.max(1.5, R * 1.45);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const ca = clipAlpha ? clipAlpha[i] : 1.0;
      const scov = covBuf[i];
      if (clipAlpha) {
        finalAlpha[i] = ca;
        if (ca > 0.08 && scov < 0.72) {
          const ribPhase = (x * 0.76 + y * 0.65) * fineFreq;
          const rib = Math.sqrt(Math.abs(Math.sin(ribPhase)));
          const wBack = 1 - scov;
          baseR[i] = (baseR[i] * scov + srcR[i] * wBack + 0.5) | 0;
          baseG[i] = (baseG[i] * scov + srcG[i] * wBack + 0.5) | 0;
          baseB[i] = (baseB[i] * scov + srcB[i] * wBack + 0.5) | 0;
          const backShade = 0.72 + 0.28 * rib;
          shadeBuf[i] = scov > 0.04 ? (shadeBuf[i] * scov + backShade * wBack) : backShade;
          if (scov < 0.15) {
            const slope = Math.cos(ribPhase) * 0.45;
            const nInv = 1 / Math.sqrt(slope * slope + 1);
            nxBuf[i] = slope * 0.76 * nInv;
            nyBuf[i] = -slope * 0.65 * nInv;
            nzBuf[i] = nInv;
            txBuf[i] = 0.65; tyBuf[i] = -0.76;
            roughBuf[i] = 0.66 - 0.30 * rib;
            aoBuf[i] = 0.76 + 0.24 * rib;
            heightBuf[i] = Math.max(heightBuf[i], 0.25 + 0.30 * rib);
          }
        }
      } else {
        finalAlpha[i] = scov;
      }
    }
  }

  // Compute macro 2D Chamfer/EDT EVA-foam 3D Puff Dome heightfield & inter-color seam valleys
  const seamSeed = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const i = row + x;
      if (finalAlpha[i] < 0.42) { seamSeed[i] = 1; continue; }
      const b0 = blockIdBuf[i];
      if (b0 >= 0 && ((blockIdBuf[i + 1] >= 0 && blockIdBuf[i + 1] !== b0) || (blockIdBuf[i + W] >= 0 && blockIdBuf[i + W] !== b0))) {
        seamSeed[i] = 1;
        continue;
      }
      const d1 = finalAlpha[i + 1] >= 0.42 ? Math.abs(baseR[i] - baseR[i + 1]) + Math.abs(baseG[i] - baseG[i + 1]) + Math.abs(baseB[i] - baseB[i + 1]) : 0;
      const d2 = finalAlpha[i + W] >= 0.42 ? Math.abs(baseR[i] - baseR[i + W]) + Math.abs(baseG[i] - baseG[i + W]) + Math.abs(baseB[i] - baseB[i + W]) : 0;
      if (d1 > 95 || d2 > 95) seamSeed[i] = 1;
    }
  }
  const outerDist = chamferDist2D(W, H, i => finalAlpha[i] < 0.42);
  const partDist = chamferDist2D(W, H, i => seamSeed[i] === 1 || finalAlpha[i] < 0.42);

  const foamR = clamp(Math.round(Math.min(W, H) * 0.044), 8, 26);
  const seamR = Math.max(3, Math.round(foamR * 0.34));
  const rawDome = new Float32Array(N);
  const seamAO = new Float32Array(N);

  let maxZ = 0.001;
  for (let i = 0; i < N; i++) if (heightBuf[i] > maxZ) maxZ = heightBuf[i];
  const invMaxZ = 1 / maxZ;

  for (let i = 0; i < N; i++) {
    const a = finalAlpha[i];
    if (a <= 0.04) { rawDome[i] = 0; seamAO[i] = 1; continue; }
    const u = Math.min(1, outerDist[i] / foamR);
    const outerArc = Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
    const v = Math.min(1, partDist[i] / seamR);
    const seamArc = Math.sqrt(Math.max(0, 1 - (1 - v) * (1 - v)));
    const aa = clamp((a - 0.06) / 0.45, 0, 1);
    const threadBump = (heightBuf[i] * invMaxZ) * 0.08;
    rawDome[i] = clamp(outerArc * (0.76 + 0.24 * seamArc) * (0.94 + threadBump) * aa, 0, 1);
    seamAO[i] = 0.68 + 0.32 * (0.55 * outerArc + 0.45 * seamArc);
  }
  const puffDomeField = boxBlur2D(rawDome, W, H, 1);
  const shadowField = boxBlur2D(finalAlpha, W, H, Math.max(3, Math.round(maxDim / 128)));

  // Compose final output buffers
  const baseRgba = new Uint8ClampedArray(N * 4);
  const maskAlpha = new Uint8Array(N);
  const albedo = new Uint8ClampedArray(N * 4);
  const albedoGL = new Uint8Array(N * 4);
  const normalFlat = new Uint8Array(N * 4);
  const normalPuff = new Uint8Array(N * 4);
  const roughness = new Uint8Array(N * 4);
  const anisotropy = new Uint8Array(N * 4);
  const ao = new Uint8Array(N * 4);
  const puffDome = new Uint8Array(N * 4);
  const puffShadow = new Uint8Array(N * 4);
  const mask = new Uint8Array(N * 4);

  for (let y = 0; y < H; y++) {
    const ym = y > 0 ? y - 1 : 0, yp = y + 1 < H ? y + 1 : H - 1;
    const row = y * W;
    const glRow = (H - 1 - y) * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const p4 = i * 4;
      const g4 = (glRow + x) * 4;
      const a = finalAlpha[i];
      const aByte = a <= 0 ? 0 : a >= 1 ? 255 : (a * 255 + 0.5) | 0;
      maskAlpha[i] = aByte;

      const shB = shadowField[i] <= 0 ? 0 : shadowField[i] >= 1 ? 255 : (shadowField[i] * 255 + 0.5) | 0;
      puffShadow[g4] = puffShadow[g4 + 1] = puffShadow[g4 + 2] = puffShadow[g4 + 3] = shB;
      const dmB = puffDomeField[i] <= 0 ? 0 : puffDomeField[i] >= 1 ? 255 : (puffDomeField[i] * 255 + 0.5) | 0;
      puffDome[g4] = puffDome[g4 + 1] = puffDome[g4 + 2] = puffDome[g4 + 3] = dmB;
      mask[g4] = mask[g4 + 1] = mask[g4 + 2] = mask[g4 + 3] = aByte;

      if (a <= 0.02) {
        normalFlat[g4] = 128; normalFlat[g4 + 1] = 128; normalFlat[g4 + 2] = 255; normalFlat[g4 + 3] = 255;
        normalPuff[g4] = 128; normalPuff[g4 + 1] = 128; normalPuff[g4 + 2] = 255; normalPuff[g4 + 3] = 255;
        roughness[g4] = roughness[g4 + 1] = roughness[g4 + 2] = roughness[g4 + 3] = 210;
        anisotropy[g4] = 128; anisotropy[g4 + 1] = 128; anisotropy[g4 + 2] = 0; anisotropy[g4 + 3] = 255;
        ao[g4] = ao[g4 + 1] = ao[g4 + 2] = ao[g4 + 3] = 255;
        continue;
      }

      const r0 = baseR[i], g0 = baseG[i], b0 = baseB[i];
      baseRgba[p4] = r0; baseRgba[p4 + 1] = g0; baseRgba[p4 + 2] = b0; baseRgba[p4 + 3] = aByte;

      const lum = (r0 * 0.299 + g0 * 0.587 + b0 * 0.114) * 0.0039215686;
      const sh = shadeBuf[i] || 0.85;
      const darkLift = lum < 0.14 ? (sh > 0.65 ? (sh - 0.65) * 32 : 0) : 0;
      const whiteScale = lum > 0.88 ? 0.96 : 1.0;
      let ar = (r0 * sh * whiteScale + darkLift + 0.5) | 0;
      let ag = (g0 * sh * whiteScale + darkLift + 0.5) | 0;
      let ab = (b0 * sh * whiteScale + darkLift * 1.1 + 0.5) | 0;
      if (ar > 255) ar = 255; else if (ar < 0) ar = 0;
      if (ag > 255) ag = 255; else if (ag < 0) ag = 0;
      if (ab > 255) ab = 255; else if (ab < 0) ab = 0;
      albedo[p4] = ar; albedo[p4 + 1] = ag; albedo[p4 + 2] = ab; albedo[p4 + 3] = aByte;
      albedoGL[g4] = ar; albedoGL[g4 + 1] = ag; albedoGL[g4 + 2] = ab; albedoGL[g4 + 3] = aByte;

      const xm = x > 0 ? x - 1 : 0, xp = x + 1 < W ? x + 1 : W - 1;
      const domeDx = puffDomeField[row + xp] - puffDomeField[row + xm];
      const domeDy = puffDomeField[yp * W + x] - puffDomeField[ym * W + x];
      const tnx = nxBuf[i], tny = nyBuf[i], tnz = nzBuf[i] > 0.15 ? nzBuf[i] : 0.15;

      const fnx = tnx * 0.96 - domeDx * 0.55;
      const fny = tny * 0.96 + domeDy * 0.55;
      const fInv = 1 / Math.sqrt(fnx * fnx + fny * fny + tnz * tnz);
      normalFlat[g4]     = clamp(((fnx * fInv * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      normalFlat[g4 + 1] = clamp(((fny * fInv * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      normalFlat[g4 + 2] = clamp(((tnz * fInv * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      normalFlat[g4 + 3] = 255;

      const pnx = tnx * 1.05 - domeDx * 4.4;
      const pny = tny * 1.05 + domeDy * 4.4;
      const pInv = 1 / Math.sqrt(pnx * pnx + pny * pny + tnz * tnz);
      normalPuff[g4]     = clamp(((pnx * pInv * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      normalPuff[g4 + 1] = clamp(((pny * pInv * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      normalPuff[g4 + 2] = clamp(((tnz * pInv * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      normalPuff[g4 + 3] = 255;

      let rVal = roughBuf[i] - puffDomeField[i] * 0.08;
      if (rVal < 0.16) rVal = 0.16; else if (rVal > 0.88) rVal = 0.88;
      const rB = (rVal * 255 + 0.5) | 0;
      roughness[g4] = roughness[g4 + 1] = roughness[g4 + 2] = roughness[g4 + 3] = rB;

      const txx = txBuf[i], tyy = tyBuf[i];
      const tLen = Math.sqrt(txx * txx + tyy * tyy);
      const ax = tLen > 0.1 ? tyy / tLen : 0.707;
      const ay = tLen > 0.1 ? txx / tLen : 0.707;
      let anisoStr = (0.55 + 0.45 * tnz) * (0.68 + 0.32 * puffDomeField[i]);
      if (anisoStr < 0.18) anisoStr = 0.18; else if (anisoStr > 1) anisoStr = 1;
      anisotropy[g4]     = clamp(((ax * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      anisotropy[g4 + 1] = clamp(((ay * 0.5 + 0.5) * 255 + 0.5) | 0, 0, 255);
      anisotropy[g4 + 2] = (anisoStr * 255 + 0.5) | 0;
      anisotropy[g4 + 3] = 255;

      let aoFinal = aoBuf[i] * seamAO[i];
      if (aoFinal < 0.34) aoFinal = 0.34; else if (aoFinal > 1) aoFinal = 1;
      const aoB = (aoFinal * 255 + 0.5) | 0;
      ao[g4] = ao[g4 + 1] = ao[g4 + 2] = ao[g4 + 3] = aoB;
    }
  }

  return {
    width: W,
    height: H,
    stitches: Math.max(renderedSegments, plan.totalStitches || 0),
    renderedSegments,
    threadRadiusPx: R,
    albedo,
    albedoGL,
    baseRgba,
    maskAlpha,
    shadeField: shadeBuf,
    normalFlat,
    normalPuff,
    roughness,
    anisotropy,
    ao,
    puffDome,
    puffShadow,
    mask,
  };
}

/**
 * Apply Quick Recolour (Solid or per-colour Swap) onto an already-baked stitch PBR texture set
 * in ~2ms, preserving 100% of individual thread shading, grooves, overlap shadows, and needle dimples.
 * Returns a bottom-up Uint8Array ready for THREE.DataTexture (or null if unchanged).
 */
export function recolorStitchBake(bake, recolorPixelsFn, spec) {
  if (!bake?.baseRgba || !bake?.shadeField || typeof recolorPixelsFn !== 'function') return null;
  const recolored = recolorPixelsFn(bake.baseRgba, bake.maskAlpha, spec);
  if (!recolored) return null;
  const {width: W, height: H, shadeField, maskAlpha} = bake;
  const outGL = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const glRow = (H - 1 - y) * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const p4 = i * 4;
      const g4 = (glRow + x) * 4;
      const a = maskAlpha[i];
      if (!a) continue;
      const r0 = recolored[p4], g0 = recolored[p4 + 1], b0 = recolored[p4 + 2];
      const lum = (r0 * 0.299 + g0 * 0.587 + b0 * 0.114) * 0.0039215686;
      const sh = shadeField[i] || 0.85;
      const darkLift = lum < 0.14 ? (sh > 0.65 ? (sh - 0.65) * 32 : 0) : 0;
      const whiteScale = lum > 0.88 ? 0.96 : 1.0;
      outGL[g4]     = clamp(((r0 * sh * whiteScale + darkLift) + 0.5) | 0, 0, 255);
      outGL[g4 + 1] = clamp(((g0 * sh * whiteScale + darkLift) + 0.5) | 0, 0, 255);
      outGL[g4 + 2] = clamp(((b0 * sh * whiteScale + darkLift * 1.1) + 0.5) | 0, 0, 255);
      outGL[g4 + 3] = a;
    }
  }
  return outGL;
}

/**
 * Convenience: bake stitch PBR maps directly from a Tajima .DST binary buffer.
 */
export function bakeStitchPBRFromDST(dstBytes, options = {}) {
  const parsed = parseDST(dstBytes);
  const plan = buildStitchPlan(parsed.layers || [], 5.12, {autoRoute: false});
  const res = bakeStitchPBRFromPlan(plan, {fitToTexture: true, ...options});
  res.sourceKind = 'dst';
  return res;
}

/**
 * Compute output PBR texture dimensions preserving the cropped logo aspect ratio.
 */
export function computeStitchTexDims(srcW, srcH, cropBox = null, maxRes = 512) {
  const bw = cropBox ? Math.max(1, cropBox.x1 - cropBox.x0) : Math.max(1, srcW);
  const bh = cropBox ? Math.max(1, cropBox.y1 - cropBox.y0) : Math.max(1, srcH);
  const aspect = bw / bh;
  let width, height;
  if (aspect >= 1) {
    width = maxRes;
    height = Math.max(64, Math.round(maxRes / aspect));
  } else {
    height = maxRes;
    width = Math.max(64, Math.round(maxRes * aspect));
  }
  return {width, height};
}

/** Half the width of the drawn thread in mm: rows 0.4 mm apart just close, as they do on fabric. */
const THREAD_RADIUS_MM = 0.24;

/** A plan in mm from its picture's top left, moved to where the cropped picture shows it. */
function planOnPicture(plan, w, h, cropBox, outW, outH) {
  const box = cropBox || {x0: 0, y0: 0, x1: w, y1: h};
  const kx = w / plan.widthMm, ky = h / plan.heightMm; // picture pixels per mm
  const sx = outW / (box.x1 - box.x0), sy = outH / (box.y1 - box.y0);
  return {
    ...plan,
    threadRadiusPx: Math.max(1.45, THREAD_RADIUS_MM * kx * sx),
    blocks: plan.blocks.map(b => ({...b, runs: b.runs.map(r => r.map(([x, y]) => [(x * kx - box.x0) * sx, (y * ky - box.y0) * sy]))})),
  };
}

/**
 * High-level unified entry point for any cap logo/patch:
 * Accepts either:
 *   - `stitchPlan` (exact live plan from Embroidery Studio or .DST)
 *   - `dstBytes` (Tajima .DST binary)
 *   - `svgText` (sidecar Bezier SVG — zero raster tracing!)
 *   - `rgba` / `alpha` / `w` / `h` (any PNG/GIF/Canvas logo -> fast vector trace -> satin+tatami stitch plan)
 */
export function bakeStitchPBRForPatch({
  rgba = null,
  alpha = null,
  w = 0,
  h = 0,
  cropBox = null,
  svgText = null,
  stitchPlan = null,
  dstBytes = null,
  maxRes = 512,
  embroideryStyle = 'puff',
} = {}) {
  if (dstBytes) {
    return bakeStitchPBRFromDST(dstBytes, {width: maxRes, height: maxRes, embroideryStyle});
  }

  const {width: outW, height: outH} = (w > 0 && h > 0)
    ? computeStitchTexDims(w, h, cropBox, maxRes)
    : {width: maxRes, height: maxRes};

  if (stitchPlan?.blocks?.length && stitchPlan.widthMm > 0 && stitchPlan.heightMm > 0 && w > 0 && h > 0) {
    // Real stitches, and nothing else: the picture is only their size and place.
    const result = bakeStitchPBRFromPlan(planOnPicture(stitchPlan, w, h, cropBox, outW, outH), {width: outW, height: outH, embroideryStyle});
    result.sourceKind = 'plan';
    return result;
  }

  if (stitchPlan && Array.isArray(stitchPlan.blocks) && stitchPlan.blocks.length) {
    return bakeStitchPBRFromPlan(stitchPlan, {
      width: outW,
      height: outH,
      embroideryStyle,
      fitToTexture: true,
      sourceRgba: rgba,
      sourceAlpha: alpha,
      sourceWidth: w,
      sourceHeight: h,
      cropBox,
    });
  }

  // Build cropped alpha mask once for SVG background filtering
  let croppedAlpha = null;
  if (rgba && w > 0 && h > 0) {
    croppedAlpha = new Float32Array(outW * outH);
    const bx0 = cropBox ? cropBox.x0 : 0;
    const by0 = cropBox ? cropBox.y0 : 0;
    const bw = cropBox ? Math.max(1, cropBox.x1 - cropBox.x0) : w;
    const bh = cropBox ? Math.max(1, cropBox.y1 - cropBox.y0) : h;
    for (let y = 0; y < outH; y++) {
      const sy = clamp(Math.floor(by0 + ((y + 0.5) / outH) * bh), 0, h - 1);
      const row = y * outW;
      for (let x = 0; x < outW; x++) {
        const sx = clamp(Math.floor(bx0 + ((x + 0.5) / outW) * bw), 0, w - 1);
        const si = sy * w + sx;
        croppedAlpha[row + x] = (alpha ? Math.min(alpha[si], rgba[si * 4 + 3]) : rgba[si * 4 + 3]) / 255;
      }
    }
  }

  let layers = null;
  let sourceKind = 'trace';

  // Fast path 1: Sidecar Bezier SVG
  if (svgText) {
    const parsed = parseSvgForStitchPBR(svgText, {outW, outH, srcW: w, srcH: h, cropBox});
    const filtered = filterMaskedLayers(parsed.layers, croppedAlpha, outW, outH);
    if (filtered.length) {
      layers = filtered;
      sourceKind = 'svg';
    }
  }

  // Fast path 2: Client-side raster trace of the cropped logo (downsampled to <= 220px for ~15ms trace speed)
  if (!layers && rgba && w > 0 && h > 0) {
    const bx0 = cropBox ? cropBox.x0 : 0;
    const by0 = cropBox ? cropBox.y0 : 0;
    const bw = cropBox ? Math.max(1, cropBox.x1 - cropBox.x0) : w;
    const bh = cropBox ? Math.max(1, cropBox.y1 - cropBox.y0) : h;
    const traceScale = Math.min(1, 200 / Math.max(bw, bh));
    const tw = Math.max(16, Math.round(bw * traceScale));
    const th = Math.max(16, Math.round(bh * traceScale));
    const traceData = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < th; y++) {
      const sy = clamp(Math.floor(by0 + ((y + 0.5) / th) * bh), 0, h - 1);
      for (let x = 0; x < tw; x++) {
        const sx = clamp(Math.floor(bx0 + ((x + 0.5) / tw) * bw), 0, w - 1);
        const si = sy * w + sx;
        const sp = si * 4;
        const dp = (y * tw + x) * 4;
        traceData[dp] = rgba[sp];
        traceData[dp + 1] = rgba[sp + 1];
        traceData[dp + 2] = rgba[sp + 2];
        traceData[dp + 3] = alpha ? Math.min(alpha[si], rgba[sp + 3]) : rgba[sp + 3];
      }
    }
    const traced = traceImageData({data: traceData, width: tw, height: th}, {
      colorCount: 6,
      removeBg: false, // alpha mask already applied cleanly!
      minArea: 12,
      simplify: 1.25,
      smoothing: 0.4,
      targetWidth: outW,
      targetHeight: outH,
    });
    if (traced.layers?.length) {
      layers = traced.layers;
      sourceKind = 'trace';
    }
  }

  const plan = layers?.length
    ? buildPBRStitchPlan(layers, outW, outH, {embroideryStyle})
    : {blocks: [], totalStitches: 0};

  const result = bakeStitchPBRFromPlan(plan, {
    width: outW,
    height: outH,
    embroideryStyle,
    fitToTexture: false,
    sourceRgba: rgba,
    sourceAlpha: alpha,
    sourceWidth: w,
    sourceHeight: h,
    cropBox,
  });
  result.sourceKind = stitchPlan ? 'plan' : sourceKind;
  return result;
}
