// Pure client-side Embroidery Stitch Pattern Generator & Tajima .DST binary exporter.
// Supports Tatami Fill, Satin Border, Running Stitch, Tatami + Satin, and Cross-Stitch
// from vector polygons/shapes, plus real Tajima .DST embroidery machine export.

/**
 * Sample a layer's closed polygon loops (or build polygons for rect/ellipse/star/polygon/path).
 * Returns array of rings: [[[x, y], ...], ...] in canvas coordinates (px, where 512px ~ 100mm).
 */
export function layerToPolygons(layer) {
  if (!layer || layer.visible === false) return [];
  const rawRings = [];

  if (Array.isArray(layer.loops) && layer.loops.length) {
    for (const loop of layer.loops) if (loop.length >= 3) rawRings.push(loop);
  } else if (layer.type === 'rect') {
    const x = layer.x || 0, y = layer.y || 0, w = layer.w || 100, h = layer.h || 100;
    rawRings.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  } else if (layer.type === 'ellipse') {
    const cx = layer.cx ?? 256, cy = layer.cy ?? 256, rx = layer.rx ?? 60, ry = layer.ry ?? 60;
    const ring = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ring.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    rawRings.push(ring);
  } else if (layer.type === 'star') {
    const cx = layer.cx ?? 256, cy = layer.cy ?? 256;
    const outer = layer.outerR ?? 75, inner = layer.innerR ?? 32, spikes = layer.spikes ?? 5;
    const ring = [];
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    rawRings.push(ring);
  } else if (layer.type === 'shield') {
    const cx = layer.cx ?? 256, cy = layer.cy ?? 256, w = layer.w ?? 120, h = layer.h ?? 140;
    rawRings.push([
      [cx - w * 0.5, cy - h * 0.45],
      [cx, cy - h * 0.52],
      [cx + w * 0.5, cy - h * 0.45],
      [cx + w * 0.46, cy + h * 0.08],
      [cx + w * 0.25, cy + h * 0.34],
      [cx, cy + h * 0.5],
      [cx - w * 0.25, cy + h * 0.34],
      [cx - w * 0.46, cy + h * 0.08],
    ]);
  } else if (Array.isArray(layer.points) && layer.points.length >= 2) {
    rawRings.push(layer.points);
  }

  // Apply layer transform (tx, ty, scaleX, scaleY, rotation around layer centroid)
  const tx = layer.tx || 0, ty = layer.ty || 0;
  const sx = layer.scaleX ?? 1, sy = layer.scaleY ?? 1;
  const rot = ((layer.rotation || 0) * Math.PI) / 180;
  if (tx === 0 && ty === 0 && sx === 1 && sy === 1 && rot === 0) return rawRings;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const r of rawRings) for (const [x, y] of r) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const ox = (minX + maxX) * 0.5, oy = (minY + maxY) * 0.5;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  return rawRings.map(r => r.map(([x, y]) => {
    const lx = (x - ox) * sx, ly = (y - oy) * sy;
    return [ox + lx * cos - ly * sin + tx, oy + lx * sin + ly * cos + ty];
  }));
}

function rotatePt(x, y, cos, sin) {
  return [x * cos - y * sin, x * sin + y * cos];
}

/**
 * Generate Tatami fill stitches (even-odd scanline fill with brick stagger).
 * Returns array of polylines: [[[x, y], [x, y], ...], ...]
 */
export function generateTatamiStitches(rings, {angle = 45, spacing = 3.2, stitchLen = 10, stagger = 0.33} = {}) {
  if (!rings.length) return [];
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(-rad), sin = Math.sin(-rad);
  const invCos = Math.cos(rad), invSin = Math.sin(rad);

  const rotRings = rings.map(r => r.map(([x, y]) => rotatePt(x, y, cos, sin)));
  let minY = Infinity, maxY = -Infinity;
  for (const r of rotRings) for (const [, y] of r) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const step = Math.max(1.2, spacing);
  const len = Math.max(2.5, stitchLen);
  const runs = [];
  let rowIdx = 0;

  for (let y = minY + step * 0.5; y < maxY; y += step, rowIdx++) {
    const xs = [];
    for (const r of rotRings) {
      const n = r.length;
      for (let i = 0; i < n; i++) {
        const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % n];
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
          const t = (y - y0) / (y1 - y0);
          xs.push(x0 + t * (x1 - x0));
        }
      }
    }
    xs.sort((a, b) => a - b);
    const reverse = (rowIdx % 2) === 1;
    const phase = ((rowIdx * stagger) % 1) * len;

    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xStart = xs[i], xEnd = xs[i + 1];
      if (xEnd - xStart < 1.2) continue;
      const pts = [];
      const firstTick = xStart + ((len - ((xStart + phase) % len) + len) % len);
      pts.push(rotatePt(xStart, y, invCos, invSin));
      for (let x = firstTick; x < xEnd - 0.5; x += len) {
        if (x > xStart + 0.5) pts.push(rotatePt(x, y, invCos, invSin));
      }
      pts.push(rotatePt(xEnd, y, invCos, invSin));
      if (reverse) pts.reverse();
      runs.push(pts);
    }
  }
  return runs;
}

/**
 * Offset a closed polygon ring outward (+dist) or inward (-dist) along averaged vertex normals.
 * Used for Path Inset/Outset and Pull Compensation.
 */
export function offsetRing(ring, dist) {
  if (!dist || Math.abs(dist) < 0.05 || ring.length < 3) return ring;
  // Determine winding so +dist always expands outward
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    area2 += x0 * y1 - x1 * y0;
  }
  const sign = area2 >= 0 ? 1 : -1;
  const n = ring.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n], curr = ring[i], next = ring[(i + 1) % n];
    const e1x = curr[0] - prev[0], e1y = curr[1] - prev[1];
    const e2x = next[0] - curr[0], e2y = next[1] - curr[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    // Outward normal for CW/CCW
    const n1x = (e1y / l1) * sign, n1y = (-e1x / l1) * sign;
    const n2x = (e2y / l2) * sign, n2y = (-e2x / l2) * sign;
    let nx = n1x + n2x, ny = n1y + n2y;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    out.push([curr[0] + nx * dist, curr[1] + ny * dist]);
  }
  return out;
}

/**
 * Generate Satin border stitches (dense perpendicular zigzag column along contour)
 * with optional Pull Compensation and Split Satin for wide columns (> maxSplitWidth).
 */
export function generateSatinBorderStitches(rings, {width = 6, spacing = 2.0, closed = true, pullCompPx = 0, splitMaxPx = 0} = {}) {
  const runs = [];
  const halfW = Math.max(1, (width * 0.5) + Math.max(0, pullCompPx));
  const step = Math.max(1.0, spacing);

  for (const r of rings) {
    if (r.length < 2) continue;
    const pts = [];
    const n = closed ? r.length : r.length - 1;
    let side = 1;
    let stitchIdx = 0;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
      const dx = x1 - x0, dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.2) continue;
      const nx = -dy / segLen, ny = dx / segLen;
      const steps = Math.max(1, Math.round(segLen / step));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const px = x0 + dx * t, py = y0 + dy * t;
        // Split Satin: add staggered midpoint needle penetration when width exceeds splitMaxPx
        if (splitMaxPx > 0 && halfW * 2 > splitMaxPx && pts.length) {
          const prev = pts[pts.length - 1];
          const phase = ((stitchIdx % 4) - 1.5) * 0.14;
          const mx = (prev[0] + (px + nx * halfW * side)) * 0.5 + nx * halfW * phase;
          const my = (prev[1] + (py + ny * halfW * side)) * 0.5 + ny * halfW * phase;
          pts.push([mx, my]);
        }
        pts.push([px + nx * halfW * side, py + ny * halfW * side]);
        side = -side;
        stitchIdx++;
      }
    }
    if (pts.length >= 2) runs.push(pts);
  }
  return runs;
}

/**
 * Generate Faux Merrow patch-edge border (dense fanned overlock border used on New Era side patches).
 */
export function generateFauxMerrowStitches(rings, {width = 8, spacing = 1.7, closed = true, pullCompPx = 0} = {}) {
  const runs = [];
  const halfW = Math.max(1.5, width * 0.5 + Math.max(0, pullCompPx));
  const step = Math.max(1.0, spacing);
  for (const r of rings) {
    if (r.length < 2) continue;
    const pts = [];
    const n = closed ? r.length : r.length - 1;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
      const dx = x1 - x0, dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.2) continue;
      const tx = dx / segLen, ty = dy / segLen;
      const nx = -ty, ny = tx;
      const steps = Math.max(1, Math.round(segLen / step));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const px = x0 + dx * t, py = y0 + dy * t;
        // Angled forward-fanning merrow bite: inner edge -> outer edge angled forward -> inner binding
        pts.push([px - nx * halfW * 0.85, py - ny * halfW * 0.85]);
        pts.push([px + nx * halfW + tx * step * 0.75, py + ny * halfW + ty * step * 0.75]);
        pts.push([px - nx * halfW * 0.35 + tx * step * 0.4, py - ny * halfW * 0.35 + ty * step * 0.4]);
      }
    }
    if (pts.length >= 2) runs.push(pts);
  }
  return runs;
}

