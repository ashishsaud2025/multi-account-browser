#!/usr/bin/env python3
"""Renders the app's pages in light and dark and saves screenshots, so design changes can be checked
without launching Electron. Needs: pip install playwright && playwright install chromium

    python scripts/preview.py            # writes to scripts/out/
    python scripts/preview.py some/dir   # writes elsewhere
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "scripts" / "out"
OUT.mkdir(parents=True, exist_ok=True)
PAGE = lambda name, query="": (ROOT / "src" / "renderer" / name / "index.html").as_uri() + query

STATE = {
    "accounts": [
        {"id": "a1", "name": "Work", "url": "https://claude.ai", "color": "#1D4ED8", "emoji": "", "zoom": 1},
        {"id": "a2", "name": "Personal", "url": "https://claude.ai", "color": "#006591", "emoji": "", "zoom": 1},
        {"id": "a3", "name": "Research", "url": "https://example.org", "color": "#B45309", "emoji": "", "zoom": 1},
        {"id": "a4", "name": "Mail", "url": "https://mail.example.com", "color": "#15803D", "emoji": "✉️", "zoom": 1},
    ],
    "activeId": "a1", "open": True, "hoverOpen": True, "url": "https://claude.ai/new", "tools": True,
}
# Preview stub for Electron preload APIs.
STUB = ("window.api = { get: () => Promise.resolve(%s), onState(){}, onFocusSearch(){}, onFocusAddress(){}, "
        "switch(){}, add: async () => true, update(){}, remove(){}, reorder(){}, toggleSidebar(){}, "
        "setSidebar(){}, chat(){}, nav(){}, go(){} };") % json.dumps(STATE)
BACKDROP = {"light": "#F3F2FE", "dark": "#11131B"}  # what the page behind the transparent sidebar looks like

with sync_playwright() as p:
    browser = p.chromium.launch()
    for scheme in ("light", "dark"):
        def new_page(width, height):
            ctx = browser.new_context(color_scheme=scheme, viewport={"width": width, "height": height})
            page = ctx.new_page()
            problems = []
            page.on("pageerror", lambda e: problems.append(str(e)))
            page.on("console", lambda m: problems.append(m.text) if m.type == "error" else None)
            return ctx, page, problems

        # sidebar: open, editing, adding
        ctx, page, problems = new_page(340, 880)
        page.add_init_script(STUB)
        page.goto(PAGE("sidebar"))
        page.add_style_tag(content=f"html{{background:{BACKDROP[scheme]} !important}}")
        page.wait_for_timeout(400)
        fonts = page.evaluate("""() => ['600 16px "Space Grotesk"', '400 14px "DM Sans"', '500 12px "IBM Plex Mono"']
                                   .map(f => document.fonts.check(f))""")
        icons = page.evaluate("document.querySelectorAll('[data-icon] svg path[d]').length")
        page.screenshot(path=OUT / f"sidebar-open-{scheme}.png")
        page.hover(".row.active"); page.click(".row.active .pen"); page.wait_for_timeout(250)
        page.screenshot(path=OUT / f"sidebar-edit-{scheme}.png")
        page.click("text=Cancel"); page.click("#addBtn"); page.wait_for_timeout(250)
        page.screenshot(path=OUT / f"sidebar-add-{scheme}.png")
        print(f"{scheme:5} sidebar: fonts loaded={fonts} icons drawn={icons} problems={problems}")
        ctx.close()

        # collapsed pill (the view shrinks to 42x112 when collapsed)
        ctx, page, _ = new_page(42, 112)
        page.add_init_script(STUB)
        page.goto(PAGE("sidebar"))
        page.add_style_tag(content=f"html{{background:{BACKDROP[scheme]} !important}}")
        page.evaluate("document.documentElement.classList.add('closed')")
        page.wait_for_timeout(300)
        page.screenshot(path=OUT / f"sidebar-pill-{scheme}.png")
        ctx.close()

        # full pages
        for name, query in (("start", "?name=Work"), ("error", "?url=https%3A%2F%2Fexample.com&desc=ERR_INTERNET_DISCONNECTED")):
            ctx, page, problems = new_page(1000, 640)
            page.goto(PAGE(name, query))
            page.wait_for_timeout(300)
            page.screenshot(path=OUT / f"{name}-{scheme}.png")
            print(f"{scheme:5} {name}: problems={problems}")
            ctx.close()

        # toast
        ctx, page, _ = new_page(520, 64)
        page.goto(PAGE("toast"))
        page.evaluate("show('Copied conversation as Markdown', 'ok')")
        page.wait_for_timeout(300)
        page.screenshot(path=OUT / f"toast-{scheme}.png", omit_background=True)
        ctx.close()
    browser.close()
print("screenshots in", OUT)
