"""Run with uv run --with playwright python tests/tab_management.py.

Start Vite first. Pass --desktop src-tauri/target/debug/coterm.exe to test
the real Windows PTYs through WebView2's local debugging connection.
"""

import argparse
import csv
import io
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


def tab_ids(page):
    return page.get_by_role("tab").evaluate_all("tabs => tabs.map(t => t.dataset.tabId)")


def active_id(page):
    return page.locator('.tab-select[aria-selected="true"]').get_attribute("data-tab-id")


def tab(page, tab_id):
    return page.locator(f'[data-tab-id="{tab_id}"]')


def new_tab(page):
    before = set(tab_ids(page))
    page.keyboard.press("Control+Shift+t")
    expect(page.get_by_role("tab")).to_have_count(len(before) + 1)
    return next(tab_id for tab_id in tab_ids(page) if tab_id not in before)


def rename(page, tab_id, name):
    tab(page, tab_id).dblclick()
    dialog = page.get_by_role("dialog", name="Rename tab")
    expect(dialog).to_be_visible()
    dialog.get_by_label("Tab name", exact=True).fill(name)
    dialog.get_by_role("button", name="Save", exact=True).click()
    expect(dialog).to_have_count(0)


def menu(page, tab_id):
    tab(page, tab_id).click(button="right")
    result = page.get_by_role("menu", name="Tab actions")
    expect(result).to_be_visible()
    return result


def invoke(page, command, arguments=None):
    return page.evaluate("([command, args]) => window.__TAURI_INTERNALS__.invoke(command, args)", [command, arguments or {}])


def processes(page):
    ids = page.locator("[data-pane-id]").evaluate_all("panes => panes.map(p => p.dataset.paneId)")
    return invoke(page, "terminal_processes", {"ids": ids})


def wait_process(page, name, present=True):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        rows = processes(page)
        found = any(name.lower() in process.lower() for row in rows for process in row["processes"])
        if found == present:
            return rows
        page.wait_for_timeout(100)
    raise AssertionError(f"Process {name} present={present}: {rows}")


def command(page, text):
    page.locator('.terminal-pane.active .xterm-helper-textarea').first.focus()
    page.keyboard.insert_text(text)
    page.keyboard.press("Enter")


def node_pids():
    output = subprocess.check_output(["tasklist.exe", "/FO", "CSV", "/NH", "/FI", "IMAGENAME eq node.exe"], encoding="utf-8", errors="replace")
    return {int(row[1]) for row in csv.reader(io.StringIO(output)) if row and row[0].lower() == "node.exe"}


