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

def tabs(*items):
    return [{"id": f"t{i}", "title": t, "url": "https://example.com", "loading": i == 2, "chat": c} for i, (t, c) in enumerate(items, 1)]

WORK_TABS = tabs(("Q4 Architecture Review", True), ("API Rate Limits", True), ("Release Notes Draft", False))
STATE = {
    "accounts": [
        {"id": "a1", "name": "Work", "url": "https://claude.ai", "color": "#1D4ED8", "badge": "#1D4ED8", "emoji": "", "zoom": 1, "activeTab": "t1", "tabs": WORK_TABS},
        {"id": "a2", "name": "Personal", "url": "https://claude.ai", "color": "#006591", "badge": "#006591", "emoji": "", "zoom": 1, "activeTab": "t1", "tabs": tabs(("Chat", True), ("Notes", False))},
        {"id": "a3", "name": "Research", "url": "https://example.org", "color": "#B45309", "badge": "#B45309", "emoji": "", "zoom": 1, "activeTab": "t1", "tabs": tabs(("Example", False))},
        {"id": "a4", "name": "Mail", "url": "https://mail.example.com", "color": "#15803D", "badge": "#15803D", "emoji": "✉️", "zoom": 1, "activeTab": "t1", "tabs": tabs(("Inbox", False))},
    ],
    "activeId": "a1", "open": True, "hoverOpen": True, "url": "https://claude.ai/new", "tools": True, "maxTabs": 30,
}
TABBAR = {"account": {"id": "a1", "name": "Work", "emoji": "", "badge": "#1D4ED8"}, "tabs": WORK_TABS,
          "activeTab": "t1", "open": True, "maxTabs": 30}
# Preview stub for Electron preload APIs.
STUB = ("window.api = { get: () => Promise.resolve(%s), onState(){}, onFocusSearch(){}, onFocusAddress(){}, "
        "switch(){}, add: async () => true, update(){}, remove(){}, reorder(){}, toggleSidebar(){}, "
        "setSidebar(){}, chat(){}, nav(){}, go(){}, tabNew(){}, tabSwitch(){}, tabClose(){} };") % json.dumps(STATE)
MB = 1048576
NOW = "Date.now()"
DOWNLOADS = {
    "folder": "~/Downloads", "ask": False, "open": True, "active": 1, "percent": 62,
    "items": [
        {"id": "d1", "name": "design-system-spec.pdf", "state": "progressing", "paused": False, "resumable": False, "received": int(4.2 * MB), "total": int(6.8 * MB), "speed": int(1.4 * MB), "eta": 2, "percent": 62, "account": "Work", "finishedAt": 0, "missing": False},
        {"id": "d2", "name": "Claude_Architecture.md", "state": "completed", "paused": False, "resumable": False, "received": 48 * 1024, "total": 48 * 1024, "speed": 0, "eta": None, "percent": 100, "account": "Work", "finishedAt": "NOW-5000", "missing": False},
        {"id": "d3", "name": "q4-metrics-export.csv", "state": "completed", "paused": False, "resumable": False, "received": int(1.2 * MB), "total": int(1.2 * MB), "speed": 0, "eta": None, "percent": 100, "account": "Research", "finishedAt": "NOW-840000", "missing": False},
        {"id": "d4", "name": "brand-assets-v2.zip", "state": "completed", "paused": False, "resumable": False, "received": int(18.4 * MB), "total": int(18.4 * MB), "speed": 0, "eta": None, "percent": 100, "account": "Mail", "finishedAt": "NOW-3600000", "missing": False},
        {"id": "d5", "name": "old-report.docx", "state": "completed", "paused": False, "resumable": False, "received": 90000, "total": 90000, "speed": 0, "eta": None, "percent": 100, "account": "Work", "finishedAt": "NOW-90000000", "missing": True},
        {"id": "d6", "name": "broken-download.iso", "state": "failed", "paused": False, "resumable": False, "received": 1000, "total": 5000, "speed": 0, "eta": None, "percent": 20, "account": "Work", "finishedAt": "NOW-60000", "missing": False},
    ],
}
def dl_json(d):
    import re
    return re.sub(r'"(NOW-\d+)"', lambda m: "Date.now()-" + m.group(1)[4:], json.dumps(d))
DL_STUB = ("window.dlApi = { get: () => Promise.resolve(%s), onState(){}, pause(){}, cancel(){}, retry(){}, remove(){}, show(){}, "
           "clear(){}, openFolder(){}, resize(){}, hide(){} };") % dl_json(DOWNLOADS)
TABS_STUB = ("window.tabsApi = { get: () => Promise.resolve(%s), onState(){}, switch(){}, new(){}, close(){}, toggleSidebar(){}, "
             "getDownloads: () => Promise.resolve(__DL__), onDownloads(){}, toggleDownloads(){} };") % json.dumps(TABBAR)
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

        # tab strip: sidebar open (bar starts to the right of it) and collapsed
        for label, opened, dl in (("open", True, {"active": 0, "percent": None, "open": False}),
                                  ("closed", False, {"active": 1, "percent": 62, "open": False}),
                                  ("dlopen", False, {"active": 1, "percent": 62, "open": True})):
            ctx, page, problems = new_page(1000, 52)
            page.add_init_script(TABS_STUB.replace('"open": true', '"open": %s' % str(opened).lower()).replace("__DL__", json.dumps(dl)))
            page.goto(PAGE("tabs"))
            page.wait_for_timeout(400)
            page.screenshot(path=OUT / f"tabs-{label}-{scheme}.png")
            print(f"{scheme:5} tabs ({label}): problems={problems}")
            ctx.close()

        # downloads list (as tall as its content, like in the app)
        ctx, page, problems = new_page(472, 700)
        page.add_init_script(DL_STUB)
        page.goto(PAGE("downloads"))
        page.add_style_tag(content=f"html{{background:{BACKDROP[scheme]} !important}}")
        page.wait_for_timeout(500)
        page.screenshot(path=OUT / f"downloads-{scheme}.png")
        print(f"{scheme:5} downloads: problems={problems}")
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
