"""Run with: uv run --with playwright python tests/customization.py --serve"""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / ".test-output"
OUTPUT.mkdir(exist_ok=True)
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)


def wait_server(url: str, timeout: float = 20.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1):
                return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError(f"Server did not start at {url}")


def open_settings(page):
    page.keyboard.press("Control+,")
    dialog = page.get_by_role("dialog", name="Settings")
    expect(dialog).to_be_visible()
    return dialog


def run_tests(page):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.wait_for_load_state("networkidle")
    expect(page.get_by_role("tab")).to_have_count(1)

    # 1. Terminal font picker: Monospace-only default + English primary + Chinese fallback + custom typing
    dialog = open_settings(page)
    dialog.get_by_role("button", name="Terminal", exact=True).click()
    expect(dialog.locator(".font-preview-card")).to_be_visible()

    primary_input = dialog.get_by_role("combobox", name="Primary terminal font")
    primary_input.click()
    listbox = dialog.locator("#primary-font-listbox")
    expect(listbox).to_be_visible()
    expect(listbox.get_by_role("button", name="Monospace only")).to_be_visible()
    # Proportional CJK font should not appear in default Monospace-only list
    assert listbox.get_by_role("option", name="Microsoft YaHei UI").count() == 0, "Primary font list should filter to monospace by default"

    # Search and select JetBrains Mono
    primary_input.fill("JetBrains Mono")
    page.keyboard.press("Enter")
    expect(dialog.locator(".font-stack-readout code")).to_contain_text('"JetBrains Mono"')

    # Select Chinese fallback font Sarasa Mono SC
    cjk_input = dialog.get_by_role("combobox", name="Chinese fallback font")
    cjk_input.click()
    cjk_input.fill("Sarasa Mono SC")
    page.keyboard.press("Enter")
    expect(dialog.locator(".font-stack-readout code")).to_contain_text('"JetBrains Mono", "Sarasa Mono SC", monospace')

    # Verify custom manually typed font name works
    primary_input.click()
    primary_input.fill("My Custom Coding Mono")
    page.keyboard.press("Enter")
    expect(dialog.locator(".font-stack-readout code")).to_contain_text('"My Custom Coding Mono", "Sarasa Mono SC", monospace')

    # Restore JetBrains Mono for nice screenshot
    primary_input.click()
    primary_input.fill("JetBrains Mono")
    page.keyboard.press("Enter")
    page.screenshot(path=str(OUTPUT / "custom-settings-terminal.png"))
    print("PASS: terminal monospace-default picker, custom input, and English+CJK fallback stack")

    # 2. Interface customization: Light mode + Accent color + Opacity
    dialog.get_by_role("button", name="Interface", exact=True).click()
    dialog.get_by_role("radio", name="Light", exact=True).click()
    theme_mode = page.evaluate("() => document.documentElement.dataset.themeMode")
    assert theme_mode == "light", f"Expected light mode, got {theme_mode}"

    dialog.get_by_role("radio", name="Emerald accent").click()
    accent = page.evaluate("() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
    assert accent.lower() == "#2da44e", f"Expected #2da44e accent, got {accent}"
    page.screenshot(path=str(OUTPUT / "custom-settings-light.png"))
    print("PASS: light mode polarity switch and accent color customization")

    # 3. Layout customization: Sidebar on right, hide pane toolbar, hide workspace badge
    dialog.get_by_role("button", name="Layout", exact=True).click()
    dialog.get_by_role("radio", name="Sidebar", exact=True).click()
    expect(page.locator(".sidebar")).to_be_visible()
    dialog.get_by_role("radio", name="Right", exact=True).click()
    expect(page.locator("main.desktop.sidebar-right")).to_be_visible()

    dialog.get_by_role("radio", name="Hidden", exact=True).click()
    expect(page.locator(".pane-toolbar")).to_have_count(0)

    # Close settings to capture clean Light Mode + Right Sidebar + Hidden Pane Header window
    dialog.get_by_role("button", name="Close dialog").click()
    expect(dialog).to_have_count(0)
    page.screenshot(path=str(OUTPUT / "custom-light-workspace.png"))

    # 4. Persistence across reload
    page.reload()
    page.wait_for_load_state("networkidle")
    assert page.evaluate("() => document.documentElement.dataset.themeMode") == "light"
    expect(page.locator("main.desktop.sidebar-right")).to_be_visible()
    expect(page.locator(".pane-toolbar")).to_have_count(0)
    saved = page.evaluate("() => JSON.parse(localStorage.getItem('coterm.config.v3') || '{}')")
    assert saved["terminal"]["font"]["primary"] == "JetBrains Mono"
    assert saved["terminal"]["font"]["cjkFallback"] == "Sarasa Mono SC"
    print("PASS: localStorage persistence across reload")

    # 5. JSON Import & Reset defaults
    dialog = open_settings(page)
    custom_payload = {
        "version": 3,
        "defaultProfileId": "pwsh",
        "appearance": {
            "colorMode": "dark",
            "uiPreset": "warm",
            "accentColor": "#d4516c",
            "defaultTabLayout": "top",
            "paneHeaderMode": "always",
            "showWorkspaceBadge": False,
        },
        "terminal": {
            "font": {
                "primary": "Fira Code",
                "cjkFallback": "LXGW WenKai Mono",
                "size": 17,
            },
            "themeId": "amber",
        },
    }
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
        json.dump(custom_payload, tmp)
        tmp_path = Path(tmp.name)
    try:
        dialog.locator('input[type="file"]').set_input_files(str(tmp_path))
        expect(dialog.locator(".settings-status.ok")).to_be_visible()
    finally:
        tmp_path.unlink(missing_ok=True)

    assert page.evaluate("() => document.documentElement.dataset.themeMode") == "dark"
    expect(page.locator(".workspace")).to_have_count(0)
    imported = page.evaluate("() => JSON.parse(localStorage.getItem('coterm.config.v3') || '{}')")
    assert imported["terminal"]["font"]["primary"] == "Fira Code"
    assert imported["terminal"]["font"]["cjkFallback"] == "LXGW WenKai Mono"
    assert imported["appearance"]["accentColor"] == "#d4516c"

    # Reset defaults
    dialog.get_by_role("button", name="Reset defaults").click()
    expect(dialog.locator(".settings-status.ok")).to_be_visible()
    reset_cfg = page.evaluate("() => JSON.parse(localStorage.getItem('coterm.config.v3') || '{}')")
    assert reset_cfg["appearance"]["colorMode"] == "dark"
    assert reset_cfg["appearance"]["showWorkspaceBadge"] is True
    assert reset_cfg["terminal"]["font"]["primary"] == "Cascadia Mono"
    print("PASS: JSON import and reset defaults")

    assert not errors, f"Uncaught page errors: {errors}"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:14200")
    parser.add_argument("--serve", action="store_true")
    args = parser.parse_args()

    proc = None
    try:
        if args.serve:
            node = subprocess.check_output(["node", "-p", "process.execPath"], text=True).strip()
            proc = subprocess.Popen(
                [node, str(ROOT / "node_modules/vite/bin/vite.js")],
                cwd=str(ROOT),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            wait_server(args.url)
        with sync_playwright() as p:
            chrome = Path(os.environ.get("PROGRAMFILES", "C:/Program Files")) / "Google/Chrome/Application/chrome.exe"
            browser = p.chromium.launch(executable_path=str(chrome), headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 820})
            page.goto(args.url, wait_until="domcontentloaded")
            run_tests(page)
            browser.close()
    finally:
        if proc:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()


if __name__ == "__main__":
    main()
