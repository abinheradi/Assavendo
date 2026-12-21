import { NextRequest, NextResponse } from 'next/server';
import { normalizeDomain } from '../../../../lib/services/http';
import { dohAnswers, dohQuery, type DohResponse } from '../../../../lib/services/doh';
import type { CheckItem, DnsReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 's1', 's2', 'dkim', 'mail', 'smtp'];

function answers(res: DohResponse | null, type: number | string): string[] {
  return dohAnswers(res, type as never);
}

function cleanTxt(value: string): string {
  // DoH TXT answers are wrapped in quotes (`"v=spf1 ..."`, sometimes split in several quoted chunks);
  // only strip the outer pair when both ends are actually quoted, otherwise values such as CAA
  // (`0 issue "pki.goog"`) keep their inner quotes intact.
  const trimmed = value.trim();
  const inner = trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed;
  return inner.replace(/"\s+"/g, '').trim();
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'dns-lookup', { max: 30, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const domain = normalizeDomain(request.nextUrl.searchParams.get('domain') ?? '');
  if (!domain) {
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Nom de domaine invalide. Exemple : monsite.com' : 'Invalid domain name. Example: mysite.com' }, { status: 400 });
  }
  try {
    const [aRes, aaaaRes, mxRes, nsRes, txtRes, caaRes, dmarcRes, mtaRes, tlsRptRes] = await Promise.all([
      dohQuery(domain, 'A'),
      dohQuery(domain, 'AAAA'),
      dohQuery(domain, 'MX'),
      dohQuery(domain, 'NS'),
      dohQuery(domain, 'TXT'),
      dohQuery(domain, 'CAA'),
      dohQuery(`_dmarc.${domain}`, 'TXT'),
      dohQuery(`_mta-sts.${domain}`, 'TXT'),
      dohQuery(`_smtp._tls.${domain}`, 'TXT'),
    ]);
    if (!aRes && !nsRes && !mxRes) {
      return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Le service DNS n’a pas répondu. Réessayez dans un instant.' : 'The DNS service did not respond. Try again shortly.' }, { status: 502 });
    }
    const status = aRes?.Status ?? mxRes?.Status ?? 0;
    if (status === 3) {
      return NextResponse.json({ ok: false, error: locale === 'fr' ? `Le domaine ${domain} n’existe pas (NXDOMAIN).` : `The domain ${domain} does not exist (NXDOMAIN).` }, { status: 404 });
    }
    const A = answers(aRes, 1).map((d) => d.split(' ').pop() ?? d);
    const AAAA = answers(aaaaRes, 28).map((d) => d.split(' ').pop() ?? d);
    const rawMx = answers(mxRes, 15).map((line) => {
      const parts = line.trim().split(/\s+/);
      return { priority: Number(parts[0]) || 0, exchange: (parts[1] ?? '').replace(/\.+$/, '') };
    });
    // RFC 7505: a single "0 ." record is a null MX meaning the domain neither sends nor receives mail.
    const nullMx = rawMx.length > 0 && rawMx.every((m) => m.exchange === '');
    const MX = rawMx.filter((m) => m.exchange !== '' && m.exchange !== '#').sort((x, y) => x.priority - y.priority);
    const NS = answers(nsRes, 2).map((d) => d.replace(/\.$/, ''));
    const TXT = answers(txtRes, 16).map(cleanTxt);
    const CAA = answers(caaRes, 257).map(cleanTxt);
    const SPF = TXT.filter((t) => /^v=spf1/i.test(t));
    const DMARC = answers(dmarcRes, 16).map(cleanTxt).filter((t) => /^v=DMARC1/i.test(t));
    const MTA_STS = answers(mtaRes, 16).map(cleanTxt).filter((t) => /^v=STSv1/i.test(t));
    const TLS_RPT = answers(tlsRptRes, 16).map(cleanTxt).filter((t) => /^v=TLSRPTv1/i.test(t));

    // Extra selectors can be supplied by the visitor: comma separated, valid DNS labels only (max 5).
    const extraSelectors = (request.nextUrl.searchParams.get('selectors') ?? '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter((x) => /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(x) && !DKIM_SELECTORS.includes(x))
      .slice(0, 5);
    const selectorsToCheck = [...DKIM_SELECTORS, ...extraSelectors];
    const dkimResults = await Promise.all(
      selectorsToCheck.map(async (selector) => {
        const res = await dohQuery(`${selector}._domainkey.${domain}`, 'TXT', 4500);
        // Only a real public key counts: "v=DKIM1; p=" with an empty key means no usable key.
        // Some providers publish a selector without the v= tag, so accept any record carrying a long key.
        const values = answers(res, 16)
          .map(cleanTxt)
          .filter((t) => /p=[A-Za-z0-9+/]{16,}/.test(t));
        return values.length ? { selector, value: values[0] } : null;
      }),
    );
    const rawDkim = dkimResults.filter((d): d is { selector: string; value: string } => Boolean(d));
    // Several selectors returning the exact same record means a wildcard DNS answer, not real keys.
    const valueCounts = new Map<string, number>();
    for (const d of rawDkim) valueCounts.set(d.value, (valueCounts.get(d.value) ?? 0) + 1);
    const DKIM = rawDkim.filter((d) => (valueCounts.get(d.value) ?? 0) === 1);
    const dnssec = Boolean(aRes?.AD);

    const checks: CheckItem[] = [];
    const fr = locale === 'fr';
    checks.push({ id: 'a', label: fr ? 'Enregistrement A (le site pointe quelque part)' : 'A record (the site points somewhere)', status: A.length ? 'pass' : 'fail', detail: A.length ? A.join(', ') : fr ? 'Aucun enregistrement A.' : 'No A record.' });
    checks.push({ id: 'ns', label: fr ? 'Serveurs de noms (NS)' : 'Name servers (NS)', status: NS.length >= 2 ? 'pass' : NS.length === 1 ? 'warn' : 'fail', detail: NS.length ? NS.join(', ') : fr ? 'Aucun NS.' : 'No NS.' });
    checks.push({
      id: 'mx',
      label: fr ? 'Messagerie (MX) : peut recevoir des e-mails' : 'Mail (MX): can receive email',
      status: MX.length ? 'pass' : nullMx ? 'info' : 'warn',
      detail: MX.length
        ? MX.map((m) => `${m.priority} ${m.exchange}`).join(', ')
        : nullMx
          ? fr
            ? 'MX nul (RFC 7505) : le domaine est déclaré sans réception d’e-mails. C’est normal s’il ne sert qu’à envoyer.'
            : 'Null MX (RFC 7505): the domain is declared as not receiving email. Normal if it only sends.'
          : fr
            ? 'Aucun MX : le domaine ne reçoit pas d’e-mail.'
            : 'No MX: the domain receives no email.',
    });
    const spfStatus = SPF.length === 1 ? (/[-~]all\s*$/i.test(SPF[0]) ? 'pass' : 'warn') : SPF.length === 0 ? 'fail' : 'warn';
    checks.push({ id: 'spf', label: 'SPF', status: spfStatus, detail: SPF.length ? SPF.join(' | ') : fr ? 'Aucun SPF : les e-mails risquent le spam.' : 'No SPF: emails risk going to spam.' });
    checks.push({ id: 'dkim', label: 'DKIM', status: DKIM.length ? 'pass' : 'warn', detail: DKIM.length ? (fr ? `Sélecteur(s) trouvé(s) : ${DKIM.map((d) => d.selector).join(', ')}` : `Selector(s) found: ${DKIM.map((d) => d.selector).join(', ')}`) : fr ? 'Aucun sélecteur courant trouvé (d’autres sélecteurs peuvent exister).' : 'No common selector found (other selectors may exist).' });
    const dmarcPolicy = DMARC[0]?.match(/p=(\w+)/i)?.[1] ?? null;
    checks.push({ id: 'dmarc', label: 'DMARC', status: DMARC.length ? (dmarcPolicy && /none/i.test(dmarcPolicy) ? 'warn' : 'pass') : 'fail', detail: DMARC.length ? DMARC.join(' | ') : fr ? 'Aucun DMARC : aucune règle en cas d’usurpation.' : 'No DMARC: no rule against spoofing.' });
    checks.push({ id: 'txt', label: fr ? 'Enregistrements TXT' : 'TXT records', status: TXT.length ? 'pass' : 'info', detail: TXT.length ? `${TXT.length}` : fr ? 'Aucun' : 'None' });
    checks.push({ id: 'caa', label: 'CAA', status: CAA.length ? 'pass' : 'info', detail: CAA.length ? CAA.join(' | ') : fr ? 'Aucun CAA (optionnel).' : 'No CAA (optional).' });
    checks.push({ id: 'dnssec', label: 'DNSSEC', status: dnssec ? 'pass' : 'info', detail: dnssec ? (fr ? 'Signé et validé.' : 'Signed and validated.') : fr ? 'Non activé (optionnel).' : 'Not enabled (optional).' });
    checks.push({ id: 'aaaa', label: 'IPv6 (AAAA)', status: AAAA.length ? 'pass' : 'info', detail: AAAA.length ? AAAA.join(', ') : fr ? 'Aucun AAAA (optionnel).' : 'No AAAA (optional).' });

    checks.push({ id: 'mta_sts', label: 'MTA-STS', status: MTA_STS.length ? 'pass' : 'info', detail: MTA_STS.length ? MTA_STS.join(' | ') : fr ? 'Non configuré (optionnel) : renforce le chiffrement des e-mails entrants.' : 'Not configured (optional): strengthens incoming email encryption.' });
    checks.push({ id: 'tls_rpt', label: 'TLS-RPT', status: TLS_RPT.length ? 'pass' : 'info', detail: TLS_RPT.length ? TLS_RPT.join(' | ') : fr ? 'Non configuré (optionnel) : rapports d’échec TLS.' : 'Not configured (optional): TLS failure reports.' });

    const report: DnsReport = {
      domain,
      checks,
      records: { A, AAAA, MX, NS, TXT, CAA, SPF, DMARC, DKIM, MTA_STS, TLS_RPT },
      dnssec,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('dns tool failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Le diagnostic DNS a échoué.' : 'DNS diagnosis failed.' }, { status: 500 });
  }
}
