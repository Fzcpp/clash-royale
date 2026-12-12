#!/usr/bin/env python3
"""Compile every .forma (Sculta source) character / tower / prop into a GLB and preview PNG."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets" / "models" / "src"
OUT = ROOT / "assets" / "models" / "generated"
PREVIEW = ROOT / "assets" / "models" / "previews"


def find_sculta() -> str:
    candidates = ["sculta.cmd", "sculta.exe", "sculta"] if os.name == "nt" else ["sculta"]
    for name in candidates:
        path = shutil.which(name)
        if path:
            return path
    raise SystemExit("sculta not found on PATH")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)
    sculta = find_sculta()
    files = sorted(SRC.glob("*.forma"))
    failed = []
    for f in files:
        glb = OUT / (f.stem + ".glb")
        png = PREVIEW / (f.stem + ".png")
        cmd = [
            sculta, "eval", "--strict", "--scene",
            "--out", str(glb), "--render", str(png), "--view", "iso", str(f),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if result.returncode != 0:
            failed.append((f.name, result.stdout + result.stderr))
            print(f"FAIL {f.name}")
        else:
            size = glb.stat().st_size if glb.exists() else 0
            print(f"OK   {f.name:24s} {size/1024:6.1f} KB")
    if failed:
        print("\n" + "=" * 60)
        for name, log in failed:
            print(f"\n--- {name} ---\n{log[-4000:]}")
        return 1
    print(f"\n{len(files)} models built into {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
