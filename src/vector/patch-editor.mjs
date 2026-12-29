// The Embroidery Studio: the shared editor (editor/ in cli-anything-inkstitch) in a frame.
// It is installed next to the page at ./embroidery/ by tools/shared-editor/install.sh, and
// updated with the CLI. The messages are described in the editor's src/host.ts.

import {arcOf, editorFont} from './draft.mjs';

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
