import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Command, Search } from 'lucide-react';
import type { CommandDef } from './commands';

type Props = {
  commands: CommandDef[];
  closing: boolean;
  onClose: () => void;
};

export function CommandPalette({ commands, closing, onClose }: Props) {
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const enabled = commands.filter((c) => !c.disabled);
    if (!q) return enabled;
    const terms = q.split(/\s+/);
    return enabled.filter((cmd) => {
      const hay = `${cmd.category} ${cmd.label} ${cmd.keywords ?? ''} ${cmd.shortcut ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, filtered.length]);

  function execute(cmd: CommandDef | undefined) {
    if (!cmd || cmd.disabled) return;
    onClose();
    requestAnimationFrame(() => cmd.run());
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!closing) onClose();
      return;
    }
    if (!filtered.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(filtered[selectedIndex]);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="command-palette"
      data-state={closing ? 'closing' : 'open'}
      aria-label="Command palette"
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
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            placeholder="Type a command or shortcut…"
            aria-label="Search commands"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="palette-hint">
            <Command size={11} />
          </span>
        </label>
        <div className="palette-list" ref={listRef} role="listbox">
          {filtered.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              role="option"
              aria-selected={idx === selectedIndex}
              data-active={idx === selectedIndex ? 'true' : undefined}
              className={`palette-item${idx === selectedIndex ? ' selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={() => execute(cmd)}
            >
              <span className="palette-category">{cmd.category}</span>
              <span className="palette-label">{cmd.label}</span>
              {cmd.shortcut && <kbd>{cmd.shortcut}</kbd>}
            </button>
          ))}
          {!filtered.length && <p className="empty-search">No matching commands</p>}
        </div>
      </div>
    </dialog>
  );
}
