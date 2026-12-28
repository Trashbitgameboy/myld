#!/usr/bin/env python3
"""Baut eine saubere, Chrome-Web-Store- und Edge-Add-ons-fertige ZIP-Datei in dist/.

manifest.json liegt direkt im Wurzelverzeichnis der ZIP; Entwicklungsdateien
(.github/, scripts/, README.md, .gitignore) werden ausgeschlossen.

Aufruf:
    python3 scripts/pack.py [Ausgabepfad]
"""
import json
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
INCLUDE = (
    "manifest.json",
    "skins.css",
    "background",
    "lib",
    "offscreen",
    "popup",
    "options",
    "fonts",
    "icons",
)

manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / f"myld-{version}.zip"
out.parent.mkdir(parents=True, exist_ok=True)

files = []
for rel in INCLUDE:
    path = ROOT / rel
    if not path.exists():
        sys.exit(f"Fehlende Datei oder Ordner: {rel}")
    if path.is_dir():
        files.extend(
            sorted(
                p
                for p in path.rglob("*")
                if p.is_file() and p.name not in (".DS_Store", "Thumbs.db")
            )
        )
    else:
        files.append(path)

with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for path in files:
        zf.write(path, path.relative_to(ROOT).as_posix())

shown = out.relative_to(ROOT) if out.is_relative_to(ROOT) else out
print(f"{shown} ({len(files)} Dateien, {out.stat().st_size:,} Bytes)")
