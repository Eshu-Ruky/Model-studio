// Pure client-side multi-color raster-to-SVG vector tracer (zero dependencies).
// Supports corner flood-fill background removal, K-means++ color quantization,
// marching-squares contour tracing, Ramer-Douglas-Peucker simplification, and
// smooth quadratic/cubic Bezier path generation.

export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function hexToRgb(hex) {
  const m = String(hex || '#ffffff').replace('#', '').trim();
  const full = m.length === 3 ? m.split('').map(c => c + c).join('') : m.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Flood-fill transparent mask from image corners matching the dominant corner color.
 */
export function removeCornerBackground(rgba, width, height, tolerance = 28) {
  const out = new Uint8ClampedArray(rgba);
  if (width < 2 || height < 2) return out;
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  // If corners are already transparent, nothing to remove
  const opaqueCorners = corners.filter(i => out[i + 3] > 200);
  if (!opaqueCorners.length) return out;

  // Average the most-similar corner cluster
  const bg = [out[opaqueCorners[0]], out[opaqueCorners[0] + 1], out[opaqueCorners[0] + 2]];
  const tolSq = tolerance * tolerance * 3;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;

  const tryPush = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    const p = idx * 4;
    if (out[p + 3] < 20) {
      visited[idx] = 1;
      queue[tail++] = idx;
      return;
    }
    const dr = out[p] - bg[0], dg = out[p + 1] - bg[1], db = out[p + 2] - bg[2];
    if (dr * dr + dg * dg + db * db <= tolSq) {
      visited[idx] = 1;
      out[p + 3] = 0;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) { tryPush(x, 0); tryPush(x, height - 1); }
  for (let y = 1; y < height - 1; y++) { tryPush(0, y); tryPush(width - 1, y); }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width, y = (idx / width) | 0;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < width) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < height) tryPush(x, y + 1);
  }
  return out;
}

/**
 * Deterministic K-means++ color quantization on opaque pixels.
 */
export function quantizeColors(rgba, width, height, colorCount = 6) {
  const k = Math.max(1, Math.min(16, colorCount | 0));
  const total = width * height;
  const samples = [];
  const stride = Math.max(1, Math.floor(total / 10000));
  for (let i = 0; i < total; i += stride) {
    const p = i * 4;
    if (rgba[p + 3] >= 230) samples.push([rgba[p], rgba[p + 1], rgba[p + 2]]);
  }
  if (samples.length < k) {
    samples.length = 0;
    for (let i = 0; i < total; i += stride) {
      const p = i * 4;
      if (rgba[p + 3] >= 128) samples.push([rgba[p], rgba[p + 1], rgba[p + 2]]);
    }
  }
  if (!samples.length) return {palette: [], labels: new Int16Array(total).fill(-1)};

  // Deterministic K-means++ initialization (farthest-point seeding)
  const centers = [samples[0].slice()];
  while (centers.length < k && centers.length < samples.length) {
    let bestIdx = 0, bestDist = -1;
    for (let s = 0; s < samples.length; s++) {
      const [r, g, b] = samples[s];
      let minD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const dr = r - centers[c][0], dg = g - centers[c][1], db = b - centers[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < minD) minD = d;
      }
      if (minD > bestDist) { bestDist = minD; bestIdx = s; }
    }
    if (bestDist <= 4) break;
    centers.push(samples[bestIdx].slice());
  }

  // Run 10 Lloyd iterations on samples
  const K = centers.length;
  for (let iter = 0; iter < 10; iter++) {
    const sumR = new Float64Array(K), sumG = new Float64Array(K), sumB = new Float64Array(K);
    const cnt = new Int32Array(K);
    for (let s = 0; s < samples.length; s++) {
      const [r, g, b] = samples[s];
      let bestC = 0, bestD = Infinity;
      for (let c = 0; c < K; c++) {
        const dr = r - centers[c][0], dg = g - centers[c][1], db = b - centers[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; bestC = c; }
      }
      sumR[bestC] += r; sumG[bestC] += g; sumB[bestC] += b; cnt[bestC]++;
    }
    for (let c = 0; c < K; c++) {
      if (cnt[c] > 0) {
        centers[c][0] = sumR[c] / cnt[c];
        centers[c][1] = sumG[c] / cnt[c];
        centers[c][2] = sumB[c] / cnt[c];
      }
    }
  }

  // Assign every pixel to nearest center
  const labels = new Int16Array(total).fill(-1);
  const counts = new Int32Array(K);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (rgba[p + 3] < 128) continue;
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    let bestC = 0, bestD = Infinity;
    for (let c = 0; c < K; c++) {
      const dr = r - centers[c][0], dg = g - centers[c][1], db = b - centers[c][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) { bestD = d; bestC = c; }
    }
    labels[i] = bestC;
    counts[bestC]++;
  }

  const palette = centers.map((c, idx) => ({
    index: idx,
    rgb: [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])],
    hex: rgbToHex(c[0], c[1], c[2]),
    count: counts[idx],
  }));
  return {palette, labels};
}