/**
 * Generate Triple / Bean Run stitch (forward-back-forward 3-ply heavy outline).
 */
export function generateTripleRunStitches(rings, {stitchLen = 7, closed = true} = {}) {
  const base = generateRunningStitches(rings, {stitchLen, closed});
  return base.map(pts => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      out.push(pts[i], pts[i - 1], pts[i]);
    }
    return out;
  });
}

/**
 * Generate E-Stitch (blanket / appliqué tackdown border).
 */
export function generateEStitch(rings, {width = 7, stitchLen = 7, closed = true} = {}) {
  const runs = [];
  const len = Math.max(2.5, stitchLen);
  for (const r of rings) {
    if (r.length < 2) continue;
    const pts = [];
    const n = closed ? r.length : r.length - 1;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
      const dx = x1 - x0, dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.2) continue;
      const nx = -dy / segLen, ny = dx / segLen;
      const steps = Math.max(1, Math.round(segLen / len));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const px = x0 + dx * t, py = y0 + dy * t;
        pts.push([px, py], [px - nx * width, py - ny * width], [px, py]);
      }
    }
    if (pts.length >= 2) runs.push(pts);
  }
  return runs;
}

/**
 * Generate Running stitch along contour edges.
 */
export function generateRunningStitches(rings, {stitchLen = 8, closed = true} = {}) {
  const runs = [];
  const len = Math.max(2, stitchLen);
  for (const r of rings) {
    if (r.length < 2) continue;
    const pts = [r[0]];
    const n = closed ? r.length : r.length - 1;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
      const dx = x1 - x0, dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.2) continue;
      const steps = Math.max(1, Math.round(segLen / len));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        pts.push([x0 + dx * t, y0 + dy * t]);
      }
    }
    if (pts.length >= 2) runs.push(pts);
  }
  return runs;
}

/**
 * Fillet sharp corners of a polygon ring by `radiusPx` before stitch generation.
 */
export function roundRingCorners(ring, radiusPx, closed = true) {
  if (!ring || ring.length < 3 || radiusPx <= 0.2) return ring;
  const n = ring.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      out.push(ring[i]);
      continue;
    }
    const prev = ring[(i - 1 + n) % n];
    const curr = ring[i];
    const next = ring[(i + 1) % n];
    const v1x = prev[0] - curr[0], v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 0.5 || l2 < 0.5) { out.push(curr); continue; }
    const r = Math.min(radiusPx, l1 * 0.42, l2 * 0.42);
    const pA = [curr[0] + (v1x / l1) * r, curr[1] + (v1y / l1) * r];
    const pB = [curr[0] + (v2x / l2) * r, curr[1] + (v2y / l2) * r];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4, it = 1 - t;
      out.push([
        it * it * pA[0] + 2 * it * t * curr[0] + t * t * pB[0],
        it * it * pA[1] + 2 * it * t * curr[1] + t * t * pB[1],
      ]);
    }
  }
  return out;
}

/**
 * Generate Double Rope Run (strands=2) or Triple Rope Run (strands=3) — interlaced twisted decorative runs.
 */
export function generateRopeStitches(rings, {width = 5, stitchLen = 5, strands = 2, closed = true} = {}) {
  const runs = [];
  const amp = Math.max(1.2, width * 0.5);
  const step = Math.max(1.8, stitchLen * 0.55);
  const period = Math.max(8, width * 2.6);

  for (const r of rings) {
    if (r.length < 2) continue;
    const samples = [];
    let dist = 0;
    const n = closed ? r.length : r.length - 1;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
      const dx = x1 - x0, dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.2) continue;
      const nx = -dy / segLen, ny = dx / segLen;
      const steps = Math.max(1, Math.round(segLen / step));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        samples.push([x0 + dx * t, y0 + dy * t, nx, ny, dist + segLen * t]);
      }
      dist += segLen;
    }
    if (samples.length < 2) continue;
    for (let stIdx = 0; stIdx < strands; stIdx++) {
      const phase = (stIdx / strands) * Math.PI * 2;
      const pts = samples.map(([px, py, nx, ny, d]) => {
        const off = Math.sin((d / period) * Math.PI * 2 + phase) * amp;
        return [px + nx * off, py + ny * off];
      });
      if (closed && pts.length > 2) pts.push(pts[0]);
      runs.push(pts);
    }
  }
  return runs;
}

/**
 * Generate Contour Fill — concentric rings stepping inward from the shape outline.
 */
export function generateContourFillStitches(rings, {spacing = 4, stitchLen = 8} = {}) {
  const runs = [];
  const step = Math.max(2.0, spacing * 1.15);
  for (const ring of rings) {
    if (ring.length < 3) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const maxR = Math.min(maxX - minX, maxY - minY) * 0.48;
    const levels = Math.min(28, Math.max(1, Math.floor(maxR / step)));
    for (let lv = 0; lv < levels; lv++) {
      const inset = lv * step;
      const shrunken = inset > 0.1 ? offsetRing(ring, -inset) : ring;
      let sMinX = Infinity, sMaxX = -Infinity, sMinY = Infinity, sMaxY = -Infinity;
      for (const [x, y] of shrunken) {
        if (x < sMinX) sMinX = x; if (x > sMaxX) sMaxX = x;
        if (y < sMinY) sMinY = y; if (y > sMaxY) sMaxY = y;
      }
      if ((sMaxX - sMinX) < step * 0.9 || (sMaxY - sMinY) < step * 0.9) break;
      runs.push(...generateRunningStitches([shrunken], {stitchLen, closed: true}));
    }
  }
  return runs;
}

/**
 * Generate Meander Fill — organic wandering sinusoidal running stitch across the shape interior.
 */
export function generateMeanderStitches(rings, {spacing = 6, stitchLen = 5} = {}) {
  const baseRuns = generateTatamiStitches(rings, {angle: 0, spacing: Math.max(4.5, spacing * 1.8), stitchLen: Math.max(3.5, stitchLen * 0.75), stagger: 0});
  const amp = Math.max(1.8, spacing * 0.65);
  const waveLen = Math.max(10, spacing * 3.0);
  const out = [];
  for (let r = 0; r < baseRuns.length; r++) {
    const run = baseRuns[r];
    if (run.length < 2) continue;
    const pts = [];
    let d = r * waveLen * 0.35;
    for (let i = 0; i < run.length; i++) {
      const [x, y] = run[i];
      if (i > 0) d += Math.hypot(x - run[i - 1][0], y - run[i - 1][1]);
      pts.push([x, y + Math.sin((d / waveLen) * Math.PI * 2) * amp]);
    }
    out.push(pts);
  }
  return out;
}

/**
 * Nearest-neighbor Auto Start/End run routing (with optional Center-Out Cap Driver ordering).
 */
export function optimizeRunsOrder(runs, {centerOut = false, cx = 256, cy = 256} = {}) {
  if (!Array.isArray(runs) || runs.length <= 1) return runs;
  const remaining = runs.filter(r => r && r.length >= 2);
  if (remaining.length <= 1) return remaining;

  const ordered = [];
  // Pick initial run: closest to center (centerOut) or first run
  let firstIdx = 0;
  if (centerOut) {
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const m = remaining[i][Math.floor(remaining[i].length / 2)];
      const d = Math.hypot(m[0] - cx, m[1] - cy);
      if (d < bestD) { bestD = d; firstIdx = i; }
    }
  }
  ordered.push(remaining.splice(firstIdx, 1)[0]);

  while (remaining.length) {
    const curEnd = ordered[ordered.length - 1][ordered[ordered.length - 1].length - 1];
    let bestIdx = 0;
    let bestRev = false;
    let bestCost = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const r = remaining[i];
      const s = r[0], e = r[r.length - 1];
      let dStart = Math.hypot(s[0] - curEnd[0], s[1] - curEnd[1]);
      let dEnd = Math.hypot(e[0] - curEnd[0], e[1] - curEnd[1]);
      if (centerOut) {
        const m = r[Math.floor(r.length / 2)];
        const radialBias = Math.hypot(m[0] - cx, m[1] - cy) * 0.25;
        dStart += radialBias;
        dEnd += radialBias;
      }
      if (dStart < bestCost) { bestCost = dStart; bestIdx = i; bestRev = false; }
      if (dEnd < bestCost) { bestCost = dEnd; bestIdx = i; bestRev = true; }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    ordered.push(bestRev ? [...chosen].reverse() : chosen);
  }
  return ordered;
}

/**
 * Generate variable-width, variable-angle Satin Block stitches between two rails (leftRail & rightRail).
 * Mirrors Ember's flagship Satin Blocks tool (point, counterpoint, point, counterpoint...).
 */
