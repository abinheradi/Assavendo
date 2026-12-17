'use client';

import './services.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronUp, Search } from 'lucide-react';
import { DOMAINS, domainById } from '../../lib/services/domains';
import type { ProblemEntry, ProblemIndexItem } from '../../lib/services/types';
import { createTranslator, type Locale } from '../../lib/i18n';
import { ProblemCard, Probe, type ProbeContext, type Translate } from './diagnostic-kit';

/** Scrolls to a position instantly, even with `html { scroll-behavior: smooth }`. */
function scrollToTop(anchor?: HTMLElement | null) {
  const behavior = 'instant' as ScrollBehavior;
  if (anchor) {
    const header = 72;
    const top = anchor.getBoundingClientRect().top + window.scrollY - header;
    window.scrollTo({ top: Math.max(0, top), behavior });
    return;
  }
  window.scrollTo({ top: 0, behavior });
}

export function ServicesExplorer({
  index,
  focusSlug,
  locale,
  contactEmail,
}: {
  index: ProblemIndexItem[];
  focusSlug?: string;
  locale: Locale;
  contactEmail?: string;
}) {
  const t: Translate = createTranslator(locale);
  const [domain, setDomain] = useState<string>('');
  const [query, setQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(focusSlug ?? null);
  const [expanded, setExpanded] = useState(false);
  const [probe, setProbe] = useState<ProbeContext | null>(null);
  const [detail, setDetail] = useState<ProblemEntry | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);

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

  /* The open problem lives in the URL (?focus=slug): a refresh keeps it and the
     browser Back button returns to the previous problem instead of the home page. */
  const syncUrl = useCallback((slug: string | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (slug) url.searchParams.set('focus', slug);
    else url.searchParams.delete('focus');
    window.history.pushState({ focus: slug }, '', url.toString());
  }, []);

  useEffect(() => {
    const onPop = () => {
      const slug = new URLSearchParams(window.location.search).get('focus');
      setSelectedSlug(slug || null);
      setProbe(null);
      setDetail(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  /** Opens a problem: resets any running test and jumps to the TOP of the problem. */
  const open = (slug: string) => {
    setSelectedSlug(slug);
    syncUrl(slug);
    setProbe(null);
    setExpanded(false);
    setDetail(null);
    // Wait for the detail panel to render, then land on its heading (explanation first).
    requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToTop(rootRef.current));
    });
  };

  /** Runs a test for the open problem: jumps to the test panel so its result is visible. */
  const startProbe = useCallback((ctx: ProbeContext) => {
    setProbe(ctx);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (probeRef.current) scrollToTop(probeRef.current);
      });
    });
  }, []);

  /** Back to the list of problems: restore the top of the explorer. */
  const back = () => {
    setSelectedSlug(null);
    syncUrl(null);
    setDetail(null);
    setProbe(null);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToTop(rootRef.current));
    });
  };

  if (selectedSlug) {
    return (
      <div className="svc-focus" ref={rootRef}>
        <button type="button" className="btn btn-ghost btn-sm svc-back" onClick={back}>
          ← {t('svcBack')}
        </button>
        {detailLoading && !detail && <div className="svc-skeleton" aria-busy="true" aria-label={t('loading')} />}
        {detail && (
          <>
            <ProblemCard problem={detail} locale={locale} t={t} onProbe={startProbe} onClose={back} contactEmail={contactEmail} />
            {probe && (
              <div className="svc-focus-probe" ref={probeRef}>
                <Probe key={`${probe.slug}-${probe.tools.join('-')}`} ctx={probe} locale={locale} t={t} onClose={() => setProbe(null)} />
              </div>
            )}
          </>
        )}
        {!detailLoading && !detail && <div className="alert alert-error">{t('svcErrGeneric')}</div>}
      </div>
    );
  }

  return (
    <div className="svc-explorer" ref={rootRef}>
      <div className="svc-domain-grid" role="group" aria-label={t('svcDomainsLabel')}>
        {DOMAINS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`svc-domain-card ${domain === d.id ? 'active' : ''}`}
            onClick={() => {
              setDomain(domain === d.id ? '' : d.id);
              setExpanded(false);
              requestAnimationFrame(() => scrollToTop(rootRef.current));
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

      <button type="button" className="svc-to-top" onClick={() => scrollToTop(null)} aria-label={locale === 'fr' ? 'Revenir en haut' : 'Back to top'}>
        <ChevronUp size={17} aria-hidden="true" />
      </button>
    </div>
  );
}
