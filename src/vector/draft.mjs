// Carries a drawing of the first Embroidery Studio (layers on a 512 px artboard as wide as the
// hoop) over to the shared editor's project format: shapes and stitch settings, in 0.1 mm
// from the middle. The format is `editor/src/model/types.ts` in cli-anything-inkstitch.

import {parseVectorProject} from './layers.mjs';
import {layerToPolygons} from './stitch.mjs';

const ART = 512;
const CMD = {STITCH: 0, JUMP: 1};
// Rows per mm the first studio started with. It drew threads closer than cloth can take, so its
// densities are carried over as a share of the editor's own spacing, not as millimetres.
const USUAL_DENSITY = 4.5;
const USUAL_SPACING = 4;
// `satinWidth` was drawn at this share of its number.
const SATIN_SHARE = 0.45;

/** What the first studio showed a new visitor; it was saved like a drawing, but nobody made it. */
const STARTER = {starter_shield: 'shield', starter_star: 'star', starter_text: 'text'};
export function isStarter(layers) {
  return layers.length === 3 && layers.every(l => STARTER[l.id] === l.type && !l.tx && !l.ty && !l.rotation
    && (l.scaleX ?? 1) === 1 && (l.scaleY ?? 1) === 1 && (l.type !== 'text' || l.text === 'CAP STUDIO'));
}

