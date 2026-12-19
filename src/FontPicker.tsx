import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cleanFontName, quoteFontFamily, type SystemFont } from './fonts';

type FontPickerMode = 'terminal-primary' | 'terminal-cjk' | 'ui';

type Props = {
  id: string;
  label: string;
  mode: FontPickerMode;
  value: string;
  placeholder: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  fonts: readonly SystemFont[];
  loading?: boolean;
  onChange: (family: string) => void;
};

export function FontPicker({
  id,
  label,
  mode,
  value,
  placeholder,
  allowEmpty = false,
  emptyLabel = 'System default',
  fonts,
  loading = false,
  onChange,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [filterStrict, setFilterStrict] = useState(mode !== 'ui');
  const [highlightIndex, setHighlightIndex] = useState(0);

  // Sync displayed text when external value changes while closed.
  useEffect(() => {
    if (!open) setQuery(value);
  }, [value, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery(value);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, value]);

  const trimmedQuery = cleanFontName(query);
  const queryLower = trimmedQuery.toLowerCase();
  const isSearching = open && trimmedQuery.length > 0 && trimmedQuery.toLowerCase() !== value.toLowerCase();

  const filteredFonts = useMemo(() => {
    let list = [...fonts];
    if (filterStrict && !isSearching) {
      if (mode === 'terminal-primary') {
        list = list.filter((f) => f.monospace);
      } else if (mode === 'terminal-cjk') {
        list = list.filter((f) => f.supportsCjk);
      }
    } else if (filterStrict && isSearching) {
      if (mode === 'terminal-primary') {
        const monoMatches = list.filter((f) => f.monospace && f.family.toLowerCase().includes(queryLower));
        // If strict monospace filter has matches, show them; otherwise fall back to searching all fonts so typing any font works smoothly.
        list = monoMatches.length
          ? monoMatches
          : list.filter((f) => f.family.toLowerCase().includes(queryLower));
      } else if (mode === 'terminal-cjk') {
        const cjkMatches = list.filter((f) => f.supportsCjk && f.family.toLowerCase().includes(queryLower));
        list = cjkMatches.length
          ? cjkMatches
          : list.filter((f) => f.family.toLowerCase().includes(queryLower));
      } else {
        list = list.filter((f) => f.family.toLowerCase().includes(queryLower));
      }
    } else if (isSearching) {
      list = list.filter((f) => f.family.toLowerCase().includes(queryLower));
    }

    if (mode === 'terminal-cjk') {
      list.sort((a, b) => {
        if (a.supportsCjk !== b.supportsCjk) return a.supportsCjk ? -1 : 1;
        if (a.monospace !== b.monospace) return a.monospace ? -1 : 1;
        return a.family.toLowerCase().localeCompare(b.family.toLowerCase());
      });
    } else if (mode === 'terminal-primary') {
      list.sort((a, b) => {
        if (a.monospace !== b.monospace) return a.monospace ? -1 : 1;
        return a.family.toLowerCase().localeCompare(b.family.toLowerCase());
      });
    }

    return list;
  }, [fonts, filterStrict, isSearching, mode, queryLower]);

  type OptionItem =
    | { kind: 'empty'; key: string; label: string; value: string }
    | { kind: 'custom'; key: string; label: string; value: string }
    | { kind: 'font'; key: string; font: SystemFont; value: string };

  const options = useMemo<OptionItem[]>(() => {
    const items: OptionItem[] = [];
    if (allowEmpty && (!isSearching || emptyLabel.toLowerCase().includes(queryLower))) {
      items.push({ kind: 'empty', key: '__empty__', label: emptyLabel, value: '' });
    }
    const exactMatch = trimmedQuery
      ? fonts.some((f) => f.family.toLowerCase() === queryLower)
      : true;
    if (trimmedQuery && !exactMatch) {
      items.push({
        kind: 'custom',
        key: `__custom__:${trimmedQuery}`,
        label: `Use "${trimmedQuery}"`,
        value: trimmedQuery,
      });
    }
    for (const font of filteredFonts.slice(0, 120)) {
      items.push({ kind: 'font', key: font.family, font, value: font.family });
    }
    return items;
  }, [allowEmpty, emptyLabel, filteredFonts, fonts, isSearching, queryLower, trimmedQuery]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, filterStrict, open]);

  function commit(nextValue: string) {
    const cleaned = cleanFontName(nextValue);
    if (!cleaned && !allowEmpty) {
      setQuery(value);
      setOpen(false);
      return;
    }
    onChange(cleaned);
    setQuery(cleaned);
    setOpen(false);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightIndex((i) => (options.length ? (i + 1) % options.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightIndex((i) => (options.length ? (i - 1 + options.length) % options.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (open && options[highlightIndex]) {
        commit(options[highlightIndex].value);
      } else {
        commit(query);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setQuery(value);
      }
    }
  }

  const filterChipLabel =
    mode === 'terminal-primary'
      ? filterStrict
        ? 'Monospace only'
        : 'All fonts'
      : mode === 'terminal-cjk'
        ? filterStrict
          ? 'CJK fonts'
          : 'All fonts'
        : null;

  return (
    <div className="font-picker" ref={wrapRef}>
      <div className={`font-picker-control${open ? ' open' : ''}`}>
        <Search size={13} className="font-picker-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={`${id}-listbox`}
          aria-autocomplete="list"
          placeholder={placeholder}
          value={query}
          onFocus={() => {
            setOpen(true);
            requestAnimationFrame(() => inputRef.current?.select());
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {allowEmpty && value && (
          <button
            type="button"
            className="font-picker-clear"
            aria-label={`Clear ${label}`}
            title="Reset to system default"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => commit('')}
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          className="font-picker-chevron"
          aria-label={`Toggle ${label} list`}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open) {
              setOpen(false);
              setQuery(value);
            } else {
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
        >
          <ChevronDown size={13} />
        </button>
      </div>

      {open && (
        <div className="font-picker-popover" id={`${id}-listbox`} role="listbox" aria-label={label}>
          {filterChipLabel && (
            <div className="font-picker-toolbar">
              <span className="font-picker-count">
                {loading ? 'Scanning fonts…' : `${filteredFonts.length} installed`}
              </span>
              <button
                type="button"
                className={`font-picker-filter-chip${filterStrict ? ' active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setFilterStrict((v) => !v)}
              >
                {filterChipLabel}
              </button>
            </div>
          )}

          <div className="font-picker-list">
            {options.length === 0 ? (
              <div className="font-picker-empty">No matching installed fonts. Press Enter to use custom name.</div>
            ) : (
              options.map((item, idx) => {
                const selected = item.value.toLowerCase() === value.toLowerCase();
                const highlighted = idx === highlightIndex;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`font-picker-option${highlighted ? ' highlighted' : ''}${selected ? ' selected' : ''}`}
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commit(item.value)}
                  >
                    <span
                      className="font-picker-option-name"
                      style={
                        item.kind === 'font'
                          ? { fontFamily: `${quoteFontFamily(item.font.family)}, sans-serif` }
                          : undefined
                      }
                    >
                      {item.kind === 'font' ? item.font.family : item.label}
                    </span>
                    <span className="font-picker-option-meta">
                      {item.kind === 'font' && item.font.monospace && <span className="font-tag">Mono</span>}
                      {item.kind === 'font' && item.font.supportsCjk && <span className="font-tag">CJK</span>}
                      {selected && <Check size={13} className="font-check" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
