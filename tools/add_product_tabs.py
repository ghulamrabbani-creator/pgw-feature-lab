#!/usr/bin/env python3
"""Put the four product tabs under the header of a product's pages (idempotent).

Run from the repo root after a page or doc of a product in tools/product_tabs.json is rebuilt:
    python3 tools/add_product_tabs.py
"""
import html, json, os, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
START, END = "<!-- product tabs -->", "<!-- /product tabs -->"

for folder, cfg in json.loads((ROOT / "tools/product_tabs.json").read_text(encoding="utf-8")).items():
    current = {href: label for label, href in cfg["tabs"]}
    current.update(cfg.get("also", {}))
    for page, on in current.items():
        p = ROOT / folder / page
        s = p.read_text(encoding="utf-8")
        up = lambda target: Path(os.path.relpath(ROOT / target, p.parent)).as_posix()
        s = re.sub(re.escape(START) + ".*?" + re.escape(END) + "\n?", "", s, flags=re.S)
        links = "".join(
            f'<a href="{up(Path(folder) / href)}"{" aria-current=" + chr(34) + "page" + chr(34) if label == on else ""}>{html.escape(label)}</a>'
            for label, href in cfg["tabs"])
        nav = f'{START}<nav class="product-tabs" aria-label="{html.escape(cfg["name"])} pages"><div>{links}</div></nav>{END}\n'
        if "assets/tabs.css" not in s:
            s = s.replace("</head>", f'<link rel="stylesheet" href="{up("assets/tabs.css")}">\n</head>', 1)
        s, n = re.subn(r"(</header>\n?)", lambda m: m.group(1) + nav, s, count=1)
        assert n == 1, f"no header in {p}"
        p.write_text(s, encoding="utf-8")
        print("tabs:", p.relative_to(ROOT))