const inside = ([x, y], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** Rings of one shape as areas with their holes (a ring in a ring is a hole, as it was filled). */
export function nestRings(rings) {
  const depth = rings.map(r => rings.filter(o => o !== r && inside(r[0], o)).length);
  return rings.flatMap((points, i) => depth[i] % 2 ? [] : [{
    points,
    holes: rings.filter((h, k) => depth[k] === depth[i] + 1 && inside(h[0], points)),
  }]);
}

const UNDERLAY = {none: 'none', center: 'center-run', contour: 'edge-run', edge: 'edge-run', zigzag: 'zigzag', tatami: 'tatami'};

/** How each old stitch is made here: fills cover the shape, lines follow its outline. */
const FILLS = {
  tatami: {},
  brick: {},
  tatami_satin: {},
  gradient: {fadeTo: 12},
  hexagon: {fillPattern: 'hexagon'},
  cross: {fillPattern: 'cross'},
  meander: {fillPattern: 'stipple'},
  contour: {},
};
const LINES = {
  satin: ['satin', {}],
  faux_merrow: ['satin', {satinStyle: 'merrow'}],
  zigzag: ['satin', {satinStyle: 'zigzag'}],
  double_zigzag: ['satin', {satinStyle: 'zigzag'}],
  running: ['run', {}],
  triple: ['run', {repeats: 3}],
  e_stitch: ['run', {runStyle: 'e'}],
  double_rope: ['run', {runStyle: 'rope2'}],
  triple_rope: ['run', {runStyle: 'rope3'}],
};

const isColor = c => /^#[0-9a-f]{6}$/i.test(c || '');

/** The project for a saved drawing, or null when there is nothing of the person's in it. */
export function draftToProject(saved, {id, name = 'My earlier patch'} = {}) {
  const {layers, hoopMm} = parseVectorProject(saved);
  if (!layers.length || isStarter(layers)) return null;
  const k = (hoopMm * 10) / ART;
  const pt = ([x, y]) => [Math.round((x - ART / 2) * k), Math.round((y - ART / 2) * k)];
  const threads = [], objects = [];

  const thread = (color, finish) => {
    const hex = isColor(color) ? color.toUpperCase() : '#FFFFFF';
    const shine = finish === 'matte' || finish === 'metallic' ? finish : undefined;
    let t = threads.find(x => x.hex === hex && x.finish === shine);
    if (!t) threads.push(t = {id: `t${threads.length + 1}`, name: hex, hex, chartCode: null, ...(shine ? {finish: shine} : {})});
    return t.id;
  };
  const add = (layer, type, geometry, params, color, extra = {}) => {
    const st = layer.stitch || {};
    objects.push({
      id: `o${objects.length + 1}`,
      name: layer.name || 'Shape',
      type,
      thread: thread(color, st.sheen),
      visible: layer.visible !== false,
      locked: !!layer.locked,
      geometry,
      params,
      advanced: {
        ...(UNDERLAY[st.underlay] && st.underlay !== 'none' ? {underlay: UNDERLAY[st.underlay]} : {}),
        ...(Number(st.pullComp) > 0 && st.pullComp !== 0.2 ? {pullComp: Math.round(st.pullComp * 10)} : {}),
      },
      ...extra,
    });
  };

  for (const layer of layers) {
    const st = layer.stitch || {mode: 'tatami', angle: 45};
    const mode = st.mode || 'tatami';
    const fill = isColor(layer.fill) ? layer.fill : null;
    const stroke = isColor(layer.stroke) && layer.strokeWidth > 0 ? layer.stroke : null;
    const spacing = Math.max(2.5, Math.min(12, (USUAL_SPACING * USUAL_DENSITY) / (Number(st.density) || USUAL_DENSITY)));
    const satinWidth = Math.max(10, Math.round((Number(st.satinWidth) || 3.5) * SATIN_SHARE * 10));
    const stitchLength = Math.max(10, Math.round((Number(st.stitchLength) || 4) * 10));

    if (layer.type === 'text') {
      objects.push(textObject(layer, k, pt, thread, spacing, objects.length + 1));
      continue;
    }
    if (layer.type === 'stitches' && Array.isArray(layer.runs)) {
      // The runs turn and scale about the middle of them all, so they are moved as one ring.
      const [all = []] = layerToPolygons({...layer, visible: true, loops: [layer.runs.flat()]});
      const starts = new Set();
      layer.runs.reduce((n, run) => (starts.add(n), n + run.length), 0);
      const data = all.flatMap((p, i) => [...pt(p), starts.has(i) ? CMD.JUMP : CMD.STITCH]);
      if (data.length) add(layer, 'stitches', {kind: 'stitches', data}, {}, fill || '#ffffff');
      continue;
    }
    if (layer.type === 'satin_block' && Array.isArray(layer.leftRail) && Array.isArray(layer.rightRail)) {
      // Both rails turn and scale about the middle of the block, so they are moved as one ring.
      const n = layer.leftRail.length;
      const [ring] = layerToPolygons({...layer, visible: true, loops: [[...layer.leftRail, ...layer.rightRail]]});
      if (ring) add(layer, 'satin', {
        kind: 'satin',
        railA: {kind: 'polyline', points: ring.slice(0, n).map(pt)},
        railB: {kind: 'polyline', points: ring.slice(n).map(pt)},
        rungs: 'auto',
      }, {density: spacing}, fill || stroke || '#ffffff');
      continue;
    }

    const rings = layerToPolygons({...layer, visible: true}).map(r => r.map(pt));
    if (!rings.length) continue;
    const closed = layer.closed !== false;
    const outline = r => ({kind: 'polyline', points: closed ? [...r, r[0]] : r});
    const main = fill || stroke || '#ffffff';
    const shape = {...layer, visible: layer.visible !== false && mode !== 'none'};

    if (LINES[mode] || !closed) {
      const [type, params] = LINES[mode] || LINES.running;
      const own = type === 'satin' ? {width: satinWidth, density: params.satinStyle === 'zigzag' ? spacing * 3 : spacing}
        : params.runStyle ? {styleWidth: satinWidth} : {stitchLength: Math.min(stitchLength, 40)};
      for (const r of rings) add(shape, type, outline(r), {...params, ...own}, main);
      continue;
    }
    if (fill || !stroke) {
      const params = {angleDeg: Number(st.angle) || 0, rowSpacing: spacing, stitchLength, ...FILLS[mode]};
      add(shape, mode === 'contour' ? 'contour' : 'tatami', {kind: 'compound', parts: nestRings(rings)},
        mode === 'contour' ? {contourSpacing: spacing} : params, main);
    }
    // The border that was drawn, or the one a "Tatami + Satin Border" had without one.
    const drawn = stroke ? Math.round(layer.strokeWidth * k) : 0;
    if (drawn >= 8 || mode === 'tatami_satin' || !fill && stroke)
      for (const r of rings)
        add({...shape, name: `${layer.name || 'Shape'} border`}, 'satin', outline(r),
          {width: Math.max(10, drawn || satinWidth), density: spacing}, stroke || main);
  }
  if (!objects.length) return null;
  return {
    format: 'tatami-project', version: 1, ...(id ? {id} : {}), name, units: 'mm',
    machine: {brand: 'commercial', defaultFormat: 'DST'},
    hoop: hoopFor(objects),
    fabricPreset: 'cap-structured', threadChart: 'madeira', threads, objects,
  };
}

/** Lettering keeps its words and font; the editor sets the letters when it opens the design. */
function textObject(layer, k, pt, thread, spacing, n) {
  const px = (layer.fontSize || 52) * Math.abs(layer.scaleY ?? 1);
  const cx = layer.cx ?? 256, cy = layer.cy ?? 256;
  const curve = Number(layer.curve) || 0;
  const [x, y] = pt([cx + (layer.tx || 0), cy + (layer.ty || 0) + px * 0.34]);
  const arc = arcOf(curve) * k;
  return {
    id: `o${n}`,
    name: layer.name || layer.text || 'Lettering',
    type: 'satin',
    thread: thread(layer.fill, layer.stitch?.sheen),
    visible: layer.visible !== false && layer.stitch?.mode !== 'none',
    locked: !!layer.locked,
    params: {density: spacing},
    advanced: {tieIn: true, tieOff: true, trimAfter: true},
    text: {
      content: layer.text || 'CAP STUDIO',
      ...editorFont(layer.fontId || layer.fontFamily, Number(layer.fontWeight) || (layer.bold ? 700 : 400)),
      height: Math.max(40, Math.round(px * CAP_HEIGHT * k)),
      spacing: Math.round((layer.letterSpacing ?? 2) * k),
      thickness: Math.round((Number(layer.thicknessBoostMm) || 0) * 10),
      ...(layer.italic ? {slant: 12} : {}),
      ...(layer.rotation ? {rotation: -layer.rotation} : {}),
      arc: Math.round(arc),
      x, y,
    },
  };
}

// Height of a capital letter in these fonts, as a share of the font size.
const CAP_HEIGHT = 0.7;

/** Radius in artboard px of the first studio's "curve" (-100 to 100); 0 = straight. */
export function arcOf(curve) {
  return Math.abs(curve) < 5 ? 0 : Math.sign(curve) * Math.max(70, 340 - Math.abs(curve) * 2.4);
}

// Weights these fonts come in; the others have one (400).
const WEIGHTS = {'oswald': [300, 700], 'playfair-display': [400, 900], 'dancing-script': [400, 700], 'plus-jakarta-sans': [200, 800], 'barlow-condensed': [100, 900]};

/** A font of this site (they are Google fonts) as the shared editor names it. */
export function editorFont(idOrFamily, weight = 400) {
  const id = String(idOrFamily || '').split(',')[0].trim().toLowerCase().replace(/["']/g, '').replace(/\s+/g, '-') || 'archivo-black';
  const [low, high] = WEIGHTS[id] || [400, 400];
  return {font: `gf:${id}`, weight: Math.max(low, Math.min(high, Math.round(weight / 100) * 100))};
}

/** The cap frame the drawing fits in, or a flat hoop when it is taller than one (the editor's own list). */
export function hoopFor(objects) {
  let w = 0, h = 0;
  const see = ([x, y]) => { w = Math.max(w, 2 * Math.abs(x)); h = Math.max(h, 2 * Math.abs(y)); };
  for (const {geometry: g} of objects) {
    if (!g) continue;
    if (g.kind === 'compound') g.parts.forEach(p => p.points.forEach(see));
    else if (g.kind === 'polyline') g.points.forEach(see);
    else if (g.kind === 'satin') [...g.railA.points, ...g.railB.points].forEach(see);
    else for (let i = 0; i < g.data.length; i += 3) see([g.data[i], g.data[i + 1]]);
  }
  return [
    {id: 'cap-130x60', width: 1300, height: 600},
    {id: 'cap-360x70', width: 3600, height: 700},
    {id: '130x180', width: 1300, height: 1800},
  ].find(f => f.width >= w && f.height >= h) || {id: '200x300', width: 2000, height: 3000};
}
