/**
 * Shared types for the diagnostic / service block.
 * Pure types and data only: safe to import from both server routes and client components.
 */

export type DomainId = 'web' | 'security' | 'seo' | 'email' | 'content' | 'shop' | 'tools' | 'data';

export type InternalToolId = 'site-check' | 'links' | 'dns' | 'domain' | 'password' | 'pagespeed';

export interface LText {
  fr: string;
  en: string;
}

export interface DiagnosticDomain {
  id: DomainId;
  name: LText;
  blurb: LText;
}

export interface InternalTool {
  id: InternalToolId;
  name: LText;
  description: LText;
  /** What the visitor types in the input bar. */
  input: 'url' | 'domain' | 'password';
  endpoint: string;
  placeholder: LText;
}

export interface ExternalTool {
  id: string;
  name: string;
  url: string;
  description: LText;
}

export interface ProblemEntry {
  slug: string;
  domain: DomainId;
  title: LText;
  /** What is going wrong, in plain words (real explanatory text). */
  problem: LText;
  /** How we solve it, concretely. */
  solution: LText;
  /** How the client can verify the fix (the proof). */
  proof: LText;
  /** Indicative turnaround. */
  lead: LText;
  tools: InternalToolId[];
  external: string[];
  /** Search terms used for the shop call-to-action link. */
  serviceQuery: string;
  keywords: string[];
}

/** Lightweight entry sent to the client-side explorer (no long texts). */
export interface ProblemIndexItem {
  slug: string;
  domain: DomainId;
  title: string;
  excerpt: string;
  keywords: string[];
}

/* ------------------------------------------------------------------ */
/* Tool API payloads                                                   */
/* ------------------------------------------------------------------ */

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface CheckItem {
  id: string;
  label: string;
  status: CheckStatus;
  detail?: string;
}

export interface SiteReport {
  input: string;
  finalUrl: string;
  ok: boolean;
  status: number | null;
  https: boolean;
  redirects: Array<{ from: string; to: string; status: number }>;
  timing: { ttfbMs: number | null; totalMs: number };
  size: { htmlBytes: number | null; contentLength: number | null; encoding: string | null };
  server: { ip: string | null; server: string | null; poweredBy: string | null; cdn: string | null };
  tls: { valid: boolean; daysLeft: number | null; issuer: string | null; subject: string | null; validTo: string | null; error: string | null };
  security: CheckItem[];
  performance: CheckItem[];
  seo: CheckItem[];
  accessibility: CheckItem[];
  content: {
    title: string | null;
    description: string | null;
    metaRobots: string | null;
    canonical: string | null;
    lang: string | null;
    h1: string[];
    h2Count: number;
    imgCount: number;
    imgMissingAlt: number;
    imgNoDimensions: number;
    scripts: number;
    blockingScripts: number;
    stylesheets: number;
    inlineStyleBlocks: number;
    hasViewport: boolean;
    hasOpenGraph: boolean;
    hasStructuredData: boolean;
    hasFavicon: boolean;
    analytics: string | null;
    generator: string | null;
    mixedContent: number;
    internalLinks: number;
    externalLinks: number;
    hreflang: number;
    doctype: boolean;
    wordCount: number;
  };
  robots: { present: boolean; sitemap: string | null; blocksAll: boolean | null };
  sitemap: { url: string | null; present: boolean | null; status: number | null };
  scores: { performance: number; security: number; seo: number; accessibility: number };
  notes: string[];
}

export interface DnsReport {
  domain: string;
  checks: CheckItem[];
  records: {
    A: string[];
    AAAA: string[];
    MX: Array<{ exchange: string; priority: number }>;
    NS: string[];
    TXT: string[];
    CAA: string[];
    SPF: string[];
    DMARC: string[];
    DKIM: Array<{ selector: string; value: string }>;
  };
  dnssec: boolean;
}

export interface DomainReport {
  domain: string;
  found: boolean;
  registrar: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  updatedAt: string | null;
  ageDays: number | null;
  daysToExpiry: number | null;
  statuses: string[];
  nameservers: string[];
  dnssec: boolean;
  checks: CheckItem[];
  rdapUrl: string | null;
}

export interface LinksReport {
  url: string;
  finalUrl: string;
  checked: number;
  broken: number;
  links: Array<{ url: string; status: number | null; ok: boolean; internal: boolean }>;
}

export interface PasswordReport {
  checked: boolean;
  pwned: number | null;
  strength: { score: number; label: string; advice: string[] };
}

export interface PagespeedReport {
  configured: boolean;
  url: string;
  strategy: 'mobile' | 'desktop';
  scores: { performance: number | null; accessibility: number | null; bestPractices: number | null; seo: number | null } | null;
  metrics: Array<{ label: string; value: string }>;
  note: string | null;
}

export type ToolReport = SiteReport | DnsReport | DomainReport | LinksReport | PasswordReport | PagespeedReport;

export interface ToolEnvelope<T> {
  ok: boolean;
  error?: string;
  report?: T;
}
