'use client';

import './services.css';
import { useState } from 'react';
import { ChevronDown, Mail, MessageSquare, ShieldCheck } from 'lucide-react';
import { createTranslator, translate, type Locale } from '../../lib/i18n';
import { ContactForm } from './contact-form';

export interface ContactSectionProps {
  locale: Locale;
  source?: 'services' | 'contact';
  problemSlug?: string;
  problemTitle?: string;
  testTool?: string;
  testToolLabel?: string;
  testTarget?: string;
  defaultMessage?: string;
  contactEmail?: string;
  /** Heading override; defaults to the "get this issue fixed" title. */
  title?: string;
  /** Forces the form open (used on the standalone contact page). */
  defaultOpen?: boolean;
  /** Shows the short summary of what is attached (problem or test result). */
  contextLabel?: string;
}

/**
 * Contact block displayed under every diagnostic problem and every test result:
 * a clear call to action that expands into the request form, with the problem / test
 * reference attached automatically so the reply can be precise.
 */
export function ContactSection({
  locale,
  source = 'services',
  problemSlug,
  problemTitle,
  testTool,
  testToolLabel,
  testTarget,
  defaultMessage,
  contactEmail,
  title,
  defaultOpen = false,
  contextLabel,
}: ContactSectionProps) {
  const t = createTranslator(locale);
  const [open, setOpen] = useState(defaultOpen);
  const heading = title ?? t('svcContactTitle');

  return (
    <section className={`svc-contact ${defaultOpen ? 'svc-contact-flat' : ''}`} aria-label={heading}>
      {!defaultOpen && (
        <button type="button" className="svc-contact-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="svc-contact-toggle-ic"><MessageSquare size={18} aria-hidden="true" /></span>
          <span className="svc-contact-toggle-copy">
            <b>{heading}</b>
            <span>{source === 'contact' ? t('svcContactPageSub') : t('svcContactSub')}</span>
          </span>
          <ChevronDown size={18} aria-hidden="true" className={`svc-contact-chev ${open ? 'open' : ''}`} />
        </button>
      )}

      {(open || defaultOpen) && (
        <div className="svc-contact-body">
          {contextLabel && (
            <p className="svc-contact-context">
              <ShieldCheck size={15} aria-hidden="true" /> {contextLabel}
            </p>
          )}
          <ContactForm
            locale={locale}
            source={source}
            problemSlug={problemSlug}
            problemTitle={problemTitle}
            testTool={testTool}
            testTarget={testTarget}
            defaultMessage={defaultMessage}
            contactEmail={contactEmail}
          />
          <p className="svc-contact-footnote">
            <Mail size={13} aria-hidden="true" /> {t('svcContactNote')}
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * Builds the pre-filled message for a problem or a test result. Kept outside the component
 * so both the diagnostic kit (client) and the contact page (server) can use it.
 */
export function buildContactDefaultMessage(locale: Locale, opts: { problemTitle?: string; testToolLabel?: string; testTarget?: string }): string {
  const te = locale === 'en' ? 'en' : 'fr';
  if (opts.problemTitle) {
    return translate(te, 'svcContactPrefill', { problem: opts.problemTitle });
  }
  if (opts.testToolLabel) {
    return translate(te, 'svcContactPrefillResult', { tool: opts.testToolLabel, target: opts.testTarget ?? '' }).replace(/\s+/g, ' ').trim();
  }
  return '';
}
