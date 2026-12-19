import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AppWindow, Check, ChevronRight, Command, Info, Plus, Search, Settings, Terminal } from 'lucide-react';
import type { CommandCategory, CommandDef } from './commands';
import type { ShellProfile } from './model';
import type { MenuPosition } from './TitleBar';

const FLYOUT_GROUPS: Record<Exclude<CommandCategory, 'App'>, readonly (readonly string[])[]> = {
  Tab: [
    ['tab.rename', 'nav.goToTab'],
    ['tab.next', 'tab.prev', 'tab.moveLeft', 'tab.moveRight'],
    ['tab.close', 'tab.closeOthers', 'tab.closeRight'],
  ],
  Pane: [
    ['pane.splitVertical', 'pane.splitHorizontal', 'pane.splitLeft', 'pane.splitTop', 'pane.duplicate'],
    ['pane.maximize', 'pane.balance'],
    ['pane.float', 'pane.newFloating', 'pane.rename', 'pane.moveToTab'],
    ['pane.close', 'pane.closeOthers'],
  ],
  Edit: [
    ['edit.copy', 'edit.paste', 'edit.selectAll'],
    ['edit.find', 'nav.insertPath'],
    ['edit.clear'],
  ],
  View: [
    ['nav.goToAnything', 'nav.goToFolder', 'nav.goToFavorite'],
    ['view.activity', 'view.sidebar'],
    ['view.zoomIn', 'view.zoomOut', 'view.zoomReset'],
  ],
};

type Props = {
  position: MenuPosition;
  closing: boolean;
  profiles: ShellProfile[];
  defaultProfileId: string;
  commands: CommandDef[];
  onDismiss: () => void;
  onNew: (profileId: string) => void;
  onOpenCommandPalette: () => void;
  onSettings: () => void;
  onAbout: () => void;
  onCloseWindow: () => void;
};

type BranchKind = 'shells' | CommandCategory;

type Item = {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  run?: () => void;
  branch?: BranchKind;
};