/**
 * Extract closed boundary loops for a binary mask using directed grid-edge tracing.
 * Guarantees watertight, non-self-intersecting loops including interior holes.
 */
export function extractBoundaryLoops(mask, width, height) {
  // Build directed boundary edges around every foreground pixel (x, y)
  // Top: (x,y)->(x+1,y), Right: (x+1,y)->(x+1,y+1), Bottom: (x+1,y+1)->(x,y+1), Left: (x,y+1)->(x,y)
  const stride = width + 1;
  const edgeMap = new Map();
  const addEdge = (x0, y0, x1, y1) => {
    const k = y0 * stride + x0;
    let list = edgeMap.get(k);
    if (!list) { list = []; edgeMap.set(k, list); }
    list.push([x1, y1]);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      if (y === 0 || !mask[(y - 1) * width + x]) addEdge(x, y, x + 1, y);
      if (x === width - 1 || !mask[y * width + (x + 1)]) addEdge(x + 1, y, x + 1, y + 1);
      if (y === height - 1 || !mask[(y + 1) * width + x]) addEdge(x + 1, y + 1, x, y + 1);
      if (x === 0 || !mask[y * width + (x - 1)]) addEdge(x, y + 1, x, y);
    }
  }

  const loops = [];
  for (const [startKey, startTargets] of edgeMap.entries()) {
    while (startTargets.length > 0) {
      const sx = startKey % stride, sy = (startKey / stride) | 0;
      const next = startTargets.pop();
      const loop = [[sx, sy]];
      let cx = next[0], cy = next[1];
      let guard = 0;
      const maxSteps = (width + height) * 8 + 64;
      while ((cx !== sx || cy !== sy) && guard++ < maxSteps) {
        loop.push([cx, cy]);
        const list = edgeMap.get(cy * stride + cx);
        if (!list || list.length === 0) break;
        const n = list.pop();
        cx = n[0]; cy = n[1];
      }
      if (loop.length >= 4) loops.push(collapseCollinear(loop));
    }
  }
  return loops;
}

function collapseCollinear(pts) {
  if (pts.length <= 3) return pts;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const dx1 = curr[0] - prev[0], dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0], dy2 = next[1] - curr[1];
    if (dx1 * dy2 - dy1 * dx2 !== 0) out.push(curr);
  }
  return out.length >= 3 ? out : pts;
}

export function polygonArea(pts) {
  let area = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    area += x0 * y1 - x1 * y0;
  }
  return area * 0.5;
}

/**
 * Ramer-Douglas-Peucker simplification for a closed polygon.
 */
export function simplifyClosedPolygon(pts, epsilon = 1.2) {
  if (pts.length <= 4 || epsilon <= 0) return pts;
  // Split at the two farthest points to preserve closed-loop symmetry
  let maxD = -1, splitIdx = 1;
  const p0 = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - p0[0], pts[i][1] - p0[1]);
    if (d > maxD) { maxD = d; splitIdx = i; }
  }
  const rdp = (arr, eps) => {
    if (arr.length <= 2) return arr;
    const [ax, ay] = arr[0], [bx, by] = arr[arr.length - 1];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let bestD = -1, bestI = 0;
    for (let i = 1; i < arr.length - 1; i++) {
      const d = Math.abs(dy * arr[i][0] - dx * arr[i][1] + bx * ay - by * ax) / len;
      if (d > bestD) { bestD = d; bestI = i; }
    }
    if (bestD > eps) {
      const left = rdp(arr.slice(0, bestI + 1), eps);
      const right = rdp(arr.slice(bestI), eps);
      return left.slice(0, -1).concat(right);
    }
    return [arr[0], arr[arr.length - 1]];
  };
  const a = rdp(pts.slice(0, splitIdx + 1), epsilon);
  const b = rdp(pts.slice(splitIdx).concat([pts[0]]), epsilon);
  const merged = a.slice(0, -1).concat(b.slice(0, -1));
  return merged.length >= 3 ? merged : pts;
}

