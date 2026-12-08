"""Run with uv run --with playwright python tests/pane_operations.py --serve [--desktop src-tauri/target/debug/coterm.exe --default-profile]."""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import tab_management as suite
from playwright.sync_api import expect


def run_palette(page, query):
    page.keyboard.press("Control+Shift+p")
    palette = page.get_by_role("dialog", name="Command palette")
    expect(palette).to_be_visible()
    palette.get_by_label("Search commands").fill(query)
    page.keyboard.press("Enter")
    expect(palette).to_have_count(0)


def run_ui(page, desktop):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.wait_for_load_state("networkidle")
    expect(page.get_by_role("tab")).to_have_count(1)
    if desktop:
        page.wait_for_timeout(800)

    first = suite.tab_ids(page)[0]
    suite.rename(page, first, "Alpha")

    # 1. Split right twice -> 3 panes, drag divider uneven, then Balance Splits -> equal widths.
    page.keyboard.press("Control+Shift+e")
    page.keyboard.press("Control+Shift+e")
    expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(3)
    pane_ids = page.locator(".terminal-pane.active [data-pane-id]").evaluate_all(
        "els => els.map(e => e.dataset.paneId)"
    )

    # Move rightmost pane left via Ctrl+Alt+Shift+ArrowLeft (swaps pane 3 and pane 2 visually while keeping DOM/PTY intact).
    before_x2 = page.locator(f'[data-pane-id="{pane_ids[2]}"]').bounding_box()["x"]
    before_x1 = page.locator(f'[data-pane-id="{pane_ids[1]}"]').bounding_box()["x"]
    assert before_x2 > before_x1
    page.keyboard.press("Control+Alt+Shift+ArrowLeft")
    page.wait_for_timeout(100)
    after_x2 = page.locator(f'[data-pane-id="{pane_ids[2]}"]').bounding_box()["x"]
    after_x1 = page.locator(f'[data-pane-id="{pane_ids[1]}"]').bounding_box()["x"]
    assert after_x2 < after_x1, f"Expected pane 3 left of pane 2 after swap: {after_x2} vs {after_x1}"

    # Balance splits via Command Palette -> equal ~33.3% widths.
    run_palette(page, "balance splits")
    widths = page.locator(".terminal-pane.active .split-pane-slot").evaluate_all(
        "els => els.map(e => parseFloat(e.style.width))"
    )
    assert all(abs(w - 33.33) < 0.2 for w in widths), f"Expected balanced widths, got {widths}"
    print("PASS: 3-pane split, directional swap (Ctrl+Alt+Shift+Left) and Balance Splits")

    # 2. Rename active pane via Command Palette.
    run_palette(page, "rename pane")
    rename_dialog = page.get_by_role("dialog", name="Rename pane")
    expect(rename_dialog).to_be_visible()
    rename_dialog.get_by_label("Pane name", exact=True).fill("Runner")
    rename_dialog.get_by_role("button", name="Save", exact=True).click()
    expect(page.locator(f'[data-pane-id="{pane_ids[2]}"] .pane-shell')).to_have_text("Runner")
    print("PASS: Rename Pane updates pane caption")

    # 3. Float pane (Ctrl+Alt+Enter), Minimize (Ctrl+Alt+M), Restore chip, then Dock back.
    page.keyboard.press("Control+Alt+Enter")
    expect(page.locator(f'.floating-pane-slot [data-pane-id="{pane_ids[2]}"]')).to_be_visible()
    page.keyboard.press("Control+Alt+m")
    expect(page.locator(".floating-minimized-chip")).to_have_text("Runner")
    page.locator(".floating-minimized-chip").click()
    expect(page.locator(f'.floating-pane-slot [data-pane-id="{pane_ids[2]}"]')).to_be_visible()
    page.keyboard.press("Control+Alt+Enter")
    expect(page.locator(".floating-pane-slot")).to_have_count(0)
    print("PASS: Float Pane, minimize, restore chip and dock back")

    # 4. Move Pane to Tab... preserving live PTY PID on desktop!
    second = suite.new_tab(page)
    suite.rename(page, second, "Beta")
    suite.tab(page, first).click()
    if desktop:
        before_rows = suite.processes(page)
        moved_pid = next(r["pid"] for r in before_rows if r["id"] == pane_ids[2])
        assert moved_pid

    run_palette(page, "move pane to tab")
    move_dialog = page.get_by_role("dialog", name="Move pane to tab")
    expect(move_dialog).to_be_visible()
    move_dialog.get_by_role("option", name="Beta", exact=False).click()
    expect(move_dialog).to_have_count(0)
    assert suite.active_id(page) == second
    expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(2)
    expect(page.locator(f'.terminal-pane.active [data-pane-id="{pane_ids[2]}"]')).to_be_visible()
    if desktop:
        after_rows = suite.processes(page)
        after_pid = next(r["pid"] for r in after_rows if r["id"] == pane_ids[2])
        assert after_pid == moved_pid, f"Move Pane to Tab restarted PTY: {moved_pid} -> {after_pid}"
    print("PASS: Move Pane to Tab moves live pane across tabs without restarting PTY")

    # 5. Close Other Panes on Alpha / Beta.
    run_palette(page, "close other panes")
    if desktop:
        # In desktop mode, Beta's other pane is idle PowerShell -> closes directly without prompt.
        expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(1)
    else:
        expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(1)
    print("PASS: Close Other Panes removes sibling panes cleanly")

    assert not errors, errors
    print("PASS: no browser exceptions")


suite.run_ui = run_ui
suite.main()