export function AppMenu({
  position,
  closing,
  profiles,
  defaultProfileId,
  commands,
  onDismiss,
  onNew,
  onOpenCommandPalette,
  onSettings,
  onAbout,
  onCloseWindow,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const branchRefs = useRef<Map<BranchKind, HTMLButtonElement>>(new Map());
  const flyoutTimer = useRef<number | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [flyout, setFlyout] = useState<{ kind: BranchKind; closing: boolean } | null>(null);
  const [flyoutPos, setFlyoutPos] = useState<{ left: number; top: number; onRight: boolean } | null>(null);
  const main = position.kind === 'main';

  const commandById = useMemo(() => new Map(commands.map((cmd) => [cmd.id, cmd])), [commands]);

  useEffect(() => {
    if (closing) return;
    if (main) search.current?.focus();
    else root.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const outside = (e: PointerEvent) => {
      const target = e.target as Element;
      if (!root.current?.contains(target) && !target.closest('[data-menu-trigger]')) onDismiss();
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [main, closing, onDismiss]);

  useEffect(() => () => window.clearTimeout(flyoutTimer.current), []);

  function openFlyout(kind: BranchKind) {
    window.clearTimeout(flyoutTimer.current);
    flyoutTimer.current = undefined;
    setFlyout({ kind, closing: false });
  }

  function closeFlyout() {
    setFlyout((prev) => {
      if (!prev || prev.closing) return prev;
      window.clearTimeout(flyoutTimer.current);
      flyoutTimer.current = window.setTimeout(() => {
        flyoutTimer.current = undefined;
        setFlyout(null);
      }, 115);
      return { ...prev, closing: true };
    });
  }

  function shellItems() {
    return profiles.map((profile) => (
      <button role="menuitem" key={profile.id} className="menu-row" onClick={() => onNew(profile.id)}>
        <Terminal />
        <span>{profile.name}</span>
        {profile.id === defaultProfileId && <Check className="default-check" aria-label="Default shell" />}
      </button>
    ));
  }

  function categoryItems(category: Exclude<CommandCategory, 'App'>) {
    const grouped = FLYOUT_GROUPS[category]
      .map((ids) => ids.map((id) => commandById.get(id)).filter((c): c is CommandDef => Boolean(c)))
      .filter((group) => group.length > 0);

    return grouped.map((group, idx) => (
      <div className="menu-group" key={idx}>
        {group.map((cmd) => (
          <button
            role="menuitem"
            key={cmd.id}
            className="menu-row"
            disabled={cmd.disabled}
            onClick={() => {
              onDismiss();
              requestAnimationFrame(() => cmd.run());
            }}
          >
            <span>{cmd.label}</span>
            {cmd.shortcut && <kbd>{cmd.shortcut}</kbd>}
          </button>
        ))}
      </div>
    ));
  }

  const groups: Item[][] = [
    [
      { label: 'New Tab', icon: <Plus />, shortcut: 'Ctrl+Shift+T', run: () => onNew(defaultProfileId) },
      { label: 'New Window', icon: <AppWindow />, shortcut: 'Ctrl+N' },
      { label: 'Open New Tab', branch: 'shells', run: () => openFlyout('shells') },
    ],
    (['Tab', 'Pane', 'Edit', 'View'] as const).map((cat) => ({
      label: cat,
      branch: cat,
      run: () => openFlyout(cat),
    })),
    [
      { label: 'Settings…', icon: <Settings />, shortcut: 'Ctrl+,', run: onSettings },
      { label: 'Command Palette…', icon: <Command />, shortcut: 'Ctrl+Shift+P', run: onOpenCommandPalette },
    ],
    [{ label: 'About CoTerm', icon: <Info />, shortcut: 'F1', run: onAbout }],
    [{ label: 'Close Window', icon: <AppWindow />, shortcut: 'Alt+F4', run: onCloseWindow }],
  ];

  const filtered = groups
    .map((group) => group.filter((item) => item.label.toLowerCase().includes(query.toLowerCase())))
    .filter((g) => g.length);

  const width = main ? 282 : 224;
  const left = Math.max(6, Math.min(position.left, window.innerWidth - width - 6));
  const activeBranchEl = flyout ? branchRefs.current.get(flyout.kind) : undefined;
  const branchBounds = activeBranchEl?.getBoundingClientRect();

  useLayoutEffect(() => {
    if (!main || !flyout || !branchBounds) {
      setFlyoutPos(null);
      return;
    }
    const el = flyoutRef.current;
    const measuredWidth = el?.offsetWidth ?? 260;
    const measuredHeight = el?.offsetHeight ?? 240;
    const onRight = left + width + measuredWidth + 10 <= window.innerWidth;
    const computedLeft = onRight
      ? left + width + 4
      : Math.max(6, left - measuredWidth - 4);
    const computedTop = Math.max(8, Math.min(branchBounds.top - 5, window.innerHeight - measuredHeight - 8));
    setFlyoutPos((prev) =>
      prev && prev.left === computedLeft && prev.top === computedTop && prev.onRight === onRight
        ? prev
        : { left: computedLeft, top: computedTop, onRight },
    );
  }, [main, flyout?.kind, left, width, branchBounds?.top]);

  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (closing) return;
    if (e.key === 'Escape' || (e.key === 'ArrowLeft' && flyout && !flyout.closing)) {
      e.preventDefault();
      e.stopPropagation();
      if (flyout && !flyout.closing) {
        const currentKind = flyout.kind;
        closeFlyout();
        branchRefs.current.get(currentKind)?.focus();
      } else {
        onDismiss();
      }
      return;
    }
    if (e.key === 'ArrowRight') {
      const focused = document.activeElement as HTMLButtonElement | null;
      const matched = Array.from(branchRefs.current.entries()).find(([, el]) => el === focused);
      if (matched) {
        e.preventDefault();
        openFlyout(matched[0]);
        requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('.flyout button:enabled')?.focus());
        return;
      }
    }
    const container =
      (document.activeElement as Element | null)?.closest('.flyout') ?? root.current?.querySelector('.menu-surface');
    const buttons = Array.from(container?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);
    if (e.key === 'Enter' && document.activeElement === search.current) {
      e.preventDefault();
      buttons[0]?.click();
    }
    if (!buttons.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + (e.key === 'ArrowDown' ? 1 : index < 0 ? 0 : -1) + buttons.length) % buttons.length].focus();
  }

  return (
    <div
      ref={root}
      className="menu-position"
      data-state={closing ? 'closing' : 'open'}
      style={{ left, top: position.top, width }}
      onKeyDown={keys}
    >
      <div
        className="menu-surface"
        role="menu"
        aria-label={main ? 'Application menu' : 'New tab shell'}
        style={{ maxHeight: `calc(100dvh - ${position.top + 8}px)` }}
      >
        {main ? (
          <>
            <label className="menu-search-field">
              <Search size={13} aria-hidden="true" />
              <input
                ref={search}
                className="menu-search"
                aria-label="Search menu"
                placeholder="Search commands…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  closeFlyout();
                }}
              />
            </label>
            {filtered.map((group, i) => (
              <div className="menu-group" key={i}>
                {group.map((item) => (
                  <button
                    key={item.label}
                    ref={(el) => {
                      if (item.branch) {
                        if (el) branchRefs.current.set(item.branch, el);
                        else branchRefs.current.delete(item.branch);
                      }
                    }}
                    className="menu-row"
                    role="menuitem"
                    disabled={!item.run}
                    aria-haspopup={item.branch && item.run ? 'menu' : undefined}
                    aria-expanded={item.branch && flyout?.kind === item.branch && !flyout.closing ? true : undefined}
                    onClick={item.run}
                    onMouseEnter={() => {
                      if (item.branch && item.run) openFlyout(item.branch);
                      else closeFlyout();
                    }}
                  >
                    {item.icon ?? <i />}
                    <span>{item.label}</span>
                    {item.shortcut ? (
                      <kbd>{item.shortcut}</kbd>
                    ) : item.branch ? (
                      <ChevronRight className="menu-chevron" />
                    ) : null}
                  </button>
                ))}
              </div>
            ))}
            {!filtered.length && <p className="empty-search">No matching commands</p>}
          </>
        ) : (
          shellItems()
        )}
      </div>
      {main && flyout && branchBounds && (
        <div
          ref={flyoutRef}
          className={`menu-surface flyout${(flyoutPos?.onRight ?? true) ? ' side-right' : ' side-left'}`}
          data-state={closing || flyout.closing ? 'closing' : 'open'}
          role="menu"
          aria-label={flyout.kind === 'shells' ? 'Open shell' : `${flyout.kind} commands`}
          onMouseEnter={() => {
            if (!closing) openFlyout(flyout.kind);
          }}
          style={{
            top: flyoutPos?.top ?? Math.max(8, Math.min(branchBounds.top - 5, window.innerHeight - 240)),
            left: flyoutPos?.left ?? left + width + 4,
            maxHeight: 'calc(100dvh - 16px)',
          }}
        >
          {flyout.kind === 'shells'
            ? shellItems()
            : flyout.kind !== 'App'
              ? categoryItems(flyout.kind)
              : null}
        </div>
      )}
    </div>
  );
}
