import Link from 'next/link';

/**
 * Shared layout for the error and "page not found" screens: same typography as the store,
 * one clear explanation and one obvious way forward. No stack trace reaches a customer.
 */
export function StatusScreen({
  locale,
  eyebrow,
  title,
  text,
  primaryHref,
  primaryLabel,
  secondaryHref,
  secondaryLabel,
  code,
}: {
  locale: 'fr' | 'en';
  eyebrow: string;
  title: string;
  text: string;
  primaryHref: string;
  primaryLabel: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  code?: string;
}) {
  return (
    <div className="container page-head" style={{ minHeight: '58vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="display" style={{ fontSize: 'clamp(2rem, 5vw, 3.1rem)', maxWidth: 760 }}>{title}</h1>
      <p className="lede" style={{ maxWidth: 620 }}>{text}</p>
      {code && (
        <p className="muted" style={{ fontSize: '0.82rem', marginTop: -6 }}>
          {locale === 'fr' ? 'Référence à communiquer au support : ' : 'Reference to quote to support: '}
          <code>{code}</code>
        </p>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10 }}>
        <Link href={primaryHref} className="btn btn-primary">{primaryLabel}</Link>
        {secondaryHref && secondaryLabel && (
          <Link href={secondaryHref} className="btn btn-outline">{secondaryLabel}</Link>
        )}
      </div>
    </div>
  );
}
