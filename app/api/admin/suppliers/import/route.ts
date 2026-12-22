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
import { cleanSpecValue, stripInjectedInstructions, stripSupplierIdentity } from '../../../../../lib/suppliers/sanitize';
import { looksLikeProductTitle } from '../../../../../lib/suppliers/variant-label';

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

  /* Supplier specification rows become the product's own spec sheet (« Fiche technique »), so the
     buyer reads the material, the packing list and the measurements without leaving the shop. */
  const specMap: Record<string, string> = {};
  for (const spec of product.specs) {
    const label = cleanSpecValue(spec.label).slice(0, 60);
    const value = cleanSpecValue(spec.value);
    if (!label || !value || specMap[label]) continue;
    specMap[label] = value;
    if (Object.keys(specMap).length >= 30) break;
  }

  /* Le texte du fournisseur passe par deux filtres : on retire d'abord les consignes adressées à
     un agent (elle finissaient publiées telles quelles sur la fiche), puis l'identité du
     fournisseur. Ce qui a été retiré est consigné dans `metadata`, pour ne pas effacer du contenu
     sans laisser de trace. */
  const en = stripInjectedInstructions(`${product.description}\n\n${specsToText(product, false)}`);
  const fr = stripInjectedInstructions(`${product.description}\n\n${specsToText(product, true)}`);
  const descriptionEn = stripSupplierIdentity(en.text);
  const descriptionFr = stripSupplierIdentity(fr.text);
  const removedContent = Array.from(new Set([...en.removed, ...fr.removed]));

  /* Refreshed on every import: the supplier is authoritative on its own content, price, media and
     measurements. Lifecycle (status, visibility, type, category, supplier link) is only set when
     the draft is created, a re-import must not send a published product back to draft, nor undo
     an admin's decision to sell it as something else. */
  const content: Record<string, unknown> = {
    slug: existing?.slug ?? baseSlug,
    sku: product.variants[0]?.sku ?? `SUP-${product.externalId.slice(0, 24)}`,
    title_en: product.title,
    title_fr: product.title,
    short_description_en: product.title.slice(0, 160),
    short_description_fr: product.title.slice(0, 160),
    description_en: descriptionEn.slice(0, 20000),
    description_fr: descriptionFr.slice(0, 20000),
    base_currency: product.currency,
    image_url: product.images[0] ?? null,
    gallery: product.images.slice(1, 20),
    video_urls: product.videos.slice(0, 6),
    category_id: category.categoryId,
    min_order_quantity: product.moq ?? 1,
    /* Shipping facts the customer needs: weight, dimensions, origin, handling time, warranty. */
    weight_grams: product.weightGrams ?? null,
    length_mm: product.lengthMm ?? null,
    width_mm: product.widthMm ?? null,
    height_mm: product.heightMm ?? null,
    origin_country: product.originCountry ?? null,
    hs_code: product.hsCode ?? null,
    supplier_sku: product.supplierSku ?? null,
    supplier_url: product.sourceUrl,
    processing_days: product.processingDays ?? null,
    warranty_months: product.warrantyMonths ?? null,
    specs: specMap,
    metadata: {
      source: 'supplier_api',
      supplier_provider: product.provider,
      supplier_product_id: product.externalId,
      supplier_source_url: product.sourceUrl,
      supplier_name: product.supplierName ?? null,
      supplier_specs: product.specs,
      supplier_variants: product.variants,
      supplier_videos: product.videoRecords ?? [],
      supplier_shipping_days: product.shippingDays,
      supplier_stock: product.stock,
      supplier_imported_at: product.fetchedAt,
      supplier_media: { images: product.images.length, videos: product.videos.length },
      /* Warehouses that can ship this item, the logistics class of the goods and the customs name:
         the three facts a carrier quote or a customs form needs later. */
      supplier_shipping_origins: product.shippingOrigins ?? (product.originCountry ? [product.originCountry] : []),
      supplier_logistics: product.logistics ?? [],
      supplier_material: product.material ?? null,
      supplier_packing: product.packing ?? null,
      supplier_customs_name: product.customsName ?? null,
      supplier_category_path: product.categoryPath ?? null,
      supplier_warranty_months: product.warrantyMonths ?? null,
      /* Kept so the admin screen can say *why* a field is empty instead of showing a blank price. */
      supplier_diagnostics: {
        price_minor: product.priceMinor,
        variants: product.variants.length,
        videos: product.videos.length,
        paid_videos_skipped: product.videosSkippedPaid ?? 0,
        weight_grams: product.weightGrams ?? null,
        dimensions: product.lengthMm || product.widthMm || product.heightMm
          ? { length_mm: product.lengthMm ?? null, width_mm: product.widthMm ?? null, height_mm: product.heightMm ?? null }
          : null,
        shipping_origins: product.shippingOrigins ?? [],
      },
      supplier_category: { hints: product.categoryHints, matched: category.categoryId, created: category.created },
      /* Texte de fournisseur écarté parce qu'il s'adressait à un programme, pas à un acheteur. */
      supplier_content_removed: removedContent.length ? { at: new Date().toISOString(), blocks: removedContent } : null,
    },
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const changes: Record<string, unknown> = { ...content };
    /* The supplier price is the cost, never the shelf price: a re-import must not overwrite the
       selling price an admin set (nor reset it to 0 when the supplier returns no price). */
    if (product.priceMinor !== null) changes.cost_price_minor = product.priceMinor;
    if (!Number(existing.base_price_minor) && product.priceMinor) changes.base_price_minor = product.priceMinor;
    /* A missing measurement from the supplier must not erase a value the admin corrected. */
    for (const field of ['weight_grams', 'length_mm', 'width_mm', 'height_mm', 'origin_country', 'hs_code', 'supplier_sku', 'processing_days'] as const) {
      if (changes[field] === null || changes[field] === undefined) delete changes[field];
    }
    if (product.warrantyMonths === null || product.warrantyMonths === undefined) delete changes.warranty_months;
    if (!Object.keys(specMap).length) delete changes.specs;
    changes.supplier_id = resolvedSupplierId ?? existing.supplier_id ?? null;
    /* An admin's own category choice wins; the mapping only fills a hole. */
    changes.category_id = existing.category_id ?? category.categoryId;
    const { data, error } = await sb.from('products').update(changes).eq('id', existing.id).select('id, slug').single();
    if (error) return NextResponse.json({ error: 'Could not update the draft product.', code: 'draft_update_failed' }, { status: 500 });
    const variants = await syncSupplierVariants(sb, String(data.id), product);
    const shipping = await ensureSupplierShipping(sb, resolvedSupplierId);
    return NextResponse.json({ product: data, imported: product, category, variants, shipping, created: false });
  }

  const row: Record<string, unknown> = {
    ...content,
    /* A draft starts at the supplier price; the operator raises it before publishing. */
    base_price_minor: product.priceMinor ?? 0,
    cost_price_minor: product.priceMinor ?? null,
    condition: 'new',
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
  const variants = await syncSupplierVariants(sb, String(data.id), product);
  const shipping = await ensureSupplierShipping(sb, resolvedSupplierId);
  return NextResponse.json({ product: data, imported: product, category, variants, shipping, created: true }, { status: 201 });
}

