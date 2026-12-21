import { createAdminClient } from '../supabase/admin';
import { isDigitalType, type ProductType } from './types';

/**
 * Digital delivery, in one place.
 *
 * A purchase of a digital product becomes a `download_grants` row per purchased line and file.
 * The grant id *is* the capability: it is unguessable, revocable, limited in downloads and in
 * time, and it is what the buyer receives — in the order page and in the delivery e-mail.
 *
 * The payment webhook, the post-payment page and the admin "send the links" action all go
 * through `ensureDownloadGrants`, so a retried webhook, a late file upload or a lost e-mail can
 * never produce a second link or an order without one.
 */

export interface DownloadGrant {
  id: string;
  /** The capability that goes into links: `download_grants.token`, never the row id. */
  token: string;
  title: string;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  revokedAt: string | null;
  orderItemId: string | null;
}

interface GrantRow {
  id: string;
  token: string;
  title: string | null;
  expires_at: string | null;
  max_downloads: number | null;
  download_count: number | null;
  revoked_at: string | null;
  order_item_id: string | null;
}

function toGrant(row: GrantRow): DownloadGrant {
  return {
    id: row.id,
    token: row.token,
    title: row.title ?? '',
    expiresAt: row.expires_at,
    maxDownloads: row.max_downloads,
    downloadCount: Number(row.download_count ?? 0),
    revokedAt: row.revoked_at,
    orderItemId: row.order_item_id,
  };
}

/** Absolute delivery URL; the token is the capability, the locale only picks the message. */
export function downloadUrl(token: string, locale: string): string {
  const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
  return `${base}/api/download/${token}?locale=${locale === 'en' ? 'en' : 'fr'}`;
}

/**
 * Creates the grants that are missing for an order and returns every usable one.
 * Idempotent by design: `created` only counts the rows this call actually added.
 */
export async function ensureDownloadGrants(orderId: string): Promise<{
  grants: DownloadGrant[];
  created: number;
  digitalLines: number;
  pending: boolean;
}> {
  const sb = createAdminClient();
  const { data: order } = await sb
    .from('orders')
    .select('id, customer_id, customer_email')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return { grants: [], created: 0, digitalLines: 0, pending: false };

  const { data: items } = await sb
    .from('order_items')
    .select('id, product_id, product_type, variant_id, title_snapshot')
    .eq('order_id', orderId);
  const lines = ((items ?? []) as Array<{
    id: string;
    product_id: string | null;
    product_type: ProductType | null;
    variant_id: string | null;
    title_snapshot: string;
  }>).filter((item) => item.product_type && isDigitalType(item.product_type));

  const existing = async () => {
    const { data } = await sb
      .from('download_grants')
      .select('id, token, title, expires_at, max_downloads, download_count, revoked_at, order_item_id')
      .eq('order_id', orderId)
      .order('created_at');
    return ((data ?? []) as GrantRow[]).map(toGrant);
  };

  if (!lines.length) return { grants: await existing(), created: 0, digitalLines: 0, pending: false };

  const productIds = Array.from(new Set(lines.map((l) => l.product_id).filter((id): id is string => Boolean(id))));
  const { data: files } = await sb
    .from('product_files')
    .select('id, product_id, variant_id, title, max_downloads, access_days')
    .in('product_id', productIds)
    .eq('active', true);
  const fileRows = (files ?? []) as Array<{
    id: string;
    product_id: string;
    variant_id: string | null;
    title: string | null;
    max_downloads: number | null;
    access_days: number | null;
  }>;

  const before = await existing();
  const rows: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    const candidates = fileRows.filter(
      (file) => file.product_id === line.product_id && (file.variant_id === null || file.variant_id === line.variant_id),
    );
    const exact = candidates.filter((file) => file.variant_id === line.variant_id);
    const forLine = exact.length ? exact : candidates.filter((file) => file.variant_id === null);
    for (const file of forLine) {
      rows.push({
        order_id: orderId,
        order_item_id: line.id,
        user_id: order.customer_id ?? null,
        email: order.customer_email ?? null,
        product_id: line.product_id,
        file_id: file.id,
        title: file.title || line.title_snapshot,
        expires_at: file.access_days ? new Date(Date.now() + file.access_days * 86_400_000).toISOString() : null,
        max_downloads: file.max_downloads ?? null,
      });
    }
  }

  if (!rows.length) {
    /* Digital lines but no active file: nothing to hand out. The order event says so, and the
       admin can attach the file then send the links from the order screen. */
    return { grants: await existing(), created: 0, digitalLines: lines.length, pending: true };
  }

  const { error } = await sb
    .from('download_grants')
    .upsert(rows, { onConflict: 'order_item_id,file_id', ignoreDuplicates: true });
  if (error) {
    /* Une commande numérique payée sans lien est une livraison manquée : elle doit apparaître
       dans la console admin, pas seulement dans les journaux du serveur. */
    console.error('Download grant creation failed', error.message);
    const { alertAdmin } = await import('../notify/alerts');
    await alertAdmin({
      subject: 'Téléchargements non créés',
      summary: 'Les liens de téléchargement d’une commande payée n’ont pas pu être créés.',
      fields: [
        ['Commande', orderId],
        ['Lignes', String(rows.length)],
        ['Erreur base', error.message],
      ],
      action: 'Vérifier les fichiers du produit puis renvoyer les liens depuis Admin › Commandes.',
      kind: 'downloads',
      severity: 'error',
      orderId,
    }).catch(() => undefined);
  }

  const after = await existing();
  return { grants: after, created: Math.max(0, after.length - before.length), digitalLines: lines.length, pending: false };
}

/** Grants a buyer may still use: not revoked, not expired, quota left. */
export function usableGrants(grants: DownloadGrant[]): DownloadGrant[] {
  const now = Date.now();
  return grants.filter((grant) => {
    if (grant.revokedAt) return false;
    if (grant.expiresAt && new Date(grant.expiresAt).getTime() <= now) return false;
    if (grant.maxDownloads !== null && grant.downloadCount >= grant.maxDownloads) return false;
    return true;
  });
}
