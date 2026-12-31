// The Embroidery Studio: the shared editor (editor/ in cli-anything-inkstitch) in a frame.
// It is installed next to the page at ./embroidery/ by tools/shared-editor/install.sh, and
// updated with the CLI. The messages are described in the editor's src/host.ts.

import {arcOf, editorFont, hoopFor, nestRings} from './draft.mjs';
import {parseSvgForStitchPBR} from './stitch-pbr.mjs';
import {traceImageData} from './tracer.mjs';

const READY_MS = 30000;

/**
 * Put the editor in `box`. It loads on first use.
 * onPlace gets each design the person puts on the cap.
 */
export function createPatchEditor(box, {src = './embroidery/', onPlace, win = window} = {}) {
  let frame = null, ready = null, count = 0;
  const waiting = new Map();

  win.addEventListener('message', e => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== win.location.origin) return;
    const m = e.data || {};
    if (m.editor === 'ready') ready.ok();
    else if (m.editor === 'place') onPlace(m);
    else if (waiting.has(m.ref)) {
      const {ok, no, onStage} = waiting.get(m.ref);
      if (m.editor === 'sewing') { onStage?.(m.stage); return; }
      waiting.delete(m.ref);
      if (/-failed$/.test(m.editor)) no(new Error(m.message));
      else ok(m);
    }
  });

  function load() {
    if (ready) return ready.promise;
    ready = {};
    ready.promise = new Promise((ok, no) => {
      ready.ok = ok;
      win.setTimeout(() => no(new Error('it did not answer')), READY_MS);
    });
    ready.promise.catch(() => { frame.remove(); frame = null; ready = null; }); // the next try starts over
    frame = win.document.createElement('iframe');
    frame.title = 'Embroidery Studio';
    frame.src = src;
    box.append(frame);
    return ready.promise;
  }

  async function ask(message, onStage) {
    await load();
    const ref = `cap-${++count}`;
    return new Promise((ok, no) => {
      waiting.set(ref, {ok, no, onStage});
      frame.contentWindow.postMessage({...message, ref}, win.location.origin);
    });
  }

  return {
    load,
    /** A placed design sewn by Ink/Stitch: its picture, size and stitches. onStage hears what it is doing. */
    sew: (project, onStage) => ask({editor: 'sew', project}, onStage),
    open: request => ask({...request, editor: 'open'}),
    /** {file, fileName}: the machine file of a placed design, made by Ink/Stitch. */
    save: (project, format, name) => ask({editor: 'save', project, format: format.toUpperCase(), name}),
  };
}

/** Lettering of the cap page's name builder, as the editor starts it. */
export function letteringRequest(spec, widthMm) {
  return {
    content: spec.text,
    ...editorFont(spec.fontId || spec.fontFamily, spec.fontWeight),
    color: spec.color,
    thickness: Math.round((spec.thicknessBoostMm || 0) * 10),
    arc: Math.round(arcOf(Number(spec.curve) || 0) * (widthMm * 10) / 512),
  };
}

/** Steps of sewing a design, in order: what to say, and how far the bar is when the step begins. */
export const SEW_STEPS = {
  sending: {text: 'Sending your design to Ink/Stitch', from: 0},
  shapes: {text: 'Ink/Stitch is reading the shapes', from: 0.1},
  sewing: {text: 'Ink/Stitch is making the stitches', from: 0.45},
  checking: {text: 'Putting the stitches on the cap', from: 0.92},
};

/**
 * How full the bar is (0 to 1) after `seconds` in a step. A step's own end is only known when the
 * next one begins, so the bar slows down inside a step and never reaches the next by itself.
 */
export function sewProgress(step, seconds) {
  const at = Object.values(SEW_STEPS), i = at.indexOf(SEW_STEPS[step]);
  const from = at[i].from, to = at[i + 1]?.from ?? 1;
  return from + (to - from) * 0.95 * (1 - Math.exp(-seconds / 8));
}

/**
 * Which shapes of a logo's SVG belong to the logo. The files made from pictures still hold the card
 * the logo was printed on and its small trademark sign, which the cap hides.
 * shapes: [{full, drawn, hidden}]: does it fill the whole picture, how many points does it cover, and how
 * many of those does the cap hide.
 */
export const logoShapes = (shapes, cornersHidden) =>
  shapes.map(s => s.drawn > 0 && s.hidden / s.drawn <= 0.5 && !(s.full && cornersHidden));

