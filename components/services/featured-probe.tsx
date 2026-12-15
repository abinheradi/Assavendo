'use client';

import './services.css';
import { createTranslator, type Locale } from '../../lib/i18n';
import { Probe, type ProbeContext, type Translate } from './diagnostic-kit';

const PUBLIC_CTX: ProbeContext = {
  slug: 'public-quick',
  tools: ['site-check', 'links', 'dns', 'domain', 'schema', 'images', 'assets', 'hosting', 'blacklist', 'archive', 'pagespeed'],
};

/** Quick diagnostic widget displayed on the public services page (no problem selected yet). */
export function FeaturedProbe({ locale }: { locale: Locale }) {
  const t: Translate = createTranslator(locale);
  return (
    <div id="diagnostic" className="svc-featured">
      <div className="svc-featured-copy">
        <p className="svc-eyebrow">{t('svcQuickEyebrow')}</p>
        <h2 className="display">{t('svcQuickTitle')}</h2>
        <p className="lede">{t('svcQuickText')}</p>
      </div>
      <Probe ctx={PUBLIC_CTX} locale={locale} t={t} initialTool="site-check" />
    </div>
  );
}
