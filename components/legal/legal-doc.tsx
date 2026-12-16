import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Locale } from '../../lib/i18n';
import { headingParts, type IdentityRow, type TocEntry } from '../../lib/legal';

/** Everything the renderer needs to resolve document tokens for one request. */
export interface LegalRenderContext {
  locale: Locale;
  email: string;
  legalName: string;
  address: string;
  site: string;
  identity: IdentityRow[];
}

const INTERNAL_LINKS: Record<string, (locale: Locale) => string> = {
  terms: (locale) => `/${locale}/legal/terms`,
  privacy: (locale) => `/${locale}/legal/privacy`,
  shipping: (locale) => `/${locale}/legal/shipping`,
  returns: (locale) => `/${locale}/legal/returns`,
  track: (locale) => `/${locale}/track`,
  contact: (locale) => `/${locale}/contact`,
};

/** Inline grammar: internal links, tokens, bold and bare URLs. */
const INLINE_RE = /\[([^\]]+)\]\(\[\[LINK:([a-z]+)\]\]\)|\[\[(EMAIL|LEGAL_NAME|ADDRESS|SITE)\]\]|\*\*([^*]+)\*\*|(https?:\/\/[^\s)]+)/g;

function trimUrlPunctuation(raw: string): { url: string; tail: string } {
  let url = raw;
  let tail = '';
  while (url.length > 0 && /[.,;:]$/.test(url)) {
    tail = url.slice(-1) + tail;
    url = url.slice(0, -1);
  }
  return { url, tail };
}

function inlineNodes(text: string, ctx: LegalRenderContext): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  const re = new RegExp(INLINE_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    if (m[1] !== undefined) {
      const build = INTERNAL_LINKS[m[2]];
      const href = build ? build(ctx.locale) : null;
      nodes.push(
        href ? (
          <Link key={`l${key++}`} href={href} className="legal-link">
            {m[1]}
          </Link>
        ) : (
          m[1]
        ),
      );
    } else if (m[3] !== undefined) {
      if (m[3] === 'EMAIL') {
        nodes.push(
          <a key={`e${key++}`} href={`mailto:${ctx.email}`} className="legal-link">
            {ctx.email}
          </a>,
        );
      } else if (m[3] === 'SITE') {
        nodes.push(
          <a key={`s${key++}`} href={ctx.site} className="legal-link" target="_blank" rel="noopener noreferrer">
            {ctx.site.replace(/^https?:\/\//, '')}
          </a>,
        );
      } else if (m[3] === 'LEGAL_NAME') {
        nodes.push(<strong key={`n${key++}`}>{ctx.legalName}</strong>);
      } else {
        nodes.push(ctx.address);
      }
    } else if (m[4] !== undefined) {
      nodes.push(<strong key={`b${key++}`}>{m[4]}</strong>);
    } else if (m[5] !== undefined) {
      const { url, tail } = trimUrlPunctuation(m[5]);
      nodes.push(
        <a key={`u${key++}`} href={url} className="legal-link" target="_blank" rel="noopener noreferrer">
          {url.replace(/^https?:\/\//, '')}
        </a>,
      );
      if (tail) nodes.push(tail);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** Left-aligned seller identity card (replaces the legacy right-aligned `.kv` list). */
export function LegalIdentity({ rows, title }: { rows: IdentityRow[]; title: string }) {
  return (
    <section className="legal-identity" aria-label={title}>
      <dl>
        {rows.map((row) => (
          <div className="legal-identity-row" key={row.label}>
            <dt>{row.label}</dt>
            <dd>
              {row.href ? (
                <a href={row.href} className="legal-link" {...(/^https?:/.test(row.href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  {row.value}
                </a>
              ) : (
                row.value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function LegalTocList({ entries }: { entries: TocEntry[] }) {
  return (
    <ul className="legal-toc-list">
      {entries.map((entry) => (
        <li key={entry.id}>
          <a href={`#${entry.id}`}>
            {entry.number && <span className="legal-toc-num">{entry.number}</span>}
            <span>{entry.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Renders the restricted markdown subset used by the legal documents (FR + EN). */
export function LegalDocumentBody({ body, ctx, identityTitle }: { body: string; ctx: LegalRenderContext; identityTitle: string }) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let para: string[] = [];
  let key = 0;
  let h2Count = 0;

  const flush = () => {
    if (!para.length) return;
    const text = para.join(' ').replace(/\s+/g, ' ').trim();
    para = [];
    if (text) out.push(<p key={`p${key++}`}>{inlineNodes(text, ctx)}</p>);
  };

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) {
      flush();
      i += 1;
      continue;
    }
    if (line === '[[IDENTITY]]') {
      flush();
      out.push(<LegalIdentity key={`id${key++}`} rows={ctx.identity} title={identityTitle} />);
      i += 1;
      continue;
    }
    if (raw.startsWith('## ')) {
      flush();
      h2Count += 1;
      const parts = headingParts(raw.slice(3), h2Count);
      out.push(
        <h2 key={`h2-${key++}`} id={parts.id}>
          {parts.number && <span className="legal-h-num">{parts.number}.</span>}
          <span>{parts.label}</span>
        </h2>,
      );
      i += 1;
      continue;
    }
    if (raw.startsWith('### ')) {
      flush();
      const parts = headingParts(raw.slice(4), h2Count * 100 + key);
      out.push(
        <h3 key={`h3-${key++}`} id={parts.id}>
          {parts.number && <span className="legal-h-num">{parts.number}.</span>} {parts.label}
        </h3>,
      );
      i += 1;
      continue;
    }
    if (raw.startsWith('- ')) {
      flush();
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith('- ')) {
        items.push(lines[i].slice(2).trim());
        i += 1;
      }
      out.push(
        <ul className="legal-list" key={`ul${key++}`}>
          {items.map((item, idx) => (
            <li key={idx}>{inlineNodes(item, ctx)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\d+\.\s+/.test(raw)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, '').trim());
        i += 1;
      }
      out.push(
        <ol className="legal-list legal-list-ol" key={`ol${key++}`}>
          {items.map((item, idx) => (
            <li key={idx}>{inlineNodes(item, ctx)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    para.push(line);
    i += 1;
  }
  flush();
  return <>{out}</>;
}