/** A placed design's stitches as the stitch textures take them, in mm from the picture's top left. */
export function stitchPlanOf(placed) {
  return {
    widthMm: placed.widthMm,
    heightMm: placed.heightMm,
    blocks: placed.stitches.map(b => ({color: b.color, sheen: b.finish, runs: b.runs, stitchCount: b.runs.reduce((n, r) => n + r.length - 1, 0)})),
    totalStitches: placed.stitchCount,
  };
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const far = (a, b) => rgb(a).reduce((n, v, i) => n + (v - rgb(b)[i]) ** 2, 0);

/**
 * The design with the quick recolour of the cap page on its threads. A swap names a colour read
 * from the picture, so each thread goes by the picture colour closest to it.
 */
export function recolorProject(project, rc, palette = []) {
  const to = hex => {
    if (rc?.mode === 'solid') return rc.color;
    if (rc?.mode !== 'swap' || !palette.length) return hex;
    const near = palette.reduce((best, p) => far(p, hex) < far(best, hex) ? p : best);
    return rc.swaps?.[near] || hex;
  };
  // Threads that come out the same colour become one, so the machine doesn't stop between them.
  const threads = [], same = new Map();
  for (const t of project.threads) {
    const hex = to(t.hex).toUpperCase();
    let own = threads.find(x => x.hex.toUpperCase() === hex && x.finish === t.finish);
    if (!own) threads.push(own = hex === t.hex.toUpperCase() ? t : {...t, hex, name: hex, chartCode: null});
    same.set(t.id, own.id);
  }
  return {...project, threads, objects: project.objects.map(o => ({...o, thread: same.get(o.thread) ?? o.thread}))};
}

/** Is anything in the design digitized for foam? "3D puff" on the cap alone is only a look. */
export const sewsPuff = project => project.objects.some(o => o.visible !== false && o.params?.puff);

const isHex = c => /^#[0-9a-f]{6}$/i.test(c || '');
const ringArea = r => Math.abs(r.reduce((a, p, i) => {
  const q = r[(i + 1) % r.length];
  return a + p[0] * q[1] - q[0] * p[1];
}, 0) / 2);
const cleanRing = r => r.filter((p, i) => {
  const prev = r[(i + r.length - 1) % r.length];
  return p[0] !== prev[0] || p[1] !== prev[1];
});

/**
 * Build a `tatami-project` design in the background for a logo (SVG or raster), custom upload,
 * or Custom Name placed directly on the cap without opening the Embroidery Studio.
 */
export function directProject({id, name = 'Cap Patch', widthMm = 70, svgText = null, rgba = null, alpha = null, w = 0, h = 0, cropBox = null, textSpec = null} = {}) {
  const mm = Math.max(20, Math.min(140, Number(widthMm) || 70));
  const threads = [], objects = [];
  const threadFor = (hex, mergeNear = false) => {
    const H = (isHex(hex) ? hex : '#FFFFFF').toUpperCase();
    let t = threads.find(x => x.hex === H || (mergeNear && far(x.hex, H) < 1296));
    if (!t) threads.push(t = {id: `t${threads.length + 1}`, name: H, hex: H, chartCode: null});
    return t.id;
  };

  if (textSpec && String(textSpec.text || '').trim()) {
    const content = String(textSpec.text).trim();
    const font = editorFont(textSpec.fontId || textSpec.fontFamily, textSpec.fontWeight);
    const height = Math.max(55, Math.min(240, Math.round((mm * 10 * 0.85) / Math.max(2.2, content.length * 0.68))));
    const baseThick = Math.round((Number(textSpec.thicknessBoostMm) || 0) * 10);
    const arc = Math.round(arcOf(Number(textSpec.curve) || 0) * (mm * 10) / 512);
    const makeText = (color, thickness, puff) => ({
      id: `o${objects.length + 1}`,
      name: content,
      type: 'satin',
      thread: threadFor(color),
      visible: true,
      locked: false,
      params: {density: 4, ...(puff ? {puff: true} : {})},
      advanced: {tieIn: true, tieOff: true, trimAfter: true},
      text: {content, ...font, height, spacing: 0, thickness, arc, x: 0, y: Math.round(height / 2)},
    });
    if (isHex(textSpec.outlineColor)) {
      objects.push(makeText(textSpec.outlineColor, baseThick + Math.max(12, Math.round(height * 0.14)), false));
    }
    objects.push(makeText(textSpec.color, baseThick, textSpec.embroideryStyle === 'puff'));
    return {
      format: 'tatami-project', version: 1, ...(id ? {id} : {}), name, units: 'mm',
      machine: {brand: 'commercial', defaultFormat: 'DST'},
      hoop: hoopFor(objects),
      fabricPreset: 'cap-structured', threadChart: 'madeira', threads, objects,
    };
  }

  let layers = null, fromSvg = false;
  if (svgText) {
    const parsed = parseSvgForStitchPBR(svgText, {outW: 1000, outH: 1000});
    const [, , vw, vh] = parsed.viewBox;
    const kx = vw > 0 ? vw / 1000 : 1, ky = vh > 0 ? vh / 1000 : 1;
    const scaled = parsed.layers.map(l => ({...l, loops: l.loops.map(r => r.map(([x, y]) => [x * kx, y * ky]))}));
    if (scaled.length) { layers = scaled; fromSvg = true; }
  }
  if (!layers && rgba && w > 0 && h > 0) {
    const bx0 = cropBox ? cropBox.x0 : 0, by0 = cropBox ? cropBox.y0 : 0;
    const bw = cropBox ? Math.max(1, cropBox.x1 - cropBox.x0) : w;
    const bh = cropBox ? Math.max(1, cropBox.y1 - cropBox.y0) : h;
    const sc = Math.min(1, 220 / Math.max(bw, bh));
    const tw = Math.max(16, Math.round(bw * sc)), th = Math.max(16, Math.round(bh * sc));
    const buf = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < th; y++) {
      const sy = Math.min(h - 1, Math.max(0, Math.floor(by0 + ((y + 0.5) / th) * bh)));
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(w - 1, Math.max(0, Math.floor(bx0 + ((x + 0.5) / tw) * bw)));
        const si = sy * w + sx, sp = si * 4, dp = (y * tw + x) * 4;
        buf[dp] = rgba[sp]; buf[dp + 1] = rgba[sp + 1]; buf[dp + 2] = rgba[sp + 2];
        buf[dp + 3] = alpha ? Math.min(alpha[si], rgba[sp + 3]) : rgba[sp + 3];
      }
    }
    const traced = traceImageData({data: buf, width: tw, height: th}, {
      colorCount: 6, removeBg: false, minArea: 10, simplify: 1.25, smoothing: 0.4, targetWidth: bw, targetHeight: bh,
    });
    if (traced.layers?.length) layers = traced.layers;
  }
  if (!layers?.length) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const l of layers) for (const r of l.loops) for (const [x, y] of r) {
    if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  if (!(maxX > minX && maxY > minY)) return null;
  const s = Math.min((mm * 10) / (maxX - minX), (Math.min(mm, 90) * 10) / (maxY - minY));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const pt = ([x, y]) => [Math.round((x - cx) * s), Math.round((y - cy) * s)];

  for (const l of layers) {
    if (!isHex(l.fill)) continue;
    const rings = l.loops.map(r => cleanRing(r.map(pt))).filter(r => r.length >= 3 && ringArea(r) >= 40);
    if (!rings.length) continue;
    const parts = nestRings(rings).filter(p => ringArea(p.points) >= 70);
    if (!parts.length) continue;
    const tid = threadFor(l.fill, fromSvg);
    const prev = objects[objects.length - 1];
    if (prev && prev.thread === tid && prev.geometry.kind === 'compound') {
      prev.geometry.parts.push(...parts);
    } else {
      objects.push({
        id: `o${objects.length + 1}`, name: `Shape ${objects.length + 1}`, type: 'tatami',
        thread: tid, visible: true, locked: false,
        geometry: {kind: 'compound', parts},
        params: {angleDeg: 45, rowSpacing: 4, stitchLength: 40},
        advanced: {},
      });
    }
  }
  if (!objects.length) return null;
  return {
    format: 'tatami-project', version: 1, ...(id ? {id} : {}), name, units: 'mm',
    machine: {brand: 'commercial', defaultFormat: 'DST'},
    hoop: hoopFor(objects),
    fabricPreset: 'cap-structured', threadChart: 'madeira',
    ...(fromSvg ? {removeHidden: true} : {}),
    threads, objects,
  };
}
