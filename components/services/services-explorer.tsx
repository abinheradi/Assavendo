'use client';

import './services.css';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { DOMAINS, domainById } from '../../lib/services/domains';
import type { ProblemEntry, ProblemIndexItem } from '../../lib/services/types';
import { createTranslator, type Locale } from '../../lib/i18n';
import { ProblemCard, Probe, type ProbeContext, type Translate } from './diagnostic-kit';

export function ServicesExplorer({
  index,
  focusSlug,
  locale,
}: {
  index: ProblemIndexItem[];
  focusSlug?: string;
  locale: Locale;
}) {
  const t: Translate = createTranslator(locale);
  const [domain, setDomain] = useState<string>('');
  const [query, setQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(focusSlug ?? null);
  const [expanded, setExpanded] = useState(false);
  const [probe, setProbe] = useState<ProbeContext | null>(null);
  const [detail, setDetail] = useState<ProblemEntry | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    if (!selectedSlug) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    fetch(`/api/services/${encodeURIComponent(selectedSlug)}?locale=${locale}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        setDetail((body.problem as ProblemEntry) ?? null);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSlug, locale]);

  const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const filtered = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter((w) => w.length > 1);
    return index.filter((item) => {
      if (domain && item.domain !== domain) return false;
      if (!words.length) return true;
      const hay = normalize(`${item.title} ${item.keywords.join(' ')} ${item.excerpt}`);
      return words.every((w) => hay.includes(w));
    });
  }, [index, domain, query]);

  const visible = expanded ? filtered : filtered.slice(0, 12);

  const open = (slug: string) => {
    setSelectedSlug(slug);
    setProbe(null);
    setExpanded(false);
  };

  if (selectedSlug) {
    return (
      <div className="svc-focus">
        <button
          type="button"
          className="btn btn-ghost btn-sm svc-back"
          onClick={() => {
            setSelectedSlug(null);
            setDetail(null);
            setProbe(null);
          }}
        >
          ← {t('svcBack')}
        </button>
        {detailLoading && !detail && <div className="svc-skeleton" aria-busy="true" aria-label={t('loading')} />}
        {detail && (
          <>
            <ProblemCard problem={detail} locale={locale} t={t} onProbe={(ctx) => setProbe(ctx)} />
            {probe && (
              <div className="svc-focus-probe">
                <Probe ctx={probe} locale={locale} t={t} onClose={() => setProbe(null)} />
              </div>
            )}
          </>
        )}
        {!detailLoading && !detail && <div className="alert alert-error">{t('svcErrGeneric')}</div>}
      </div>
    );
  }

  return (
    <div className="svc-explorer">
      <div className="svc-domain-grid" role="group" aria-label={t('svcDomainsLabel')}>
        {DOMAINS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`svc-domain-card ${domain === d.id ? 'active' : ''}`}
            onClick={() => {
              setDomain(domain === d.id ? '' : d.id);
              setExpanded(false);
            }}
            aria-pressed={domain === d.id}
          >
            <strong>{d.name[locale]}</strong>
            <span>{d.blurb[locale]}</span>
          </button>
        ))}
      </div>

      <div className="svc-search-row">
        <div className="svc-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setExpanded(false);
            }}
            placeholder={t('svcSearchPlaceholder')}
            aria-label={t('svcSearchLabel')}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="svc-empty">
          <p>{t('svcNoResult')}</p>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              setQuery('');
              setDomain('');
            }}
          >
            {t('svcReset')}
          </button>
        </div>
      ) : (
        <>
          <div className="svc-list">
            {visible.map((item) => (
              <button key={item.slug} type="button" className="svc-item" onClick={() => open(item.slug)}>
                <span className="svc-item-domain">{domainById(item.domain)?.name[locale]}</span>
                <strong>{item.title}</strong>
                <span className="svc-item-excerpt">{item.excerpt}</span>
                <span className="svc-item-go">{t('svcSee')} <ArrowRight size={14} aria-hidden="true" /></span>
              </button>
            ))}
          </div>
          {!expanded && filtered.length > visible.length && (
            <div className="svc-more">
              <button type="button" className="btn btn-outline" onClick={() => setExpanded(true)}>{t('svcMore')}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
