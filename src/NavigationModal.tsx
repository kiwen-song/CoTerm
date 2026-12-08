import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Compass, FileText, Folder, Star, Terminal, X } from 'lucide-react';
import { effectivePaneStatus } from './activity';
import { collectTabPaneIds } from './layout';
import {
  paneLabel,
  panePath,
  tabLabel,
  windowsPathToWsl,
  type DesktopInfo,
  type PaneState,
  type ProfileKind,
  type TabState,
} from './model';

export type NavModalKind = 'goto' | 'tabs' | 'folder' | 'insert' | 'favorites';

type DirEntryInfo = {
  name: string;
  path: string;
  isDir: boolean;
};

type DirectoryListing = {
  baseDir: string;
  parentDir: string | null;
  entries: DirEntryInfo[];
};

type NavItem =
  | {
      kind: 'pane';
      section: 'Tabs';
      key: string;
      tabId: string;
      paneId: string;
      label: string;
      detail: string;
      status: string;
      unread: boolean;
      isCurrent: boolean;
    }
  | {
      kind: 'folder';
      section: 'Folders' | 'Favorites' | 'Files';
      key: string;
      label: string;
      path: string;
      isDir: boolean;
      removable?: boolean;
      isCurrentTarget?: boolean;
    };

type Props = {
  kind: NavModalKind;
  closing: boolean;
  tabs: TabState[];
  panes: Record<string, PaneState>;
  activeTabId: string;
  activePaneId?: string;
  closingTabs: Set<string>;
  currentCwd?: string;
  shellKind?: ProfileKind;
  favorites: string[];
  processesByPane: Record<string, string[]>;
  desktop?: DesktopInfo;
  onJumpPane: (tabId: string, paneId: string) => void;
  onChangeDirectory: (path: string) => void;
  onInsertPath: (path: string) => void;
  onRemoveFavorite: (path: string) => void;
  onClose: () => void;
};

const PLACEHOLDERS: Record<NavModalKind, string> = {
  goto: 'Go to tab, folder or session...',
  tabs: 'Go to tab...',
  folder: 'Go to folder...',
  insert: 'Insert path...',
  favorites: 'Go to favorite...',
};

const EMPTY_TEXT: Record<NavModalKind, string> = {
  goto: 'Nothing matches',
  tabs: 'No matching tabs',
  folder: 'Empty folder',
  insert: 'Empty folder',
  favorites: 'No favorites yet',
};

const ARIA_LABELS: Record<NavModalKind, string> = {
  goto: 'Go to anything',
  tabs: 'Go to tab',
  folder: 'Go to folder',
  insert: 'Insert path',
  favorites: 'Go to favorite',
};

