import { parse, type HTMLElement } from 'node-html-parser';
import type { CheckItem, CheckStatus, SiteReport } from './types';
import type { TlsInfo } from './http';

export interface AnalyzeInput {
  html: string;
  finalUrl: string;
  status: number;
  headers: Headers;
  tls: TlsInfo;
  redirects: Array<{ from: string; to: string; status: number }>;
  timing: { headersMs: number; totalMs: number };
  bodyBytes: number;
  contentLength: number | null;
  encoding: string | null;
  resolvedIp: string | null;
  robots: { present: boolean; sitemap: string | null; blocksAll: boolean | null };
  sitemap: { url: string | null; present: boolean | null; status: number | null };
  guessedScheme: boolean;
}

export function scoreOf(checks: CheckItem[], weights: Record<string, number> = {}): number {
  let total = 0;
  let earned = 0;
  for (const check of checks) {
    const weight = weights[check.id] ?? 1;
    total += weight;
    earned += check.status === 'pass' ? weight : check.status === 'warn' ? weight * 0.5 : check.status === 'info' ? weight * 0.75 : 0;
  }
  if (!total) return 0;
  return Math.round((earned / total) * 100);
}

function item(id: string, label: string, status: CheckStatus, detail?: string): CheckItem {
  return detail ? { id, label, status, detail } : { id, label, status };
}

