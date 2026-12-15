'use client';

import './services.css';
import { useState } from 'react';
import { CheckCircle2, Loader2, Mail, Send } from 'lucide-react';
import { createTranslator, type Locale } from '../../lib/i18n';

export interface ContactFormProps {
  locale: Locale;
  /** Source stored with the request: 'services' under a problem/result, 'contact' on the contact page. */
  source?: 'services' | 'contact';
  problemSlug?: string;
  problemTitle?: string;
  /** Internal tool id whose result triggered the request, when applicable. */
  testTool?: string;
  /** Address or domain tested, when applicable. */
  testTarget?: string;
  /** Pre-filled message (editable). */
  defaultMessage?: string;
  /** Public contact email from the store settings, used as a mailto fallback. */
  contactEmail?: string;
}

type State = 'idle' | 'busy' | 'done' | 'error';

/**
 * "Have me solve this" form displayed under every diagnostic problem and every test result.
 * Posts to /api/contact which stores the request (Supabase contact_requests) for the admin inbox.
 */
export function ContactForm({
  locale,
  source = 'services',
  problemSlug,
  problemTitle,
  testTool,
  testTarget,
  defaultMessage = '',
  contactEmail,
}: ContactFormProps) {
  const t = createTranslator(locale);
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState('');
  const [reference, setReference] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    message: defaultMessage,
    company: '', // honeypot
  });

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === 'busy') return;
    const name = form.name.trim();
    const email = form.email.trim();
    const message = form.message.trim();
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || message.length < 10) {
      setError(t('svcContactInvalid'));
      setState('error');
      return;
    }
    setState('busy');
    setError('');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale,
          source,
          name,
          email,
          phone: form.phone.trim(),
          message,
          problemSlug,
          problemTitle,
          testTool,
          testTarget,
          company: form.company,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        setError(String(body.error || t('svcContactError')));
        setState('error');
        return;
      }
      setReference(typeof body.id === 'string' ? body.id.slice(0, 8).toUpperCase() : null);
      setState('done');
    } catch {
      setError(t('svcContactError'));
      setState('error');
    }
  };

  if (state === 'done') {
    return (
      <div className="svc-contact-done" role="status">
        <CheckCircle2 size={20} aria-hidden="true" />
        <div>
          <b>{t('svcContactSuccess')}</b>
          <span>{reference ? t('svcContactSuccessRef', { ref: reference }) : t('svcContactSuccessNoRef')}</span>
          {contactEmail && (
            <a className="svc-contact-mailto" href={`mailto:${contactEmail}?subject=${encodeURIComponent(problemTitle ?? t('svcContactSubject'))}`}>
              <Mail size={14} aria-hidden="true" /> {contactEmail}
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <form className="svc-contact-form" onSubmit={submit} noValidate>
      <div className="svc-contact-grid">
        <label className="svc-contact-field">
          <span>{t('svcContactName')}</span>
          <input className="input" name="name" autoComplete="name" required maxLength={120} value={form.name} onChange={set('name')} placeholder={t('svcContactNamePh')} />
        </label>
        <label className="svc-contact-field">
          <span>{t('svcContactEmail')}</span>
          <input className="input" type="email" name="email" autoComplete="email" required maxLength={254} value={form.email} onChange={set('email')} placeholder={t('svcContactEmailPh')} />
        </label>
        <label className="svc-contact-field">
          <span>{t('svcContactPhone')}</span>
          <input className="input" type="tel" name="phone" autoComplete="tel" maxLength={39} value={form.phone} onChange={set('phone')} placeholder={t('svcContactPhonePh')} />
        </label>
        <label className="svc-contact-field svc-contact-hp" aria-hidden="true">
          <span>Company</span>
          <input tabIndex={-1} autoComplete="off" name="company" value={form.company} onChange={set('company')} />
        </label>
      </div>
      <label className="svc-contact-field">
        <span>{t('svcContactMessage')}</span>
        <textarea className="textarea" name="message" rows={4} required minLength={10} maxLength={4000} value={form.message} onChange={set('message')} placeholder={t('svcContactMessagePh')} />
      </label>
      <div className="svc-contact-foot">
        <button type="submit" className="btn btn-primary" disabled={state === 'busy'}>
          {state === 'busy' ? <Loader2 size={16} className="svc-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
          {state === 'busy' ? t('svcContactSending') : t('svcContactSend')}
        </button>
        <span className="svc-contact-note">{t('svcContactNote')}</span>
      </div>
      {state === 'error' && error && <div className="alert alert-error" role="alert">{error}</div>}
      {contactEmail && (
        <p className="svc-contact-alt">
          {t('svcContactOrEmail')} <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
        </p>
      )}
    </form>
  );
}