/**
 * Convert a closed polygon into a smooth SVG path `d` string using quadratic midpoint Beziers
 * when smoothing > 0, or crisp line segments when smoothing === 0.
 */
export function polygonToSvgPath(pts, smoothing = 0.5, scaleX = 1, scaleY = 1) {
  if (!pts.length) return '';
  const fmt = v => Number(v.toFixed(2));
  const scaled = pts.map(([x, y]) => [x * scaleX, y * scaleY]);
  if (smoothing <= 0.05 || scaled.length < 3) {
    return `M ${fmt(scaled[0][0])} ${fmt(scaled[0][1])} ` +
      scaled.slice(1).map(([x, y]) => `L ${fmt(x)} ${fmt(y)}`).join(' ') + ' Z';
  }
  const n = scaled.length;
  const blend = Math.max(0, Math.min(1, smoothing));
  const mid = (a, b) => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
  const start = mid(scaled[n - 1], scaled[0]);
  const parts = [`M ${fmt(start[0])} ${fmt(start[1])}`];
  for (let i = 0; i < n; i++) {
    const p = scaled[i];
    const next = scaled[(i + 1) % n];
    const m = mid(p, next);
    if (blend >= 0.99) {
      parts.push(`Q ${fmt(p[0])} ${fmt(p[1])} ${fmt(m[0])} ${fmt(m[1])}`);
    } else {
      // Interpolate control point toward straight chord for partial smoothing
      const prevM = mid(scaled[(i - 1 + n) % n], p);
      const lineMid = mid(prevM, m);
      const cx = lineMid[0] + (p[0] - lineMid[0]) * (0.35 + 0.65 * blend);
      const cy = lineMid[1] + (p[1] - lineMid[1]) * (0.35 + 0.65 * blend);
      parts.push(`Q ${fmt(cx)} ${fmt(cy)} ${fmt(m[0])} ${fmt(m[1])}`);
    }
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Corner-preserving Chaikin subdivision for a closed polygon.
 * Smooths gentle curves into fluid contours while keeping sharp corners (< ~108 deg) crisp.
 */
export function smoothPolygonPreserveCorners(pts, iterations = 1, cornerCosThreshold = 0.32) {
  if (!Array.isArray(pts) || pts.length < 4 || iterations <= 0) return pts;
  let curr = pts;
  for (let iter = 0; iter < iterations; iter++) {
    const n = curr.length;
    if (n > 1400) break; // guard against excessive vertex growth
    const next = [];
    for (let i = 0; i < n; i++) {
      const prev = curr[(i - 1 + n) % n];
      const p = curr[i];
      const nxt = curr[(i + 1) % n];
      const v1x = p[0] - prev[0], v1y = p[1] - prev[1];
      const v2x = nxt[0] - p[0], v2y = nxt[1] - p[1];
      const l1 = Math.hypot(v1x, v1y) || 1;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
      if (cos < cornerCosThreshold) {
        // Sharp corner: keep exact vertex
        next.push(p);
      } else {
        // Smooth curve vertex: Chaikin quarter-points toward neighbors
        next.push([p[0] * 0.75 + prev[0] * 0.25, p[1] * 0.75 + prev[1] * 0.25]);
        next.push([p[0] * 0.75 + nxt[0] * 0.25, p[1] * 0.75 + nxt[1] * 0.25]);
      }
    }
    curr = next;
  }
  return curr;
}

function polygonPerimeter(pts) {
  let p = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    p += Math.hypot(x1 - x0, y1 - y0);
  }
  return p;
}

/**
 * Trace an RGBA ImageData-like object into editable vector layer objects.
 * Returns { width, height, palette, layers: [{ id, name, fill, stroke, strokeWidth, points, loops, d, area }] }
 */
export function traceImageData(imageData, options = {}) {
  const {
    colorCount = 6,
    smoothness = 0.65,
    simplify = 0.75,
    minArea = 10,
    removeBg = true,
    bgTolerance = 28,
    targetWidth = 512,
    targetHeight = 512,
  } = options;

  const {width, height} = imageData;
  const rgba = removeBg
    ? removeCornerBackground(imageData.data, width, height, bgTolerance)
    : imageData.data;

  const {palette, labels} = quantizeColors(rgba, width, height, colorCount);
  if (!palette.length) return {width: targetWidth, height: targetHeight, palette: [], layers: []};

  // Sort colors from largest area (background/base layers) to smallest (foreground details)
  const ordered = [...palette].filter(p => p.count >= minArea).sort((a, b) => b.count - a.count);
  const scaleX = targetWidth / width;
  const scaleY = targetHeight / height;
  const scaleAvg = (scaleX + scaleY) * 0.5;
  const smoothIters = smoothness >= 0.45 ? 2 : smoothness > 0.12 ? 1 : 0;
  // Contrasting commercial tatami angles so adjacent layers catch light differently
  const angleCycle = [0, 90, 45, 135, 20, 110, 70, 160];

  const layers = [];
  let layerIdx = 1;
  for (const col of ordered) {
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < labels.length; i++) if (labels[i] === col.index) mask[i] = 1;
    const rawLoops = extractBoundaryLoops(mask, width, height);
    const keptLoops = [];
    let totalArea = 0;
    let totalPerim = 0;
    for (const loop of rawLoops) {
      const a = Math.abs(polygonArea(loop));
      if (a < minArea) continue;
      totalArea += a;
      const simp = simplifyClosedPolygon(loop, simplify);
      const refined = smoothIters > 0 ? smoothPolygonPreserveCorners(simp, smoothIters) : simp;
      totalPerim += polygonPerimeter(refined);
      keptLoops.push(refined);
    }
    if (!keptLoops.length) continue;

    const d = keptLoops.map(l => polygonToSvgPath(l, smoothness, scaleX, scaleY)).join(' ');
    const scaledLoops = keptLoops.map(l => l.map(([x, y]) => [Number((x * scaleX).toFixed(2)), Number((y * scaleY).toFixed(2))]));
    const areaScaled = Math.round(totalArea * scaleX * scaleY);
    const perimScaled = totalPerim * scaleAvg;
    const avgWidthPx = (2 * areaScaled) / Math.max(1, perimScaled);
    const lum = (col.rgb[0] * 0.299 + col.rgb[1] * 0.587 + col.rgb[2] * 0.114) / 255;

    // Auto-digitize: thin outlines/trim bands and dark outer patch silhouettes get crisp satin borders
    const isOuterDarkBorder = ordered.length >= 3 && layerIdx === 1 && lum < 0.24;
    const isThinBand = avgWidthPx < 11.5 && areaScaled < 48000;
    const mode = (isOuterDarkBorder || isThinBand) ? 'tatami_satin' : 'tatami';
    const satinWidth = isOuterDarkBorder
      ? 2.8
      : isThinBand
        ? Number(Math.max(1.6, Math.min(3.2, avgWidthPx * 0.30)).toFixed(1))
        : 2.8;
    const angle = isOuterDarkBorder ? 45 : angleCycle[(layerIdx - 1) % angleCycle.length];

    layers.push({
      id: `trace_${layerIdx}`,
      name: `Color ${layerIdx} (${col.hex})`,
      type: 'path',
      fill: col.hex,
      stroke: 'none',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      d,
      loops: scaledLoops,
      area: areaScaled,
      tx: 0,
      ty: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      stitch: {
        mode,
        angle,
        density: mode === 'tatami_satin' ? 5.2 : 5.0,
        stitchLength: 3.6,
        satinWidth,
        underlay: isThinBand ? 'center' : 'edge',
        sheen: 'rayon',
      },
    });
    layerIdx++;
  }

  return {width: targetWidth, height: targetHeight, palette: ordered, layers};
}
