'use client';

import './services.css';
import Link from 'next/link';
import { useState } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, CheckCircle2, CircleAlert, Clock, ExternalLink, Loader2, MinusCircle,
  Search, ShieldCheck, Wrench, XCircle,
} from 'lucide-react';
import { INTERNAL_TOOLS, resolveExternalTools } from '../../lib/services/tools';
import { domainById } from '../../lib/services/domains';
import type {
  ArchiveReport, AssetsReport, BlacklistReport, CheckItem, DnsReport, DomainReport, HostingReport,
  ImagesReport, InternalToolId, LinksReport, PagespeedReport, PasswordReport, ProblemEntry, SchemaReport,
  SiteReport, ToolReport,
} from '../../lib/services/types';
import { countLabel } from '../../lib/i18n';
import type { Locale } from '../../lib/i18n';
import { ContactSection } from './contact-section';

export type Translate = (key: any, params?: Record<string, string | number>) => string;

export interface ProbeContext {
  slug: string;
  tools: InternalToolId[];
  /** Title of the problem that opened this probe, when any (shown in the contact block). */
  problemTitle?: string;
}

/* ------------------------------------------------------------------ */
/* Shared presentation helpers                                         */
/* ------------------------------------------------------------------ */

function ScoreRing({ value, label }: { value: number; label: string }) {
  const tone = value >= 80 ? 'ok' : value >= 50 ? 'warn' : 'bad';
  return (
    <div className={`svc-ring svc-ring-${tone}`} role="img" aria-label={`${label} ${value}/100`}>
      <span className="svc-ring-val">{value}</span>
      <span className="svc-ring-label">{label}</span>
    </div>
  );
}

function StatusIcon({ status }: { status: CheckItem['status'] }) {
  if (status === 'pass') return <CheckCircle2 size={16} className="svc-ic-pass" aria-hidden="true" />;
  if (status === 'warn') return <AlertTriangle size={16} className="svc-ic-warn" aria-hidden="true" />;
  if (status === 'fail') return <XCircle size={16} className="svc-ic-fail" aria-hidden="true" />;
  return <MinusCircle size={16} className="svc-ic-info" aria-hidden="true" />;
}

