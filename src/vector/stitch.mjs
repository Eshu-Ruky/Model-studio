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
 * Generate Satin border stitches (dense perpendicular zigzag column along contour).
 */
export function generateSatinBorderStitches(rings, {width = 6, spacing = 2.0, closed = true} = {}) {
  const runs = [];
  const halfW = Math.max(1, width * 0.5);
  const step = Math.max(1.0, spacing);

  for (const r of rings) {
    if (r.length < 2) continue;
    const pts = [];
    const n = closed ? r.length : r.length - 1;
    let side = 1;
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
        pts.push([px + nx * halfW * side, py + ny * halfW * side]);
        side = -side;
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
 * Build a complete embroidery stitch plan for an array of vector layers.
 * Returns { blocks: [{ layerId, color, mode, sheen, runs }], totalStitches, colorChanges, estMinutes }
 */
export function buildStitchPlan(layers, pxPerMm = 5.12) {
  const blocks = [];
  let totalStitches = 0;

  for (const layer of layers) {
    if (!layer || layer.visible === false) continue;
    const st = layer.stitch || {mode: 'tatami', angle: 45, density: 4.5, stitchLength: 4.0, satinWidth: 3.5, sheen: 'rayon'};
    if (st.mode === 'none') continue;

    const rings = layerToPolygons(layer);
    if (!rings.length) continue;

    // density is lines/mm -> pixel spacing = pxPerMm / density
    const spacing = Math.max(1.3, pxPerMm / Math.max(1.0, st.density || 4.5));
    const stitchPx = Math.max(3.0, (st.stitchLength || 4.0) * pxPerMm * 0.55);
    const satinPx = Math.max(2.0, (st.satinWidth || 3.5) * pxPerMm * 0.45);
    const closed = layer.closed !== false;
    const color = layer.fill && layer.fill !== 'none' ? layer.fill : (layer.stroke && layer.stroke !== 'none' ? layer.stroke : '#ffffff');

    let runs = [];
    // Optional commercial embroidery underlay stitches (run underneath top stitches to stabilize fabric)
    if (st.underlay === 'edge') {
      runs = runs.concat(generateRunningStitches(rings, {stitchLen: stitchPx * 1.15, closed}));
    } else if (st.underlay === 'tatami') {
      const underAngle = ((st.angle ?? 45) + 90) % 180;
      runs = runs.concat(generateTatamiStitches(rings, {angle: underAngle, spacing: spacing * 2.4, stitchLen: stitchPx * 1.3}));
    }
    if (st.mode === 'tatami') {
      runs = runs.concat(generateTatamiStitches(rings, {angle: st.angle ?? 45, spacing, stitchLen: stitchPx}));
    } else if (st.mode === 'satin') {
      runs = runs.concat(generateSatinBorderStitches(rings, {width: satinPx, spacing: Math.max(1.2, spacing * 0.7), closed}));
    } else if (st.mode === 'running') {
      runs = runs.concat(generateRunningStitches(rings, {stitchLen: stitchPx, closed}));
    } else if (st.mode === 'tatami_satin') {
      const fillRuns = generateTatamiStitches(rings, {angle: st.angle ?? 45, spacing, stitchLen: stitchPx});
      const borderRuns = generateSatinBorderStitches(rings, {width: satinPx, spacing: Math.max(1.2, spacing * 0.75), closed});
      runs = runs.concat(fillRuns, borderRuns);
    } else if (st.mode === 'cross') {
      const r1 = generateTatamiStitches(rings, {angle: 45, spacing: spacing * 1.45, stitchLen: stitchPx * 0.9});
      const r2 = generateTatamiStitches(rings, {angle: 135, spacing: spacing * 1.45, stitchLen: stitchPx * 0.9});
      runs = runs.concat(r1, r2);
    }

    let count = 0;
    for (const run of runs) count += Math.max(0, run.length - 1);
    if (count > 0) {
      totalStitches += count;
      blocks.push({layerId: layer.id, color, mode: st.mode, sheen: st.sheen || 'rayon', runs, stitchCount: count});
    }
  }

  return {
    blocks,
    totalStitches,
    colorChanges: Math.max(0, blocks.length - 1),
    estMinutes: Number((totalStitches / 750).toFixed(1)), // ~750 SPM commercial machine speed
  };
}

/**
 * Render realistic 3D-shaded embroidery stitches onto a 2D CanvasRenderingContext2D.
 */
export function renderStitchPlanToCanvas(ctx, plan, width, height, {clear = true, threadWidth = 1.65, maxStitches = Infinity} = {}) {
  if (clear) ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  let drawn = 0;
  let needlePos = null;

  for (const block of plan.blocks) {
    if (drawn >= maxStitches) break;
    const baseColor = block.color || '#ffffff';
    const sheenAlpha = block.sheen === 'metallic' ? 0.45 : block.sheen === 'matte' ? 0.10 : 0.24;

    // Slice runs up to remaining stitch budget
    const segRuns = [];
    for (const run of block.runs) {
      if (drawn >= maxStitches) break;
      if (run.length < 2) continue;
      const segs = run.length - 1;
      const take = Math.min(segs, maxStitches - drawn);
      const sliced = take === segs ? run : run.slice(0, take + 1);
      segRuns.push(sliced);
      drawn += take;
      needlePos = sliced[sliced.length - 1];
    }
    if (!segRuns.length) continue;

    // 1. Subtle stitch shadow for raised embroidery depth
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.34)';
    ctx.lineWidth = threadWidth * 1.25;
    ctx.beginPath();
    for (const run of segRuns) {
      ctx.moveTo(run[0][0] + 0.7, run[0][1] + 0.9);
      for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0] + 0.7, run[i][1] + 0.9);
    }
    ctx.stroke();
    ctx.restore();

    // 2. Main dyed thread body
    ctx.save();
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = threadWidth;
    ctx.beginPath();
    for (const run of segRuns) {
      ctx.moveTo(run[0][0], run[0][1]);
      for (let i = 1; i < run.length; i++) ctx.lineTo(run[i][0], run[i][1]);
    }
    ctx.stroke();
    ctx.restore();

    // 3. Cylindrical thread highlight (gives silky rayon/metallic stitch sheen)
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${sheenAlpha})`;
    ctx.lineWidth = Math.max(0.55, threadWidth * 0.38);
    ctx.beginPath();
    for (const run of segRuns) {
      for (let i = 0; i + 1 < run.length; i++) {
        const [x0, y0] = run[i], [x1, y1] = run[i + 1];
        const mx0 = x0 + (x1 - x0) * 0.22, my0 = y0 + (y1 - y0) * 0.22;
        const mx1 = x0 + (x1 - x0) * 0.78, my1 = y0 + (y1 - y0) * 0.78;
        ctx.moveTo(mx0 - 0.25, my0 - 0.35);
        ctx.lineTo(mx1 - 0.25, my1 - 0.35);
      }
    }
    ctx.stroke();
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