function formatInsertPath(fullPath: string, baseCwd?: string, shellKind: ProfileKind = 'powershell'): string {
  let formatted = fullPath;
  if (baseCwd) {
    const cleanBase = baseCwd.replace(/[\\/]+$/, '');
    const lowerFull = fullPath.toLowerCase();
    const lowerBase = cleanBase.toLowerCase();
    if (lowerFull.startsWith(lowerBase + '\\') || lowerFull.startsWith(lowerBase + '/')) {
      formatted = fullPath.slice(cleanBase.length + 1);
    }
  }
  if (shellKind === 'wsl') {
    formatted = windowsPathToWsl(formatted).replace(/\\/g, '/');
    return /[\s$()'"`&;|<>#*?[\]{}!~\\]/.test(formatted) ? `'${formatted.replace(/'/g, "'\\''")}'` : formatted;
  }
  if (shellKind === 'gitbash') {
    return /[\s$()'"`&;|<>#*?[\]{}!~]/.test(formatted) ? `'${formatted.replace(/'/g, "'\\''")}'` : formatted;
  }
  if (shellKind === 'cmd') {
    return /[\s()&|<>^,;=!%]/.test(formatted) ? `"${formatted}"` : formatted;
  }
  return /[\s$()'"`&;|<>#@,{}[\]*?~!]/.test(formatted) ? `'${formatted.replace(/'/g, "''")}'` : formatted;
}

function isExplicitDirTarget(rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return false;
  return (
    trimmed === '~' ||
    trimmed === '.' ||
    trimmed === '..' ||
    /^[A-Za-z]:$/.test(trimmed) ||
    trimmed.endsWith('\\') ||
    trimmed.endsWith('/') ||
    trimmed.endsWith('\\..') ||
    trimmed.endsWith('/..') ||
    trimmed.endsWith('\\.') ||
    trimmed.endsWith('/.')
  );
}

function extractLeafFilter(rawQuery: string): string {
  if (isExplicitDirTarget(rawQuery)) return '';
  const trimmed = rawQuery.trim();
  if (!trimmed) return '';
  const leaf = trimmed.split(/[\\/]/).pop()?.trim() ?? '';
  if (leaf === '.' || leaf === '..') return '';
  return leaf.toLowerCase();
}

function dirDisplayName(dirPath: string): string {
  const trimmed = dirPath.replace(/[\\/]+$/, '');
  if (!trimmed || /^[A-Za-z]:$/.test(trimmed)) return dirPath;
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || dirPath;
}

export function NavigationModal({
  kind,
  closing,
  tabs,
  panes,
  activeTabId,
  activePaneId,
  closingTabs,
  currentCwd,
  shellKind,
  favorites,
  processesByPane,
  desktop,
  onJumpPane,
  onChangeDirectory,
  onInsertPath,
  onRemoveFavorite,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [listing, setListing] = useState<DirectoryListing | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    inputRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (!isTauri() || (kind !== 'folder' && kind !== 'insert' && kind !== 'goto')) {
      setListing(null);
      return;
    }
    let cancelled = false;
    void invoke<DirectoryListing>('list_directory', {
      cwd: currentCwd ?? null,
      query: query || null,
      dirsOnly: kind === 'folder' || kind === 'goto',
    })
      .then((res) => {
        if (!cancelled) setListing(res);
      })
      .catch(() => {
        if (!cancelled) setListing(null);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, currentCwd, query]);

  const sections = useMemo(() => {
    const groups: { heading?: string; items: NavItem[] }[] = [];
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

    if (kind === 'goto' || kind === 'tabs') {
      const tabItems: NavItem[] = [];
      const live = tabs.filter((t) => !closingTabs.has(t.id));
      live.forEach((tab, tabIdx) => {
        const paneIds = collectTabPaneIds(tab);
        const label = tabLabel(tab, panes, desktop);
        paneIds.forEach((paneId, paneIdx) => {
          const pane = panes[paneId];
          if (!pane) return;
          const shellName = paneLabel(pane, desktop);
          const path = panePath(pane, desktop);
          const detail = paneIds.length > 1 ? `Tab ${tabIdx + 1} · ${shellName} · Pane ${paneIdx + 1}` : `Tab ${tabIdx + 1}`;
          if (terms.length) {
            const hay = `${label} ${shellName} ${path} ${detail} ${pane.title ?? ''}`.toLowerCase();
            if (!terms.every((t) => hay.includes(t))) return;
          }
          const status = effectivePaneStatus(pane.activity, processesByPane[paneId]);
          tabItems.push({
            kind: 'pane',
            section: 'Tabs',
            key: `pane:${paneId}`,
            tabId: tab.id,
            paneId,
            label,
            detail,
            status,
            unread: pane.activity.unread,
            isCurrent: tab.id === activeTabId && paneId === activePaneId,
          });
        });
      });
      if (tabItems.length) {
        groups.push({ heading: kind === 'goto' ? 'Tabs' : undefined, items: tabItems });
      }
    }

    if (kind === 'favorites' || kind === 'goto') {
      const favItems: NavItem[] = favorites
        .filter((fav) => !terms.length || terms.every((t) => fav.toLowerCase().includes(t)))
        .map((fav) => ({
          kind: 'folder',
          section: 'Favorites',
          key: `fav:${fav}`,
          label: fav,
          path: fav,
          isDir: true,
          removable: kind === 'favorites',
        }));
      if (favItems.length) {
        groups.push({ heading: kind === 'goto' ? 'Favorites' : undefined, items: favItems });
      }
    }

    if (kind === 'folder' || kind === 'insert' || (kind === 'goto' && (query.trim() || listing?.entries.length))) {
      const leafQuery = extractLeafFilter(query);
      const dirItems: NavItem[] = (listing?.entries ?? [])
        .filter((entry) => !leafQuery || entry.name.toLowerCase().includes(leafQuery))
        .slice(0, kind === 'goto' ? 12 : 120)
        .map((entry) => ({
          kind: 'folder',
          section: entry.isDir ? 'Folders' : 'Files',
          key: `fs:${entry.path}`,
          label: entry.name,
          path: entry.path,
          isDir: entry.isDir,
        }));
      if (kind === 'folder' && listing && isExplicitDirTarget(query)) {
        dirItems.unshift({
          kind: 'folder',
          section: 'Folders',
          key: `open:${listing.baseDir}`,
          label: `Open ${dirDisplayName(listing.baseDir)}`,
          path: listing.baseDir,
          isDir: true,
          isCurrentTarget: true,
        });
      }
      if (dirItems.length) {
        groups.push({ heading: kind === 'goto' ? 'Folders' : undefined, items: dirItems });
      }
    }

    const flat = groups.flatMap((g) => g.items);
    return { groups, flat };
  }, [kind, tabs, panes, closingTabs, desktop, activeTabId, activePaneId, processesByPane, favorites, listing, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, kind, sections.flat.length]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, sections.flat.length]);

  function activate(item: NavItem | undefined) {
    if (!item) {
      if (kind === 'folder' && query.trim()) {
        onClose();
        requestAnimationFrame(() => onChangeDirectory(query.trim()));
      }
      return;
    }
    onClose();
    requestAnimationFrame(() => {
      if (item.kind === 'pane') {
        onJumpPane(item.tabId, item.paneId);
      } else if (kind === 'insert') {
        onInsertPath(formatInsertPath(item.path, currentCwd, shellKind));
      } else {
        onChangeDirectory(item.path);
      }
    });
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!closing) onClose();
      return;
    }
    if (e.key === 'Tab' && (kind === 'folder' || kind === 'insert')) {
      const current = sections.flat[selectedIndex];
      if (current && current.kind === 'folder' && current.isDir && !current.isCurrentTarget) {
        e.preventDefault();
        setQuery(current.path.endsWith('\\') || current.path.endsWith('/') ? current.path : `${current.path}\\`);
      }
      return;
    }
    if (!sections.flat.length) {
      if (e.key === 'Enter' && kind === 'folder' && query.trim()) {
        e.preventDefault();
        activate(undefined);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (i + 1) % sections.flat.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (i - 1 + sections.flat.length) % sections.flat.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activate(sections.flat[selectedIndex]);
    }
  }

  const HeaderIcon = kind === 'favorites' ? Star : kind === 'folder' ? Folder : Compass;

  return (
    <dialog
      ref={dialogRef}
      className="command-palette activity-modal"
      data-state={closing ? 'closing' : 'open'}
      aria-label={ARIA_LABELS[kind]}
      onCancel={(e) => {
        e.preventDefault();
        if (!closing) onClose();
      }}
      onClick={(e) => {
        if (closing || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      <div className="palette-shell" onKeyDown={handleKeyDown}>
        <label className="palette-search">
          <HeaderIcon size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            placeholder={PLACEHOLDERS[kind]}
            aria-label={ARIA_LABELS[kind]}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="palette-list activity-modal-list" ref={listRef} role="listbox">
          {sections.groups.map((group, gIdx) => (
            <div key={group.heading ?? `g-${gIdx}`} className="activity-section">
              {group.heading && <div className="activity-section-heading">{group.heading}</div>}
              {group.items.map((item) => {
                const idx = sections.flat.indexOf(item);
                const isSelected = idx === selectedIndex;
                return (
                  <div
                    key={item.key}
                    className={`nav-row-wrap${isSelected ? ' selected' : ''}`}
                    data-active={isSelected ? 'true' : undefined}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`activity-row${isSelected ? ' selected' : ''}`}
                      onClick={() => activate(item)}
                    >
                      {item.kind === 'pane' ? (
                        <span className="icon-badge">
                          <Terminal size={13} aria-hidden="true" />
                          {(item.status === 'blocked' ||
                            item.status === 'failed' ||
                            item.status === 'working' ||
                            item.unread) && (
                            <i
                              className={`status-dot status-${item.status}${item.unread ? ' unread' : ''}`}
                              aria-hidden="true"
                            />
                          )}
                        </span>
                      ) : (
                        <span className="nav-glyph">
                          {item.section === 'Favorites' ? (
                            <Star size={14} aria-hidden="true" />
                          ) : item.isDir ? (
                            <Folder size={14} aria-hidden="true" />
                          ) : (
                            <FileText size={14} aria-hidden="true" />
                          )}
                        </span>
                      )}
                      <span className="activity-row-text">
                        <span className="activity-row-title">{item.label}</span>
                        {item.kind === 'pane' ? (
                          <span className="activity-row-meta">{item.detail}</span>
                        ) : (
                          item.path !== item.label && <span className="activity-row-meta">{item.path}</span>
                        )}
                      </span>
                      {item.kind === 'pane' && item.isCurrent && <span className="activity-row-pill">Current</span>}
                    </button>
                    {item.kind === 'folder' && item.removable && (
                      <button
                        type="button"
                        className="icon-button nav-remove-fav"
                        aria-label={`Remove ${item.path} from favorites`}
                        title="Remove favorite"
                        onClick={() => onRemoveFavorite(item.path)}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {!sections.flat.length && <p className="activity-empty-state">{EMPTY_TEXT[kind]}</p>}
        </div>
      </div>
    </dialog>
  );
}