function CheckList({ checks }: { checks: CheckItem[] }) {
  return (
    <ul className="svc-checks">
      {checks.map((c) => (
        <li key={c.id} className={`svc-check svc-check-${c.status}`}>
          <StatusIcon status={c.status} />
          <div>
            <b>{c.label}</b>
            {c.detail && <span>{c.detail}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Extracts the warn/fail checks of any tool report (used for the "to fix" summary + contact prefill). */
function collectIssues(tool: InternalToolId, report: ToolReport): CheckItem[] {
  if (tool === 'site-check') {
    const r = report as SiteReport;
    return [...r.security, ...r.performance, ...r.seo, ...r.accessibility].filter((c) => c.status === 'fail' || c.status === 'warn');
  }
  if (tool === 'links') {
    const r = report as LinksReport;
    return r.links.filter((l) => !l.ok).map((l) => ({ id: l.url, label: l.url, status: 'fail' as const, detail: `HTTP ${l.status ?? '—'}` }));
  }
  if (tool === 'password') {
    const r = report as PasswordReport;
    if (r.pwned !== null && r.pwned > 0) return [{ id: 'pwned', label: 'Fuite détectée', status: 'fail', detail: `${r.pwned}` }];
    return [];
  }
  if (tool === 'pagespeed') return [];
  const withChecks = report as { checks?: CheckItem[] };
  return (withChecks.checks ?? []).filter((c) => c.status === 'fail' || c.status === 'warn');
}

/* ------------------------------------------------------------------ */
/* Problem card                                                        */
/* ------------------------------------------------------------------ */

export function ProblemCard({
  problem,
  locale,
  t,
  onProbe,
  onClose,
  contactEmail,
}: {
  problem: ProblemEntry;
  locale: Locale;
  t: Translate;
  onProbe: (ctx: ProbeContext) => void;
  onClose?: () => void;
  contactEmail?: string;
}) {
  const domain = domainById(problem.domain);
  const external = resolveExternalTools(problem.external);
  const title = problem.title[locale];
  return (
    <article className="svc-card" aria-label={title}>
      <header className="svc-card-head">
        <span className="svc-domain-tag">{domain?.name[locale]}</span>
        {onClose && (
          <button type="button" className="svc-chip-btn" onClick={onClose} aria-label={t('svcBack')}>
            {t('svcBack')}
          </button>
        )}
      </header>
      <h3 className="svc-card-title">{title}</h3>

      <div className="svc-block">
        <h4><CircleAlert size={15} aria-hidden="true" /> {t('svcProblem')}</h4>
        <p>{problem.problem[locale]}</p>
      </div>
      <div className="svc-block">
        <h4><Wrench size={15} aria-hidden="true" /> {t('svcSolution')}</h4>
        <p>{problem.solution[locale]}</p>
      </div>
      <div className="svc-block svc-block-proof">
        <h4><ShieldCheck size={15} aria-hidden="true" /> {t('svcProof')}</h4>
        <p>{problem.proof[locale]}</p>
      </div>
      <div className="svc-meta">
        <span><Clock size={14} aria-hidden="true" /> {problem.lead[locale]}</span>
      </div>

      {problem.tools.length > 0 && (
        <div className="svc-actions">
          <span className="svc-actions-label">{t('svcTestNow')}</span>
          <div className="svc-chip-row">
            {problem.tools.map((id) => {
              const tool = INTERNAL_TOOLS.find((x) => x.id === id);
              if (!tool) return null;
              return (
                <button
                  key={id}
                  type="button"
                  className="svc-chip svc-chip-primary"
                  onClick={() => onProbe({ slug: problem.slug, tools: problem.tools, problemTitle: title })}
                >
                  <Activity size={14} aria-hidden="true" /> {tool.name[locale]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {external.length > 0 && (
        <div className="svc-actions">
          <span className="svc-actions-label">{t('svcFreeExternal')}</span>
          <div className="svc-chip-row">
            {external.map((tool) => (
              <a key={tool.id} className="svc-chip" href={tool.url} target="_blank" rel="noopener noreferrer" title={tool.description[locale]}>
                {tool.name} <ExternalLink size={13} aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="svc-cta-row">
        <Link className="btn btn-sm btn-primary" href={`/${locale}/shop?family=services&q=${encodeURIComponent(problem.serviceQuery)}`}>
          {t('svcCtaService')} <ArrowRight size={15} aria-hidden="true" />
        </Link>
        <Link className="btn btn-sm btn-ghost" href={`/${locale}/shop?family=services`}>
          {t('svcCtaAll')}
        </Link>
      </div>

      <ContactSection
        locale={locale}
        problemSlug={problem.slug}
        problemTitle={title}
        defaultMessage={t('svcContactPrefill', { problem: title })}
        contactEmail={contactEmail}
      />
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Report views                                                        */
/* ------------------------------------------------------------------ */

function SiteReportView({ report, t }: { report: SiteReport; t: Translate }) {
  const c = report.content;
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div>
          <a className="svc-report-url" href={report.finalUrl} target="_blank" rel="noopener noreferrer">{report.finalUrl} <ExternalLink size={13} aria-hidden="true" /></a>
          <span className={`svc-pill ${report.ok ? 'svc-pill-ok' : 'svc-pill-bad'}`}>HTTP {report.status ?? '—'}</span>
        </div>
        <div className="svc-rings">
          <ScoreRing value={report.scores.performance} label={t('svcScorePerf')} />
          <ScoreRing value={report.scores.security} label={t('svcScoreSec')} />
          <ScoreRing value={report.scores.seo} label={t('svcScoreSeo')} />
          <ScoreRing value={report.scores.accessibility} label={t('svcScoreA11y')} />
        </div>
      </div>

      {report.notes.length > 0 && (
        <div className="svc-note"><AlertTriangle size={14} aria-hidden="true" /> {report.notes.join(' ')}</div>
      )}

      <div className="svc-facts">
        <div><span>{t('svcFactTtfb')}</span><b>{report.timing.ttfbMs ?? '—'} ms</b></div>
        <div><span>{t('svcFactLoad')}</span><b>{report.timing.totalMs} ms</b></div>
        <div><span>{t('svcFactWeight')}</span><b>{Math.round((report.size.htmlBytes ?? 0) / 1024)} Ko</b></div>
        <div><span>{t('svcFactServer')}</span><b>{[report.server.server, report.server.cdn].filter(Boolean).join(' · ') || '—'}</b></div>
        <div><span>{t('svcFactTls')}</span><b>{report.tls.valid ? `${report.tls.issuer ?? 'TLS'} · ${report.tls.daysLeft ?? '?'} ${t('svcDays')}` : t('svcTlsInvalid')}</b></div>
        <div><span>{t('svcFactIp')}</span><b>{report.server.ip ?? '—'}</b></div>
      </div>

      <div className="svc-sub"><h4>{t('svcSecBlock')}</h4><CheckList checks={report.security} /></div>
      <div className="svc-sub"><h4>{t('svcPerfBlock')}</h4><CheckList checks={report.performance} /></div>
      <div className="svc-sub"><h4>{t('svcSeoBlock')}</h4><CheckList checks={report.seo} /></div>
      <div className="svc-sub"><h4>{t('svcA11yBlock')}</h4><CheckList checks={report.accessibility} /></div>

      <div className="svc-sub">
        <h4>{t('svcContentBlock')}</h4>
        <dl className="svc-kv">
          <dt>{t('svcFactTitle')}</dt><dd>{c.title || '—'}</dd>
          <dt>{t('svcFactDesc')}</dt><dd>{c.description || '—'}</dd>
          <dt>H1</dt><dd>{c.h1.length ? c.h1.join(' · ') : '—'}</dd>
          <dt>{t('svcFactLang')}</dt><dd>{c.lang || '—'}</dd>
          <dt>{t('svcFactCanonical')}</dt><dd>{c.canonical || '—'}</dd>
          <dt>{t('svcFactImgs')}</dt><dd>{c.imgCount} ({c.imgMissingAlt} {t('svcFactNoAlt')})</dd>
          <dt>{t('svcFactLinks')}</dt><dd>{c.internalLinks} / {c.externalLinks}</dd>
          <dt>{t('svcFactWords')}</dt><dd>{c.wordCount}</dd>
          <dt>{t('svcFactAnalytics')}</dt><dd>{c.analytics || '—'}</dd>
          <dt>robots.txt</dt><dd>{report.robots.present ? (report.robots.blocksAll ? t('svcRobotsBlock') : t('svcRobotsOk')) : t('svcRobotsNone')}</dd>
          <dt>sitemap.xml</dt><dd>{report.sitemap.present ? `OK (${report.sitemap.status})` : report.sitemap.url ? `${report.sitemap.url} → ${report.sitemap.status ?? '—'}` : '—'}</dd>
        </dl>
      </div>
    </div>
  );
}

function DnsReportView({ report, t }: { report: DnsReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head"><div><span className="svc-report-url">{report.domain}</span></div></div>
      <CheckList checks={report.checks} />
      <div className="svc-sub">
        <h4>{t('svcDnsRecords')}</h4>
        <dl className="svc-kv">
          <dt>A</dt><dd>{report.records.A.join(', ') || '—'}</dd>
          <dt>AAAA</dt><dd>{report.records.AAAA.join(', ') || '—'}</dd>
          <dt>MX</dt><dd>{report.records.MX.map((m) => `${m.priority} ${m.exchange}`).join(', ') || '—'}</dd>
          <dt>NS</dt><dd>{report.records.NS.join(', ') || '—'}</dd>
          <dt>SPF</dt><dd>{report.records.SPF.join(' | ') || '—'}</dd>
          <dt>DMARC</dt><dd>{report.records.DMARC.join(' | ') || '—'}</dd>
          <dt>DKIM</dt><dd>{report.records.DKIM.map((d) => d.selector).join(', ') || '—'}</dd>
          <dt>CAA</dt><dd>{report.records.CAA.join(' | ') || '—'}</dd>
          <dt>MTA-STS</dt><dd>{report.records.MTA_STS.join(' | ') || '—'}</dd>
          <dt>TLS-RPT</dt><dd>{report.records.TLS_RPT.join(' | ') || '—'}</dd>
          <dt>TXT</dt><dd>{report.records.TXT.length ? report.records.TXT.slice(0, 6).join(' | ') : '—'}</dd>
        </dl>
      </div>
    </div>
  );
}

function DomainReportView({ report, t }: { report: DomainReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head"><div><span className="svc-report-url">{report.domain}</span></div></div>
      <CheckList checks={report.checks} />
      {report.found && (
        <dl className="svc-kv">
          <dt>{t('svcDomRegistrar')}</dt><dd>{report.registrar || '—'}</dd>
          <dt>{t('svcDomCreated')}</dt><dd>{report.createdAt ? new Date(report.createdAt).toLocaleDateString() : '—'}</dd>
          <dt>{t('svcDomExpires')}</dt><dd>{report.expiresAt ? new Date(report.expiresAt).toLocaleDateString() : '—'}</dd>
          <dt>{t('svcDomNs')}</dt><dd>{report.nameservers.join(', ') || '—'}</dd>
        </dl>
      )}
    </div>
  );
}

function LinksReportView({ report, t }: { report: LinksReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.finalUrl}</span><span className={`svc-pill ${report.broken === 0 ? 'svc-pill-ok' : 'svc-pill-warn'}`}>{report.broken} / {report.checked} {countLabel(t, report.broken, 'svcBrokenOne', 'svcBroken')}</span></div>
      </div>
      <ul className="svc-checks">
        {report.links.map((l) => (
          <li key={l.url} className={`svc-check svc-check-${l.ok ? 'pass' : 'fail'}`}>
            <StatusIcon status={l.ok ? 'pass' : 'fail'} />
            <div>
              <b>{l.url}</b>
              <span>{l.status ?? '—'} {l.internal ? `· ${t('svcInternal')}` : ''}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PasswordReportView({ report, t }: { report: PasswordReport; t: Translate }) {
  const tone = report.pwned && report.pwned > 0 ? 'svc-pill-bad' : report.checked ? 'svc-pill-ok' : 'svc-pill-warn';
  return (
    <div className="svc-report">
      <div className="svc-facts">
        <div><span>{t('svcPwdStrength')}</span><b>{report.strength.label}</b></div>
        <div><span>{t('svcPwdLeaks')}</span><b><span className={`svc-pill ${tone}`}>{report.checked ? (report.pwned ?? 0) : '—'}</span></b></div>
      </div>
      {report.pwned !== null && report.pwned > 0 && (
        <div className="svc-note svc-note-bad"><XCircle size={14} aria-hidden="true" /> {t('svcPwdPwned', { count: report.pwned })}</div>
      )}
      {report.checked && report.pwned === 0 && (
        <div className="svc-note svc-note-ok"><CheckCircle2 size={14} aria-hidden="true" /> {t('svcPwdSafe')}</div>
      )}
      <ul className="svc-advice">
        {report.strength.advice.map((a) => <li key={a}>{a}</li>)}
      </ul>
    </div>
  );
}

function PagespeedReportView({ report, t }: { report: PagespeedReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.url}</span><span className="svc-pill">{report.strategy}</span></div>
      </div>
      {report.scores && (
        <div className="svc-rings">
          {report.scores.performance !== null && <ScoreRing value={report.scores.performance} label={t('svcScorePerf')} />}
          {report.scores.accessibility !== null && <ScoreRing value={report.scores.accessibility} label={t('svcScoreA11y')} />}
          {report.scores.bestPractices !== null && <ScoreRing value={report.scores.bestPractices} label={t('svcScoreBest')} />}
          {report.scores.seo !== null && <ScoreRing value={report.scores.seo} label={t('svcScoreSeo')} />}
        </div>
      )}
      {report.metrics.length > 0 && (
        <dl className="svc-kv">
          {report.metrics.map((m) => (
            <div key={m.label} className="svc-kv-row">
              <dt>{m.label}</dt><dd>{m.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {report.note && <div className="svc-note"><AlertTriangle size={14} aria-hidden="true" /> {report.note}</div>}
    </div>
  );
}

function BlacklistReportView({ report, t }: { report: BlacklistReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.domain}</span><span className="svc-pill">{report.ips[0] ?? '—'}</span></div>
      </div>
      <CheckList checks={report.checks} />
      <div className="svc-sub">
        <h4>{t('svcBlacklistLists')}</h4>
        <ul className="svc-checks">
          {report.listings.map((l) => (
            <li key={`${l.zone}-${l.target}`} className={`svc-check svc-check-${l.listed ? 'fail' : 'pass'}`}>
              <StatusIcon status={l.listed ? 'fail' : 'pass'} />
              <div>
                <b>{l.zone}</b>
                <span>{l.target} · {l.listed ? `${t('svcBlacklistListed')}${l.code ? ` (${l.code})` : ''}` : t('svcBlacklistClean')}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ArchiveReportView({ report, t }: { report: ArchiveReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.domain}</span><span className={`svc-pill ${report.archived ? 'svc-pill-ok' : 'svc-pill-warn'}`}>{report.archived ? t('svcArchiveYes') : t('svcArchiveNo')}</span></div>
      </div>
      <CheckList checks={report.checks} />
      {(report.first || report.last) && (
        <div className="svc-sub">
          <h4>{t('svcArchiveSnapshots')}</h4>
          <dl className="svc-kv">
            {report.first && (
              <>
                <dt>{t('svcArchiveFirst')}</dt>
                <dd>
                  {new Date(`${report.first.timestamp.slice(0, 4)}-${report.first.timestamp.slice(4, 6)}-${report.first.timestamp.slice(6, 8)}`).toLocaleDateString(localeOf(t))}{' '}
                  <a href={report.first.url} target="_blank" rel="noopener noreferrer">{t('svcArchiveOpen')} <ExternalLink size={12} aria-hidden="true" /></a>
                </dd>
              </>
            )}
            {report.last && (
              <>
                <dt>{t('svcArchiveLast')}</dt>
                <dd>
                  {new Date(`${report.last.timestamp.slice(0, 4)}-${report.last.timestamp.slice(4, 6)}-${report.last.timestamp.slice(6, 8)}`).toLocaleDateString(localeOf(t))}{' '}
                  <a href={report.last.url} target="_blank" rel="noopener noreferrer">{t('svcArchiveOpen')} <ExternalLink size={12} aria-hidden="true" /></a>
                </dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}

/** The translator hides the locale; derive it from the "days" suffix used everywhere. */
function localeOf(t: Translate): string {
  return t('svcDays') === 'j' ? 'fr-FR' : 'en-GB';
}

function SchemaReportView({ report, t }: { report: SchemaReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.finalUrl}</span></div>
      </div>
      <CheckList checks={report.checks} />
      <div className="svc-sub">
        <h4>{t('svcSchemaDetails')}</h4>
        <dl className="svc-kv">
          <dt>{t('svcSchemaTypes')}</dt><dd>{report.types.length ? report.types.join(', ') : '—'}</dd>
          <dt>JSON-LD</dt><dd>{report.jsonLdBlocks} {report.invalidBlocks ? `(${report.invalidBlocks} ${countLabel(t, report.invalidBlocks, 'svcSchemaInvalidOne', 'svcSchemaInvalid')})` : ''}</dd>
          <dt>Microdata</dt><dd>{report.microdata}</dd>
          <dt>og:title</dt><dd>{report.openGraph.title || '—'}</dd>
          <dt>og:image</dt><dd>{report.openGraph.image || '—'}</dd>
          <dt>twitter:card</dt><dd>{report.twitterCard || '—'}</dd>
          <dt>{t('svcFactCanonical')}</dt><dd>{report.canonical || '—'}</dd>
          <dt>hreflang</dt><dd>{report.hreflang.length ? report.hreflang.map((h) => `${h.lang} → ${h.href}`).join(' | ') : '—'}</dd>
        </dl>
      </div>
    </div>
  );
}

function ImagesReportView({ report, t }: { report: ImagesReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.finalUrl}</span><span className="svc-pill">{report.total} {countLabel(t, report.total, 'svcImageOne', 'svcImages')}</span></div>
      </div>
      <CheckList checks={report.checks} />
      {report.items.length > 0 && (
        <div className="svc-sub">
          <h4>{t('svcImagesList')}</h4>
          <ul className="svc-checks">
            {report.items.slice(0, 15).map((img, idx) => {
              const bad = !img.hasAlt || !img.hasDimensions;
              return (
                <li key={`${img.src}-${idx}`} className={`svc-check svc-check-${bad ? 'warn' : 'pass'}`}>
                  <StatusIcon status={bad ? 'warn' : 'pass'} />
                  <div>
                    <b>{img.src.split('/').pop()?.split('?')[0] || img.src}</b>
                    <span>{img.format} · {img.hasAlt ? 'alt ✓' : 'alt ✗'} · {img.hasDimensions ? 'W/H ✓' : 'W/H ✗'} · {img.lazy ? 'lazy ✓' : 'lazy ✗'}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function AssetsReportView({ report, t }: { report: AssetsReport; t: Translate }) {
  const kb = (n: number) => `${Math.round(n / 1024)} Ko`;
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.finalUrl}</span><span className="svc-pill">{kb(report.totalBytes)}</span></div>
      </div>
      <div className="svc-facts">
        <div><span>HTML</span><b>{kb(report.htmlBytes)}</b></div>
        <div><span>{t('svcAssetsTotal')}</span><b>{kb(report.totalBytes)}</b></div>
        <div><span>{t('svcAssetsRequests')}</span><b>{report.requests}</b></div>
        <div><span>{t('svcAssetsScripts')}</span><b>{kb(report.byType.script)}</b></div>
        <div><span>{t('svcAssetsStyles')}</span><b>{kb(report.byType.style)}</b></div>
        <div><span>{t('svcAssetsImages')}</span><b>{kb(report.byType.image)}</b></div>
      </div>
      <CheckList checks={report.checks} />
      {report.items.length > 0 && (
        <div className="svc-sub">
          <h4>{t('svcAssetsList')}</h4>
          <ul className="svc-checks">
            {[...report.items].sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0)).slice(0, 15).map((item, idx) => (
              <li key={`${item.url}-${idx}`} className={`svc-check svc-check-${item.ok ? 'pass' : 'fail'}`}>
                <StatusIcon status={item.ok ? 'pass' : 'fail'} />
                <div>
                  <b>{item.url.split('/').pop()?.split('?')[0] || item.url}</b>
                  <span>{item.type} · {item.bytes !== null ? kb(item.bytes) : '—'}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function HostingReportView({ report, t }: { report: HostingReport; t: Translate }) {
  return (
    <div className="svc-report">
      <div className="svc-report-head">
        <div><span className="svc-report-url">{report.host}</span><span className="svc-pill">{report.ip ?? '—'}</span></div>
      </div>
      <CheckList checks={report.checks} />
      <div className="svc-sub">
        <h4>{t('svcHostingDetails')}</h4>
        <dl className="svc-kv">
          <dt>{t('svcFactServer')}</dt><dd>{[report.server, report.cdn].filter(Boolean).join(' · ') || '—'}</dd>
          <dt>IPv4</dt><dd>{report.ip ?? '—'}</dd>
          <dt>IPv6</dt><dd>{report.ipv6.join(', ') || '—'}</dd>
          <dt>NS</dt><dd>{report.nameservers.join(', ') || '—'}</dd>
          <dt>{t('svcHostingGeo')}</dt><dd>{report.geo ? [report.geo.city, report.geo.country, report.geo.isp, report.geo.org, report.geo.asn].filter(Boolean).join(' · ') : '—'}</dd>
          <dt>{t('svcFactTtfb')}</dt><dd>{report.ttfbMs ?? '—'} ms</dd>
          <dt>{t('svcHostingFinalUrl')}</dt><dd>{report.finalUrl}</dd>
        </dl>
      </div>
    </div>
  );
}

function ReportView({ tool, report, t }: { tool: InternalToolId; report: ToolReport; t: Translate }) {
  if (tool === 'site-check') return <SiteReportView report={report as SiteReport} t={t} />;
  if (tool === 'dns') return <DnsReportView report={report as DnsReport} t={t} />;
  if (tool === 'domain') return <DomainReportView report={report as DomainReport} t={t} />;
  if (tool === 'links') return <LinksReportView report={report as LinksReport} t={t} />;
  if (tool === 'password') return <PasswordReportView report={report as PasswordReport} t={t} />;
  if (tool === 'blacklist') return <BlacklistReportView report={report as BlacklistReport} t={t} />;
  if (tool === 'archive') return <ArchiveReportView report={report as ArchiveReport} t={t} />;
  if (tool === 'schema') return <SchemaReportView report={report as SchemaReport} t={t} />;
  if (tool === 'images') return <ImagesReportView report={report as ImagesReport} t={t} />;
  if (tool === 'assets') return <AssetsReportView report={report as AssetsReport} t={t} />;
  if (tool === 'hosting') return <HostingReportView report={report as HostingReport} t={t} />;
  return <PagespeedReportView report={report as PagespeedReport} t={t} />;
}

/* ------------------------------------------------------------------ */
/* Probe: input bar + live result                                      */
/* ------------------------------------------------------------------ */

interface ProbeState {
  busy: boolean;
  error: string | null;
  report: ToolReport | null;
  activeTool: InternalToolId;
  target: string;
}

export function Probe({ ctx, locale, t, onClose, initialTool }: { ctx: ProbeContext; locale: Locale; t: Translate; onClose?: () => void; initialTool?: InternalToolId }) {
  const available = INTERNAL_TOOLS.filter((tool) => ctx.tools.includes(tool.id));
  const firstTool = initialTool ?? available[0]?.id ?? 'site-check';
  const [activeTool, setActiveTool] = useState<InternalToolId>(firstTool);
  const [input, setInput] = useState('');
  const [state, setState] = useState<ProbeState>({ busy: false, error: null, report: null, activeTool: firstTool, target: '' });
  const tool = INTERNAL_TOOLS.find((x) => x.id === activeTool) ?? INTERNAL_TOOLS[0];
  const isPassword = tool.input === 'password';
  const issues = state.report ? collectIssues(state.activeTool, state.report) : [];

  const run = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const value = input.trim();
    if (!value) {
      setState((s) => ({ ...s, error: t('svcErrEmpty'), report: null }));
      return;
    }
    setState((s) => ({ ...s, busy: true, error: null, report: null, activeTool, target: value }));
    try {
      let res: Response;
      if (isPassword) {
        res = await fetch(tool.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: value, locale }) });
      } else {
        const params = new URLSearchParams({ [tool.input === 'domain' ? 'domain' : 'url']: value, locale });
        res = await fetch(`${tool.endpoint}?${params.toString()}`, { cache: 'no-store' });
      }
      const body = await res.json();
      if (!res.ok || !body.ok) {
        setState((s) => ({ ...s, busy: false, error: String(body.error || t('svcErrGeneric')), report: null }));
        return;
      }
      setState((s) => ({ ...s, busy: false, error: null, report: body.report as ToolReport }));
    } catch {
      setState((s) => ({ ...s, busy: false, error: t('svcErrGeneric'), report: null }));
    }
  };

  const testedTarget = isPassword ? (locale === 'fr' ? 'un mot de passe (non transmis)' : 'a password (not sent)') : state.target;

  return (
    <section className="svc-probe" aria-live="polite">
      <header className="svc-probe-head">
        <div>
          <p className="svc-eyebrow">{t('svcToolLabel')}</p>
          <h3>{tool.name[locale]}</h3>
          <p className="svc-probe-desc">{tool.description[locale]}</p>
        </div>
        {onClose && <button type="button" className="svc-chip-btn" onClick={onClose} aria-label={t('svcCloseTool')}>✕</button>}
      </header>

      {available.length > 1 && (
        <div className="svc-probe-tabs" role="tablist" aria-label={t('svcToolsTabs')}>
          {available.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={x.id === activeTool}
              type="button"
              className={`svc-tab ${x.id === activeTool ? 'active' : ''}`}
              onClick={() => { setActiveTool(x.id); setState({ busy: false, error: null, report: null, activeTool: x.id, target: '' }); }}
            >
              {x.name[locale]}
            </button>
          ))}
        </div>
      )}

      <form className="svc-probe-form" onSubmit={run}>
        <label className="sr-only" htmlFor={`svc-input-${ctx.slug}`}>{tool.name[locale]}</label>
        <input
          id={`svc-input-${ctx.slug}`}
          className="input"
          type={isPassword ? 'password' : 'text'}
          inputMode={isPassword ? 'text' : 'url'}
          autoComplete={isPassword ? 'off' : 'url'}
          spellCheck={false}
          placeholder={tool.placeholder[locale]}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-describedby={`svc-hint-${ctx.slug}`}
        />
        <button type="submit" className="btn btn-primary" disabled={state.busy}>
          {state.busy ? <Loader2 size={16} className="svc-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
          {state.busy ? t('svcRunning') : t('svcRun')}
        </button>
      </form>
      <p id={`svc-hint-${ctx.slug}`} className="svc-hint">
        {isPassword ? t('svcPwdHint') : t('svcHint')}
      </p>

      {state.error && <div className="alert alert-error" role="alert">{state.error}</div>}
      {state.report && (
        <>
          {issues.length > 0 && (
            <div className="svc-scan-summary">
              <h4><AlertTriangle size={15} aria-hidden="true" /> {t('svcScanFor')} ({issues.length})</h4>
              <ul>
                {issues.slice(0, 8).map((issue) => (
                  <li key={issue.id} className={`svc-scan-item svc-scan-${issue.status}`}>
                    <StatusIcon status={issue.status} />
                    <div><b>{issue.label}</b>{issue.detail && <span>{issue.detail}</span>}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {issues.length === 0 && (
            <div className="svc-note svc-note-ok"><CheckCircle2 size={14} aria-hidden="true" /> {t('svcAllGood')}</div>
          )}
          <ReportView tool={state.activeTool} report={state.report} t={t} />
          <ContactSection
            locale={locale}
            title={t('svcContactTitleResult')}
            problemSlug={ctx.slug}
            problemTitle={ctx.problemTitle}
            testTool={state.activeTool}
            testToolLabel={tool.name[locale]}
            testTarget={testedTarget}
            defaultMessage={t('svcContactPrefillResult', { tool: tool.name[locale], target: testedTarget })}
            contextLabel={t('svcContactIncludeResult')}
          />
        </>
      )}

      {!state.report && !state.busy && ctx.problemTitle && (
        <ContactSection
          locale={locale}
          problemSlug={ctx.slug}
          problemTitle={ctx.problemTitle}
          defaultMessage={t('svcContactPrefill', { problem: ctx.problemTitle })}
        />
      )}
    </section>
  );
}
