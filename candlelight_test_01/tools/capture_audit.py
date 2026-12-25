#!/usr/bin/env python3
"""
Automated Playwright WebGL2 Visual Audit Capturer for Candlelight Manor.
Uses direct WebGL2 canvas.toDataURL('image/png') readback (?capture=1 turns preserveDrawingBuffer on)
so SwiftShader software WebGL2 never stalls the compositor!
"""
import base64
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("candlelight_test_01/audit")
OUT_DIR.mkdir(parents=True, exist_ok=True)
URL = "http://localhost:4173/?capture=1"  # npm run preview; without ?capture=1 the readback is blank

SHOTS = [
    ("audit_01_wide_hall.png", "window.__MANOR__.toggleHUD(false); window.__MANOR__.setDebugPass(0); window.__MANOR__.setGI(true); window.__MANOR__.setHandheld(false); window.__MANOR__.setViewpoint(0);"),
    ("audit_02_wide_gi_off.png", "window.__MANOR__.setGI(false); window.__MANOR__.setViewpoint(0);"),
    ("audit_03_floor_streaks.png", "window.__MANOR__.setGI(true); window.__MANOR__.setViewpoint(1);"),
    ("audit_04_macro_candles_ormolu.png", "window.__MANOR__.setViewpoint(2);"),
    ("audit_05_macro_crystals.png", "window.__MANOR__.setViewpoint(3);"),
    ("audit_06_vault_gi.png", "window.__MANOR__.setViewpoint(4);"),
    ("audit_07_handheld_vpl.png", "window.__MANOR__.setViewpoint(0); window.__MANOR__.setHandheld(true);"),
    ("audit_08_debug_gi_only.png", "window.__MANOR__.setHandheld(false); window.__MANOR__.setViewpoint(0); window.__MANOR__.setDebugPass(2);"),
]


def main():
    console_logs = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda msg: console_logs.append(f"[{msg.type}] {msg.text}"))
        page.on("pageerror", lambda err: console_logs.append(f"[pageerror] {err}"))

        page.goto(URL, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function(
            "() => !!window.__MANOR__ && document.getElementById('loading-overlay')?.classList.contains('done')",
            timeout=30000,
        )
        # Wait 2 frames for initial texture upload
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

        for fname, js in SHOTS:
            page.evaluate(js)
            page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
            data_url = page.evaluate("() => document.getElementById('viewport').toDataURL('image/png')")
            raw = base64.b64decode(data_url.split(",", 1)[1])
            out_path = OUT_DIR / fname
            out_path.write_bytes(raw)
            print(f"[CAPTURED] {out_path} ({len(raw) // 1024} KB)")

        browser.close()

    print("\n--- CONSOLE OUTPUT ---")
    for line in console_logs:
        print(line)


if __name__ == "__main__":
    main()
