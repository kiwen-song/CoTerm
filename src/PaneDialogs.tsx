import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Layers } from 'lucide-react';
import { panePath, tabLabel, type DesktopInfo, type PaneState, type TabState } from './model';

type RenamePaneProps = {
  name: string;
  onCancel: () => void;
  onSave: (name: string) => void;
};

export function RenamePaneDialog({ name, onCancel, onSave }: RenamePaneProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSave(value.trim());
  }

  return (
    <dialog
      ref={dialogRef}
      className="paste-dialog tab-rename-dialog"
      aria-label="Rename pane"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onCancel();
      }}
    >
      <form className="paste-content" onSubmit={submit}>
        <div className="tab-dialog-header">
          <h2>Rename pane</h2>
          <p>Leave blank to restore the default shell title.</p>
        </div>
        <label className="tab-rename-field">
          <span className="sr-only">Pane name</span>
          <input
            ref={inputRef}
            value={value}
            maxLength={80}
            placeholder="Pane name"
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <div className="paste-actions">
          <button type="button" className="secondary-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary-button">
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}

type MovePaneProps = {
  tabs: TabState[];
  panes: Record<string, PaneState>;
  sourceTabId: string;
  closingTabs: Set<string>;
  desktop?: DesktopInfo;
  closing: boolean;
  onSelectTab: (targetTabId: string) => void;
  onClose: () => void;
};

export function MovePaneModal({
  tabs,
  panes,
  sourceTabId,
  closingTabs,
  desktop,
  closing,
  onSelectTab,
  onClose,
}: MovePaneProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    inputRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const candidates = useMemo(() => {
    const live = tabs.filter((t) => !closingTabs.has(t.id));
    const q = query.trim().toLowerCase();
    return live
      .map((tab, idx) => {
        if (tab.id === sourceTabId) return null;
        const label = tabLabel(tab, panes, desktop);
        const activePane = panes[tab.activePaneId];
        const path = activePane ? panePath(activePane, desktop) : '';
        return { tab, label, path, indexLabel: `Tab ${idx + 1}` };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .filter((item) => {
        if (!q) return true;
        return `${item.label} ${item.path} ${item.indexLabel}`.toLowerCase().includes(q);
      });
  }, [tabs, panes, sourceTabId, closingTabs, desktop, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, candidates.length]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, candidates.length]);

  function pick(idx: number) {
    const item = candidates[idx];
    if (!item) return;
    onClose();
    requestAnimationFrame(() => onSelectTab(item.tab.id));
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!closing) onClose();
      return;
    }
    if (!candidates.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (i + 1) % candidates.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (i - 1 + candidates.length) % candidates.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(selectedIndex);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="command-palette activity-modal"
      data-state={closing ? 'closing' : 'open'}
      aria-label="Move pane to tab"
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
          <Layers size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            placeholder="Move pane to tab..."
            aria-label="Search target tab"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="palette-list activity-modal-list" ref={listRef} role="listbox">
          {candidates.map((item, idx) => (
            <button
              key={item.tab.id}
              type="button"
              role="option"
              aria-selected={idx === selectedIndex}
              data-active={idx === selectedIndex ? 'true' : undefined}
              className={`palette-item move-pane-item${idx === selectedIndex ? ' selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={() => pick(idx)}
            >
              <span className="palette-label">{item.label}</span>
              <span className="activity-row-meta">{item.indexLabel}</span>
            </button>
          ))}
          {!candidates.length && <p className="activity-empty-state">No other tabs</p>}
        </div>
      </div>
    </dialog>
  );
}
