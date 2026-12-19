import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import {
  importSupplierProduct,
  specsToText,
  supplierConfigs,
  SupplierImportError,
  type ImportedProduct,
} from '../../../../../lib/suppliers';
import { enrichSupplierMedia } from '../../../../../lib/suppliers/media';
import { ensureCategory } from '../../../../../lib/commerce/category-tree';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
}

/**
 * The supplier that will actually ship: the one picked in the form, otherwise the first active
 * supplier matching the provider, otherwise the first active supplier. Without it a physical
 * product cannot be published, which is exactly how imports used to get stuck.
 */
async function resolveSupplier(sb: ReturnType<typeof createAdminClient>, provider: string, requested: string | null): Promise<string | null> {
  if (requested) return requested;
  const { data } = await sb.from('suppliers').select('id,name,status').order('name').limit(50);
  const active = ((data ?? []) as Array<{ id: string; name: string; status: string }>).filter((row) => row.status === 'active');
  if (!active.length) return null;
  const wanted = provider === 'cj' ? /c\s*j|dropship/i : /ali/i;
  return (active.find((row) => wanted.test(row.name)) ?? active[0]).id;
}

/** Supplier record plus whatever media the listing page shows beyond it. */
async function importSupplierMedia(url: string): Promise<ImportedProduct> {
  const record = await importSupplierProduct(url);
  return enrichSupplierMedia(record);
}

/**
 * Supplier import endpoint.
 *
 * POST { url }                → returns the authoritative product record (preview).
 * POST { url, createDraft:true } → stores it as a draft product so the operator can
 *                                  review images, parameters and price before publishing.
 */
export async function POST(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!ctx.aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const url = typeof body.url === 'string' ? body.url : '';
  const createDraft = body.createDraft === true;

  let product: ImportedProduct;
  try {
    product = await importSupplierMedia(url);
  } catch (error) {
    if (error instanceof SupplierImportError) {
      return NextResponse.json({ error: error.message, code: error.code, suppliers: supplierConfigs() }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Supplier import failed.';
    return NextResponse.json({ error: message, code: 'supplier_import_failed', suppliers: supplierConfigs() }, { status: 502 });
  }

  if (!createDraft) {
    return NextResponse.json({ product, suppliers: supplierConfigs(), description: specsToText(product, true) });
  }

  const sb = createAdminClient();
  const baseSlug = slugify(product.title) || `${product.provider}-${product.externalId.toLowerCase()}`;
  const supplierId = typeof body.supplierId === 'string' && /^[0-9a-f-]{36}$/i.test(body.supplierId) ? body.supplierId : null;

  /* One draft per supplier reference: re-importing refreshes the same product. */
  const { data: existing } = await sb
    .from('products')
    .select('id, slug, category_id, supplier_id, base_price_minor, cost_price_minor')
    .eq('metadata->>supplier_product_id', product.externalId)
    .maybeSingle();

  /* The supplier names its own category; the shop maps it, and creates the missing subcategory so
     the listing never lands uncategorised. */
  const category = await ensureCategory(sb, product.categoryHints, 'physical_dropship');
  const resolvedSupplierId = await resolveSupplier(sb, product.provider, supplierId);

  /* Refreshed on every import: the supplier is authoritative on its own content, price and MOQ.
     Lifecycle (status, visibility, type, category, supplier link) is only set when the draft is
     created — a re-import must not send a published product back to draft, nor undo an admin's
     decision to sell it as something else. */
  const content: Record<string, unknown> = {
    slug: existing?.slug ?? baseSlug,
    sku: product.variants[0]?.sku ?? `SUP-${product.externalId.slice(0, 24)}`,
    title_en: product.title,
    title_fr: product.title,
    short_description_en: product.title.slice(0, 160),
    short_description_fr: product.title.slice(0, 160),
    description_en: `${product.description}\n\n${specsToText(product, false)}`.trim().slice(0, 20000),
    description_fr: `${product.description}\n\n${specsToText(product, true)}`.trim().slice(0, 20000),
    base_currency: product.currency,
    image_url: product.images[0] ?? null,
    gallery: product.images.slice(1, 20),
    video_urls: product.videos.slice(0, 6),
    category_id: category.categoryId,

    min_order_quantity: product.moq ?? 1,
    metadata: {
      source: 'supplier_api',
      supplier_provider: product.provider,
      supplier_product_id: product.externalId,
      supplier_source_url: product.sourceUrl,
      supplier_specs: product.specs,
      supplier_variants: product.variants,
      supplier_videos: product.videoRecords ?? [],
      supplier_shipping_days: product.shippingDays,
      supplier_stock: product.stock,
      supplier_imported_at: product.fetchedAt,
      supplier_media: { images: product.images.length, videos: product.videos.length },
      /* Kept so the admin screen can say *why* a field is empty instead of showing a blank price. */
      supplier_diagnostics: {
        price_minor: product.priceMinor,
        variants: product.variants.length,
        videos: product.videos.length,
        paid_videos_skipped: product.videosSkippedPaid ?? 0,
      },
      supplier_category: { hints: product.categoryHints, matched: category.categoryId, created: category.created },
    },
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const changes: Record<string, unknown> = { ...content };
    /* The supplier price is the cost, never the shelf price: a re-import must not overwrite the
       selling price an admin set (nor reset it to 0 when the supplier returns no price). */
    if (product.priceMinor !== null) changes.cost_price_minor = product.priceMinor;
    if (!Number(existing.base_price_minor) && product.priceMinor) changes.base_price_minor = product.priceMinor;
    changes.supplier_id = resolvedSupplierId ?? existing.supplier_id ?? null;
    /* An admin's own category choice wins; the mapping only fills a hole. */
    changes.category_id = existing.category_id ?? category.categoryId;
    const { data, error } = await sb.from('products').update(changes).eq('id', existing.id).select('id, slug').single();
    if (error) return NextResponse.json({ error: 'Could not update the draft product.', code: 'draft_update_failed' }, { status: 500 });
    return NextResponse.json({ product: data, imported: product, category, created: false });
  }

  const row: Record<string, unknown> = {
    ...content,
    /* A draft starts at the supplier price; the operator raises it before publishing. */
    base_price_minor: product.priceMinor ?? 0,
    cost_price_minor: product.priceMinor ?? null,
    product_type: 'physical_dropship',
    kind: 'physical',
    status: 'draft',
    visible: false,
    b2b_only: false,
    supplier_id: resolvedSupplierId,
    track_inventory: false,
  };
  const { data, error } = await sb.from('products').insert(row).select('id, slug').single();
  if (error) {
    const duplicate = error.code === '23505';
    return NextResponse.json(
      { error: duplicate ? 'A product with this slug or SKU already exists.' : 'Could not create the draft product.', code: duplicate ? 'duplicate' : 'draft_create_failed' },
      { status: 400 },
    );
  }
  return NextResponse.json({ product: data, imported: product, category, created: true }, { status: 201 });
}