/**
 * Creates the supplier's variants as real product variants.
 *
 * The listing then offers the colours and sizes the supplier actually stocks, and every option
 * carries the `vid` used to place the supplier order. Existing rows are never touched: an admin's
 * name, price override or deactivation survives a re-import. Prices stay `null` so each variant
 * inherits the product's selling price until someone sets a specific one.
 */
async function syncSupplierVariants(
  sb: ReturnType<typeof createAdminClient>,
  productId: string,
  product: ImportedProduct,
): Promise<{ created: number; total: number; renamed: number }> {
  const rows = product.variants.filter((variant) => variant.sku);
  if (!rows.length) return { created: 0, total: 0, renamed: 0 };
  const { data: current } = await sb.from('product_variants').select('id,sku,name_en,name_fr').eq('product_id', productId);
  const existing = (current ?? []) as Array<{ id: string; sku: string | null; name_en: string | null; name_fr: string | null }>;
  const known = new Set(existing.map((row) => String(row.sku ?? '')).filter(Boolean));

  /* A variant used to be stored under the supplier string — the product title repeated once per
     option. Rewrite those rows as the model label, keeping any name the operator edited. */
  const bySku = new Map(existing.map((row) => [String(row.sku ?? ''), row]));
  let renamed = 0;
  for (const variant of rows) {
    const row = bySku.get(String(variant.sku));
    if (!row) continue;
    const storedName = String(row.name_en ?? '').trim();
    const desired = variant.name.slice(0, 160).trim();
    if (!desired || desired === 'Default' || storedName === desired) continue;
    /* Only a placeholder or the repeated product title is overwritten: a label the operator
       renamed by hand stays untouched. */
    const placeholder = !storedName || /^(default|model|mod[eè]le\s*\d*|variante?\s*\d*)$/i.test(storedName);
    if (!placeholder && !looksLikeProductTitle(storedName, product.title)) continue;
    const { error } = await sb
      .from('product_variants')
      .update({ name_en: desired, name_fr: desired })
      .eq('id', row.id);
    if (!error) renamed += 1;
  }

  const missing = rows.filter((variant) => variant.sku && !known.has(variant.sku)).slice(0, 40);
  if (!missing.length) return { created: 0, total: rows.length, renamed };
  const base = known.size;
  const { error } = await sb.from('product_variants').insert(
    missing.map((variant, index) => ({
      product_id: productId,
      name_en: variant.name.slice(0, 160),
      name_fr: variant.name.slice(0, 160),
      sku: variant.sku,
      price_override_minor: null,
      active: true,
      position: base + index,
      attributes: {
        supplier_vid: variant.vid ?? null,
        supplier_sku: variant.sku,
        supplier_price_minor: variant.priceMinor,
        supplier_stock: variant.stock,
        supplier_options: variant.options ?? null,
      },
    })),
  );
  if (error) return { created: 0, total: rows.length, renamed };
  return { created: missing.length, total: rows.length, renamed };
}

