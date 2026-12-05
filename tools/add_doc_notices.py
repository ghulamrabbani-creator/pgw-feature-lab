#!/usr/bin/env python3
"""Insert dated change notices into published documents, after given headings.
Idempotent. Run from the repo root after tools/build_docs.py and tools/add_cross_refs.py:
    python3 tools/add_doc_notices.py
Notices live in tools/doc_notices.json (file -> one or a list of {ids, html}).
Remove a notice from the JSON once a new document version includes the change."""
import json, re
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
STYLE = ('margin:12px 0 16px;padding:12px 14px;border:1px solid #F59E0B;border-left:4px solid #B45309;'
         'border-radius:10px;background:#FFFBEB;color:#1F2937;font-size:14.5px;line-height:1.55')
cfg = json.loads((ROOT / "tools/doc_notices.json").read_text(encoding="utf-8"))
for rel, specs in cfg.items():
    if isinstance(specs, dict):
        specs = [specs]
    p = ROOT / rel
    s = p.read_text(encoding="utf-8")
    s = re.sub(r'<aside class="doc-notice"[^>]*>.*?</aside>', "", s, flags=re.S)
    n = 0
    for spec, hid in [(sp, h) for sp in specs for h in sp["ids"]]:
        m = re.search(r'<h[1-6][^>]*\bid="%s"[^>]*>.*?</h[1-6]>' % re.escape(hid), s, flags=re.S)
        if not m:
            raise SystemExit(f"{rel}: heading id not found: {hid}")
        end = m.end()
        d = re.match(r'\s*<details class="refby">.*?</details>', s[end:], flags=re.S)
        if d:
            end += d.end()
        box = f'<aside class="doc-notice" role="note" style="{STYLE}">{spec["html"]}</aside>'
        s = s[:end] + box + s[end:]
        n += 1
    p.write_text(s, encoding="utf-8")
    print(f"{rel}: {n} notices")
