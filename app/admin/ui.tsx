'use client';

import { useEffect, type ReactNode } from 'react';
import { Check, CheckCircle2, Info, Loader2, TriangleAlert, X, XCircle } from 'lucide-react';
import type { ConfirmOptions } from './types';

/* -------------------------------------------------------------------------- */
/* Buttons                                                                     */
/* -------------------------------------------------------------------------- */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';

interface BtnProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: 'md' | 'sm';
  icon?: ReactNode;
  loading?: boolean;
}

export function Btn({ variant = 'secondary', size = 'md', icon, loading, children, className = '', disabled, type = 'button', ...rest }: BtnProps) {
  const classes = ['btn', `btn-${variant}`, size === 'sm' ? 'btn-sm' : '', !children ? 'btn-icon' : '', className].filter(Boolean).join(' ');
  return (
    <button {...rest} type={type} disabled={disabled || loading} className={classes}>
      {loading ? <Loader2 size={15} className="spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Chips & status                                                              */
/* -------------------------------------------------------------------------- */

export function Chip({ tone = 'muted', children }: { tone?: 'ok' | 'warn' | 'danger' | 'muted' | 'info' | 'brand'; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

/* -------------------------------------------------------------------------- */
/* Switch                                                                      */
/* -------------------------------------------------------------------------- */

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <label className={'switch' + (disabled ? ' is-disabled' : '')}>
      <input
        type="checkbox"
        role="switch"
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="track" aria-hidden="true" />
      {label ? <span className="switch-label">{label}</span> : null}
    </label>
  );
}

/* -------------------------------------------------------------------------- */
/* Empty state & alerts                                                       */
/* -------------------------------------------------------------------------- */

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">{icon}</span>
      <b>{title}</b>
      {text ? <span>{text}</span> : null}
      {action}
    </div>
  );
}

export function Alert({ kind = 'info', children }: { kind?: 'error' | 'success' | 'warn' | 'info'; children: ReactNode }) {
  const Icon = kind === 'error' ? XCircle : kind === 'success' ? CheckCircle2 : kind === 'warn' ? TriangleAlert : Info;
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

export function Modal({
  eyebrow,
  title,
  desc,
  onClose,
  children,
  footer,
  size = 'md',
  bodyClassName = '',
}: {
  eyebrow?: string;
  title: ReactNode;
  desc?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  bodyClassName?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head">
          <div className="modal-title">
            {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
            {typeof title === 'string' ? <h2>{title}</h2> : title}
            {desc ? <p>{desc}</p> : null}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </div>
        <div className={`modal-body ${bodyClassName}`.trim()}>{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Confirm dialog                                                              */
/* -------------------------------------------------------------------------- */

export function ConfirmDialog({
  options,
  onCancel,
  onConfirm,
}: {
  options: ConfirmOptions;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, onConfirm]);

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal modal-sm confirm-card" role="alertdialog" aria-modal="true" aria-label={options.title}>
        <div className="confirm-body">
          <span className={`confirm-icon${options.danger ? ' danger' : ''}`} aria-hidden="true">
            <TriangleAlert size={20} />
          </span>
          <h2>{options.title}</h2>
          <p>{options.message}</p>
        </div>
        <div className="modal-foot">
          <Btn variant="secondary" onClick={onCancel}>{options.cancelLabel || 'Cancel'}</Btn>
          <Btn variant={options.danger ? 'danger' : 'primary'} onClick={onConfirm} autoFocus>
            {options.confirmLabel || 'Confirm'}
          </Btn>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Toasts                                                                      */
/* -------------------------------------------------------------------------- */

export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

function ToastRow({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), toast.kind === 'error' ? 7000 : 4200);
    return () => clearTimeout(timer);
  }, [toast.id, toast.kind, onDismiss]);

  const Icon = toast.kind === 'success' ? CheckCircle2 : toast.kind === 'error' ? XCircle : Info;
  return (
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      <Icon size={17} aria-hidden="true" />
      <span>{toast.message}</span>
      <button type="button" onClick={() => onDismiss(toast.id)} aria-label="Dismiss notification">
        <X size={15} />
      </button>
    </div>
  );
}

export function Toasts({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <ToastRow key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Misc helpers                                                                */
/* -------------------------------------------------------------------------- */

export function CheckDot({ ok }: { ok: boolean }) {
  return (
    <span className={`check-dot ${ok ? 'ok' : 'todo'}`} aria-hidden="true">
      {ok ? <Check size={13} /> : <span />}
    </span>
  );
}

const LOCALE_TAG: Record<string, string> = { fr: 'fr-FR', en: 'en-US' };

export function fmtDate(value: string | null | undefined, locale = 'en', withTime = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(LOCALE_TAG[locale] || 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

/** Converts an ISO timestamp into the value format expected by datetime-local inputs. */
export function toLocalInput(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Converts a datetime-local input value into an ISO timestamp (or null when empty). */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
