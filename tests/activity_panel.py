"""Run with uv run --with playwright python tests/activity_panel.py --serve [--desktop src-tauri/target/debug/coterm.exe --default-profile]."""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import tab_management as suite
from playwright.sync_api import expect


def run_ui(page, desktop):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.wait_for_load_state("networkidle")
    expect(page.get_by_role("tab")).to_have_count(1)
    if desktop:
        page.wait_for_timeout(800)

    first = suite.tab_ids(page)[0]
    suite.rename(page, first, "Main")

    # 1. With sidebar closed, Eye button / Ctrl+. opens the floating "View Activity..." modal.
    toggle = page.get_by_role("button", name="Show activity", exact=True)
    expect(toggle).to_have_attribute("aria-pressed", "false")
    page.keyboard.press("Control+.")
    modal = page.get_by_role("dialog", name="View Activity")
    expect(modal).to_be_visible()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    expect(modal).to_contain_text("No processes are reporting activity")
    page.keyboard.press("Escape")
    expect(modal).to_have_count(0)
    expect(toggle).to_have_attribute("aria-pressed", "false")

    # 2. Command Palette "View Activity…" also opens the floating modal.
    page.keyboard.press("Control+Shift+p")
    palette = page.get_by_role("dialog", name="Command palette")
    expect(palette).to_be_visible()
    palette.get_by_label("Search commands").fill("view activity")
    page.keyboard.press("Enter")
    expect(modal).to_be_visible()
    page.keyboard.press("Escape")
    expect(modal).to_have_count(0)
    print("PASS: floating View Activity modal opens via Ctrl+., Eye button and command palette")

    # 3. Ctrl+/ toggles Left Sidebar; Ctrl+. inside sidebar switches between Tabs and Activity views.
    page.keyboard.press("Control+/")
    sidebar = page.get_by_role("complementary", name="Sidebar")
    expect(sidebar).to_be_visible()
    expect(sidebar.get_by_role("tab")).to_have_count(1)
    page.keyboard.press("Control+.")
    expect(sidebar).to_contain_text("No processes are reporting activity")
    page.keyboard.press("Control+.")
    expect(sidebar.get_by_role("tab")).to_have_count(1)
    page.keyboard.press("Control+/")
    expect(sidebar).to_have_count(0)
    print("PASS: Left Sidebar (Ctrl+/) switches between Tabs and Activity via Ctrl+.")

    second = suite.new_tab(page)
    suite.rename(page, second, "Worker")
    page.keyboard.press("Control+Shift+e")
    expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(2)

    if desktop:
        # Run a failing command with BEL in Worker background tab, and OSC 7501 blocked in tab 3.
        third = suite.new_tab(page)
        suite.rename(page, third, "Agent")
        page.wait_for_timeout(600)
        page.locator(".terminal-pane.active .xterm-helper-textarea").first.focus()
        page.wait_for_timeout(100)
        page.keyboard.type("[Console]::Write(([string][char]27 + ']7501;state=blocked:kind=permission:msg=Allow edit' + [char]7))")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)

        suite.tab(page, second).click()
        page.wait_for_timeout(600)
        page.locator(".terminal-pane.active .xterm-helper-textarea").first.focus()
        page.wait_for_timeout(100)
        page.keyboard.type("Start-Sleep -Seconds 2; [Console]::Write([char]7); cmd /c exit 2")
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)

        # Switch back to Main while Worker is still running.
        suite.tab(page, first).click()
        assert suite.active_id(page) == first

        # Open View Activity modal -> should show Blocked (Agent) and Working (Worker).
        page.keyboard.press("Control+.")
        expect(modal).to_be_visible()
        expect(modal).to_contain_text("Blocked")
        expect(modal).to_contain_text("Agent")
        expect(modal).to_contain_text("Working")
        expect(modal).to_contain_text("Worker")

        # Wait for Worker to finish -> moves from Working to Failed/Blocked (BEL triggered Blocked or Exit 2 -> Failed).
        expect(modal).to_contain_text("Failed", timeout=8000)
        page.screenshot(path=str(suite.OUTPUT / "rex-aligned-activity-modal.png"))

        # Filter and jump via click on Worker row.
        modal.get_by_label("Filter activity").fill("Worker")
        expect(modal.get_by_role("option")).to_have_count(1)
        modal.get_by_role("option").first.click()
        expect(modal).to_have_count(0)
        assert suite.active_id(page) == second
        print("PASS: View Activity groups Blocked/Failed/Working, filters and jumps to pane")

        # Open Left Sidebar -> Activity mode & capture screenshot; close sidebar cleanly.
        page.keyboard.press("Control+/")
        expect(sidebar).to_be_visible()
        page.keyboard.press("Control+.")
        expect(sidebar).to_contain_text("Blocked")
        expect(sidebar).to_contain_text("Failed")
        page.screenshot(path=str(suite.OUTPUT / "rex-aligned-sidebar-activity.png"))
        page.keyboard.press("Control+/")
        expect(sidebar).to_have_count(0)

        # Start live node process in Main -> appears under Working in View Activity.
        suite.tab(page, first).click()
        page.locator(".terminal-pane.active .xterm-helper-textarea").first.focus()
        page.wait_for_timeout(100)
        page.keyboard.type('node -e "setInterval(() => {}, 1000)"')
        page.keyboard.press("Enter")
        suite.wait_process(page, "node.exe")
        page.keyboard.press("Control+.")
        expect(modal).to_contain_text("Working", timeout=5000)
        expect(modal).to_contain_text("node.exe", timeout=5000)
        page.keyboard.press("Escape")
        print("PASS: live child process (node.exe) surfaces under Working in Activity")

    assert not errors, errors
    print("PASS: no browser exceptions")


suite.run_ui = run_ui
suite.main()
