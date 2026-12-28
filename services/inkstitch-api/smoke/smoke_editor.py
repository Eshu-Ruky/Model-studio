"""Sews a design saved from the Embroidery Studio through /api/studio/export's own code.

Inside the API's image, with the folder tools/shared-editor/check.sh saved the design in:

    python /smoke/smoke_editor.py <folder>

Exits 1 when a format comes from the editor's own stitches: customers would then no longer get
Ink/Stitch's, and nothing on the site would say so.
"""
import sys
from pathlib import Path

sys.path[:0] = ["/srv/api", str(Path(__file__).resolve().parents[1])]  # image, checkout
from app.studio import Part, save  # noqa: E402

folder = Path(sys.argv[1])
part = Part("design", (folder / "design.vp3").read_bytes(), (folder / "design.tatami.json").read_bytes())
failed = False
for fmt in ("dst", "pes", "jef", "exp"):
    data, name, by = save([part], fmt, "editor")
    (folder / name).write_bytes(data)
    print(f"{'ok' if by == 'engine' else 'FAILED':7}{name}: {len(data)} bytes, stitches by the {by}", flush=True)
    failed |= by != "engine"
sys.exit(failed)
