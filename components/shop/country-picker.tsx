'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { countryName } from '../../lib/format';

/** Accent/case-insensitive comparison so "cote d'ivoire" finds "Côte d’Ivoire". */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, "'");
}

/**
 * Country picker with search: a native 249-entry select is unusable without a keyboard search,
 * so this is a combobox — type a name (or the ISO code), pick with the mouse or the arrows.
 * It keeps the role/aria wiring of a listbox and falls back to a plain text match.
 */
export function CountryPicker({
  id,
  value,
  onChange,
  countries,
  locale,
  placeholder,
  emptyLabel,
  disabled,
  autoComplete = 'country-name',
}: {
  id: string;
  value: string;
  onChange: (code: string) => void;
  countries: string[];
  locale: string;
  placeholder: string;
  emptyLabel: string;
  disabled?: boolean;
  autoComplete?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const options = useMemo(() => {
    const needle = fold(query.trim());
    const all = countries.map((code) => ({ code, name: countryName(code, locale) }));
    if (!needle) return all;
    return all.filter((option) => fold(option.name).includes(needle) || option.code.toLowerCase() === needle);
  }, [countries, locale, query]);

  const selectedName = value ? countryName(value, locale) : '';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else setQuery('');
  }, [open]);

  useEffect(() => {
    if (active > options.length - 1) setActive(0);
  }, [options.length, active]);

  const choose = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  return (
    <div className="country-picker" ref={rootRef}>
      <button
        id={id}
        type="button"
        className="input country-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={selectedName ? undefined : 'country-picker-muted'}>{selectedName || placeholder}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <div className="country-picker-panel">
          <div className="country-picker-search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-list`}
              aria-autocomplete="list"
              aria-activedescendant={options[active] ? `${id}-opt-${options[active].code}` : undefined}
              autoComplete={autoComplete}
              placeholder={placeholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, options.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const option = options[active];
                  if (option) choose(option.code);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setOpen(false);
                }
              }}
            />
          </div>
          <ul id={`${id}-list`} role="listbox" aria-label={placeholder} className="country-picker-list">
            {options.map((option, index) => (
              <li
                key={option.code}
                id={`${id}-opt-${option.code}`}
                role="option"
                aria-selected={option.code === value}
                className={`country-picker-option${index === active ? ' is-active' : ''}`}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(option.code)}
              >
                <span>{option.name}</span>
                <span className="country-picker-code">{option.code}</span>
                {option.code === value && <Check size={13} aria-hidden="true" />}
              </li>
            ))}
            {!options.length && <li className="country-picker-empty">{emptyLabel}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
