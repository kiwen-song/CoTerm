# UI Design Direction

- **Aesthetic**: Neutral dark precision desktop style (macOS Dark Mode + Vercel Geist + Linear restraint).
- **Color Temperature**: Strictly neutral, zero-saturation charcoal grays (`#0b0d10` canvas, `#121314` chrome, `#181a1d`–`#1b1c1d` elevated surfaces). Never use blue-tinted slate/navy grays.
- **Hierarchy**: Separate panels and rows with subtle luminance steps and crisp `1px` neutral borders (`rgba(255,255,255,0.08)`–`0.12`). Avoid heavy drop shadows, neon glows, and decorative gradients.
- **Color Discipline**: Monochrome by default. Use high-contrast white (`#ffffff` bg / dark text) for primary CTAs, muted neutral gray for secondary actions, and reserve accent color (`#2f6feb` / semantic status dots) strictly for active toggles, links, and agent states.
- **Layout & Density**: Clean, keyboard-first, generous breathing room around content without wrapping every section in nested rounded cards. Choose layout structures freely based on the task.

## Workspace lifecycle

CoTerm is a local Windows terminal with Rex as an interaction reference. Every launch creates one new tab with one terminal, using the saved default shell. Tab names, order, layouts and terminal history belong to the current run and are not restored. Font, theme, shell and appearance preferences remain saved. There is no independent background server.

## Tab management

- A tab can have an optional custom name, up to 80 characters. Double-click its label, use its context menu, or press Ctrl+Shift+R to rename it. Save trims surrounding whitespace; an empty name restores the generated shell label. Escape cancels. Rename never restarts a terminal.
- Drag a tab before or after another tab to reorder it. Show a narrow insertion marker. Ctrl+Shift+PageUp and Ctrl+Shift+PageDown move the active tab one place. Reordering retains the active tab, pane IDs, running processes and output.
- Right-click a tab or press Shift+F10 while its label has focus to open its context menu. Actions target that tab, including when it is inactive. Offer rename, move left/right, close, close others and close tabs to the right. Disable actions that have no target. Arrow keys navigate; Escape dismisses.
- Closing the active tab selects the next surviving tab on the right, then the nearest surviving tab on the left. Closing the last tab exits the desktop app.

## Closing terminals

Tab, pane, bulk-close, menu, keyboard and native window-close requests share one guard. Inspect the targeted terminals before removing them. A running child process requires confirmation. A PowerShell command is also considered running between command submission and the next prompt, including built-in commands that have no child process. An exited terminal or a confirmed idle PowerShell prompt closes directly.

Other shells without prompt integration, and failed process inspections, require confirmation while their terminal is alive. The dialog identifies affected terminals and processes when known. Cancel is focused by default; Enter on Cancel or Escape cancels. Cancellation preserves all targeted terminals. Confirm closes only the requested tabs/pane, or the whole window. Successful shell exit cleans up its pane without asking for confirmation.

## Activity & sidebar

Ctrl+. or the header Eye button toggles Activity: when the left sidebar (Ctrl+/) is closed, it opens the floating `View Activity…` picker modal; when the sidebar is open, it toggles the sidebar between Tabs and Activity views. Activity groups reporting panes by `Blocked`, `Failed`, `Working`, and `Done` (supporting `OSC 7501`, `OSC 133`, terminal bell alerts, and live child processes), and shows `No processes are reporting activity` when idle. Selecting an item focuses its tab and pane and clears its unread marker.

## Pane layout & floating panes

Panes support four-way splitting (`Split Right`, `Split Down`, `Split Left`, `Split Top`), directional swapping (`Ctrl+Alt+Shift+Arrows`), `Balance Splits` (equalizing sibling spans per axis), `Rename Pane…`, `Close Other Panes`, `Move Pane to Tab…` (keeping the live PTY intact), and floating/docking (`Ctrl+Alt+Enter`, draggable & resizable overlay with minimize/restore via `Ctrl+Alt+M` / `Ctrl+Alt+Shift+Enter`).

## Quick navigation

`Ctrl+P` opens `Go To Anything…` (tabs, panes, favorite folders, and subdirectories), `Ctrl+Shift+G` opens `Go to Folder…`, `Ctrl+Shift+I` opens `Insert Path…`, `Ctrl+G` opens `Go to Favorite…` (persisted in preferences), and `Ctrl+Alt+Shift+[` / `]` navigates pane focus history back and forward.

## Implementation ownership

`App` owns workspace and close-request state. `workspace.ts` provides pure removal/reordering operations; `TitleBar` emits tab actions and owns only drag feedback. `TabContextMenu` and `TabDialogs` display actions without managing terminals. The existing in-process PTY registry owns shells; `terminal_processes` inspects their Windows process descendants only when a close is requested. The terminal controller tracks prompt state. Approved window closure uses Tauri's destroy operation, so it cannot re-enter the native close guard.

## Verification

- `npm run build` validates TypeScript and the frontend bundle.
- `cargo test --locked --manifest-path src-tauri/Cargo.toml` includes a live Windows child-process inspection test.
- `tests/tab_management.py` exercises rename, reorder, context-menu targeting and fresh workspace behavior in a headless browser. Its desktop mode connects Playwright to an isolated WebView2 profile to additionally verify running-command confirmation, cancellation, bulk-close and native window-close behavior.

Run the browser checks with `uv run --with playwright python tests/tab_management.py --serve`. After `cargo build --locked --manifest-path src-tauri/Cargo.toml`, run native checks with `uv run --with playwright python tests/tab_management.py --serve --desktop src-tauri/target/debug/coterm.exe --default-profile` if this Windows installation refuses isolated WebView2 profiles. Native checks require PowerShell as the default shell and Node.js on PATH; they leave saved preferences intact. Debug builds honor `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` explicitly so the test can connect locally. Release builds do not enable this test connection.

Build the standalone Windows executable with `npm run tauri -- build --no-bundle`. Tauri enables its custom protocol and embeds the frontend assets. A plain `cargo build --release` still uses the development URL and is not a standalone application.