export function generateSatinBlockStitches(
  leftRail,
  rightRail,
  {spacing = 2.0, pullCompPx = 0, splitMaxPx = 0, underlay = 'none', stitchLen = 8} = {},
) {
  const n = Math.min(leftRail?.length || 0, rightRail?.length || 0);
  if (n < 2) return [];
  const step = Math.max(1.2, spacing);
  const runs = [];

  // Optional stabilizing underlay along the satin block
  if (underlay === 'center') {
    const mid = [];
    for (let i = 0; i < n; i++) {
      mid.push([(leftRail[i][0] + rightRail[i][0]) * 0.5, (leftRail[i][1] + rightRail[i][1]) * 0.5]);
    }
    runs.push(...generateRunningStitches([mid], {stitchLen, closed: false}));
  } else if (underlay === 'contour' || underlay === 'edge') {
    runs.push(...generateRunningStitches([leftRail, rightRail], {stitchLen, closed: false}));
  } else if (underlay === 'zigzag') {
    const zig = [];
    for (let i = 0; i < n; i++) {
      const a = leftRail[i], b = rightRail[i];
      const mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
      const p = i % 2 === 0 ? [mx + (a[0] - mx) * 0.65, my + (a[1] - my) * 0.65] : [mx + (b[0] - mx) * 0.65, my + (b[1] - my) * 0.65];
      zig.push(p);
    }
    if (zig.length >= 2) runs.push(zig);
  }

  const pts = [];
  let rowIdx = 0;
  for (let i = 0; i < n - 1; i++) {
    const l0 = leftRail[i], l1 = leftRail[i + 1];
    const r0 = rightRail[i], r1 = rightRail[i + 1];
    const segLen = Math.max(Math.hypot(l1[0] - l0[0], l1[1] - l0[1]), Math.hypot(r1[0] - r0[0], r1[1] - r0[1]));
    if (segLen < 0.2) continue;
    const steps = Math.max(1, Math.round(segLen / step));
    for (let s = 0; s <= steps; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      let lx = l0[0] + (l1[0] - l0[0]) * t;
      let ly = l0[1] + (l1[1] - l0[1]) * t;
      let rx = r0[0] + (r1[0] - r0[0]) * t;
      let ry = r0[1] + (r1[1] - r0[1]) * t;
      const dx = rx - lx, dy = ry - ly;
      const w = Math.hypot(dx, dy);
      if (w > 0.2 && pullCompPx > 0.05) {
        const ux = dx / w, uy = dy / w;
        lx -= ux * pullCompPx; ly -= uy * pullCompPx;
        rx += ux * pullCompPx; ry += uy * pullCompPx;
      }
      const span = Math.hypot(rx - lx, ry - ly);
      const splits = (splitMaxPx > 0 && span > splitMaxPx) ? Math.ceil(span / splitMaxPx) : 1;
      const stagger = ((rowIdx % 4) - 1.5) * 0.12;
      const forward = (rowIdx % 2) === 0;
      const ax = forward ? lx : rx, ay = forward ? ly : ry;
      const bx = forward ? rx : lx, by = forward ? ry : ly;
      pts.push([ax, ay]);
      for (let k = 1; k < splits; k++) {
        const frac = Math.max(0.15, Math.min(0.85, (k / splits) + stagger));
        pts.push([ax + (bx - ax) * frac, ay + (by - ay) * frac]);
      }
      pts.push([bx, by]);
      rowIdx++;
    }
  }
  if (pts.length >= 2) runs.push(pts);
  return runs;
}

