'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Package, Plus } from 'lucide-react';
import type { AdminLang } from '../i18n';
import { Btn, Chip, Empty } from '../ui';
import { statusLabel } from '../labels';
import { formatMoney } from '../../../lib/money';
import type { ProductRow } from '../types';

/** The five statuses a listing can live in — one block each, opened by the floating menu. */
const STATUSES = [
  { id: 'published', tone: 'ok' },
  { id: 'draft', tone: 'muted' },
  { id: 'pending_review', tone: 'warn' },
  { id: 'suspended', tone: 'danger' },
  { id: 'archived', tone: 'muted' },
] as const;

export type ProductStatusId = typeof STATUSES[number]['id'];

export const PRODUCT_STATUS_IDS: ProductStatusId[] = STATUSES.map((entry) => entry.id as ProductStatusId);

export function productStatusLabel(status: string, lang: AdminLang): string {
  return statusLabel(status || 'draft', lang);
}

/**
 * The catalogue, grouped by status.
 *
 * A single table mixed published, drafts, suspended and archived listings: finding « what is
 * actually on sale » meant scrolling and reading every row. Each status is now its own block with
 * its count; the block opens on click (and from the floating menu) and lists only its own rows.
 */
export function ProductStatusBlocks({
  lang,
  products,
  query,
  onEdit,
  onCatalog,
  onAdd,
  openStatus,
  onOpenStatusChange,
}: {
  lang: AdminLang;
  products: ProductRow[];
  query: string;
  onEdit: (product: ProductRow) => void;
  onCatalog: (product: ProductRow) => void;
  onAdd: () => void;
  /** Status block the floating menu asked to open. */
  openStatus: string | null;
  onOpenStatusChange: (status: string | null) => void;
}) {
  const fr = lang === 'fr';
  const [open, setOpen] = useState<Record<string, boolean>>({ published: true });

  /* The floating menu opens the block it jumps to. */
  useEffect(() => {
    if (!openStatus) return;
    setOpen((current) => ({ ...current, [openStatus]: true }));
    onOpenStatusChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openStatus]);

  /* A search must show its hits, wherever they are: everything opens while a query is typed. */
  const searching = query.trim().length > 0;

  const grouped = STATUSES.map((status) => ({
    ...status,
    rows: products.filter((product) => (product.status || 'draft') === status.id),
  }));
  /* A status the UI does not know (legacy row) is shown as a draft instead of disappearing. */
  const orphans = products.filter((product) => !STATUSES.some((status) => status.id === (product.status || 'draft')));
  if (orphans.length) {
    const draft = grouped.find((status) => status.id === 'draft');
    if (draft) draft.rows = [...draft.rows, ...orphans];
  }

  if (!products.length) {
    return (
      <Empty
        icon={<Package size={20} />}
        title={query
          ? (fr ? 'Aucun produit ne correspond à votre recherche' : 'No products match your search')
          : (fr ? 'Votre catalogue est prêt pour sa première annonce.' : 'Your catalogue is ready for its first listing.')}
        text={query
          ? (fr ? 'Essayez un autre titre, slug ou SKU.' : 'Try another title, slug or SKU.')
          : (fr ? 'Ajoutez un vrai produit ou service ; aucun exemple n’est préchargé.' : 'Add a real product or service; no sample listings are preloaded.')}
        action={!query ? <Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={onAdd}>{fr ? 'Ajouter un produit' : 'Add product'}</Btn> : undefined}
      />
    );
  }

  return (
    <>
      {grouped.map((status) => {
        const isOpen = searching || Boolean(open[status.id]);
        return (
          <details
            key={status.id}
            id={`prod-${status.id}`}
            className="adm-status-block adm-anchor-target"
            open={isOpen}
            onToggle={(event) => {
              const next = (event.currentTarget as HTMLDetailsElement).open;
              setOpen((current) => ({ ...current, [status.id]: next }));
            }}
          >
            <summary>
              <Chip tone={status.tone as 'ok' | 'muted' | 'warn' | 'danger'}>{productStatusLabel(status.id, lang)}</Chip>
              <span className="adm-status-title">
                {status.rows.length} {fr ? `produit${status.rows.length === 1 ? '' : 's'}` : `item${status.rows.length === 1 ? '' : 's'}`}
              </span>
              <span className="adm-status-sub">
                {status.id === 'published'
                  ? (fr ? 'visibles en boutique' : 'live on the storefront')
                  : status.id === 'draft'
                    ? (fr ? 'en préparation, hors boutique' : 'in preparation, not on sale')
                    : status.id === 'pending_review'
                      ? (fr ? 'en attente de validation' : 'awaiting review')
                      : status.id === 'suspended'
                        ? (fr ? 'retirés temporairement' : 'temporarily withdrawn')
                        : (fr ? 'archivés, conservés pour l’historique' : 'archived, kept for the record')}
              </span>
              <span className="adm-status-spacer" />
              <ChevronDown size={15} className="adm-status-chev" aria-hidden="true" />
            </summary>

            {status.rows.length === 0 ? (
              <div className="adm-card-section">
                <p style={{ fontSize: 12.5, color: 'var(--adm-ink-3)', margin: 0 }}>
                  {fr ? 'Aucun produit dans ce statut.' : 'No product in this status.'}
                </p>
              </div>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>{fr ? 'Produit' : 'Product'}</th>
                      <th>{fr ? 'Type' : 'Type'}</th>
                      <th className="cell-num">{fr ? 'Prix de base' : 'Base price'}</th>
                      <th className="cell-num">Stock</th>
                      <th>{fr ? 'Visibilité' : 'Visibility'}</th>
                      <th><span className="sr-only">{fr ? 'Actions' : 'Actions'}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.rows.map((product) => (
                      <tr key={product.id}>
                        <td>
                          <span className="cell-main">{product.title_en}</span>
                          <span className="cell-sub">{product.title_fr} · /{product.slug}{product.sku ? ` · ${product.sku}` : ''}</span>
                        </td>
                        <td>
                          <Chip tone="info">{statusLabel(product.product_type || product.kind, lang)}</Chip>
                          {product.b2b_only && (
                            <span className="cell-sub">{fr ? 'B2B uniquement' : 'B2B only'}</span>
                          )}
                        </td>
                        <td className="cell-num">{formatMoney(product.base_price_minor, product.base_currency)}</td>
                        <td className="cell-num">{product.track_inventory ? (product.inventory_count ?? 0) : '∞'}</td>
                        <td>
                          {product.visible
                            ? <span className="cell-sub">{fr ? 'Visible' : 'Visible'}</span>
                            : <span className="cell-sub">{fr ? 'Masqué' : 'Hidden'}</span>}
                        </td>
                        <td>
                          <div className="adm-row-actions">
                            <button type="button" className="adm-link-btn" onClick={() => onEdit(product)}>{fr ? 'Modifier' : 'Edit'}</button>
                            {product.id && <button type="button" className="adm-link-btn" onClick={() => onCatalog(product)}>{fr ? 'Catalogue' : 'Catalog'}</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </details>
        );
      })}
    </>
  );
}
