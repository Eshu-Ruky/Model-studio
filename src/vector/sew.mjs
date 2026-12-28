// Machine files for a patch that was put on the cap without opening the Embroidery Studio.
// Ink/Stitch sews the artwork (POST /api/render in services/inkstitch-api, without its pictures).

const API = 'https://api.voidhats.com';
// A plain logo takes about half a minute and a very detailed one a few.
const WAIT_MS = 240000;

/**
 * picture: data address of a PNG with a clear background. The patch is as large as fits in mm x mm. Gives {file, widthMm, heightMm, stitches}, or throws.
 */
export async function sewArtwork(picture, format, mm, {api = API, waitMs = WAIT_MS} = {}) {
  const ask = fetch(`${api}/api/render`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    // Foam needs columns of the right width, which only the Embroidery Studio lets people set up.
    body: JSON.stringify({
      png_data_url: picture, style: 'flat', width_mm: mm, height_mm: Math.min(mm, 90), formats: [format], preview: false,
    }),
    signal: AbortSignal.timeout(waitMs),
  });
  const res = await ask.catch(e => { throw new Error(e.name === 'TimeoutError' ? 'Ink/Stitch took too long' : 'Ink/Stitch could not be reached'); });
  const got = await res.json().catch(() => null);
  const data = got?.files?.[format];
  if (!res.ok || !data) throw new Error(typeof got?.detail === 'string' ? got.detail : `the server answered ${res.status}`);
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  return {
    file: new Blob([bytes], {type: 'application/octet-stream'}),
    widthMm: got.stats.width_mm, heightMm: got.stats.height_mm, stitches: got.stats.stitches,
  };
}
