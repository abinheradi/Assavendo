import { NextRequest, NextResponse } from 'next/server';
import { normalizeUrl } from '../../../../lib/services/http';
import type { ArchiveReport, ArchiveSnapshot, CheckItem } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface CdxRow {
  timestamp?: string;
  original?: string;
  statuscode?: string;
}

function formatTimestamp(ts: string): string {
  // CDX timestamps are YYYYMMDDhhmmss
  const y = ts.slice(0, 4);
  const m = ts.slice(4, 6);
  const d = ts.slice(6, 8);
  return y && m && d ? `${y}-${m}-${d}` : ts;
}

async function cdx(url: string, limit: 1 | -1): Promise<{ rows: CdxRow[]; ok: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(
      `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&output=json&limit=${limit}&fl=timestamp,original,statuscode&collapse=timestamp:8&filter=statuscode:200`,
      { signal: controller.signal, headers: { accept: 'application/json' }, cache: 'no-store' },
    );
    if (!res.ok) return { rows: [], ok: false };
    const json = (await res.json().catch(() => null)) as unknown;
    if (!Array.isArray(json)) return { rows: [], ok: true };
    const data = json.slice(1) as unknown[][];
    const rows: CdxRow[] = data.map((r) => ({
      timestamp: typeof r[0] === 'string' ? r[0] : undefined,
      original: typeof r[1] === 'string' ? r[1] : undefined,
      statuscode: typeof r[2] === 'string' ? r[2] : undefined,
    }));
    return { rows, ok: true };
  } catch {
    return { rows: [], ok: false };
  } finally {
    clearTimeout(timer);
  }
}

function toSnapshot(row: CdxRow | undefined): ArchiveSnapshot | null {
  if (!row?.timestamp) return null;
  return {
    timestamp: row.timestamp,
    url: `https://web.archive.org/web/${row.timestamp}/${row.original ?? ''}`,
    status: row.statuscode ? Number(row.statuscode) || null : null,
  };
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'archive.org', { max: 20, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const normalized = normalizeUrl(request.nextUrl.searchParams.get('url') ?? request.nextUrl.searchParams.get('domain') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: fr ? 'Adresse invalide. Exemple : monsite.com' : 'Invalid address. Example: mysite.com' }, { status: 400 });
  }
  const domain = normalized.url.hostname;
  try {
    const [firstRes, lastRes] = await Promise.all([cdx(domain, 1), cdx(domain, -1)]);
    if (!firstRes.ok && !lastRes.ok) {
      return NextResponse.json({ ok: false, error: fr ? 'Le service d’archives Wayback n’a pas répondu. Réessayez dans un instant.' : 'The Wayback archive service did not respond. Try again shortly.' }, { status: 502 });
    }
    const first = toSnapshot(firstRes.rows[0]);
    const last = toSnapshot(lastRes.rows[lastRes.rows.length - 1]);
    const archived = Boolean(first || last);

    const checks: CheckItem[] = [
      {
        id: 'archived',
        label: fr ? 'Site archivé par la Wayback Machine' : 'Site archived by the Wayback Machine',
        status: archived ? 'pass' : 'info',
        detail: archived
          ? fr
            ? 'Des captures publiques existent.'
            : 'Public captures exist.'
          : fr
            ? 'Aucune capture publique : le site est récent ou a demandé son retrait.'
            : 'No public capture: the site is new or opted out.',
      },
      {
        id: 'first',
        label: fr ? 'Première capture connue' : 'Earliest known capture',
        status: first ? 'info' : 'info',
        detail: first ? formatTimestamp(first.timestamp) : fr ? 'Aucune.' : 'None.',
      },
      {
        id: 'last',
        label: fr ? 'Dernière capture connue' : 'Latest known capture',
        status: last ? 'info' : 'info',
        detail: last ? formatTimestamp(last.timestamp) : fr ? 'Aucune.' : 'None.',
      },
      {
        id: 'value',
        label: fr ? 'Utilité pour un dépannage' : 'Use for troubleshooting',
        status: 'info',
        detail: archived
          ? fr
            ? 'En cas de site cassé ou piraté, les captures permettent de retrouver d’anciens textes, images et pages.'
            : 'If a site is broken or hacked, captures help retrieve old texts, images and pages.'
          : fr
            ? 'Sans capture, il faut se fier aux sauvegardes de l’hébergeur.'
            : 'Without captures, rely on hosting backups.',
      },
    ];

    const report: ArchiveReport = {
      domain,
      archived,
      first,
      last,
      pages: null,
      checks,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('archive tool failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: fr ? 'La recherche dans les archives a échoué.' : 'Archive lookup failed.' }, { status: 500 });
  }
}