function hash01(i, j) {
  const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Apply Ember-style Stitch Effects: Feathering (softened ragged edges) and Hand Stitch (organic jitter).
 */
export function applyStitchEffects(runs, {featherPx = 0, handStitch = 0} = {}) {
  if ((!featherPx || featherPx < 0.1) && (!handStitch || handStitch < 0.02)) return runs;
  const jitter = Math.max(0, Math.min(1, handStitch)) * 2.4;
  return runs.map((run, rIdx) => {
    if (run.length < 2) return run;
    const out = run.map(([x, y], pIdx) => {
      let nx = x, ny = y;
      if (jitter > 0.01 && pIdx > 0 && pIdx < run.length - 1) {
        nx += (hash01(rIdx + 1, pIdx * 3 + 1) - 0.5) * jitter;
        ny += (hash01(rIdx + 1, pIdx * 3 + 2) - 0.5) * jitter;
      }
      return [nx, ny];
    });
    if (featherPx >= 0.1) {
      // Extend start and end of each run outward along its tangent by a pseudo-random feather distance
      const [x0, y0] = out[0], [x1, y1] = out[1];
      const l0 = Math.hypot(x1 - x0, y1 - y0);
      if (l0 > 0.2) {
        const ext = hash01(rIdx + 7, 1) * featherPx;
        out[0] = [x0 - ((x1 - x0) / l0) * ext, y0 - ((y1 - y0) / l0) * ext];
      }
      const last = out.length - 1;
      const [xa, ya] = out[last - 1], [xb, yb] = out[last];
      const l1 = Math.hypot(xb - xa, yb - ya);
      if (l1 > 0.2) {
        const ext = hash01(rIdx + 13, 2) * featherPx;
        out[last] = [xb + ((xb - xa) / l1) * ext, yb + ((yb - ya) / l1) * ext];
      }
    }
    return out;
  });
}

/**
 * Build a complete embroidery stitch plan for an array of vector layers.
 * Returns { blocks: [{ layerId, color, mode, sheen, runs, stitchCount }], totalStitches, colorChanges, trims, estMinutes, boundsMm }
 */
export function buildStitchPlan(layers, pxPerMm = 5.12, {autoRoute = true, centerOutCap = false} = {}) {
  const blocks = [];
  let totalStitches = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  for (const layer of layers) {
    if (!layer || layer.visible === false) continue;

    // Direct imported machine stitch block (.DST / .PES) with live transform support
    if (layer.type === 'stitches' && Array.isArray(layer.runs)) {
      const tx = layer.tx || 0, ty = layer.ty || 0;
      const sx = layer.scaleX ?? 1, sy = layer.scaleY ?? 1;
      const rot = ((layer.rotation || 0) * Math.PI) / 180;
      const cos = Math.cos(rot), sin = Math.sin(rot);
      let rMinX = Infinity, rMaxX = -Infinity, rMinY = Infinity, rMaxY = -Infinity;
      for (const r of layer.runs) for (const [x, y] of r) {
        if (x < rMinX) rMinX = x; if (x > rMaxX) rMaxX = x;
        if (y < rMinY) rMinY = y; if (y > rMaxY) rMaxY = y;
      }
      const ox = Number.isFinite(rMinX) ? (rMinX + rMaxX) * 0.5 : 256;
      const oy = Number.isFinite(rMinY) ? (rMinY + rMaxY) * 0.5 : 256;
      const runs = (tx === 0 && ty === 0 && sx === 1 && sy === 1 && rot === 0)
        ? layer.runs
        : layer.runs.map(r => r.map(([x, y]) => {
            const lx = (x - ox) * sx, ly = (y - oy) * sy;
            return [ox + lx * cos - ly * sin + tx, oy + lx * sin + ly * cos + ty];
          }));
      let count = 0;
      for (const run of runs) {
        count += Math.max(0, run.length - 1);
        for (const [x, y] of run) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      if (count > 0) {
        totalStitches += count;
        blocks.push({
          layerId: layer.id,
          color: layer.fill && layer.fill !== 'none' ? layer.fill : '#ffffff',
          mode: 'imported',
          sheen: layer.stitch?.sheen || 'rayon',
          runs,
          stitchCount: count,
        });
      }
      continue;
    }

    const st = layer.stitch || {mode: 'tatami', angle: 45, density: 4.5, stitchLength: 4.0, satinWidth: 3.5, sheen: 'rayon'};
    if (st.mode === 'none') continue;

    // Satin Block (point / counterpoint dual-rail variable-width satin column)
    if (layer.type === 'satin_block' && Array.isArray(layer.leftRail) && Array.isArray(layer.rightRail)) {
      const tx = layer.tx || 0, ty = layer.ty || 0;
      const sx = layer.scaleX ?? 1, sy = layer.scaleY ?? 1;
      const rot = ((layer.rotation || 0) * Math.PI) / 180;
      const cos = Math.cos(rot), sin = Math.sin(rot);
      let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;
      for (const [x, y] of [...layer.leftRail, ...layer.rightRail]) {
        if (x < bMinX) bMinX = x; if (x > bMaxX) bMaxX = x;
        if (y < bMinY) bMinY = y; if (y > bMaxY) bMaxY = y;
      }
      const ox = (bMinX + bMaxX) * 0.5, oy = (bMinY + bMaxY) * 0.5;
      const xf = ([x, y]) => {
        if (tx === 0 && ty === 0 && sx === 1 && sy === 1 && rot === 0) return [x, y];
        const lx = (x - ox) * sx, ly = (y - oy) * sy;
        return [ox + lx * cos - ly * sin + tx, oy + lx * sin + ly * cos + ty];
      };
      const spacing = Math.max(1.2, (pxPerMm / Math.max(1.0, st.density || 4.5)) * 0.72);
      const pullCompPx = Math.max(0, Number(st.pullComp) || 0) * pxPerMm;
      const splitMaxPx = st.splitSatin ? Math.max(3.0, (Number(st.splitMaxMm) || 7.0) * pxPerMm * 0.45) : 0;
      const stitchPx = Math.max(3.0, (st.stitchLength || 4.0) * pxPerMm * 0.55);
      let runs = generateSatinBlockStitches(layer.leftRail.map(xf), layer.rightRail.map(xf), {
        spacing,
        pullCompPx,
        splitMaxPx,
        underlay: st.underlay || 'none',
        stitchLen: stitchPx,
      });
      runs = applyStitchEffects(runs, {
        featherPx: Math.max(0, Number(st.featherMm) || 0) * pxPerMm,
        handStitch: Math.max(0, Number(st.handStitch) || 0) / 100,
      });
      let count = 0;
      for (const run of runs) {
        count += Math.max(0, run.length - 1);
        for (const [x, y] of run) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      if (count > 0) {
        totalStitches += count;
        blocks.push({
          layerId: layer.id,
          color: layer.fill && layer.fill !== 'none' ? layer.fill : (layer.stroke || '#c8ff00'),
          mode: 'satin_block',
          sheen: st.sheen || 'rayon',
          runs,
          stitchCount: count,
        });
      }
      continue;
    }

    let rings = layerToPolygons(layer);
    if (!rings.length) continue;

    const closed = layer.closed !== false;
    const roundPx = Math.max(0, Number(st.roundCornersMm) || 0) * pxPerMm;
    if (roundPx >= 0.2) {
      rings = rings.map(r => roundRingCorners(r, roundPx, closed));
    }
    const pullCompPx = Math.max(0, Number(st.pullComp) || 0) * pxPerMm;
    const insetPx = (Number(st.insetMm) || 0) * pxPerMm;
    if (closed && Math.abs(insetPx) >= 0.1) {
      rings = rings.map(r => offsetRing(r, insetPx));
    }
    const fillRings = (closed && pullCompPx > 0.05) ? rings.map(r => offsetRing(r, pullCompPx)) : rings;

    // density is lines/mm -> pixel spacing = pxPerMm / density
    const spacing = Math.max(1.3, pxPerMm / Math.max(1.0, st.density || 4.5));
    const stitchPx = Math.max(3.0, (st.stitchLength || 4.0) * pxPerMm * 0.55);
    const satinPx = Math.max(2.0, (st.satinWidth || 3.5) * pxPerMm * 0.45);
    const splitMaxPx = st.splitSatin ? Math.max(3.0, (Number(st.splitMaxMm) || 7.0) * pxPerMm * 0.45) : 0;
    const color = layer.fill && layer.fill !== 'none' ? layer.fill : (layer.stroke && layer.stroke !== 'none' ? layer.stroke : '#ffffff');

    let runs = [];
    // Optional commercial embroidery underlay stitches (run underneath top stitches to stabilize fabric)
    if (st.underlay === 'edge' || st.underlay === 'contour') {
      const underRings = closed ? rings.map(r => offsetRing(r, -Math.min(spacing * 1.4, pxPerMm * 0.8))) : rings;
      runs = runs.concat(generateRunningStitches(underRings, {stitchLen: stitchPx * 1.15, closed}));
    } else if (st.underlay === 'center') {
      runs = runs.concat(generateRunningStitches(rings, {stitchLen: stitchPx * 1.1, closed}));
    } else if (st.underlay === 'zigzag') {
      runs = runs.concat(generateSatinBorderStitches(rings, {width: satinPx * 0.65, spacing: spacing * 2.2, closed}));
    } else if (st.underlay === 'tatami') {
      const underAngle = ((st.angle ?? 45) + 90) % 180;
      runs = runs.concat(generateTatamiStitches(rings, {angle: underAngle, spacing: spacing * 2.4, stitchLen: stitchPx * 1.3}));
    }

    if (st.mode === 'tatami') {
      runs = runs.concat(generateTatamiStitches(fillRings, {angle: st.angle ?? 45, spacing, stitchLen: stitchPx}));
    } else if (st.mode === 'brick') {
      runs = runs.concat(generateTatamiStitches(fillRings, {angle: st.angle ?? 0, spacing: spacing * 1.15, stitchLen: stitchPx * 1.2, stagger: 0.5}));
    } else if (st.mode === 'gradient') {
      runs = runs.concat(generateGradientTatamiStitches(fillRings, {angle: st.angle ?? 45, spacing, stitchLen: stitchPx}));
    } else if (st.mode === 'hexagon') {
      runs = runs.concat(generateHexagonFillStitches(fillRings, {spacing: spacing * 2.2}));
    } else if (st.mode === 'contour') {
      runs = runs.concat(generateContourFillStitches(fillRings, {spacing, stitchLen: stitchPx}));
    } else if (st.mode === 'meander') {
      runs = runs.concat(generateMeanderStitches(fillRings, {spacing, stitchLen: stitchPx}));
    } else if (st.mode === 'satin') {
      runs = runs.concat(generateSatinBorderStitches(rings, {width: satinPx, spacing: Math.max(0.95, spacing * 0.62), closed, pullCompPx, splitMaxPx}));
    } else if (st.mode === 'faux_merrow') {
      runs = runs.concat(generateFauxMerrowStitches(rings, {width: Math.max(satinPx * 1.25, 5), spacing: Math.max(0.95, spacing * 0.58), closed, pullCompPx}));
    } else if (st.mode === 'running') {
      runs = runs.concat(generateRunningStitches(rings, {stitchLen: stitchPx, closed}));
    } else if (st.mode === 'triple') {
      runs = runs.concat(generateTripleRunStitches(rings, {stitchLen: stitchPx, closed}));
    } else if (st.mode === 'zigzag') {
      runs = runs.concat(generateSatinBorderStitches(rings, {width: satinPx, spacing: Math.max(2.6, spacing * 2.1), closed, pullCompPx}));
    } else if (st.mode === 'double_zigzag') {
      const pass1 = generateSatinBorderStitches(rings, {width: satinPx, spacing: Math.max(2.6, spacing * 2.1), closed, pullCompPx});
      const pass2 = pass1.map(r => [...r].reverse());
      runs = runs.concat(pass1, pass2);
    } else if (st.mode === 'e_stitch') {
      runs = runs.concat(generateEStitch(rings, {width: satinPx, stitchLen: stitchPx, closed}));
    } else if (st.mode === 'double_rope') {
      runs = runs.concat(generateRopeStitches(rings, {width: satinPx, stitchLen: stitchPx, strands: 2, closed}));
    } else if (st.mode === 'triple_rope') {
      runs = runs.concat(generateRopeStitches(rings, {width: satinPx, stitchLen: stitchPx, strands: 3, closed}));
    } else if (st.mode === 'tatami_satin') {
      const fillRuns = generateTatamiStitches(fillRings, {angle: st.angle ?? 45, spacing, stitchLen: stitchPx});
      const borderRuns = generateSatinBorderStitches(rings, {width: satinPx, spacing: Math.max(0.95, spacing * 0.62), closed, pullCompPx, splitMaxPx});
      runs = runs.concat(fillRuns, borderRuns);
    } else if (st.mode === 'cross') {
      const r1 = generateTatamiStitches(fillRings, {angle: 45, spacing: spacing * 1.45, stitchLen: stitchPx * 0.9});
      const r2 = generateTatamiStitches(fillRings, {angle: 135, spacing: spacing * 1.45, stitchLen: stitchPx * 0.9});
      runs = runs.concat(r1, r2);
    }

    runs = applyStitchEffects(runs, {
      featherPx: Math.max(0, Number(st.featherMm) || 0) * pxPerMm,
      handStitch: Math.max(0, Number(st.handStitch) || 0) / 100,
    });

    if (autoRoute && runs.length > 1) {
      runs = optimizeRunsOrder(runs, {centerOut: centerOutCap});
    }

    let count = 0;
    for (const run of runs) {
      count += Math.max(0, run.length - 1);
      for (const [x, y] of run) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (count > 0) {
      totalStitches += count;
      blocks.push({layerId: layer.id, color, mode: st.mode, sheen: st.sheen || 'rayon', runs, stitchCount: count});
    }
  }

  // Count trims (jumps > 3.0mm between consecutive runs)
  const trimThreshPx = 3.0 * pxPerMm;
  let trims = 0;
  let prevEnd = null;
  for (const b of blocks) {
    for (const run of b.runs) {
      if (run.length < 2) continue;
      if (prevEnd && Math.hypot(run[0][0] - prevEnd[0], run[0][1] - prevEnd[1]) > trimThreshPx) trims++;
      prevEnd = run[run.length - 1];
    }
  }

  const widthMm = Number.isFinite(minX) ? Number(((maxX - minX) / pxPerMm).toFixed(1)) : 0;
  const heightMm = Number.isFinite(minY) ? Number(((maxY - minY) / pxPerMm).toFixed(1)) : 0;

  return {
    blocks,
    totalStitches,
    colorChanges: Math.max(0, blocks.length - 1),
    trims,
    estMinutes: Number((totalStitches / 750).toFixed(1)), // ~750 SPM commercial machine speed
    boundsMm: {width: widthMm, height: heightMm},
  };
}

/**
 * Render realistic 3D-shaded embroidery stitches onto a 2D CanvasRenderingContext2D.
 * Supports renderStyle: 'flat' (tight flat stitched patch) or 'puff' (raised 3D foam-backed puff embroidery).
 */
export function renderStitchPlanToCanvas(
  ctx,
  plan,
  width,
  height,
  {
    clear = true,
    threadWidth = 1.65,
    maxStitches = Infinity,
    showJumps = false,
    showNeedlePoints = false,
    renderStyle = 'flat',
  } = {},
) {
  if (clear) ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const isPuff = renderStyle === 'puff';
  const tw = threadWidth * (isPuff ? 1.24 : 1.0);

  const shadeColor = (rgb, factor) => {
    const r = Math.max(0, Math.min(255, Math.round(rgb[0] * factor)));
    const g = Math.max(0, Math.min(255, Math.round(rgb[1] * factor)));
    const b = Math.max(0, Math.min(255, Math.round(rgb[2] * factor)));
    return `rgb(${r},${g},${b})`;
  };

  let drawn = 0;
  let needlePos = null;
  let prevRunEnd = null;
  const jumpLines = [];
  const needleDots = [];

  for (const block of plan.blocks) {
    if (drawn >= maxStitches) break;
    const baseColor = block.color || '#ffffff';
    const rgb = parseHexRgb(baseColor);
    const lum = (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) / 255;
    const baseSheen = block.sheen === 'metallic' ? 0.52 : block.sheen === 'matte' ? 0.12 : 0.30;

    // Slice runs up to remaining stitch budget
    const segRuns = [];
    for (const run of block.runs) {
      if (drawn >= maxStitches) break;
      if (run.length < 2) continue;
      if (showJumps && prevRunEnd && Math.hypot(run[0][0] - prevRunEnd[0], run[0][1] - prevRunEnd[1]) > 4) {
        jumpLines.push([prevRunEnd, run[0]]);
      }
      const segs = run.length - 1;
      const take = Math.min(segs, maxStitches - drawn);
      const sliced = take === segs ? run : run.slice(0, take + 1);
      segRuns.push(sliced);
      if (showNeedlePoints) {
        for (let i = 0; i < sliced.length; i++) needleDots.push(sliced[i]);
      }
      drawn += take;
      needlePos = sliced[sliced.length - 1];
      prevRunEnd = needlePos;
    }
    if (!segRuns.length) continue;

    // Calibrate thread colors so pure white retains crisp row shadows/highlights and black shows silky sheen
    const bodyFactor = lum > 0.85 ? 0.92 : lum < 0.12 ? 1.15 : 0.97;
    const bodyColor = lum < 0.12
      ? `rgb(${Math.min(255, rgb[0] + 10)},${Math.min(255, rgb[1] + 10)},${Math.min(255, rgb[2] + 12)})`
      : shadeColor(rgb, bodyFactor);
    const grooveColor = lum > 0.75
      ? shadeColor(rgb, isPuff ? 0.62 : 0.70)
      : lum < 0.15
        ? 'rgba(0,0,0,0.88)'
        : shadeColor(rgb, isPuff ? 0.44 : 0.54);

    // 1. Block-level contact shadow / ambient occlusion onto lower layers & backing
    ctx.save();
    ctx.shadowColor = isPuff ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.46)';
    ctx.shadowBlur = isPuff ? 7.5 : 3.2;
    ctx.shadowOffsetX = isPuff ? 1.8 : 0.8;
    ctx.shadowOffsetY = isPuff ? 3.8 : 1.4;
    ctx.strokeStyle = grooveColor;
    ctx.lineWidth = tw * (isPuff ? 1.28 : 1.12);
    ctx.beginPath();
    for (const run of segRuns) {
      ctx.moveTo(run[0][0], run[0][1]);
      for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0], run[i][1]);
    }
    ctx.stroke();
    ctx.restore();

    // 2. Per-stitch lower cylinder shadow & dyed thread body (interleaved per run so adjacent rows separate crisply!)
    const shadowOffX = isPuff ? 0.55 : 0.32;
    const shadowOffY = isPuff ? 0.85 : 0.48;
    ctx.save();
    for (const run of segRuns) {
      // Lower groove shadow of this stitch row
      ctx.strokeStyle = grooveColor;
      ctx.lineWidth = tw * (isPuff ? 1.08 : 0.96);
      ctx.beginPath();
      ctx.moveTo(run[0][0] + shadowOffX, run[0][1] + shadowOffY);
      for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0] + shadowOffX, run[i][1] + shadowOffY);
      ctx.stroke();

      // Main dyed thread cylinder
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = tw * 0.88;
      ctx.beginPath();
      ctx.moveTo(run[0][0], run[0][1]);
      for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0], run[i][1]);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Anisotropic cylindrical specular sheen (peaks when thread runs perpendicular to upper-left studio key light)
    const sheenStrong = Math.min(0.82, baseSheen * (isPuff ? 1.45 : 1.12) * (lum > 0.85 ? 1.65 : lum < 0.18 ? 1.05 : 1.15));
    const sheenSoft = sheenStrong * 0.45;
    const hlOffX = isPuff ? -0.38 : -0.22;
    const hlOffY = isPuff ? -0.52 : -0.30;

    ctx.save();
    ctx.lineWidth = Math.max(0.5, tw * (isPuff ? 0.44 : 0.34));
    // Bucket 1: high-sheen segments perpendicular to key light
    ctx.strokeStyle = `rgba(255,255,255,${sheenStrong.toFixed(3)})`;
    ctx.beginPath();
    for (const run of segRuns) {
      for (let i = 0; i + 1 < run.length; i++) {
        const [x0, y0] = run[i], [x1, y1] = run[i + 1];
        const dx = x1 - x0, dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 0.8) continue;
        // Key light from (-0.62, -0.78); perpendicular reflection factor
        const aniso = Math.abs(dx * 0.78 - dy * 0.62) / len;
        if (aniso < 0.52) continue;
        const mx0 = x0 + dx * 0.16, my0 = y0 + dy * 0.16;
        const mx1 = x0 + dx * 0.84, my1 = y0 + dy * 0.84;
        ctx.moveTo(mx0 + hlOffX, my0 + hlOffY);
        ctx.lineTo(mx1 + hlOffX, my1 + hlOffY);
      }
    }
    ctx.stroke();

    // Bucket 2: softer-sheen segments angled toward key light
    ctx.strokeStyle = `rgba(255,255,255,${sheenSoft.toFixed(3)})`;
    ctx.beginPath();
    for (const run of segRuns) {
      for (let i = 0; i + 1 < run.length; i++) {
        const [x0, y0] = run[i], [x1, y1] = run[i + 1];
        const dx = x1 - x0, dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 0.8) continue;
        const aniso = Math.abs(dx * 0.78 - dy * 0.62) / len;
        if (aniso >= 0.52) continue;
        const mx0 = x0 + dx * 0.18, my0 = y0 + dy * 0.18;
        const mx1 = x0 + dx * 0.82, my1 = y0 + dy * 0.82;
        ctx.moveTo(mx0 + hlOffX, my0 + hlOffY);
        ctx.lineTo(mx1 + hlOffX, my1 + hlOffY);
      }
    }
    ctx.stroke();
    ctx.restore();

    // 4. Needle-entry pinch dimples where thread dives into fabric (gives crisp woven tatami texture, especially on white!)
    ctx.save();
    const dimpleAlpha = lum > 0.75 ? (isPuff ? 0.30 : 0.24) : lum < 0.15 ? 0.42 : 0.28;
    ctx.fillStyle = `rgba(0,0,0,${dimpleAlpha})`;
    const dr = Math.max(0.55, tw * 0.34);
    ctx.beginPath();
    for (const run of segRuns) {
      for (let i = 0; i < run.length; i++) {
        const [px, py] = run[i];
        ctx.moveTo(px + dr, py);
        ctx.arc(px, py, dr, 0, Math.PI * 2);
      }
    }
    ctx.fill();
    ctx.restore();

    // 5. 3D Puff Foam dome crown highlight pass (pillowy foam-backed volume)
    if (isPuff) {
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.42, (lum > 0.8 ? 0.35 : 0.22)).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.7, tw * 0.28);
      ctx.beginPath();
      for (const run of segRuns) {
        for (let i = 0; i + 1 < run.length; i++) {
          const [x0, y0] = run[i], [x1, y1] = run[i + 1];
          const mx0 = x0 + (x1 - x0) * 0.28, my0 = y0 + (y1 - y0) * 0.28;
          const mx1 = x0 + (x1 - x0) * 0.72, my1 = y0 + (y1 - y0) * 0.72;
          ctx.moveTo(mx0 - 0.55, my0 - 0.75);
          ctx.lineTo(mx1 - 0.55, my1 - 0.75);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  // Optional Ember-style Jump Lines overlay
  if (showJumps && jumpLines.length) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (const [a, b] of jumpLines) {
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Optional Ember-style Needle Penetration Points overlay
  if (showNeedlePoints && needleDots.length) {
    ctx.save();
    ctx.fillStyle = '#c8ff00';
    const step = needleDots.length > 5000 ? 2 : 1;
    for (let i = 0; i < needleDots.length; i += step) {
      ctx.fillRect(needleDots[i][0] - 0.9, needleDots[i][1] - 0.9, 1.8, 1.8);
    }
    ctx.restore();
  }

  // Draw live needle crosshair during stitch-out playback
  if (Number.isFinite(maxStitches) && maxStitches < plan.totalStitches && needlePos) {
    ctx.save();
    ctx.strokeStyle = '#c8ff00';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(needlePos[0], needlePos[1], 6, 0, Math.PI * 2);
    ctx.moveTo(needlePos[0] - 10, needlePos[1]); ctx.lineTo(needlePos[0] + 10, needlePos[1]);
    ctx.moveTo(needlePos[0], needlePos[1] - 10); ctx.lineTo(needlePos[0], needlePos[1] + 10);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Commercial Madeira Polyneon / Brother thread catalog for swatch matching & production worksheets.
 */
const THREAD_CATALOG = [
  {code: '1801', name: 'Super White', brand: 'Madeira', hex: '#ffffff', pec: 29},
  {code: '1800', name: 'Jet Black', brand: 'Madeira', hex: '#141518', pec: 20},
  {code: '1839', name: 'Crimson Red', brand: 'Madeira', hex: '#c81d25', pec: 5},
  {code: '1967', name: 'Midnight Navy', brand: 'Madeira', hex: '#1c2538', pec: 1},
  {code: '1851', name: 'Kelly Green', brand: 'Madeira', hex: '#1f5940', pec: 11},
  {code: '1924', name: 'Athletic Gold', brand: 'Madeira', hex: '#e5b82e', pec: 16},
  {code: '1965', name: 'Varsity Orange', brand: 'Madeira', hex: '#d95b26', pec: 18},
  {code: '1949', name: 'Volt Lime', brand: 'Madeira', hex: '#c8ff00', pec: 10},
  {code: '1876', name: 'Electric Sky', brand: 'Madeira', hex: '#0ea5e9', pec: 2},
  {code: '1932', name: 'Royal Purple', brand: 'Madeira', hex: '#a855f7', pec: 15},
  {code: '1811', name: 'Silver Gray', brand: 'Madeira', hex: '#9ca3af', pec: 31},
  {code: '1858', name: 'Walnut Brown', brand: 'Madeira', hex: '#5c3a21', pec: 25},
  {code: '1921', name: 'Hot Pink', brand: 'Madeira', hex: '#ec4899', pec: 19},
  {code: '1802', name: 'Offwhite Cream', brand: 'Madeira', hex: '#ece7db', pec: 24},
];

function parseHexRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return [255, 255, 255];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function matchThreadInfo(hex) {
  const [r, g, b] = parseHexRgb(hex);
  let best = THREAD_CATALOG[0];
  let bestD = Infinity;
  for (const t of THREAD_CATALOG) {
    const [tr, tg, tb] = parseHexRgb(t.hex);
    const d = (r - tr) ** 2 + (g - tg) ** 2 + (b - tb) ** 2;
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

/**
 * Encode a single Tajima .DST 3-byte stitch record (dx, dy in 0.1 mm units, range [-121, 121]).
 */
export function encodeDstRecord(dx, dy, flags = 0) {
  let b0 = 0, b1 = 0, b2 = 0x03 | (flags & 0xC0); // bit 0 & 1 always set on normal/jump/color records
  let x = Math.max(-121, Math.min(121, Math.round(dx)));
  let y = Math.max(-121, Math.min(121, Math.round(dy)));

  if (x >= 41) { b2 |= 0x04; x -= 81; }
  if (x <= -41) { b2 |= 0x08; x += 81; }
  if (x >= 14) { b1 |= 0x04; x -= 27; }
  if (x <= -14) { b1 |= 0x08; x += 27; }
  if (x >= 5) { b0 |= 0x04; x -= 9; }
  if (x <= -5) { b0 |= 0x08; x += 9; }
  if (x >= 2) { b1 |= 0x01; x -= 3; }
  if (x <= -2) { b1 |= 0x02; x += 3; }
  if (x >= 1) { b0 |= 0x01; x -= 1; }
  if (x <= -1) { b0 |= 0x02; x += 1; }

  if (y >= 41) { b2 |= 0x20; y -= 81; }
  if (y <= -41) { b2 |= 0x10; y += 81; }
  if (y >= 14) { b1 |= 0x20; y -= 27; }
  if (y <= -14) { b1 |= 0x10; y += 27; }
  if (y >= 5) { b0 |= 0x20; y -= 9; }
  if (y <= -5) { b0 |= 0x10; y += 9; }
  if (y >= 2) { b1 |= 0x80; y -= 3; }
  if (y <= -2) { b1 |= 0x40; y += 3; }
  if (y >= 1) { b0 |= 0x80; y -= 1; }
  if (y <= -1) { b0 |= 0x40; y += 1; }

  return [b0, b1, b2];
}

/**
 * Export a StitchPlan to a real Tajima .DST binary Uint8Array (512-byte header + 3-byte stitch records).
 */
export function exportDST(plan, {label = 'CAP STUDIO', pxPerMm = 5.12} = {}) {
  const scaleToTenthMm = 10 / pxPerMm; // 1 DST unit = 0.1 mm
  const records = [];
  let curX = 0, curY = 0;
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  let stitchCount = 0;

  const moveTo = (tx, ty, isJump) => {
    let remX = Math.round(tx - curX);
    let remY = Math.round(ty - curY);
    while (Math.abs(remX) > 121 || Math.abs(remY) > 121) {
      const stepX = Math.max(-121, Math.min(121, remX));
      const stepY = Math.max(-121, Math.min(121, remY));
      records.push(encodeDstRecord(stepX, stepY, 0x80)); // JUMP
      curX += stepX; curY += stepY;
      remX -= stepX; remY -= stepY;
      stitchCount++;
    }
    records.push(encodeDstRecord(remX, remY, isJump ? 0x80 : 0x00));
    curX += remX; curY += remY;
    stitchCount++;
    if (curX < minX) minX = curX; if (curX > maxX) maxX = curX;
    if (curY < minY) minY = curY; if (curY > maxY) maxY = curY;
  };

  for (let b = 0; b < plan.blocks.length; b++) {
    const block = plan.blocks[b];
    if (b > 0) {
      records.push([0x00, 0x00, 0xC3]); // COLOR CHANGE
      stitchCount++;
    }
    for (const run of block.runs) {
      if (run.length < 2) continue;
      // DST Y-axis is up (+Y = north), canvas Y is down -> flip Y
      moveTo(run[0][0] * scaleToTenthMm, -run[0][1] * scaleToTenthMm, true);
      for (let i = 1; i < run.length; i++) {
        moveTo(run[i][0] * scaleToTenthMm, -run[i][1] * scaleToTenthMm, false);
      }
    }
  }
  records.push([0x00, 0x00, 0xF3]); // END OF DESIGN

  // Build 512-byte Tajima header
  const padNum = (n, len) => String(Math.abs(Math.round(n))).padStart(len, ' ').slice(-len);
  const cleanLabel = String(label || 'CAP STUDIO').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').padEnd(16, ' ').slice(0, 16);
  const hdrStr =
    `LA:${cleanLabel}\r` +
    `ST:${padNum(stitchCount, 7)}\r` +
    `CO:${padNum(plan.colorChanges, 3)}\r` +
    `+X:${padNum(Math.max(0, maxX), 5)}\r` +
    `-X:${padNum(Math.max(0, -minX), 5)}\r` +
    `+Y:${padNum(Math.max(0, maxY), 5)}\r` +
    `-Y:${padNum(Math.max(0, -minY), 5)}\r` +
    `AX:+    0\rAY:+    0\rMX:+    0\rMY:+    0\rPD:******\r\x1a`;

  const out = new Uint8Array(512 + records.length * 3);
  out.fill(0x20, 0, 512);
  for (let i = 0; i < Math.min(512, hdrStr.length); i++) out[i] = hdrStr.charCodeAt(i);
  let off = 512;
  for (const [b0, b1, b2] of records) {
    out[off++] = b0; out[off++] = b1; out[off++] = b2;
  }
  return out;
}

/**
 * Export a StitchPlan to a Brother / Babylock #PES0001 binary Uint8Array (PES header + PEC stitch block).
 */
export function exportPES(plan, {label = 'CAP STUDIO', pxPerMm = 5.12} = {}) {
  const scaleToTenthMm = 10 / pxPerMm; // 1 PEC unit = 0.1 mm
  const bytes = [];
  let curX = 0, curY = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  // Compute design bounding box in 0.1mm units
  for (const block of plan.blocks) {
    for (const run of block.runs) {
      for (const [rx, ry] of run) {
        const x = Math.round(rx * scaleToTenthMm);
        const y = Math.round(ry * scaleToTenthMm);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (!Number.isFinite(minX)) { minX = maxX = minY = maxY = 0; }
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const cx = Math.round((minX + maxX) * 0.5);
  const cy = Math.round((minY + maxY) * 0.5);

  const pushPecCoord = (delta, isJump) => {
    const d = Math.max(-2047, Math.min(2047, Math.round(delta)));
    if (!isJump && d >= -63 && d <= 63) {
      bytes.push(d < 0 ? (d + 128) & 0x7F : d & 0x7F);
    } else {
      const val = (d < 0 ? d + 4096 : d) & 0x0FFF;
      const flag = isJump ? 0x90 : 0x80; // 0x80 = long stitch, 0x90 = jump
      bytes.push(flag | ((val >> 8) & 0x0F), val & 0xFF);
    }
  };

  const moveTo = (tx, ty, isJump) => {
    let remX = Math.round(tx - curX);
    let remY = Math.round(ty - curY);
    while (Math.abs(remX) > 2047 || Math.abs(remY) > 2047) {
      const sx = Math.max(-2047, Math.min(2047, remX));
      const sy = Math.max(-2047, Math.min(2047, remY));
      pushPecCoord(sx, true);
      pushPecCoord(sy, true);
      curX += sx; curY += sy;
      remX -= sx; remY -= sy;
    }
    pushPecCoord(remX, isJump);
    pushPecCoord(remY, isJump);
    curX += remX; curY += remY;
  };

  const colorList = [];
  for (let b = 0; b < plan.blocks.length; b++) {
    const block = plan.blocks[b];
    colorList.push(matchThreadInfo(block.color).pec);
    if (b > 0) {
      bytes.push(0xFE, 0xB0, (b % 2 === 1) ? 0x02 : 0x01); // PEC color change
    }
    for (const run of block.runs) {
      if (run.length < 2) continue;
      moveTo(run[0][0] * scaleToTenthMm - cx, run[0][1] * scaleToTenthMm - cy, true);
      for (let i = 1; i < run.length; i++) {
        moveTo(run[i][0] * scaleToTenthMm - cx, run[i][1] * scaleToTenthMm - cy, false);
      }
    }
  }
  bytes.push(0xFF); // PEC end of stitches

  // PES v1 minimal header (38 bytes) pointing directly to PEC block at offset 38
  const pecStart = 38;
  const pecHeaderLen = 532; // standard 532-byte PEC header + graphic stub
  const totalLen = pecStart + pecHeaderLen + bytes.length;
  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);

  // "#PES0001"
  const magic = '#PES0001';
  for (let i = 0; i < magic.length; i++) out[i] = magic.charCodeAt(i);
  dv.setUint32(8, pecStart, true); // PEC block offset
  dv.setUint16(12, 1, true); // hoop size 100x100
  dv.setUint16(14, 1, true); // version flag
  dv.setUint16(16, 0, true); // 0 CEmbOne objects (PEC-only valid PES)

  // PEC Header (starts at pecStart = 38)
  const cleanLabel = String(label || 'CAP STUDIO').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').padEnd(16, ' ').slice(0, 16);
  const laStr = `LA:${cleanLabel}\r`;
  out.fill(0x20, pecStart, pecStart + 48);
  for (let i = 0; i < laStr.length; i++) out[pecStart + i] = laStr.charCodeAt(i);
  out[pecStart + 48] = Math.max(0, Math.min(255, colorList.length - 1)); // number of colors - 1
  for (let i = 0; i < Math.min(463, colorList.length); i++) {
    out[pecStart + 49 + i] = colorList[i];
  }
  // PEC stitch sub-header at pecStart + 512 (20 bytes)
  const sh = pecStart + 512;
  out[sh + 0] = 0x00; out[sh + 1] = 0x00;
  const graphicOff = bytes.length + 18;
  out[sh + 2] = graphicOff & 0xFF;
  out[sh + 3] = (graphicOff >> 8) & 0xFF;
  out[sh + 4] = (graphicOff >> 16) & 0xFF;
  out[sh + 5] = 0x31; out[sh + 6] = 0xFF; out[sh + 7] = 0xF0;
  dv.setUint16(sh + 8, Math.min(65535, width), true);
  dv.setUint16(sh + 10, Math.min(65535, height), true);
  dv.setUint16(sh + 12, 0x01E0, true);
  dv.setUint16(sh + 14, 0x01B0, true);
  dv.setUint16(sh + 16, 0x9000, true);
  dv.setUint16(sh + 18, 0x9000, true);

  out.set(bytes, pecStart + pecHeaderLen);
  return out;
}

const IMPORT_PALETTE = ['#c8ff00', '#ffffff', '#c81d25', '#0ea5e9', '#e5b82e', '#1f5940', '#a855f7', '#d95b26'];

function pecColorIndexToHex(idx) {
  const hit = THREAD_CATALOG.find(t => t.pec === idx);
  return hit ? hit.hex : IMPORT_PALETTE[idx % IMPORT_PALETTE.length];
}

function normalizeImportedBlocks(rawBlocks, {targetSize = 420, center = 256, format = 'DST'} = {}) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let totalStitches = 0;
  for (const b of rawBlocks) {
    for (const run of b.runs) {
      totalStitches += Math.max(0, run.length - 1);
      for (const [x, y] of run) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (!Number.isFinite(minX) || totalStitches === 0) {
    return {layers: [], hoopMm: 70, totalStitches: 0, format};
  }
  const wTenth = Math.max(1, maxX - minX);
  const hTenth = Math.max(1, maxY - minY);
  const maxSpan = Math.max(wTenth, hTenth);
  const scale = targetSize / maxSpan;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const hoopMm = Math.max(30, Math.min(200, Math.round((maxSpan / 10) * (512 / targetSize))));

  const layers = rawBlocks.map((b, idx) => ({
    id: `imp_${format.toLowerCase()}_${idx + 1}`,
    name: `${format} Step ${idx + 1}`,
    type: 'stitches',
    runs: b.runs.map(r => r.map(([x, y]) => [
      Number(((x - cx) * scale + center).toFixed(2)),
      Number(((y - cy) * scale + center).toFixed(2)),
    ])),
    fill: b.color || IMPORT_PALETTE[idx % IMPORT_PALETTE.length],
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
    visible: true,
    locked: false,
    tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0,
    stitch: {mode: 'imported', sheen: 'rayon'},
  }));
  return {layers, hoopMm, totalStitches, format};
}

/**
 * Decode a Tajima .DST binary Uint8Array into Cap Studio stitch layers (100% client-side).
 */
export function parseDST(bytes, opts = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 515) throw new Error('Invalid .DST file (too short)');
  const blocks = [];
  let curRuns = [];
  let curRun = [];
  let x = 0, y = 0;

  const flushRun = () => {
    if (curRun.length >= 2) curRuns.push(curRun);
    curRun = [];
  };
  const flushBlock = () => {
    flushRun();
    if (curRuns.length) blocks.push({color: IMPORT_PALETTE[blocks.length % IMPORT_PALETTE.length], runs: curRuns});
    curRuns = [];
  };

  for (let i = 512; i + 2 < u8.length; i += 3) {
    const b0 = u8[i], b1 = u8[i + 1], b2 = u8[i + 2];
    if (b2 === 0xF3) break; // END
    let dx = 0, dy = 0;
    if (b0 & 0x01) dx += 1; if (b0 & 0x02) dx -= 1;
    if (b0 & 0x04) dx += 9; if (b0 & 0x08) dx -= 9;
    if (b0 & 0x80) dy += 1; if (b0 & 0x40) dy -= 1;
    if (b0 & 0x20) dy += 9; if (b0 & 0x10) dy -= 9;
    if (b1 & 0x01) dx += 3; if (b1 & 0x02) dx -= 3;
    if (b1 & 0x04) dx += 27; if (b1 & 0x08) dx -= 27;
    if (b1 & 0x80) dy += 3; if (b1 & 0x40) dy -= 3;
    if (b1 & 0x20) dy += 27; if (b1 & 0x10) dy -= 27;
    if (b2 & 0x04) dx += 81; if (b2 & 0x08) dx -= 81;
    if (b2 & 0x20) dy += 81; if (b2 & 0x10) dy -= 81;

    x += dx;
    y -= dy; // DST +Y is north -> flip back to canvas +Y down
    const isColorChange = (b2 & 0xC0) === 0xC0;
    const isJump = (b2 & 0x80) !== 0;

    if (isColorChange) {
      flushBlock();
    } else if (isJump) {
      flushRun();
      curRun = [[x, y]];
    } else {
      if (!curRun.length) curRun.push([x - dx, y + dy]);
      curRun.push([x, y]);
    }
  }
  flushBlock();
  return normalizeImportedBlocks(blocks, {...opts, format: 'DST'});
}

/**
 * Decode a Brother / Babylock .PES binary Uint8Array (reads embedded PEC block) into stitch layers.
 */
export function parsePES(bytes, opts = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 48) throw new Error('Invalid .PES file (too short)');
  const magic = String.fromCharCode(...u8.subarray(0, 4));
  if (magic !== '#PES') throw new Error('Invalid .PES header');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const pecStart = dv.getUint32(8, true);
  if (pecStart + 532 >= u8.length) throw new Error('Invalid PEC offset in .PES file');

  const numColors = u8[pecStart + 48] + 1;
  const colorHexes = [];
  for (let c = 0; c < numColors && pecStart + 49 + c < u8.length; c++) {
    colorHexes.push(pecColorIndexToHex(u8[pecStart + 49 + c]));
  }

  const blocks = [];
  let colorIdx = 0;
  let curRuns = [];
  let curRun = [];
  let x = 0, y = 0;

  const flushRun = () => {
    if (curRun.length >= 2) curRuns.push(curRun);
    curRun = [];
  };
  const flushBlock = () => {
    flushRun();
    if (curRuns.length) blocks.push({color: colorHexes[colorIdx] || IMPORT_PALETTE[colorIdx % IMPORT_PALETTE.length], runs: curRuns});
    curRuns = [];
  };

  let p = pecStart + 532;
  const readCoord = () => {
    const b0 = u8[p++];
    if (b0 & 0x80) {
      const b1 = u8[p++];
      const isJump = (b0 & 0x10) !== 0 || (b0 & 0x20) !== 0;
      let val = ((b0 & 0x0F) << 8) | b1;
      if (val >= 2048) val -= 4096;
      return {val, isJump};
    }
    let val = b0 & 0x7F;
    if (val >= 64) val -= 128;
    return {val, isJump: false};
  };

  while (p < u8.length) {
    const peek = u8[p];
    if (peek === 0xFF) break;
    if (peek === 0xFE && u8[p + 1] === 0xB0) {
      p += 3;
      flushBlock();
      colorIdx++;
      continue;
    }
    const rx = readCoord();
    if (p >= u8.length) break;
    const ry = readCoord();
    x += rx.val;
    y += ry.val;
    if (rx.isJump || ry.isJump) {
      flushRun();
      curRun = [[x, y]];
    } else {
      if (!curRun.length) curRun.push([x - rx.val, y - ry.val]);
      curRun.push([x, y]);
    }
  }
  flushBlock();
  return normalizeImportedBlocks(blocks, {...opts, format: 'PES'});
}

/**
 * Generate Gradient Tatami Fill — progressive density fade from dense (1×) to airy (3.5×) across the shape.
 */
export function generateGradientTatamiStitches(rings, {angle = 45, spacing = 3.2, stitchLen = 10} = {}) {
  if (!rings.length) return [];
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(-rad), sin = Math.sin(-rad);
  const invCos = Math.cos(rad), invSin = Math.sin(rad);
  const rotRings = rings.map(r => r.map(([x, y]) => rotatePt(x, y, cos, sin)));
  let minY = Infinity, maxY = -Infinity;
  for (const r of rotRings) for (const [, y] of r) {
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const spanY = Math.max(1, maxY - minY);
  const baseStep = Math.max(1.2, spacing);
  const len = Math.max(2.5, stitchLen);
  const runs = [];
  let rowIdx = 0;

  for (let y = minY + baseStep * 0.5; y < maxY; rowIdx++) {
    const frac = Math.max(0, Math.min(1, (y - minY) / spanY));
    const xs = [];
    for (const r of rotRings) {
      const n = r.length;
      for (let i = 0; i < n; i++) {
        const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % n];
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
          xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        }
      }
    }
    xs.sort((a, b) => a - b);
    const reverse = (rowIdx % 2) === 1;
    const phase = ((rowIdx * 0.33) % 1) * len;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xStart = xs[i], xEnd = xs[i + 1];
      if (xEnd - xStart < 1.2) continue;
      const pts = [rotatePt(xStart, y, invCos, invSin)];
      const firstTick = xStart + ((len - ((xStart + phase) % len) + len) % len);
      for (let x = firstTick; x < xEnd - 0.5; x += len) {
        if (x > xStart + 0.5) pts.push(rotatePt(x, y, invCos, invSin));
      }
      pts.push(rotatePt(xEnd, y, invCos, invSin));
      if (reverse) pts.reverse();
      runs.push(pts);
    }
    y += baseStep * (1 + frac * 2.5);
  }
  return runs;
}

function pointInRings(x, y, rings) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
    }
  }
  return inside;
}

/**
 * Generate Hexagon Honeycomb Fill — geometric hexagonal lattice clipped inside the shape.
 */
export function generateHexagonFillStitches(rings, {spacing = 7} = {}) {
  if (!rings.length) return [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (const [x, y] of r) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const rad = Math.max(4.5, spacing);
  const dx = rad * 1.5;
  const dy = rad * Math.sqrt(3);
  const runs = [];
  for (let col = 0, cx = minX; cx <= maxX + rad; col++, cx += dx) {
    const yOff = (col % 2) * (dy * 0.5);
    for (let cy = minY - dy; cy <= maxY + dy; cy += dy) {
      const py = cy + yOff;
      if (!pointInRings(cx, py, rings)) continue;
      const hex = [];
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        hex.push([cx + Math.cos(a) * rad * 0.92, py + Math.sin(a) * rad * 0.92]);
      }
      runs.push(hex);
    }
  }
  return runs;
}

/**
 * Export a StitchPlan to a Melco / Bernina .EXP binary Uint8Array (2-byte signed 0.1mm records + 0x80 control codes).
 */
export function exportEXP(plan, {pxPerMm = 5.12} = {}) {
  const scale = 10 / pxPerMm;
  const bytes = [];
  let curX = 0, curY = 0;

  const pushS8 = v => bytes.push((v < 0 ? 256 + v : v) & 0xFF);
  const moveTo = (tx, ty, isJump) => {
    let remX = Math.round(tx - curX);
    let remY = Math.round(ty - curY);
    while (Math.abs(remX) > 127 || Math.abs(remY) > 127) {
      const sx = Math.max(-127, Math.min(127, remX));
      const sy = Math.max(-127, Math.min(127, remY));
      bytes.push(0x80, 0x04); // EXP jump
      pushS8(sx); pushS8(sy);
      curX += sx; curY += sy;
      remX -= sx; remY -= sy;
    }
    if (isJump) bytes.push(0x80, 0x04);
    pushS8(remX); pushS8(remY);
    curX += remX; curY += remY;
  };

  for (let b = 0; b < plan.blocks.length; b++) {
    if (b > 0) bytes.push(0x80, 0x01, 0x00, 0x00); // EXP color change
    for (const run of plan.blocks[b].runs) {
      if (run.length < 2) continue;
      moveTo(run[0][0] * scale, -run[0][1] * scale, true);
      for (let i = 1; i < run.length; i++) {
        moveTo(run[i][0] * scale, -run[i][1] * scale, false);
      }
    }
  }
  bytes.push(0x80, 0x10); // EXP end of design
  return new Uint8Array(bytes);
}

/**
 * Export a StitchPlan to a Janome .JEF binary Uint8Array (116-byte header + thread table + 2-byte stitch stream).
 */
export function exportJEF(plan, {pxPerMm = 5.12} = {}) {
  const scale = 10 / pxPerMm;
  const stitchBytes = [];
  let curX = 0, curY = 0;
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  let stitchCount = 0;

  const pushS8 = v => stitchBytes.push((v < 0 ? 256 + v : v) & 0xFF);
  const moveTo = (tx, ty, isJump) => {
    let remX = Math.round(tx - curX);
    let remY = Math.round(ty - curY);
    while (Math.abs(remX) > 127 || Math.abs(remY) > 127) {
      const sx = Math.max(-127, Math.min(127, remX));
      const sy = Math.max(-127, Math.min(127, remY));
      stitchBytes.push(0x80, 0x02); // JEF move/jump
      pushS8(sx); pushS8(sy);
      curX += sx; curY += sy;
      remX -= sx; remY -= sy;
      stitchCount++;
    }
    if (isJump) stitchBytes.push(0x80, 0x02);
    pushS8(remX); pushS8(remY);
    curX += remX; curY += remY;
    stitchCount++;
    if (curX < minX) minX = curX; if (curX > maxX) maxX = curX;
    if (curY < minY) minY = curY; if (curY > maxY) maxY = curY;
  };

  const colorCount = Math.max(1, plan.blocks.length);
  for (let b = 0; b < plan.blocks.length; b++) {
    if (b > 0) { stitchBytes.push(0x80, 0x01); stitchCount++; } // JEF color change
    for (const run of plan.blocks[b].runs) {
      if (run.length < 2) continue;
      moveTo(run[0][0] * scale, -run[0][1] * scale, true);
      for (let i = 1; i < run.length; i++) {
        moveTo(run[i][0] * scale, -run[i][1] * scale, false);
      }
    }
  }
  stitchBytes.push(0x80, 0x10); // JEF end

  const headerSize = 116 + colorCount * 8; // 116 fixed + color table (4B each) + thread type table (4B each)
  const out = new Uint8Array(headerSize + stitchBytes.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, headerSize, true); // stitch data offset
  dv.setUint32(4, 0x14, true); // format flags
  const stamp = '20261216000000';
  for (let i = 0; i < stamp.length; i++) out[8 + i] = stamp.charCodeAt(i);
  dv.setUint32(24, colorCount, true);
  dv.setUint32(28, stitchCount, true);
  dv.setUint32(32, 0, true); // Hoop A (126x110mm)
  const halfW = Math.max(1, Math.round((maxX - minX) * 0.5));
  const halfH = Math.max(1, Math.round((maxY - minY) * 0.5));
  dv.setUint32(36, halfW, true);
  dv.setUint32(40, halfH, true);
  dv.setUint32(44, halfW, true);
  dv.setUint32(48, halfH, true);
  for (let c = 0; c < colorCount; c++) {
    const colCode = plan.blocks[c] ? (matchThreadInfo(plan.blocks[c].color).pec % 70) + 1 : 2;
    dv.setUint32(116 + c * 4, colCode, true);
    dv.setUint32(116 + colorCount * 4 + c * 4, 0x0D, true);
  }
  out.set(stitchBytes, headerSize);
  return out;
}