/**
 * Guarantees the supplier can actually be shipped.
 *
 * Checkout refuses a physical line whose supplier has no active shipping rule, which is exactly
 * what happened to the imported CJ catalogue: the shop's zones all belonged to the manual
 * supplier. The existing worldwide rule is copied for the new supplier — no price is invented.
 */
async function ensureSupplierShipping(
  sb: ReturnType<typeof createAdminClient>,
  supplierId: string | null,
): Promise<{ created: boolean; zone: string | null }> {
  if (!supplierId) return { created: false, zone: null };
  const { data: own } = await sb.from('shipping_zones').select('id').eq('supplier_id', supplierId).eq('active', true).limit(1);
  if ((own ?? []).length) return { created: false, zone: null };
  const { data: template } = await sb
    .from('shipping_zones')
    .select('name,country_codes,amount_minor,base_currency,min_delivery_days,max_delivery_days,free_shipping_threshold_minor')
    .eq('active', true)
    .order('amount_minor')
    .limit(1)
    .maybeSingle();
  const source = (template ?? null) as Record<string, unknown> | null;
  const row = {
    supplier_id: supplierId,
    name: source ? String(source.name ?? 'Monde entier') : 'Monde entier',
    country_codes: Array.isArray(source?.country_codes) ? source?.country_codes : ['ALL'],
    amount_minor: Number(source?.amount_minor ?? 900),
    base_currency: String(source?.base_currency ?? 'USD'),
    min_delivery_days: Number(source?.min_delivery_days ?? 5),
    max_delivery_days: Number(source?.max_delivery_days ?? 15),
    free_shipping_threshold_minor: source?.free_shipping_threshold_minor ?? null,
    active: true,
  };
  const { error } = await sb.from('shipping_zones').insert(row);
  if (error) return { created: false, zone: null };
  return { created: true, zone: row.name };
}
