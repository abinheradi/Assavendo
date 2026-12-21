import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { bulkCheckDetailed, checkDomainDetailed, dnaGatewayConfigured, fetchGatewayHealth, fetchTldCatalogueDetailed } from '../../../../../lib/domains/dna';

export const dynamic = 'force-dynamic';
/* Trois appels vers une instance qui peut dormir : on laisse à la fonction le temps du réveil. */
export const maxDuration = 60;

/**
 * Diagnostic de la passerelle du registraire.
 *
 * Quand la recherche affiche « À vérifier » partout, la boutique ne peut plus vendre et rien ne
 * dit pourquoi. Cet écran interroge les trois chemins utilisés en production — catalogue, un nom
 * seul, un nom en lot — et rend le statut HTTP et le code exact de chacun. Le propriétaire peut
 * alors transmettre la ligne fautive au lieu de chercher à l'aveugle.
 */

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!c.isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!c.aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });
  return null;
}

function probeName(raw: string | null): string {
  const value = String(raw ?? '').trim().toLowerCase();
  if (/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.[a-z]{2,24}$/.test(value)) return value;
  /* Un nom qui ne sera jamais pris, pour distinguer « service muet » de « nom déjà vendu ». */
  return `assavendo-diagnostic-${Date.now().toString(36)}.com`;
}

export async function GET(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;

  const domain = probeName(request.nextUrl.searchParams.get('domain'));
  const started = Date.now();

  const [catalogue, single, bulk, health] = await Promise.all([
    fetchTldCatalogueDetailed('USD'),
    checkDomainDetailed(domain),
    bulkCheckDetailed([domain]),
    fetchGatewayHealth(),
  ]);

  return NextResponse.json({
    gateway: {
      configured: dnaGatewayConfigured(),
      urlPresent: Boolean((process.env.DNA_GATEWAY_URL ?? '').trim()),
      tokenPresent: Boolean((process.env.DNA_GATEWAY_TOKEN ?? '').trim()),
    },
    probe: domain,
    elapsedMs: Date.now() - started,
    /* La passerelle accepte-t-elle de dépenser le solde revendeur ? Sans `register: true`, un
       client paierait un domaine que le registraire refuserait de créer. */
    paid: {
      reachable: health ? health.ok : false,
      register: health?.register ?? null,
      dnaConfigured: health?.dnaConfigured ?? null,
      tokenConfigured: health?.tokenConfigured ?? null,
      error: health?.error ?? (health ? null : 'gateway_unconfigured'),
    },
    /* Catalogue : sert la grille des extensions (prix). */
    catalogue: {
      ok: catalogue.ok,
      status: catalogue.status ?? null,
      error: catalogue.error ?? null,
      accountSuspended: catalogue.accountSuspended === true,
      priceGroup: catalogue.priceGroup ?? null,
      total: catalogue.totalCount ?? null,
      received: catalogue.items?.length ?? 0,
    },
    /* Un nom seul : c'est le chemin de secours du bouton « Vérifier ». */
    single: {
      status: single.check?.status ?? null,
      httpStatus: single.status,
      error: single.error,
      message: single.message,
    },
    /* Le lot de 30 : c'est ce qu'utilise la recherche du site. */
    bulk: {
      ok: bulk.results !== null,
      status: bulk.results?.[0]?.status ?? null,
      httpStatus: bulk.status,
      error: bulk.error,
      message: bulk.message,
      unconfigured: bulk.unconfigured === true,
    },
    /* Ce que la boutique en fait : sans lot et sans nom seul, aucun bouton d'achat. */
    verdict: bulk.results !== null || (single.check !== null && single.check.status !== 'unknown')
      ? 'ok'
      : 'registry_unreachable',
  });
}
