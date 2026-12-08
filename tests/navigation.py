"""Run with uv run --with playwright python tests/navigation.py --serve [--desktop src-tauri/target/debug/coterm.exe --default-profile]."""

import os
import shutil
import sys
import tempfile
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


def expect_terminal_focused(page):
    page.wait_for_function(
        "() => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.classList.contains('xterm-helper-textarea')",
        timeout=5000,
    )


def close_tab(page, label, expected_remaining):
    page.get_by_role("button", name=f"Close {label} tab").click()
    page.wait_for_timeout(200)
    confirm = page.get_by_role("button", name="Close and stop tasks")
    if confirm.count() > 0:
        confirm.click()
    expect(page.get_by_role("tab")).to_have_count(expected_remaining)


def run_ui(page, desktop):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.wait_for_load_state("networkidle")
    expect(page.get_by_role("tab")).to_have_count(1)
    if desktop:
        page.wait_for_timeout(800)
    original_config = page.evaluate("localStorage.getItem('coterm.config.v2')")

    try:
        first = suite.tab_ids(page)[0]
        suite.rename(page, first, "Home")
        second = suite.new_tab(page)
        suite.rename(page, second, "Docs")
        page.keyboard.press("Control+Shift+e")
        expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(2)

        # 1. Go To Anything (Ctrl+P) jumps to Home.
        page.keyboard.press("Control+p")
        goto_dialog = page.get_by_role("dialog", name="Go to anything")
        expect(goto_dialog).to_be_visible()
        expect(goto_dialog).to_contain_text("Tabs")
        expect(goto_dialog).to_contain_text("Current")
        goto_dialog.get_by_label("Go to anything").fill("Home")
        page.keyboard.press("Enter")
        expect(goto_dialog).to_have_count(0)
        assert suite.active_id(page) == first

        # 2. Navigate Back (Ctrl+Alt+Shift+[) -> Docs; Navigate Forward (Ctrl+Alt+Shift+]) -> Home.
        page.keyboard.press("Control+Alt+Shift+[")
        assert suite.active_id(page) == second
        page.keyboard.press("Control+Alt+Shift+]")
        assert suite.active_id(page) == first
        print("PASS: Go To Anything (Ctrl+P) and Navigate Back/Forward")

        # 2b. Navigate Back after closing a tab does not wedge history for subsequent tabs.
        temp_tab = suite.new_tab(page)
        suite.rename(page, temp_tab, "TempTab")
        close_tab(page, "TempTab", 2)
        assert suite.active_id(page) == second
        page.keyboard.press("Control+Alt+Shift+[")
        third = suite.new_tab(page)
        suite.rename(page, third, "ThirdTab")
        page.keyboard.press("Control+Alt+Shift+[")
        assert suite.active_id(page) == first
        close_tab(page, "ThirdTab", 2)
        print("PASS: Navigate Back remains consistent after closing tabs")

        # 2c. Floating pane regressions: Activity visibility, Ctrl+P un-minimize, and Ctrl+Shift+Z guard.
        page.get_by_role("tab", name="Docs").click()
        expect(page.locator(".terminal-pane.active [data-pane-id]")).to_have_count(2)
        # Float active pane; on desktop (live PTY), mark unread and verify View Activity includes it.
        page.keyboard.press("Control+Alt+Enter")
        expect(page.locator(".terminal-pane.active.floating-pane-slot")).to_have_count(1)
        floating_pane_id = page.locator(".terminal-pane.active.floating-pane-slot [data-pane-id]").get_attribute(
            "data-pane-id"
        )
        if desktop:
            run_palette(page, "mark pane unread")
            page.keyboard.press("Control+.")
            act_dialog = page.get_by_role("dialog", name="View activity")
            expect(act_dialog).to_be_visible()
            expect(act_dialog).to_contain_text("Docs")
            page.keyboard.press("Escape")
            expect(act_dialog).to_have_count(0)

        # Split tiled pane so there are 2 tiled panes + 1 floating pane.
        page.locator(".terminal-pane.active:not(.floating-pane-slot) .pane-toolbar").first.click(
            position={"x": 12, "y": 12}
        )
        page.keyboard.press("Control+Shift+e")
        expect(page.locator(".terminal-pane.active:not(.floating-pane-slot)")).to_have_count(2)

        # Ctrl+Shift+Z on active floating pane must be a no-op (not break Alt+Arrow on tiled splits).
        page.locator(".terminal-pane.active.floating-pane-slot .pane-toolbar").click(position={"x": 12, "y": 12})
        page.keyboard.press("Control+Shift+z")
        page.locator(".terminal-pane.active:not(.floating-pane-slot) .pane-toolbar").first.click(
            position={"x": 12, "y": 12}
        )
        focused_before = page.locator(".terminal-pane.active .terminal-pane-cell.pane-focused").get_attribute(
            "data-pane-id"
        )
        page.keyboard.press("Alt+ArrowRight")
        focused_after = page.locator(".terminal-pane.active .terminal-pane-cell.pane-focused").get_attribute(
            "data-pane-id"
        )
        assert focused_before != focused_after, f"Alt+Arrow broken after Ctrl+Shift+Z on floating pane: {focused_before}"

        # Rename floating pane, minimize it, then jump to it via Ctrl+P -> must restore (visible & not inert).
        page.locator(".terminal-pane.active.floating-pane-slot .pane-toolbar").click()
        run_palette(page, "rename pane")
        rename_dlg = page.get_by_role("dialog", name="Rename pane")
        expect(rename_dlg).to_be_visible()
        rename_dlg.get_by_label("Pane name", exact=True).fill("FloatTarget")
        rename_dlg.get_by_role("button", name="Save", exact=True).click()
        expect(rename_dlg).to_have_count(0)
        page.keyboard.press("Control+Alt+m")
        expect(page.locator(".floating-minimized-chip")).to_have_count(1)
        page.keyboard.press("Control+p")
        expect(goto_dialog).to_be_visible()
        goto_dialog.get_by_label("Go to anything").fill("FloatTarget")
        page.keyboard.press("Enter")
        expect(goto_dialog).to_have_count(0)
        expect(page.locator(".floating-minimized-chip")).to_have_count(0)
        float_slot = page.locator(f'.terminal-pane.active.floating-pane-slot:has([data-pane-id="{floating_pane_id}"])')
        expect(float_slot).to_be_visible()
        assert float_slot.get_attribute("aria-hidden") == "false"
        assert float_slot.get_attribute("inert") is None
        print("PASS: Floating pane Activity, Ctrl+Shift+Z guard, and Ctrl+P un-minimize")

        # Return to Home tab for folder/insert checks.
        page.get_by_role("tab", name="Home").click()
        assert suite.active_id(page) == first

        # 3. Favorites: Go to Favorite empty state; on desktop test Favorite Current Folder + Go to Favorite + remove.
        page.keyboard.press("Control+g")
        fav_dialog = page.get_by_role("dialog", name="Go to favorite")
        expect(fav_dialog).to_be_visible()
        if not page.evaluate("JSON.parse(localStorage.getItem('coterm.config.v2') || '{}').favorites?.length"):
            expect(fav_dialog).to_contain_text("No favorites yet")
        page.keyboard.press("Escape")
        expect(fav_dialog).to_have_count(0)

        if desktop:
            # 3b. Closing animated modals restores focus to terminal textarea.
            expect_terminal_focused(page)
            page.keyboard.press("Control+Shift+p")
            expect(page.get_by_role("dialog", name="Command palette")).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.get_by_role("dialog", name="Command palette")).to_have_count(0)
            expect_terminal_focused(page)

            page.keyboard.press("Control+p")
            expect(goto_dialog).to_be_visible()
            page.keyboard.press("Escape")
            expect(goto_dialog).to_have_count(0)
            expect_terminal_focused(page)
            print("PASS: Modal dismissal restores keyboard focus to terminal")

            run_palette(page, "favorite current folder")
            page.keyboard.press("Control+g")
            expect(fav_dialog).to_be_visible()
            expect(fav_dialog.get_by_role("option")).to_have_count(1)
            fav_dialog.locator(".nav-remove-fav").first.click()
            expect(fav_dialog).to_contain_text("No favorites yet")
            page.keyboard.press("Escape")
            expect(fav_dialog).to_have_count(0)
            print("PASS: Favorite Current Folder and Go to Favorite (Ctrl+G)")

            # 4. Go to Folder (Ctrl+Shift+G): '~', 'src-tauri\\..', Tab-complete + Enter, and direct entry.
            page.keyboard.press("Control+Shift+g")
            folder_dialog = page.get_by_role("dialog", name="Go to folder")
            expect(folder_dialog).to_be_visible()
            folder_input = folder_dialog.get_by_label("Go to folder")

            folder_input.fill("~")
            expect(folder_dialog.get_by_role("option").first).to_be_visible()
            assert "Empty folder" not in folder_dialog.inner_text()

            folder_input.fill("src-tauri\\..")
            expect(folder_dialog.get_by_role("option", name="tests", exact=False).first).to_be_visible()

            folder_input.fill("src-tauri")
            expect(folder_dialog.get_by_role("option", name="src-tauri", exact=False).first).to_be_visible()
            page.keyboard.press("Tab")
            expect(folder_dialog.get_by_role("option", name="Open src-tauri", exact=False).first).to_be_visible()
            page.keyboard.press("Enter")
            expect(folder_dialog).to_have_count(0)
            expect(page.locator(".terminal-pane.active .path")).to_have_text(str(suite.ROOT / "src-tauri"))
            expect_terminal_focused(page)
            print("PASS: Go to Folder (~, .., Tab+Enter) changes real shell CWD")

            # 5. Insert Path (Ctrl+Shift+I) safely quotes PowerShell special filenames ($HOME and parentheses).
            tmp_dir = Path(tempfile.mkdtemp(prefix="coterm-insert-"))
            try:
                dollar_file = tmp_dir / "my $HOME file.txt"
                paren_file = tmp_dir / "foo(1).txt"
                out_file = tmp_dir / "result.txt"
                dollar_file.write_text("ok", encoding="utf-8")
                paren_file.write_text("ok", encoding="utf-8")

                page.keyboard.press("Control+Shift+g")
                expect(folder_dialog).to_be_visible()
                folder_dialog.get_by_label("Go to folder").fill(str(tmp_dir) + "\\")
                expect(folder_dialog.get_by_role("option").first).to_be_visible()
                page.keyboard.press("Enter")
                expect(folder_dialog).to_have_count(0)
                expect(page.locator(".terminal-pane.active .path")).to_have_text(str(tmp_dir))
                expect_terminal_focused(page)

                page.keyboard.type("Write-Output ")
                page.keyboard.press("Control+Shift+i")
                insert_dialog = page.get_by_role("dialog", name="Insert path")
                expect(insert_dialog).to_be_visible()
                insert_dialog.get_by_label("Insert path").fill("$HOME")
                expect(insert_dialog.get_by_role("option", name="my $HOME file.txt", exact=False).first).to_be_visible()
                page.keyboard.press("Enter")
                expect(insert_dialog).to_have_count(0)
                expect_terminal_focused(page)
                page.keyboard.type(f" | Set-Content -Encoding utf8 '{out_file}'")
                page.keyboard.press("Enter")

                for _ in range(30):
                    if out_file.exists() and out_file.read_text(encoding="utf-8").strip():
                        break
                    page.wait_for_timeout(100)
                assert out_file.read_text(encoding="utf-8").strip() == "my $HOME file.txt"

                out_file.unlink()
                page.keyboard.type("Test-Path -LiteralPath ")
                page.keyboard.press("Control+Shift+i")
                expect(insert_dialog).to_be_visible()
                insert_dialog.get_by_label("Insert path").fill("foo(1).txt")
                expect(insert_dialog.get_by_role("option", name="foo(1).txt", exact=False).first).to_be_visible()
                page.keyboard.press("Enter")
                expect(insert_dialog).to_have_count(0)
                expect_terminal_focused(page)
                page.keyboard.type(f" | Set-Content -Encoding utf8 '{out_file}'")
                page.keyboard.press("Enter")

                for _ in range(30):
                    if out_file.exists() and out_file.read_text(encoding="utf-8").strip():
                        break
                    page.wait_for_timeout(100)
                assert out_file.read_text(encoding="utf-8").strip() == "True"
                print("PASS: Insert Path (Ctrl+Shift+I) safely quotes $HOME and () in PowerShell")
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

            # 6. WSL Go to Folder translates Windows path to /mnt/<drive>/... when WSL is available.
            wsl_profile_name = page.evaluate(
                """async () => {
                    const info = await window.__TAURI_INTERNALS__.invoke('desktop_info');
                    const wsl = (info.profiles || []).find(p => p.kind === 'wsl');
                    return wsl ? wsl.name : null;
                }"""
            )
            if wsl_profile_name:
                wsl_dir = Path(tempfile.mkdtemp(prefix="coterm-wsl-"))
                try:
                    page.get_by_role("button", name="Main menu").click()
                    page.get_by_role("menuitem", name="Open New Tab").click()
                    flyout = page.get_by_role("menu", name="Open shell")
                    expect(flyout).to_be_visible()
                    flyout.get_by_role("menuitem", name=wsl_profile_name, exact=True).click()
                    expect(page.get_by_role("tab")).to_have_count(3)
                    page.wait_for_timeout(1500)
                    expect_terminal_focused(page)
                    page.keyboard.press("Control+Shift+g")
                    expect(folder_dialog).to_be_visible()
                    folder_dialog.get_by_label("Go to folder").fill(str(wsl_dir) + "\\")
                    expect(folder_dialog.get_by_role("option").first).to_be_visible()
                    page.keyboard.press("Enter")
                    expect(folder_dialog).to_have_count(0)
                    expect_terminal_focused(page)
                    marker = wsl_dir / "pwd.txt"
                    wsl_marker = f"/mnt/{str(marker)[0].lower()}/{str(marker)[3:].replace(os.sep, '/')}"
                    page.keyboard.type(f"pwd > '{wsl_marker}'")
                    page.keyboard.press("Enter")
                    for _ in range(40):
                        if marker.exists() and marker.read_text(encoding="utf-8").strip():
                            break
                        page.wait_for_timeout(150)
                    got_pwd = marker.read_text(encoding="utf-8").strip()
                    expected_pwd = f"/mnt/{str(wsl_dir)[0].lower()}/{str(wsl_dir)[3:].replace(os.sep, '/')}"
                    assert got_pwd == expected_pwd, f"WSL pwd mismatch: {got_pwd} != {expected_pwd}"
                    print("PASS: WSL Go to Folder translates Windows path to /mnt/...")
                finally:
                    shutil.rmtree(wsl_dir, ignore_errors=True)

        assert not errors, errors
        print("PASS: no browser exceptions")
    finally:
        if original_config is not None:
            page.evaluate("c => localStorage.setItem('coterm.config.v2', c)", original_config)


suite.run_ui = run_ui
suite.main()