const ANALYTICS_PATTERNS: Array<[string, RegExp]> = [
  ['Google Analytics / gtag', /googletagmanager\.com|google-analytics\.com|gtag\(/i],
  ['Matomo', /matomo|piwik/i],
  ['Plausible', /plausible\.io/i],
  ['Umami', /umami/i],
  ['Microsoft Clarity', /clarity\.ms/i],
  ['Meta Pixel', /connect\.facebook\.net|fbq\(/i],
];

/** Extracts links and resource URLs worth checking, capped and de-duplicated. */
export function extractCheckableLinks(html: string, baseUrl: string, max = 40): Array<{ url: string; internal: boolean; kind: 'link' | 'resource' }> {
  const root = parse(html, { comment: false });
  const base = new URL(baseUrl);
  const out: Array<{ url: string; internal: boolean; kind: 'link' | 'resource' }> = [];
  const seen = new Set<string>();
  const push = (raw: string | undefined, kind: 'link' | 'resource') => {
    if (!raw) return;
    const value = raw.trim();
    if (!value || /^(mailto:|tel:|javascript:|data:|#)/i.test(value)) return;
    let abs: URL;
    try {
      abs = new URL(value, base);
    } catch {
      return;
    }
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return;
    abs.hash = '';
    const key = abs.toString();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: key, internal: abs.hostname === base.hostname, kind });
  };
  for (const el of root.querySelectorAll('a[href]')) push(el.getAttribute('href'), 'link');
  for (const el of root.querySelectorAll('img[src]')) push(el.getAttribute('src'), 'resource');
  for (const el of root.querySelectorAll('script[src]')) push(el.getAttribute('src'), 'resource');
  for (const el of root.querySelectorAll('link[rel~="stylesheet"][href]')) push(el.getAttribute('href'), 'resource');
  // Internal pages first (most informative for the visitor), then resources and external links.
  const sorted = [...out.filter((l) => l.internal && l.kind === 'link'), ...out.filter((l) => l.internal && l.kind === 'resource'), ...out.filter((l) => !l.internal)];
  return sorted.slice(0, max);
}

export function analyzeHtml(input: AnalyzeInput): SiteReport {
  const { html, finalUrl, status, headers, tls, redirects, timing, bodyBytes, contentLength, encoding, resolvedIp, robots, sitemap, guessedScheme } = input;
  const root = parse(html, { comment: false });
  const base = new URL(finalUrl);
  const isHttps = base.protocol === 'https:';
  const notes: string[] = [];

  const titleText = root.querySelector('title')?.text.trim() ?? null;
  const meta = (selector: string) => root.querySelector(selector)?.getAttribute('content')?.trim() ?? null;
  const description = meta('meta[name="description"]') ?? meta('meta[property="og:description"]');
  const metaRobots = meta('meta[name="robots"]');
  const canonicalRaw = root.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null;
  let canonical: string | null = null;
  if (canonicalRaw) {
    try {
      canonical = new URL(canonicalRaw, base).toString();
    } catch {
      canonical = canonicalRaw;
    }
  }
  const lang = root.querySelector('html')?.getAttribute('lang')?.trim() ?? null;
  const h1Els = root.querySelectorAll('h1');
  const h1 = h1Els.map((el) => el.text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const h2Count = root.querySelectorAll('h2').length;
  const images = root.querySelectorAll('img');
  const imgCount = images.length;
  const imgMissingAlt = images.filter((img) => img.getAttribute('alt') === undefined).length;
  const imgNoDimensions = images.filter((img) => !img.getAttribute('width') && !img.getAttribute('height')).length;
  const scripts = root.querySelectorAll('script');
  const scriptsWithSrc = scripts.filter((s) => s.getAttribute('src'));
  const head = root.querySelector('head');
  const blockingScripts = scriptsWithSrc.filter((s) => {
    const inHead = head ? head.querySelectorAll('script[src]').includes(s) : false;
    if (!inHead) return false;
    const hasDefer = s.getAttribute('defer') !== undefined;
    const hasAsync = s.getAttribute('async') !== undefined;
    const type = (s.getAttribute('type') ?? '').toLowerCase();
    return !hasDefer && !hasAsync && type !== 'module';
  }).length;
  const stylesheets = root.querySelectorAll('link[rel~="stylesheet"]').length;
  const inlineStyleBlocks = root.querySelectorAll('style').length;
  const hasViewport = Boolean(root.querySelector('meta[name="viewport"]'));
  const hasOpenGraph = Boolean(meta('meta[property="og:title"]'));
  const hasStructuredData = root.querySelectorAll('script[type="application/ld+json"]').length > 0;
  const hasFavicon = Boolean(
    root.querySelector('link[rel~="icon"]') ||
      root.querySelector('link[rel="shortcut icon"]') ||
      root.querySelector('link[rel="apple-touch-icon"]'),
  );
  const generator = meta('meta[name="generator"]');
  const hreflang = root.querySelectorAll('link[rel="alternate"][hreflang]').length;
  const doctype = /^\s*<!doctype\s+html/i.test(html);

  let analytics: string | null = null;
  for (const [name, pattern] of ANALYTICS_PATTERNS) {
    if (pattern.test(html)) {
      analytics = name;
      break;
    }
  }

  let internalLinks = 0;
  let externalLinks = 0;
  for (const a of root.querySelectorAll('a[href]')) {
    const href = (a.getAttribute('href') ?? '').trim();
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    try {
      const abs = new URL(href, base);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') continue;
      if (abs.hostname === base.hostname) internalLinks += 1;
      else externalLinks += 1;
    } catch {
      /* ignore malformed href */
    }
  }

  let mixedContent = 0;
  if (isHttps) {
    for (const el of root.querySelectorAll('[src], [href]')) {
      const value = (el.getAttribute('src') ?? el.getAttribute('href') ?? '').trim();
      if (/^http:\/\//i.test(value)) mixedContent += 1;
    }
  }

  const emptyAnchors = root.querySelectorAll('a').filter((a) => {
    const text = a.text.replace(/\s+/g, ' ').trim();
    const hasLabel = a.getAttribute('aria-label') || a.getAttribute('title') || a.querySelector('img[alt]');
    return !text && !hasLabel;
  }).length;
  const vagueAnchors = root.querySelectorAll('a').filter((a) => /^(cliquez ici|click here|ici|here|lire la suite|read more)$/i.test(a.text.replace(/\s+/g, ' ').trim())).length;
  const genericButtons = root.querySelectorAll('button').filter((b) => {
    const text = b.text.replace(/\s+/g, ' ').trim();
    return !text && !b.getAttribute('aria-label') && !b.getAttribute('title');
  }).length;

  // Word count from the visible body text (scripts and styles removed).
  const bodyClone = root.querySelector('body');
  let wordCount = 0;
  if (bodyClone) {
    for (const noisy of bodyClone.querySelectorAll('script, style, noscript')) noisy.remove();
    const text = bodyClone.text.replace(/\s+/g, ' ').trim();
    wordCount = text ? text.split(' ').length : 0;
  }

  const header = (name: string) => headers.get(name)?.trim() ?? null;
  const hsts = header('strict-transport-security');
  const csp = header('content-security-policy');
  const xfo = header('x-frame-options');
  const xcto = header('x-content-type-options');
  const referrer = header('referrer-policy');
  const permissions = header('permissions-policy');
  const serverHeader = header('server');
  const poweredBy = header('x-powered-by');
  const cdn = header('cf-ray') ? 'Cloudflare' : header('x-vercel-id') || header('x-vercel-cache') ? 'Vercel' : header('x-amz-cf-id') ? 'CloudFront' : header('x-served-by') ? 'Fastly' : header('x-cache') || header('via') ? 'Proxy/CDN' : null;

  const botBlocked = robots.present && robots.blocksAll === true;
  const noindex = Boolean(metaRobots && /noindex/i.test(metaRobots));

  const security: CheckItem[] = [
    item('https', 'HTTPS actif', isHttps ? 'pass' : 'fail', isHttps ? 'Le site est servi en HTTPS.' : 'Le site est servi en HTTP non chiffré.'),
    item('tls', 'Certificat TLS valide', tls.valid ? 'pass' : 'fail', tls.valid ? `Émetteur : ${tls.issuer ?? 'inconnu'} · expire dans ${tls.daysLeft ?? '?'} jours.` : `Certificat invalide ou expiré${tls.error ? ` (${tls.error})` : ''}.`),
    item('redirect_https', 'Redirection HTTP → HTTPS', isHttps && redirects.some((r) => r.from.startsWith('http://')) ? 'pass' : isHttps && guessedScheme ? 'pass' : isHttps ? 'pass' : 'fail', isHttps ? 'La version HTTP redirige vers HTTPS.' : 'Aucune redirection vers HTTPS détectée.'),
    item('hsts', 'En-tête HSTS', hsts ? 'pass' : 'fail', hsts ?? 'Absent : le navigateur n’impose pas HTTPS.'),
    item('csp', 'Content-Security-Policy', csp ? (/unsafe-inline/i.test(csp) ? 'warn' : 'pass') : 'warn', csp ? (csp.length > 120 ? `${csp.slice(0, 120)}…` : csp) : 'Absente : limite la protection contre l’injection de scripts.'),
    item('xfo', 'Anti-détournement de clic (X-Frame-Options)', xfo || (csp && /frame-ancestors/i.test(csp)) ? 'pass' : 'warn', xfo ?? (csp ? 'Via CSP frame-ancestors' : 'Absent.')),
    item('xcto', 'X-Content-Type-Options', xcto && /nosniff/i.test(xcto) ? 'pass' : 'warn', xcto ?? 'Absent.'),
    item('referrer', 'Referrer-Policy', referrer ? 'pass' : 'warn', referrer ?? 'Absent.'),
    item('permissions', 'Permissions-Policy', permissions ? 'pass' : 'warn', permissions ?? 'Absent.'),
    item('server_version', 'Version du serveur masquée', poweredBy || (serverHeader && /\d/.test(serverHeader)) ? 'warn' : 'pass', poweredBy ? `X-Powered-By : ${poweredBy}` : serverHeader ? `Server : ${serverHeader}` : 'Aucune version exposée.'),
    item('mixed_content', 'Aucun contenu mixte', isHttps ? (mixedContent === 0 ? 'pass' : 'fail') : 'info', mixedContent ? `${mixedContent} ressource(s) chargée(s) en HTTP sur une page HTTPS.` : 'Aucune ressource HTTP sur page HTTPS.'),
  ];

  const ttfbMs = timing.headersMs;
  const totalMs = timing.totalMs;
  const kb = Math.round(bodyBytes / 1024);
  const performance: CheckItem[] = [
    item('ttfb', 'Temps de réponse du serveur (TTFB)', ttfbMs < 800 ? 'pass' : ttfbMs < 1800 ? 'warn' : 'fail', `${ttfbMs} ms`),
    item('load_time', 'Temps de chargement du HTML', totalMs < 2500 ? 'pass' : totalMs < 5000 ? 'warn' : 'fail', `${totalMs} ms`),
    item('html_size', 'Poids de la page HTML', bodyBytes < 400_000 ? 'pass' : bodyBytes < 1_200_000 ? 'warn' : 'fail', `${kb} Ko${contentLength && contentLength > bodyBytes ? ` (annoncé ${Math.round(contentLength / 1024)} Ko)` : ''}`),
    item('blocking_scripts', 'Scripts bloquants dans l’en-tête', blockingScripts === 0 ? 'pass' : blockingScripts <= 2 ? 'warn' : 'fail', `${blockingScripts} script(s) sans defer/async`),
    item('render_css', 'Feuilles de style nombreuses', stylesheets <= 4 ? 'pass' : stylesheets <= 8 ? 'warn' : 'fail', `${stylesheets} feuille(s)`),
    item('img_dimensions', 'Images avec dimensions déclarées', imgCount === 0 ? 'pass' : imgNoDimensions === 0 ? 'pass' : imgNoDimensions / imgCount > 0.3 ? 'warn' : 'pass', imgCount === 0 ? 'Aucune image' : `${imgNoDimensions}/${imgCount} sans width/height (risque de décalage d’affichage)`),
    item('compression', 'Compression activée', headers.get('content-encoding') ? 'pass' : 'warn', headers.get('content-encoding') ? `Content-Encoding : ${headers.get('content-encoding')}` : 'Aucune compression détectée (gzip, brotli).'),
    item('cache_html', 'Cache sur la page HTML', headers.get('cache-control') && /max-age=[1-9]/i.test(headers.get('cache-control') ?? '') ? 'pass' : 'warn', headers.get('cache-control') ?? 'Aucun Cache-Control'),
  ];

  const seo: CheckItem[] = [
    item('title', 'Balise titre', !titleText ? 'fail' : titleText.length < 20 || titleText.length > 65 ? 'warn' : 'pass', titleText ? `« ${titleText} » (${titleText.length} caractères)` : 'Absente.'),
    item('description', 'Méta description', !description ? 'warn' : description.length < 70 || description.length > 165 ? 'warn' : 'pass', description ? `${description.length} caractères` : 'Absente.'),
    item('robots_meta', 'Indexable (pas de noindex)', noindex ? 'fail' : 'pass', metaRobots ?? 'Aucune balise robots restrictive.'),
    item('robots_txt', 'robots.txt n’empêche pas l’indexation', botBlocked ? 'fail' : 'pass', robots.present ? (botBlocked ? 'robots.txt bloque tous les robots.' : robots.sitemap ? `Sitemap déclaré : ${robots.sitemap}` : 'robots.txt présent.') : 'Aucun robots.txt (non bloquant).'),
    item('h1', 'Un seul titre H1', h1.length === 1 ? 'pass' : 'warn', h1.length === 0 ? 'Aucun H1.' : h1.length === 1 ? h1[0].slice(0, 90) : `${h1.length} H1 trouvés.`),
    item('canonical', 'Adresse canonique', canonical ? 'pass' : 'warn', canonical ?? 'Balise canonical absente.'),
    item('lang', 'Langue de la page déclarée', lang ? 'pass' : 'warn', lang ? `lang="${lang}"` : 'Attribut lang absent.'),
    item('viewport', 'Affichage mobile (viewport)', hasViewport ? 'pass' : 'fail', hasViewport ? 'Balise viewport présente.' : 'Balise viewport absente : le site n’est pas adapté au mobile.'),
    item('sitemap', 'Sitemap XML', sitemap.status === 200 ? 'pass' : 'warn', sitemap.url ? `${sitemap.url} → ${sitemap.status ?? 'injoignable'}` : 'Aucun sitemap détecté.'),
    item('structured_data', 'Données structurées (schema.org)', hasStructuredData ? 'pass' : 'info', hasStructuredData ? 'Balisage JSON-LD présent.' : 'Aucun JSON-LD : pas de résultats enrichis.'),
    item('open_graph', 'Aperçu réseaux sociaux (Open Graph)', hasOpenGraph ? 'pass' : 'info', hasOpenGraph ? 'og:title présent.' : 'Balises og: absentes.'),
    item('hreflang', 'Versions multilingues (hreflang)', hreflang > 0 ? 'pass' : 'info', hreflang > 0 ? `${hreflang} alternance(s) déclarée(s).` : 'Aucune balise hreflang.'),
  ];

  const accessibility: CheckItem[] = [
    item('img_alt', 'Textes alternatifs des images', imgCount === 0 ? 'pass' : imgMissingAlt === 0 ? 'pass' : imgMissingAlt / imgCount > 0.5 ? 'fail' : 'warn', imgCount === 0 ? 'Aucune image' : `${imgMissingAlt}/${imgCount} image(s) sans attribut alt`),
    item('doc_lang', 'Langue du document', lang ? 'pass' : 'warn', lang ?? 'Absent.'),
    item('title_a11y', 'Titre de page présent', titleText ? 'pass' : 'fail', titleText ? 'OK' : 'Absent.'),
    item('empty_links', 'Liens avec un intitulé lisible', emptyAnchors === 0 ? 'pass' : 'warn', emptyAnchors ? `${emptyAnchors} lien(s) sans texte ni aria-label.` : 'Tous les liens ont un intitulé.'),
    item('vague_links', 'Intitulés de liens explicites', vagueAnchors === 0 ? 'pass' : 'warn', vagueAnchors ? `${vagueAnchors} lien(s) « cliquez ici » ou équivalent.` : 'Aucun intitulé vague.'),
    item('buttons_label', 'Boutons avec un nom accessible', genericButtons === 0 ? 'pass' : 'warn', genericButtons ? `${genericButtons} bouton(s) sans texte ni aria-label.` : 'Tous les boutons sont nommés.'),
    item('doctype', 'Doctype HTML valide', doctype ? 'pass' : 'warn', doctype ? 'HTML5' : 'Doctype absent ou invalide.'),
  ];

  if (bodyBytes >= 2_400_000) notes.push('Page tronquée à 2,5 Mo pour l’analyse.');
  if (status >= 400) notes.push(`Le serveur répond avec le code HTTP ${status}.`);

  return {
    input: input.finalUrl,
    finalUrl,
    ok: status >= 200 && status < 400,
    status,
    https: isHttps,
    redirects,
    timing: { ttfbMs, totalMs },
    size: { htmlBytes: bodyBytes, contentLength, encoding },
    server: { ip: resolvedIp, server: serverHeader, poweredBy, cdn },
    tls,
    security,
    performance,
    seo,
    accessibility,
    content: {
      title: titleText,
      description,
      metaRobots,
      canonical,
      lang,
      h1,
      h2Count,
      imgCount,
      imgMissingAlt,
      imgNoDimensions,
      scripts: scriptsWithSrc.length,
      blockingScripts,
      stylesheets,
      inlineStyleBlocks,
      hasViewport,
      hasOpenGraph,
      hasStructuredData,
      hasFavicon,
      analytics,
      generator,
      mixedContent,
      internalLinks,
      externalLinks,
      hreflang,
      doctype,
      wordCount,
    },
    robots,
    sitemap,
    scores: {
      performance: scoreOf(performance, { ttfb: 2, load_time: 2, html_size: 1.5, blocking_scripts: 1.5 }),
      security: scoreOf(security, { https: 3, tls: 3, hsts: 1.5, csp: 1, mixed_content: 2 }),
      seo: scoreOf(seo, { title: 2, description: 1.5, robots_meta: 3, h1: 1 }),
      accessibility: scoreOf(accessibility, { img_alt: 2, doc_lang: 1.5, empty_links: 1.5 }),
    },
    notes,
  };
}

/** Helper used by the routes to convert errors into a status. */
export function worstStatus(checks: CheckItem[]): CheckStatus {
  if (checks.some((c) => c.status === 'fail')) return 'fail';
  if (checks.some((c) => c.status === 'warn')) return 'warn';
  return 'pass';
}
