#!/usr/bin/env node
/**
 * Fast headless Chrome WebGL2 screenshot capture tool.
 * Usage:
 *   node capture.mjs <url> <out.png> [warmupSeconds] [setupJS]
 *
 * Launches headless Chromium with SwiftShader WebGL2, executes setupJS,
 * renders warmup frames, freezes requestAnimationFrame cleanly, and
 * reads back the crisp 1280x720 WebGL2 framebuffer via canvas.toDataURL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [url, outPng, warmupArg = '1', setupJs = ''] = process.argv.slice(2);
if (!url || !outPng) {
  console.error('Usage: node capture.mjs <url> <out.png> [warmupSeconds] [setupJS]');
  process.exit(1);
}

// The engine keeps its drawing buffer for readback only when asked.
const captureUrl = new URL(url);
if (!captureUrl.searchParams.has('capture')) captureUrl.searchParams.set('capture', '1');

const warmupSec = Math.max(0.1, Number(warmupArg) || 1);
const outAbs = path.resolve(outPng);
fs.mkdirSync(path.dirname(outAbs), { recursive: true });

const pyScript = `
import base64, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

url, out_path, warmup_sec, setup_js = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
errors = []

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
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))

    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_function(
        "() => !!window.__MANOR__ && document.getElementById('loading-overlay')?.classList.contains('done')",
        timeout=30000,
    )
    if setup_js.strip():
        page.evaluate(f"() => {{ {setup_js} }}")

    # Wait 2 clean rendered frames after setupJS, then freeze rAF
    page.evaluate("""() => new Promise((resolve) => {
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                if (window.__MANOR__?.setPaused) window.__MANOR__.setPaused(true);
                window.requestAnimationFrame = () => 0;
                resolve();
            });
        });
    })""")

    data_url = page.evaluate("() => document.querySelector('canvas').toDataURL('image/png')")
    raw = base64.b64decode(data_url.split(",", 1)[1])
    Path(out_path).write_bytes(raw)
    browser.close()

print(f"[capture.mjs] Saved {out_path} ({len(raw) // 1024} KB)")
if errors:
    print("[capture.mjs] Console warnings/errors:")
    for e in errors:
        print(" ", e)
`;

execFileSync('python3', ['-c', pyScript, captureUrl.href, outAbs, String(warmupSec), setupJs], { stdio: 'inherit' });