def run_ui(page, desktop):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.wait_for_load_state("networkidle")
    expect(page.get_by_role("tab")).to_have_count(1)
    page.screenshot(path=str(OUTPUT / "initial.png"))
    print("Rendered controls:", page.get_by_role("button").evaluate_all("buttons => buttons.map(b => b.getAttribute('aria-label') || b.textContent.trim()).filter(Boolean)"))
    first = tab_ids(page)[0]
    if desktop:
        page.wait_for_timeout(700)
        original_pid = processes(page)[0]["pid"]
        assert original_pid
    rename(page, first, "  构建 🔧  ")
    expect(tab(page, first).locator(".tab-name")).to_have_text("构建 🔧")
    tab(page, first).dblclick()
    page.get_by_label("Tab name", exact=True).fill("Cancelled")
    page.keyboard.press("Escape")
    expect(tab(page, first).locator(".tab-name")).to_have_text("构建 🔧")
    rename(page, first, "")
    assert "PowerShell" in tab(page, first).locator(".tab-name").inner_text()
    rename(page, first, "Build")
    page.keyboard.press("Control+Shift+r")
    expect(page.get_by_role("dialog", name="Rename tab")).to_be_visible()
    page.keyboard.press("Escape")
    if desktop:
        assert processes(page)[0]["pid"] == original_pid, "Rename restarted the PTY"
    print("PASS: rename, Unicode, trim, cancel, reset and PTY identity")

    second = new_tab(page)
    rename(page, second, "Logs")
    third = new_tab(page)
    rename(page, third, "Tools")
    selected = active_id(page)
    target = tab(page, third).bounding_box()
    tab(page, first).drag_to(tab(page, third), target_position={"x": target["width"] - 8, "y": target["height"] / 2})
    assert tab_ids(page) == [second, third, first], tab_ids(page)
    assert active_id(page) == selected, "Drag changed the active terminal"
    tab(page, first).click()
    page.keyboard.press("Control+Shift+PageUp")
    assert tab_ids(page) == [second, first, third]
    page.keyboard.press("Control+Shift+PageDown")
    assert tab_ids(page) == [second, third, first]
    if desktop:
        assert original_pid in [row["pid"] for row in processes(page)], "Reorder restarted a PTY"
    print("PASS: drag, keyboard ordering and active/PTY identity")

    tab(page, first).focus()
    page.keyboard.press("Shift+F10")
    actions = page.get_by_role("menu", name="Tab actions")
    expect(actions.get_by_role("menuitem", name="Move tab right", exact=True)).to_be_disabled()
    page.keyboard.press("ArrowDown")
    expect(actions.get_by_role("menuitem", name="Move tab left", exact=True)).to_be_focused()
    page.keyboard.press("Escape")
    expect(actions).to_have_count(0)
    expect(tab(page, first)).to_be_focused()
    menu(page, second).get_by_role("menuitem", name="Close tabs to the right", exact=True).click()
    expect(page.get_by_role("tab")).to_have_count(1)
    assert active_id(page) == second, "Bulk close selected the wrong surviving tab"
    actions = menu(page, second)
    expect(actions.get_by_role("menuitem", name="Close other tabs", exact=True)).to_be_disabled()
    page.keyboard.press("Escape")
    print("PASS: inactive context target, keyboard navigation and bulk selection")

    if not desktop:
        seq_a = second
        seq_b = new_tab(page)
        rename(page, seq_b, "SeqB")
        seq_c = new_tab(page)
        rename(page, seq_c, "SeqC")
        seq_d = new_tab(page)
        rename(page, seq_d, "SeqD")
        tab(page, seq_c).click()
        tab(page, seq_d).locator("..").get_by_role("button", name="Close SeqD tab", exact=True).evaluate("b => b.click()")
        expect(page.locator(".tab.closing")).to_have_count(1)
        page.keyboard.press("Control+Shift+w")
        expect(page.get_by_role("tab")).to_have_count(2)
        assert active_id(page) == seq_b, f"Expected SeqB, got {active_id(page)}"
        tab(page, seq_b).locator("..").get_by_role("button", name="Close SeqB tab", exact=True).click()
        expect(page.get_by_role("tab")).to_have_count(1)
        assert active_id(page) == seq_a
        print("PASS: sequential close during exit animation selects nearest surviving tab")

        config = page.evaluate("JSON.parse(localStorage.getItem('coterm.config.v3'))")
        config["terminal"]["font"]["size"] = 19
        page.evaluate("config => localStorage.setItem('coterm.config.v3', JSON.stringify(config))", config)
        old_id = tab_ids(page)[0]
        page.reload(wait_until="networkidle")
        expect(page.get_by_role("tab")).to_have_count(1)
        assert tab_ids(page)[0] != old_id
        assert page.evaluate("JSON.parse(localStorage.getItem('coterm.config.v3')).terminal.font.size") == 19
        print("PASS: new workspace and saved preferences after reload")
    else:
        task_tab = new_tab(page)
        rename(page, task_tab, "Running")
        before_nodes = node_pids()
        command(page, "Start-Process node -ArgumentList '-e','setInterval(()=>{},1000)' -WindowStyle Hidden -Wait")
        wait_process(page, "node.exe")
        task_nodes = node_pids() - before_nodes
        assert task_nodes, "The task did not create a detached node process"
        tab(page, task_tab).locator("..").get_by_role("button", name="Close Running tab", exact=True).click()
        dialog = page.get_by_role("dialog", name="Close tab?")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("node.exe")
        expect(dialog.get_by_role("button", name="Cancel", exact=True)).to_be_focused()
        page.keyboard.press("Enter")
        expect(dialog).to_have_count(0)
        wait_process(page, "node.exe")
        page.keyboard.press("Control+Shift+w")
        expect(page.get_by_role("dialog", name="Close tab?")).to_be_visible()
        page.keyboard.press("Escape")
        wait_process(page, "node.exe")

        menu(page, second).get_by_role("menuitem", name="Close other tabs", exact=True).click()
        dialog = page.get_by_role("dialog", name="Close tab?")
        expect(dialog).to_contain_text("node.exe")
        dialog.get_by_role("button", name="Close and stop tasks", exact=True).click()
        expect(page.get_by_role("tab")).to_have_count(1)
        wait_process(page, "node.exe", present=False)
        deadline = time.monotonic() + 10
        while task_nodes & node_pids() and time.monotonic() < deadline:
            page.wait_for_timeout(100)
        assert not task_nodes & node_pids(), "Approved close left the detached task running"
        print("PASS: busy close, cancellation, keyboard route, detached task kill and bulk close")

        search_tab = new_tab(page)
        rename(page, search_tab, "SearchAndPaste")
        page.wait_for_timeout(500)
        command(page, "Write-Output ('CASE_'+'TOKEN_7'); Write-Output ('case_'+'token_7')")
        page.wait_for_timeout(400)
        page.keyboard.press("Control+Shift+f")
        find_input = page.locator(".terminal-pane.active .find-input")
        find_input.fill("CASE_TOKEN_7")
        expect(page.locator(".terminal-pane.active .find-count")).to_have_text("1 / 2")
        page.locator('.terminal-pane.active [title="Match case"]').click()
        expect(page.locator(".terminal-pane.active .find-count")).to_have_text("1 / 1")
        find_input.fill("CASE_TOKEN_[0-9]+")
        expect(page.locator(".terminal-pane.active .find-count")).to_have_text("0 / 0")
        page.locator('.terminal-pane.active [title="Use regular expression"]').click()
        expect(page.locator(".terminal-pane.active .find-count")).to_have_text("1 / 1")
        page.keyboard.press("Escape")
        print("PASS: terminal search case/regex toggles refresh counts without retyping")

        paste_target = page.locator(".terminal-pane.active .xterm-helper-textarea").first
        paste_target.focus()
        paste_target.evaluate(
            "textarea => { const data = new DataTransfer(); data.setData('text/plain', 'echo CR1\\recho CR2\\r'); textarea.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }"
        )
        paste_dialog = page.get_by_role("dialog", name="Confirm multiline paste")
        expect(paste_dialog).to_be_visible()
        page.keyboard.press("Escape")
        expect(paste_dialog).to_have_count(0)
        tab(page, search_tab).locator("..").get_by_role("button", name="Close SearchAndPaste tab", exact=True).click()
        expect(tab(page, search_tab)).to_have_count(0)
        print("PASS: CR-only multiline paste confirmation")

        builtin_tab = new_tab(page)
        rename(page, builtin_tab, "Builtin")
        command(page, "[Console]::Write(([string][char]27 + ']9;9;C:\\' + [char]7)); Start-Sleep -Seconds 30")
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Close window", exact=True).click()
        dialog = page.get_by_role("dialog", name="Close window?")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("Command running in the shell")
        page.wait_for_timeout(220)
        page.screenshot(path=str(OUTPUT / "close-confirmation.png"))
        page.keyboard.press("Escape")

        invoke(page, "plugin:event|emit", {"event": "tauri://close-requested", "payload": None})
        expect(page.get_by_role("dialog", name="Close window?")).to_be_visible()
        page.keyboard.press("Escape")
        invoke(page, "plugin:window|close", {"label": "main"})
        expect(page.get_by_role("dialog", name="Close window?")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("tab")).to_have_count(2)
        print("PASS: built-in PowerShell task (with OSC 9;9), window button and native close request")

        page.keyboard.press("Control+Shift+e")
        expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(2)
        page.locator('.terminal-pane.active [data-pane-id]').first.get_by_role("button", name="Close pane", exact=True).click()
        expect(page.get_by_role("dialog", name="Close pane?")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(2)
        print("PASS: pane close uses the same task guard")

        page.get_by_role("button", name="New tab", exact=True).click()
        page.get_by_role("menuitem", name="Command Prompt", exact=True).click()
        cmd_tab = active_id(page)
        page.wait_for_timeout(300)
        tab(page, cmd_tab).locator("..").get_by_role("button", name="Close Command Prompt tab", exact=True).click()
        dialog = page.get_by_role("dialog", name="Close tab?")
        expect(dialog).to_contain_text("Unable to confirm this terminal is idle")
        dialog.get_by_role("button", name="Close and stop tasks", exact=True).click()
        expect(tab(page, cmd_tab)).to_have_count(0)
        exited_tab = new_tab(page)
        command(page, "exit")
        expect(tab(page, exited_tab)).to_have_count(0)
        expect(page.get_by_role("dialog")).to_have_count(0)
        print("PASS: unconfirmed shell guard and automatic successful exit")

        page.get_by_role("button", name="Close window", exact=True).click()
        dialog = page.get_by_role("dialog", name="Close window?")
        expect(dialog).to_be_visible()
        with page.expect_event("close", timeout=10000):
            dialog.get_by_role("button", name="Close and stop tasks", exact=True).evaluate("button => button.click()")
        print("PASS: confirmed native window close exits without another prompt")

    assert not errors, errors
    if not page.is_closed():
        page.screenshot(path=str(OUTPUT / "tabs.png"))
    print("PASS: no browser exceptions")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--desktop", type=Path)
    parser.add_argument("--url", default="http://127.0.0.1:14200")
    parser.add_argument("--serve", action="store_true", help="Start and stop a Vite process for this run")
    parser.add_argument("--default-profile", action="store_true", help="Use the normal WebView2 profile when isolated profiles are unavailable")
    args = parser.parse_args()
    process = None
    browser = None
    server = None
    with sync_playwright() as playwright:
        try:
            if args.serve:
                node = subprocess.check_output(["node", "-p", "process.execPath"], text=True).strip()
                server_log = open(OUTPUT / "vite.log", "w", encoding="utf-8")
                server = subprocess.Popen([node, str(ROOT / "node_modules/vite/bin/vite.js")], cwd=ROOT, stdout=server_log, stderr=server_log, creationflags=subprocess.CREATE_NO_WINDOW)
                deadline = time.monotonic() + 20
                while time.monotonic() < deadline:
                    try:
                        with urllib.request.urlopen(args.url, timeout=1):
                            break
                    except OSError:
                        if server.poll() is not None:
                            raise RuntimeError("Vite exited; see .test-output/vite.log")
                        time.sleep(0.2)
            if args.desktop:
                profile = None if args.default_profile else Path(tempfile.mkdtemp(prefix="coterm-ui-test-", dir=os.environ["LOCALAPPDATA"]))
                environment = os.environ.copy()
                if profile:
                    environment["WEBVIEW2_USER_DATA_FOLDER"] = str(profile)
                environment["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection " + environment.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "") + " --remote-debugging-port=14201"
                startup = subprocess.STARTUPINFO()
                startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
                startup.wShowWindow = subprocess.SW_HIDE
                native_log = open(OUTPUT / "desktop.log", "w", encoding="utf-8")
                process = subprocess.Popen([str(args.desktop.resolve())], cwd=ROOT, env=environment, startupinfo=startup, stdout=native_log, stderr=native_log)
                print("Desktop process:", process.pid, "profile:", profile or "default")
                deadline = time.monotonic() + 30
                while time.monotonic() < deadline:
                    try:
                        with urllib.request.urlopen("http://127.0.0.1:14201/json/version", timeout=1) as response:
                            json.load(response)
                        break
                    except OSError:
                        if process.poll() is not None:
                            raise RuntimeError(f"Desktop exited with {process.returncode}; see .test-output/desktop.log")
                        time.sleep(0.2)
                browser = playwright.chromium.connect_over_cdp("http://127.0.0.1:14201")
                context = browser.contexts[0]
                page = next((p for p in context.pages if p.url.startswith(args.url)), context.pages[0])
                page.wait_for_url(args.url + "/**")
            else:
                chrome = Path(os.environ.get("PROGRAMFILES", "C:/Program Files")) / "Google/Chrome/Application/chrome.exe"
                browser = playwright.chromium.launch(executable_path=str(chrome), headless=True)
                page = browser.new_page(viewport={"width": 1280, "height": 820})
                page.goto(args.url)
            run_ui(page, bool(args.desktop))
        finally:
            if process and process.poll() is None:
                try:
                    invoke(page, "plugin:window|destroy", {"label": "main"})
                    process.wait(timeout=10)
                except Exception:
                    process.kill()
                    process.wait()
            if browser:
                browser.close()
            if server:
                server.terminate()
                server.wait(timeout=10)
                server_log.close()


if __name__ == "__main__":
    main()
