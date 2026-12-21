'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Save, Trash2, Upload, Video } from 'lucide-react';
import { formatMoney, majorToMinor, minorToMajor } from '../../../lib/money';
import type { AdminLang } from '../i18n';
import { statusLabel } from '../labels';
import {
  PRODUCT_STATUSES, PRODUCT_TYPES, TAX_CLASSES, type ProductRow, type Row,
} from '../types';
import { Alert, Btn, fmtDate, Modal, Switch, toLocalInput } from '../ui';
import { useAdmin } from '../context';
import { productQualityIssues } from '../../../lib/commerce/product-quality';
import { extractSpecs } from '../../../lib/ai/specs';
import {
  buildCategoryTree, categoryPath, categoryRole, type CategoryAttribute, type CategoryNode,
} from '../../../lib/commerce/category-roles';

export interface ProductForm {
  id: string;
  slug: string;
  sku: string;
  title_en: string;
  title_fr: string;
  short_description_en: string;
  short_description_fr: string;
  description_en: string;
  description_fr: string;
  product_type: string;
  kind: string;
  status: string;
  visible: boolean;
  b2b_only: boolean;
  category_id: string;
  supplier_id: string;
  base_price: string;
  compare_at_price: string;
  base_currency: string;
  unit_label: string;
  min_order_quantity: string;
  order_multiple: string;
  max_order_quantity: string;
  pack_size: string;
  inventory_count: string;
  track_inventory: boolean;
  backorder_allowed: boolean;
  allow_fractional: boolean;
  weight_grams: string;
  requires_shipping: boolean;
  length_mm: string;
  width_mm: string;
  height_mm: string;
  hs_code: string;
  barcode: string;
  origin_country: string;
  condition: string;
  warranty_months: string;
  processing_days: string;
  video_urls: string;
  /** Buyer-supplied field required to order the service: '' (none), 'domain' or 'text'. */
  customer_input_kind: string;
  customer_input_label_fr: string;
  customer_input_label_en: string;
  customer_input_help_fr: string;
  customer_input_help_en: string;
  /** Supplier parameters, one "name: value" per line (stored in products.specs). */
  specs: string;
  supplier_sku: string;
  supplier_url: string;
  tax_class: string;
  tags: string;
  gallery: string;
  image_url: string;
  publish_at: string;
  unpublish_at: string;
  cost_price: string;
  pricing_mode: string;
  margin_percent: string;
  tier_mode: string;
  ai_source_listing: Record<string, unknown> | null;
  created_at?: string;
}

export function blankProduct(currency: string): ProductForm {
  return {
    id: '', slug: '', sku: '', title_en: '', title_fr: '', short_description_en: '', short_description_fr: '',
    description_en: '', description_fr: '', product_type: 'digital_download', kind: 'digital', status: 'draft',
    visible: true, b2b_only: false, category_id: '', supplier_id: '', base_price: '', compare_at_price: '',
    base_currency: currency || 'USD', unit_label: 'unit', min_order_quantity: '1', order_multiple: '1',
    max_order_quantity: '', pack_size: '1', inventory_count: '', track_inventory: false, backorder_allowed: false,
    allow_fractional: false, requires_shipping: false, weight_grams: '', length_mm: '', width_mm: '', height_mm: '', hs_code: '', barcode: '',
    origin_country: '', condition: 'new', warranty_months: '', processing_days: '', video_urls: '', specs: '', supplier_sku: '',
    customer_input_kind: '', customer_input_label_fr: '', customer_input_label_en: '', customer_input_help_fr: '', customer_input_help_en: '',
    supplier_url: '', tax_class: 'standard', tags: '', gallery: '', image_url: '',
    publish_at: '', unpublish_at: '', cost_price: '', pricing_mode: 'manual', margin_percent: '', tier_mode: 'all_units', ai_source_listing: null,
  };
}

/** "name: value" lines → object (products.specs). */
export function parseSpecLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:：]{2,60})\s*[:：]\s*(.{1,300})$/);
    if (!match) continue;
    const key = match[1].replace(/\s+/g, ' ').trim();
    const value = match[2].replace(/\s+/g, ' ').trim();
    if (key && value) out[key] = value;
  }
  return out;
}

export function specsText(specs: unknown): string {
  if (!specs || typeof specs !== 'object' || Array.isArray(specs)) return '';
  return Object.entries(specs as Record<string, unknown>)
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim())
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join('\n');
}

export function productToForm(p: ProductRow | Row): ProductForm {
  const currency = String(p.base_currency || 'USD').toUpperCase();
  const exp = currency === 'JPY' ? 0 : 2;
  return {
    id: p.id || '',
    slug: p.slug || '',
    sku: p.sku || '',
    title_en: p.title_en || '',
    title_fr: p.title_fr || '',
    short_description_en: p.short_description_en || '',
    short_description_fr: p.short_description_fr || '',
    description_en: p.description_en || '',
    description_fr: p.description_fr || '',
    product_type: p.product_type || p.kind || 'digital_download',
    kind: p.kind || 'digital',
    status: p.status || 'draft',
    visible: p.visible !== false,
    b2b_only: p.b2b_only === true,
    category_id: p.category_id || '',
    supplier_id: p.supplier_id || '',
    base_price: p.id ? minorToMajor(p.base_price_minor ?? 0, currency).toFixed(exp) : '',
    compare_at_price: p.compare_at_price_minor ? minorToMajor(p.compare_at_price_minor, currency).toFixed(exp) : '',
    base_currency: currency,
    unit_label: p.unit_label || 'unit',
    min_order_quantity: String(p.min_order_quantity ?? 1),
    order_multiple: String(p.order_multiple ?? 1),
    max_order_quantity: p.max_order_quantity != null ? String(p.max_order_quantity) : '',
    pack_size: String(p.pack_size ?? 1),
    inventory_count: p.inventory_count != null ? String(p.inventory_count) : '',
    track_inventory: p.track_inventory === true,
    backorder_allowed: p.backorder_allowed === true,
    allow_fractional: (p as Row).allow_fractional === true,
    requires_shipping: (p as Row).requires_shipping === true,
    weight_grams: p.weight_grams != null ? String(p.weight_grams) : '',
    length_mm: (p as Row).length_mm != null ? String((p as Row).length_mm) : '',
    width_mm: (p as Row).width_mm != null ? String((p as Row).width_mm) : '',
    height_mm: (p as Row).height_mm != null ? String((p as Row).height_mm) : '',
    hs_code: ((p as Row).hs_code as string) || '',
    barcode: ((p as Row).barcode as string) || '',
    origin_country: ((p as Row).origin_country as string) || '',
    condition: ((p as Row).condition as string) || 'new',
    warranty_months: (p as Row).warranty_months != null ? String((p as Row).warranty_months) : '',
    processing_days: (p as Row).processing_days != null ? String((p as Row).processing_days) : '',
    video_urls: Array.isArray((p as Row).video_urls) ? ((p as Row).video_urls as string[]).join('\n') : '',
    customer_input_kind: ((p as Row).customer_input_kind as string) || '',
    customer_input_label_fr: ((p as Row).customer_input_label_fr as string) || '',
    customer_input_label_en: ((p as Row).customer_input_label_en as string) || '',
    customer_input_help_fr: ((p as Row).customer_input_help_fr as string) || '',
    customer_input_help_en: ((p as Row).customer_input_help_en as string) || '',
    specs: specsText((p as Row).specs),
    supplier_sku: ((p as Row).supplier_sku as string) || '',
    supplier_url: ((p as Row).supplier_url as string) || '',
    tax_class: p.tax_class || 'standard',
    tags: Array.isArray(p.tags) ? p.tags.join(', ') : '',
    gallery: Array.isArray(p.gallery) ? p.gallery.join('\n') : '',
    image_url: p.image_url || '',
    publish_at: toLocalInput(p.publish_at || ''),
    unpublish_at: toLocalInput(p.unpublish_at || ''),
    cost_price: p.cost_price_minor != null ? minorToMajor(p.cost_price_minor, currency).toFixed(exp) : '',
    pricing_mode: (p as Row).pricing_mode || 'manual',
    margin_percent: p.margin_percent != null ? String(p.margin_percent) : '',
    tier_mode: (p as Row).tier_mode || 'all_units',
    ai_source_listing: (p.metadata?.ai_source_listing && typeof p.metadata.ai_source_listing === 'object') ? p.metadata.ai_source_listing as Record<string, unknown> : null,
    created_at: p.created_at,
  };
}

type TabKey = 'basics' | 'pricing' | 'logistics' | 'advanced';

export function ProductModal({
  lang,
  form,
  setForm,
  suppliers,
  categories,
  baseCurrency,
  busy,
  onClose,
  onSave,
  onDelete,
  onOpenCatalog,
}: {
  lang: AdminLang;
  form: ProductForm;
  setForm: (f: ProductForm) => void;
  suppliers: Row[];
  categories: Row[];
  baseCurrency: string;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
  onDelete: () => void;
  onOpenCatalog: () => void;
}) {
  const fr = lang === 'fr';
  const { api, uploadFile, uploadMedia, toast } = useAdmin();
  const [tab, setTab] = useState<TabKey>('basics');
  const [mediaBusy, setMediaBusy] = useState(false);
  const set = (patch: Partial<ProductForm>) => setForm({ ...form, ...patch });

  /* Switching source re-applies that supplier's settings to the empty commercial fields:
     MOQ, pack size, preparation time and ships-from country (per-source defaults). */
  const applySupplierDefaults = (supplierId: string) => {
    const patch: Partial<ProductForm> = { supplier_id: supplierId };
    const supplier = suppliers.find((row) => String(row.id) === supplierId);
    if (supplier) {
      if (Number(form.min_order_quantity || 1) <= 1 && Number(supplier.default_moq ?? 0) > 1) patch.min_order_quantity = String(supplier.default_moq);
      if (Number(form.pack_size || 1) <= 1 && Number(supplier.default_pack_size ?? 0) > 1) patch.pack_size = String(supplier.default_pack_size);
      const days = supplier.handling_days ?? supplier.sla_days;
      if (!form.processing_days && days !== null && days !== undefined) patch.processing_days = String(days);
      if (!form.origin_country && supplier.warehouse_country) patch.origin_country = String(supplier.warehouse_country);
    }
    set(patch);
  };

  /* Reads the supplier parameters with the vocabulary of the import (mapped labels first,
     built-in FR/EN/DE/NL second) and only fills the fields that are still empty. */
  const fillFromSpecs = () => {
    const extracted = extractSpecs(form.specs || null, form.short_description_fr || form.short_description_en || null);
    const patch: Partial<ProductForm> = {};
    if (!form.weight_grams && extracted.weight_grams) patch.weight_grams = String(extracted.weight_grams);
    if (!form.length_mm && extracted.length_mm) patch.length_mm = String(extracted.length_mm);
    if (!form.width_mm && extracted.width_mm) patch.width_mm = String(extracted.width_mm);
    if (!form.height_mm && extracted.height_mm) patch.height_mm = String(extracted.height_mm);
    if (!form.origin_country && extracted.origin_country) patch.origin_country = extracted.origin_country;
    if (!form.warranty_months && extracted.warranty_months) patch.warranty_months = String(extracted.warranty_months);
    if (!form.hs_code && extracted.hs_code) patch.hs_code = extracted.hs_code;
    if (!form.barcode && extracted.barcode) patch.barcode = extracted.barcode;
    if (Number(form.min_order_quantity || 1) <= 1 && extracted.moq) patch.min_order_quantity = String(extracted.moq);
    if (Number(form.pack_size || 1) <= 1 && extracted.pack_size) patch.pack_size = String(extracted.pack_size);
    if (!Object.keys(patch).length) {
      toast('info', fr ? 'Aucun paramètre exploitable trouvé dans ce texte.' : 'No usable parameter found in this text.');
      return;
    }
    set(patch);
    toast('success', fr ? `${Object.keys(patch).length} champ(s) remplis depuis les paramètres fournisseur.` : `${Object.keys(patch).length} field(s) filled from the supplier parameters.`);
  };

  const currency = form.base_currency || baseCurrency;
  const priceMinor = useMemo(() => majorToMinor(form.base_price === '' ? 0 : form.base_price, currency), [form.base_price, currency]);
  const costMinor = useMemo(() => (form.cost_price === '' ? null : majorToMinor(form.cost_price, currency)), [form.cost_price, currency]);

  const margin = useMemo(() => {
    if (costMinor === null || !Number.isFinite(priceMinor) || priceMinor <= 0) return null;
    return ((priceMinor - costMinor) / priceMinor) * 100;
  }, [priceMinor, costMinor]);

  const priceFromMargin = (pct: number) => {
    if (costMinor === null || costMinor <= 0 || !Number.isFinite(pct) || pct <= 0 || pct >= 100) return '';
    const target = Math.round(costMinor / (1 - pct / 100));
    return minorToMajor(target, currency).toFixed(currency === 'JPY' ? 0 : 2);
  };

  const isPhysical = form.product_type === 'physical_dropship';
  const isDigital = form.product_type.startsWith('digital') || form.product_type === 'bundle';
  const activeSuppliers = suppliers.filter((s) => s.status === 'active');
  const sourceListing = form.ai_source_listing;
  const sourceUrl = typeof sourceListing?.source_url === 'string' && /^https?:\/\//i.test(sourceListing.source_url) ? sourceListing.source_url : null;
  const sourceImageUrl = typeof sourceListing?.image_url === 'string' && /^https?:\/\//i.test(sourceListing.image_url) ? sourceListing.image_url : null;

  /* Reasons a published product still stays out of the public storefront. */
  const publishBlockers = useMemo(() => {
    if (form.status !== 'published') return [] as string[];
    const now = Date.now();
    const reasons: string[] = [];
    if (!form.visible) reasons.push(fr ? 'il est masqué de la boutique' : 'it is hidden from the storefront');
    if (form.b2b_only) reasons.push(fr ? 'il est réservé aux comptes B2B' : 'it is reserved for B2B accounts');
    const startsAt = form.publish_at ? Date.parse(form.publish_at) : NaN;
    if (Number.isFinite(startsAt) && startsAt > now) reasons.push(fr ? `sa publication est planifiée le ${fmtDate(form.publish_at, lang, true)}` : `it is scheduled for ${fmtDate(form.publish_at, lang, true)}`);
    const endsAt = form.unpublish_at ? Date.parse(form.unpublish_at) : NaN;
    if (Number.isFinite(endsAt) && endsAt <= now) reasons.push(fr ? 'sa date de retrait est dépassée' : 'its withdrawal date has passed');
    return reasons;
  }, [form.status, form.visible, form.b2b_only, form.publish_at, form.unpublish_at, fr, lang]);

  /* Digital delivery files, read from the private bucket rows. */
  const [files, setFiles] = useState<Row[]>([]);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileLimit, setFileLimit] = useState('5');
  const [fileTitle, setFileTitle] = useState('');
  const [fileDays, setFileDays] = useState('365');
  const activeFiles = files.filter((f) => f.active !== false);

  useEffect(() => {
    if (!form.id) {
      setFiles([]);
      return;
    }
    let alive = true;
    api(`/api/admin/catalog?productId=${form.id}`, 'GET')
      .then((body) => { if (alive) setFiles(Array.isArray(body?.files) ? body.files : []); })
      .catch(() => { if (alive) setFiles([]); });
    return () => { alive = false; };
  }, [api, form.id]);

  /* Completeness checklist shared with the server-side publication gate. */
  const qualityIssues = useMemo(() => productQualityIssues({
    product_type: form.product_type,
    title_en: form.title_en,
    title_fr: form.title_fr,
    description_en: form.description_en,
    description_fr: form.description_fr,
    image_url: form.image_url,
    gallery: form.gallery.split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
    requires_shipping: form.requires_shipping,
    weight_grams: form.weight_grams === '' ? null : Number(form.weight_grams),
    length_mm: form.length_mm === '' ? null : Number(form.length_mm),
    width_mm: form.width_mm === '' ? null : Number(form.width_mm),
    height_mm: form.height_mm === '' ? null : Number(form.height_mm),
    min_order_quantity: form.min_order_quantity === '' ? null : Number(form.min_order_quantity),
    file_count: activeFiles.length,
  }), [form.product_type, form.title_en, form.title_fr, form.description_en, form.description_fr, form.image_url, form.gallery, form.weight_grams, form.length_mm, form.width_mm, form.height_mm, form.min_order_quantity, activeFiles.length]);
  const blockingIssues = qualityIssues.filter((i) => i.blocking);
  const advisoryIssues = qualityIssues.filter((i) => !i.blocking);

  /* The taxonomy is a three-level tree (family → category → subcategory). Each level is a
     separate select, and each select only lists the children of the level above: picking
     "Livres numériques" shows PDF, EPUB, Guides… and nothing from another family. */
  const tree = useMemo(() => buildCategoryTree(categories as unknown as CategoryNode[]), [categories]);
  const path = useMemo(() => categoryPath(categories as unknown as CategoryNode[], form.category_id), [categories, form.category_id]);
  const familyNode = useMemo(() => tree.find((n) => String(n.id) === String(path[0]?.id ?? '')) ?? null, [tree, path]);
  const categoryNode = useMemo(
    () => familyNode?.children.find((n) => String(n.id) === String(path[1]?.id ?? '')) ?? null,
    [familyNode, path],
  );
  const subcategoryNode = useMemo(
    () => categoryNode?.children.find((n) => String(n.id) === String(path[2]?.id ?? '')) ?? null,
    [categoryNode, path],
  );
  const role = useMemo(() => categoryRole(categories as unknown as CategoryNode[], form.category_id), [categories, form.category_id]);

  /* Category characteristics are stored in products.specs, next to the supplier parameters,
     so the product page can show a technical sheet instead of a paragraph of prose. */
  const specsBag = useMemo(() => parseSpecLines(form.specs), [form.specs]);
  const setAttribute = (key: string, value: string) => {
    const next: Record<string, string> = { ...specsBag };
    const trimmed = value.trim();
    if (trimmed) next[key] = trimmed;
    else delete next[key];
    set({ specs: Object.entries(next).map(([k, v]) => `${k}: ${v}`).join('\n') });
  };

  const kindFor = (type: string) => (type.startsWith('digital') || type === 'bundle' ? 'digital' : type === 'web_service' ? 'service' : 'physical');

  /* Picking a category applies its role: the product type, the selling unit and the
     attribute sheet. Nothing is forced once the admin has typed something else. */
  const selectCategory = (id: string) => {
    const next = categoryRole(categories as unknown as CategoryNode[], id);
    const patch: Partial<ProductForm> = { category_id: id };
    if (next.product_type) {
      patch.product_type = next.product_type;
      patch.kind = kindFor(next.product_type);
      if (next.product_type !== 'physical_dropship') patch.supplier_id = '';
    }
    if (next.unit_label) patch.unit_label = next.unit_label;
    set(patch);
  };

  const tabs: Array<[TabKey, string]> = [
    ['basics', fr ? 'Essentiel' : 'Basics'],
    ['pricing', fr ? 'Tarification' : 'Pricing'],
    ['logistics', isPhysical
      ? (fr ? 'Expédition & stock' : 'Shipping & stock')
      : isDigital
        ? (fr ? 'Livraison numérique' : 'Digital delivery')
        : (fr ? 'Prestation' : 'Service')],
    ['advanced', fr ? 'Médias & SEO' : 'Media & SEO'],
  ];

  async function reloadFiles() {
    if (!form.id) return;
    try {
      const body = await api(`/api/admin/catalog?productId=${form.id}`, 'GET');
      setFiles(Array.isArray(body?.files) ? body.files : []);
    } catch {
      setFiles([]);
    }
  }

  /* The deliverable itself: private bucket, then a product_files row. The buyer never sees
     the storage path, only a signed grant created when the payment clears. */
  async function uploadDeliveryFile(file: File | null) {
    if (!file || !form.id) return;
    setFileBusy(true);
    try {
      const stored = await uploadFile(file, form.id);
      /* The buyer sees this name in the e-mail and on the order page, so the admin can set it;
         the file name is only the fallback. */
      const title = fileTitle.trim().slice(0, 160)
        || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 160)
        || 'fichier';
      await api('/api/admin/catalog', 'POST', {
        entity: 'file',
        product_id: form.id,
        data: {
          title,
          storage_path: stored.path,
          storage_bucket: stored.bucket,
          mime_type: stored.mime,
          size_bytes: stored.size,
          max_downloads: Number(fileLimit) > 0 ? Number(fileLimit) : null,
          access_days: Number(fileDays) > 0 ? Number(fileDays) : null,
        },
      });
      await reloadFiles();
      setFileTitle('');
      toast('success', fr
        ? 'Fichier attaché : il sera livré automatiquement après le paiement.'
        : 'File attached: it will be delivered automatically after payment.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : (fr ? 'Échec de l’envoi du fichier.' : 'File upload failed.'));
    } finally {
      setFileBusy(false);
    }
  }

  async function toggleDeliveryFile(file: Row) {
    setFileBusy(true);
    try {
      await api('/api/admin/catalog', 'PATCH', { entity: 'file', id: file.id, changes: { active: file.active === false } });
      await reloadFiles();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : (fr ? 'Impossible de modifier ce fichier.' : 'Could not update this file.'));
    } finally {
      setFileBusy(false);
    }
  }

  /**
   * A supplier listing shows 19 photos and 3 videos; the research tools often saw four and never a
   * video. The supplier API knows the whole record, so it can refill the media fields on demand.
   */
  async function pullSupplierMedia() {
    const url = form.supplier_url.trim();
    if (!url) {
      toast('info', fr ? 'Renseignez d’abord la page source du fournisseur.' : 'Fill in the supplier source page first.');
      return;
    }
    setMediaBusy(true);
    try {
      const res = await api('/api/admin/suppliers/import', 'POST', { url });
      const record = (res.product ?? {}) as { images?: unknown; videos?: unknown };
      const images = Array.isArray(record.images) ? (record.images as string[]).filter((u) => typeof u === 'string') : [];
      const videos = Array.isArray(record.videos) ? (record.videos as string[]).filter((u) => typeof u === 'string') : [];
      if (!images.length && !videos.length) {
        toast('error', fr ? 'Aucun média renvoyé par la fiche fournisseur.' : 'The supplier record returned no media.');
        return;
      }
      const main = form.image_url.trim() || images[0] || '';
      const gallery = Array.from(new Set([...(images[0] === main ? images.slice(1) : images)]));
      set({
        image_url: main,
        gallery: gallery.slice(0, 20).join('\n'),
        video_urls: videos.slice(0, 6).join('\n'),
      });
      toast('success', fr
        ? `${images.length} photo(s) et ${videos.length} vidéo(s) récupérées : enregistrez pour appliquer.`
        : `${images.length} photo(s) and ${videos.length} video(s) fetched: save to apply.`);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : (fr ? 'Récupération impossible.' : 'Could not fetch media.'));
    } finally {
      setMediaBusy(false);
    }
  }

  async function removeDeliveryFile(file: Row) {
    setFileBusy(true);
    try {
      await api('/api/admin/catalog', 'DELETE', { entity: 'file', id: file.id });
      await reloadFiles();
      toast('success', fr ? 'Fichier retiré de la fiche.' : 'File removed from the listing.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : (fr ? 'Impossible de retirer ce fichier.' : 'Could not remove this file.'));
    } finally {
      setFileBusy(false);
    }
  }

  async function uploadProductMedia(files: FileList | null) {
    if (!files?.length) return;
    if (!form.id) {
      toast('info', fr ? 'Enregistrez le produit avant d’envoyer des médias.' : 'Save the product before uploading media.');
      return;
    }
    const picked = Array.from(files);
    let imageUrl = form.image_url;
    const gallery = form.gallery.split('\n').map((x) => x.trim()).filter(Boolean);
    if (picked.length + gallery.length > 20 + (imageUrl ? 0 : 1)) {
      toast('error', fr ? 'La fiche accepte une image principale et jusqu’à 20 médias de galerie.' : 'A listing accepts one main image and up to 20 gallery items.');
      return;
    }
    setMediaBusy(true);
    try {
      for (const file of picked) {
        const uploaded = await uploadMedia(file, form.id);
        if (uploaded.contentType.startsWith('image/') && !imageUrl) imageUrl = uploaded.url;
        else if (!gallery.includes(uploaded.url)) gallery.push(uploaded.url);
      }
      set({ image_url: imageUrl, gallery: gallery.slice(0, 20).join('\n') });
      toast('success', fr ? 'Médias envoyés et ajoutés à la fiche. Enregistrez pour appliquer.' : 'Media uploaded and added to the listing. Save to apply.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : (fr ? 'Échec de l’envoi du média.' : 'Media upload failed.'));
    } finally {
      setMediaBusy(false);
    }
  }

  return (
    <Modal
      eyebrow={form.id ? (fr ? 'Modifier l’annonce' : 'Edit listing') : (fr ? 'Nouvelle annonce' : 'New listing')}
      title={form.id ? form.title_en || (fr ? 'Détails du produit' : 'Product details') : (fr ? 'Ajouter un produit' : 'Add a product')}
      desc={form.id ? `${form.title_fr || '—'} · /${form.slug}` : (fr ? 'Annonce bilingue, tarification, règles de stock et publication.' : 'Bilingual listing, pricing, stock rules and publication.')}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="left">
            {form.id && (
              <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} onClick={onDelete} disabled={busy}>
                {fr ? 'Supprimer' : 'Delete'}
              </Btn>
            )}
            {form.id && (
              <Btn variant="secondary" size="sm" onClick={onOpenCatalog} disabled={busy}>{fr ? 'Variantes, paliers & fichiers' : 'Variants, tiers & files'}</Btn>
            )}
          </div>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? (fr ? 'Enregistrement…' : 'Saving…') : (fr ? 'Enregistrer l’annonce' : 'Save listing')}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div className="adm-tabs" role="tablist" aria-label={fr ? 'Sections du produit' : 'Product sections'}>
          {tabs.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>
          ))}
        </div>

        {tab === 'basics' && (
          <>
            <div className="adm-form-grid">
              <div className="field">
                <label htmlFor="pm-title-en">{fr ? 'Nom du produit, Anglais' : 'Product name, English'}</label>
                <input id="pm-title-en" className="input" required maxLength={180} value={form.title_en} onChange={(e) => set({ title_en: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-title-fr">Nom du produit, Français</label>
                <input id="pm-title-fr" className="input" required maxLength={180} value={form.title_fr} onChange={(e) => set({ title_fr: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-slug">{fr ? 'Slug de l’URL' : 'URL slug'}</label>
                <input id="pm-slug" className="input" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })} />
                <span className="hint">{fr ? 'Minuscules, mots séparés par des tirets.' : 'Lowercase, words separated by hyphens.'}</span>
              </div>
              <div className="field">
                <label htmlFor="pm-sku">SKU</label>
                <input id="pm-sku" className="input" maxLength={60} value={form.sku} onChange={(e) => set({ sku: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-type">{fr ? 'Type de produit' : 'Product type'}</label>
                <select id="pm-type" className="select" value={form.product_type} onChange={(e) => set({ product_type: e.target.value, kind: e.target.value.startsWith('digital') || e.target.value === 'bundle' ? 'digital' : e.target.value === 'web_service' ? 'service' : 'physical' })}>
                  {PRODUCT_TYPES.map(([v, l]) => <option key={v} value={v}>{fr ? statusLabel(v, lang) : l}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pm-status">{fr ? 'Statut' : 'Status'}</label>
                <select id="pm-status" className="select" value={form.status} onChange={(e) => set({ status: e.target.value })}>
                  {PRODUCT_STATUSES.map(([v, l]) => <option key={v} value={v}>{fr ? statusLabel(v, lang) : l}</option>)}
                </select>
              </div>
              {/* Un lot est vendu sans expédition : aucun panier ne demandera d'adresse. Le dire ici
                  évite de créer un lot d'articles physiques qui partirait sans colis. */}
              {form.product_type === 'bundle' && (
                <div className="span-2">
                  <Alert kind="warn">
                    {fr
                      ? 'Un lot est vendu sans expédition par défaut. S’il contient des articles physiques, cochez « Ce lot doit être expédié » juste en dessous : le panier demandera alors une adresse, des frais de port et une préparation de commande seront créés.'
                      : 'A bundle ships without delivery by default. If it contains physical items, tick “This bundle must be shipped” just below: the cart will then ask for an address, charge shipping and create a fulfilment job.'}
                  </Alert>
                </div>
              )}
              {!form.product_type.startsWith('physical') && (
                <div className="span-2">
                  <label className="checkbox-row" htmlFor="pm-requires-shipping">
                    <input
                      id="pm-requires-shipping"
                      type="checkbox"
                      checked={form.requires_shipping}
                      onChange={(e) => set({ requires_shipping: e.target.checked })}
                    />
                    <span>
                      {fr
                        ? 'Ce produit doit être expédié (lot d’articles physiques) : adresse obligatoire, poids et dimensions requis.'
                        : 'This product must be shipped (physical bundle): address required, weight and dimensions needed.'}
                    </span>
                  </label>
                </div>
              )}
              {form.product_type === 'physical_dropship' && form.status === 'published' && !form.supplier_id && (
                <div className="span-2">
                  <Alert kind="warn">
                    {fr
                      ? 'Produit physique publié : il doit indiquer le fournisseur qui expédie, sinon l’enregistrement sera refusé. Choisissez-le dans l’onglet « Expédition & stock ».'
                      : 'Published physical product: it must name the supplier that ships it, otherwise saving is refused. Pick it in the “Shipping & stock” tab.'}
                  </Alert>
                </div>
              )}
              <div className="field span-2">
                <label>{fr ? 'Rattachement au catalogue' : 'Catalogue placement'}</label>
                <div className="adm-form-grid-3" style={{ marginTop: 6 }}>
                  <div className="field">
                    <label htmlFor="pm-family">{fr ? 'Famille' : 'Family'}</label>
                    <select id="pm-family" className="select" value={familyNode ? String(familyNode.id) : ''} onChange={(e) => selectCategory(e.target.value)}>
                      <option value="">{fr ? 'Choisir une famille' : 'Choose a family'}</option>
                      {tree.map((node) => <option key={node.id} value={node.id}>{fr ? node.name_fr || node.name_en : node.name_en || node.name_fr}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="pm-category">{fr ? 'Catégorie' : 'Category'}</label>
                    <select
                      id="pm-category"
                      className="select"
                      value={categoryNode ? String(categoryNode.id) : ''}
                      disabled={!familyNode || !familyNode.children.length}
                      onChange={(e) => selectCategory(e.target.value || String(familyNode?.id ?? ''))}
                    >
                      <option value="">{familyNode ? (fr ? 'Toute la famille' : 'Whole family') : (fr ? 'Choisissez une famille' : 'Choose a family first')}</option>
                      {(familyNode?.children ?? []).map((node) => <option key={node.id} value={node.id}>{fr ? node.name_fr || node.name_en : node.name_en || node.name_fr}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="pm-subcategory">{fr ? 'Sous-catégorie' : 'Subcategory'}</label>
                    <select
                      id="pm-subcategory"
                      className="select"
                      value={subcategoryNode ? String(subcategoryNode.id) : ''}
                      disabled={!categoryNode || !categoryNode.children.length}
                      onChange={(e) => selectCategory(e.target.value || String(categoryNode?.id ?? ''))}
                    >
                      <option value="">{categoryNode?.children.length ? (fr ? 'Toute la catégorie' : 'Whole category') : (fr ? 'Aucune sous-catégorie' : 'No subcategory')}</option>
                      {(categoryNode?.children ?? []).map((node) => <option key={node.id} value={node.id}>{fr ? node.name_fr || node.name_en : node.name_en || node.name_fr}</option>)}
                    </select>
                  </div>
                </div>
                <span className="hint">
                  {role.product_type
                    ? (fr
                      ? `Rôle de la catégorie : ${statusLabel(role.product_type, lang)}. Il fixe le formulaire et le mode de livraison.`
                      : `Category role: ${statusLabel(role.product_type, lang)}. It decides the form and the delivery mode.`)
                    : (fr
                      ? 'Cette catégorie ne définit pas encore de rôle : choisissez le type de produit ci-dessus.'
                      : 'This category has no role yet: pick the product type above.')}
                </span>
              </div>
              {isPhysical && (
                <div className="field">
                  <label htmlFor="pm-supplier">{fr ? 'Fournisseur d’expédition' : 'Fulfilment supplier'}</label>
                  <select id="pm-supplier" className="select" value={form.supplier_id} onChange={(e) => applySupplierDefaults(e.target.value)}>
                    <option value="">{fr ? 'Aucun fournisseur' : 'No supplier'}</option>
                    {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {!form.supplier_id && <span className="hint">{fr ? 'Requis avant de pouvoir publier un produit physique.' : 'Required before a physical product can be published.'}</span>}
                </div>
              )}
              {role.attributes.length > 0 && (
                <div className="field span-2">
                  <div className="adm-section-title"><h3>{fr ? 'Caractéristiques de la catégorie' : 'Category characteristics'}</h3></div>
                  <div className="adm-form-grid">
                    {role.attributes.map((attr: CategoryAttribute) => (
                      <div className="field" key={attr.key}>
                        <label htmlFor={`pm-attr-${attr.key}`}>{fr ? attr.fr : attr.en}{attr.required ? ' *' : ''}</label>
                        {attr.type === 'select' && attr.options?.length ? (
                          <select
                            id={`pm-attr-${attr.key}`}
                            className="select"
                            value={specsBag[attr.key] ?? ''}
                            onChange={(e) => setAttribute(attr.key, e.target.value)}
                          >
                            <option value="">{fr ? 'Non précisé' : 'Not specified'}</option>
                            {attr.options.map((option) => <option key={option} value={option}>{option}</option>)}
                          </select>
                        ) : (
                          <input
                            id={`pm-attr-${attr.key}`}
                            className="input"
                            type={attr.type === 'number' ? 'number' : 'text'}
                            value={specsBag[attr.key] ?? ''}
                            onChange={(e) => setAttribute(attr.key, e.target.value)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  <span className="hint">{fr
                    ? 'Ces valeurs alimentent la fiche technique affichée sur la page produit. Elles sont propres à la sous-catégorie sélectionnée.'
                    : 'These values feed the technical sheet shown on the product page. They belong to the selected subcategory.'}</span>
                </div>
              )}
              {qualityIssues.length > 0 && (
                <div className="field span-2">
                  <Alert kind={blockingIssues.length ? 'warn' : 'info'}>
                    <strong>
                      {blockingIssues.length
                        ? (fr ? `Fiche incomplète, publication bloquée (${blockingIssues.length})` : `Incomplete listing, publication blocked (${blockingIssues.length})`)
                        : (fr ? 'Points à compléter pour une fiche parfaite' : 'Points to complete for a perfect listing')}
                    </strong>
                    <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                      {[...blockingIssues, ...advisoryIssues].map((issue) => (
                        <li key={`${issue.field}-${issue.fr}`}>{fr ? issue.fr : issue.en}</li>
                      ))}
                    </ul>
                  </Alert>
                </div>
              )}
              <div className="field span-2">
                <label htmlFor="pm-short-en">{fr ? 'Description courte, Anglais' : 'Short description, English'}</label>
                <input id="pm-short-en" className="input" maxLength={300} value={form.short_description_en} onChange={(e) => set({ short_description_en: e.target.value })} />
              </div>
              <div className="field span-2">
                <label htmlFor="pm-short-fr">Description courte, Français</label>
                <input id="pm-short-fr" className="input" maxLength={300} value={form.short_description_fr} onChange={(e) => set({ short_description_fr: e.target.value })} />
              </div>
              <div className="field span-2">
                <label htmlFor="pm-desc-en">{fr ? 'Description : Anglais' : 'Description : English'}</label>
                <textarea id="pm-desc-en" className="textarea" rows={4} value={form.description_en} onChange={(e) => set({ description_en: e.target.value })} />
              </div>
              <div className="field span-2">
                <label htmlFor="pm-desc-fr">Description, Français</label>
                <textarea id="pm-desc-fr" className="textarea" rows={4} value={form.description_fr} onChange={(e) => set({ description_fr: e.target.value })} />
              </div>
            </div>
            <div className="adm-section-title"><h3>{fr ? 'Visibilité' : 'Visibility'}</h3></div>
            <div style={{ display: 'grid', gap: 12 }}>
              <Switch checked={form.visible} onChange={(v) => set({ visible: v })} label={fr ? 'Visible dans la boutique' : 'Visible in the storefront'} />
              <Switch checked={form.b2b_only} onChange={(v) => set({ b2b_only: v })} label={fr ? 'B2B uniquement (réservé aux comptes professionnels)' : 'B2B only (reserved for professional accounts)'} />
              {form.status === 'published' && (
                <span className="hint">{fr ? 'Le statut « Publié » ne suffit pas : ces deux interrupteurs et les dates de publication décident de la présence réelle en boutique.' : 'The “Published” status alone is not enough: these two switches and the publication dates decide the actual storefront presence.'}</span>
              )}
            </div>
            {publishBlockers.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <Alert kind="warn">
                  {fr
                    ? <>Produit <strong>publié</strong> mais absent de la boutique publique : {publishBlockers.join(', ')}.</>
                    : <>Product <strong>published</strong> but missing from the public storefront: {publishBlockers.join(', ')}.</>}
                </Alert>
              </div>
            )}
          </>
        )}

        {tab === 'pricing' && (
          <>
            <div className="adm-form-grid-3">
              <div className="field">
                <label htmlFor="pm-price">{fr ? `Prix en ${currency}` : `Price in ${currency}`}</label>
                <input id="pm-price" className="input" required type="number" min="0" step="0.01" value={form.base_price} onChange={(e) => set({ base_price: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-compare">{fr ? 'Prix barré (facultatif)' : 'Compare-at price (optional)'}</label>
                <input id="pm-compare" className="input" type="number" min="0" step="0.01" value={form.compare_at_price} onChange={(e) => set({ compare_at_price: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-currency">{fr ? 'Devise ISO' : 'ISO currency'}</label>
                <input id="pm-currency" className="input" required maxLength={3} value={form.base_currency} onChange={(e) => set({ base_currency: e.target.value.toUpperCase() })} />
              </div>
              <div className="field">
                <label htmlFor="pm-unit">{fr ? 'Libellé d’unité' : 'Unit label'}</label>
                <input id="pm-unit" className="input" maxLength={40} placeholder={fr ? 'unité, siège, licence…' : 'unit, seat, licence…'} value={form.unit_label} onChange={(e) => set({ unit_label: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-tax">{fr ? 'Classe de taxe' : 'Tax class'}</label>
                <select id="pm-tax" className="select" value={form.tax_class} onChange={(e) => set({ tax_class: e.target.value })}>
                  {TAX_CLASSES.map((t) => <option key={t} value={t}>{statusLabel(t, lang)}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pm-tier-mode">{fr ? 'Mode des paliers de volume' : 'Volume tier mode'}</label>
                <select id="pm-tier-mode" className="select" value={form.tier_mode} onChange={(e) => set({ tier_mode: e.target.value })}>
                  <option value="all_units">{fr ? 'Toutes les unités au prix du palier' : 'All units at tier price'}</option>
                  <option value="progressive">{fr ? 'Progressif (tranche par unité)' : 'Progressive (per unit band)'}</option>
                </select>
              </div>
            </div>

            <div className="adm-section-title"><h3>{fr ? 'Champ demandé au client' : 'Field requested from the buyer'}</h3></div>
            <p className="adm-hint" style={{ marginTop: -4 }}>
              {fr
                ? 'Pour un service qui ne peut pas être livré sans une information du client (un nom de domaine). Le champ apparaît sur la fiche produit et sur la ligne du panier ; la valeur est contrôlée côté serveur et recopiée sur la commande.'
                : 'For a service that cannot be delivered without information from the buyer (a domain name). The field appears on the product page and on the cart line; the value is validated server-side and copied onto the order.'}
            </p>
            <div className="adm-form-grid-3">
              <div className="field">
                <label htmlFor="pm-input-kind">{fr ? 'Type de valeur' : 'Value type'}</label>
                <select id="pm-input-kind" className="select" value={form.customer_input_kind} onChange={(e) => set({ customer_input_kind: e.target.value })}>
                  <option value="">{fr ? 'Aucune' : 'None'}</option>
                  <option value="domain">{fr ? 'Nom de domaine (vérifié)' : 'Domain name (validated)'}</option>
                  <option value="text">{fr ? 'Texte libre' : 'Free text'}</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pm-input-label-fr">{fr ? 'Libellé (FR)' : 'Label (FR)'}</label>
                <input id="pm-input-label-fr" className="input" maxLength={80} value={form.customer_input_label_fr} onChange={(e) => set({ customer_input_label_fr: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-input-label-en">{fr ? 'Libellé (EN)' : 'Label (EN)'}</label>
                <input id="pm-input-label-en" className="input" maxLength={80} value={form.customer_input_label_en} onChange={(e) => set({ customer_input_label_en: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-input-help-fr">{fr ? 'Aide (FR)' : 'Help (FR)'}</label>
                <input id="pm-input-help-fr" className="input" maxLength={160} value={form.customer_input_help_fr} onChange={(e) => set({ customer_input_help_fr: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-input-help-en">{fr ? 'Aide (EN)' : 'Help (EN)'}</label>
                <input id="pm-input-help-en" className="input" maxLength={160} value={form.customer_input_help_en} onChange={(e) => set({ customer_input_help_en: e.target.value })} />
              </div>
            </div>

            <div className="adm-section-title"><h3>{fr ? 'Coût & marge' : 'Cost & margin'}</h3></div>
            <div className="adm-form-grid-3">
              <div className="field">
                <label htmlFor="pm-cost">{fr ? `Coût unitaire (${currency})` : `Unit cost (${currency})`}</label>
                <input id="pm-cost" className="input" type="number" min="0" step="0.01" value={form.cost_price} onChange={(e) => set({ cost_price: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-margin">{fr ? 'Marge cible (%)' : 'Target margin (%)'}</label>
                <input id="pm-margin" className="input" type="number" min="0" max="90" step="0.1" value={form.margin_percent} onChange={(e) => set({ margin_percent: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-pricing-mode">{fr ? 'Mode de tarification' : 'Pricing mode'}</label>
                <select id="pm-pricing-mode" className="select" value={form.pricing_mode} onChange={(e) => set({ pricing_mode: e.target.value })}>
                  <option value="manual">{fr ? 'Prix manuel' : 'Manual price'}</option>
                  <option value="cost_plus_margin">{fr ? 'Coût + marge' : 'Cost + margin'}</option>
                </select>
              </div>
            </div>
            <div className="adm-kpi-line" style={{ marginTop: 12 }}>
              <span>{fr ? 'Prix' : 'Price'} <b>{formatMoney(Number.isFinite(priceMinor) ? priceMinor : 0, currency)}</b></span>
              {costMinor !== null && <span>{fr ? 'Coût' : 'Cost'} <b>{formatMoney(costMinor, currency)}</b></span>}
              {margin !== null && (
                <span>{fr ? 'Marge actuelle' : 'Live margin'} <b className={margin < 0 ? 'warn' : margin < 15 ? 'warn' : 'ok'}>{margin.toFixed(1)}%</b></span>
              )}
              {costMinor !== null && Number(form.margin_percent) > 0 && Number(form.margin_percent) < 100 && (
                <button
                  type="button"
                  className="adm-link-btn"
                  onClick={() => { const p = priceFromMargin(Number(form.margin_percent)); if (p) set({ base_price: p }); }}
                >
                  {fr ? `Appliquer ${form.margin_percent} % de marge → ${priceFromMargin(Number(form.margin_percent)) || '—'} ${currency}` : `Apply ${form.margin_percent}% margin → ${priceFromMargin(Number(form.margin_percent)) || '—'} ${currency}`}
                </button>
              )}
              {form.pricing_mode === 'cost_plus_margin' && costMinor === null && <span className="warn">{fr ? 'Prix de revient requis pour le mode coût + marge' : 'Cost price required for cost-plus mode'}</span>}
            </div>
            <p className="modal-note">
              {fr
                ? 'Le coût et la marge sont des champs internes utilisés pour la planification. Les paliers de prix de volume se gèrent depuis « Variantes, paliers & fichiers ».'
                : 'Cost and margin are internal fields used for planning. Volume price tiers are managed from “Variants, tiers & files”.'}
            </p>
          </>
        )}

        {tab === 'logistics' && (
          <>
            {isDigital && (
              <>
                <div className="adm-section-title"><h3>{fr ? 'Fichier livré au client' : 'File delivered to the customer'}</h3></div>
                <p className="modal-note">{fr
                  ? 'Le fichier reste dans le bac privé product-files : il n’est jamais public. Chaque acheteur reçoit un lien signé, limité en nombre de téléchargements et dans le temps.'
                  : 'The file stays in the private product-files bucket: it is never public. Each buyer receives a signed link, limited in number of downloads and in time.'}</p>
                {!form.id ? (
                  <Alert kind="info">{fr
                    ? 'Enregistrez la fiche une première fois, puis revenez ici pour envoyer le fichier et publier.'
                    : 'Save the listing once, then come back here to upload the file and publish.'}</Alert>
                ) : (
                  <>
                    <div className="adm-form-grid" style={{ marginBottom: 14 }}>
                      <div className="field">
                        <label htmlFor="pm-file-title">{fr ? 'Nom affiché au client (facultatif)' : 'Name shown to the buyer (optional)'}</label>
                        <input id="pm-file-title" className="input" value={fileTitle} maxLength={160} onChange={(e) => setFileTitle(e.target.value)} placeholder={fr ? 'Ex. Guide complet, édition 2026' : 'e.g. Complete guide : 2026 edition'} />
                      </div>
                      <div className="field">
                        <label htmlFor="pm-file-limit">{fr ? 'Téléchargements autorisés par acheteur' : 'Downloads allowed per buyer'}</label>
                        <input id="pm-file-limit" className="input" type="number" min="1" step="1" value={fileLimit} onChange={(e) => setFileLimit(e.target.value)} />
                      </div>
                      <div className="field">
                        <label htmlFor="pm-file-days">{fr ? 'Validité du lien (jours)' : 'Link validity (days)'}</label>
                        <input id="pm-file-days" className="input" type="number" min="1" step="1" value={fileDays} onChange={(e) => setFileDays(e.target.value)} />
                      </div>
                    </div>
                    {files.length === 0 ? (
                      <Alert kind="warn">{fr
                        ? 'Aucun fichier pour l’instant : un produit numérique sans fichier ne peut pas être publié.'
                        : 'No file yet: a digital product without a file cannot be published.'}</Alert>
                    ) : (
                      <div style={{ marginBottom: 14 }}>
                        {files.map((file) => (
                          <div key={String(file.id)} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', padding: '9px 0', borderBottom: '1px solid var(--adm-line)' }}>
                            <div>
                              <strong>{String(file.title ?? '—')}</strong>
                              <span className="hint" style={{ display: 'block' }}>
                                {String(file.version ?? 'v1')}
                                {' · '}
                                {file.max_downloads ? `${file.max_downloads} ${fr ? 'téléchargements' : 'downloads'}` : (fr ? 'téléchargements illimités' : 'unlimited downloads')}
                                {' · '}
                                {file.access_days ? `${file.access_days} ${fr ? 'jours' : 'days'}` : (fr ? 'sans expiration' : 'no expiry')}
                                {file.active === false ? ` · ${fr ? 'inactif' : 'inactive'}` : ''}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
                              <Btn variant="secondary" size="sm" disabled={fileBusy} onClick={() => void toggleDeliveryFile(file)}>
                                {file.active === false ? (fr ? 'Activer' : 'Enable') : (fr ? 'Désactiver' : 'Disable')}
                              </Btn>
                              <Btn variant="ghost" size="sm" disabled={fileBusy} icon={<Trash2 size={14} aria-hidden="true" />} onClick={() => void removeDeliveryFile(file)}>
                                {fr ? 'Retirer' : 'Remove'}
                              </Btn>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <label className={`btn btn-secondary${fileBusy ? ' disabled' : ''}`} style={{ cursor: fileBusy ? 'not-allowed' : 'pointer' }}>
                      <Upload size={14} aria-hidden="true" /> {fileBusy ? (fr ? 'Envoi…' : 'Uploading…') : (fr ? 'Envoyer le fichier' : 'Upload the file')}
                      <input type="file" hidden disabled={fileBusy} onChange={(e) => { void uploadDeliveryFile(e.target.files?.[0] ?? null); e.currentTarget.value = ''; }} />
                    </label>
                    <span className="hint" style={{ display: 'block', marginTop: 6 }}>{fr
                      ? 'PDF, EPUB, ZIP, images, vidéo, audio… 200 Mo maximum. La quantité de vente est fixée à 1 : ce fichier s’achète à l’unité.'
                      : 'PDF, EPUB, ZIP, images, video, audio… 200 MB maximum. The selling quantity is fixed at 1: this file is bought per unit.'}</span>
                  </>
                )}
              </>
            )}
            {!isDigital && (
            <>
            <div className="adm-form-grid">
              <div className="field">
                <label htmlFor="pm-min">{fr ? 'Quantité minimale de commande' : 'Minimum order quantity'}</label>
                <input id="pm-min" className="input" type="number" min="0.001" step="any" value={form.min_order_quantity} onChange={(e) => set({ min_order_quantity: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-multiple">{fr ? 'Multiple de commande' : 'Order multiple'}</label>
                <input id="pm-multiple" className="input" type="number" min="0.001" step="any" value={form.order_multiple} onChange={(e) => set({ order_multiple: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-max">{fr ? 'Quantité maximale de commande (facultatif)' : 'Maximum order quantity (optional)'}</label>
                <input id="pm-max" className="input" type="number" min="0" step="any" value={form.max_order_quantity} onChange={(e) => set({ max_order_quantity: e.target.value })} placeholder={fr ? 'Sans limite' : 'No limit'} />
              </div>
              <div className="field">
                <label htmlFor="pm-pack">{fr ? 'Taille du lot' : 'Pack size'}</label>
                <input id="pm-pack" className="input" type="number" min="1" step="1" value={form.pack_size} onChange={(e) => set({ pack_size: e.target.value })} />
              </div>
              {isPhysical && (
                <>
                  <div className="field">
                    <label htmlFor="pm-weight">{fr ? 'Poids (grammes)' : 'Weight (grams)'}</label>
                    <input id="pm-weight" className="input" type="number" min="0" step="1" value={form.weight_grams} onChange={(e) => set({ weight_grams: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-length">{fr ? 'Longueur (mm)' : 'Length (mm)'}</label>
                    <input id="pm-length" className="input" type="number" min="1" step="1" value={form.length_mm} onChange={(e) => set({ length_mm: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-width">{fr ? 'Largeur (mm)' : 'Width (mm)'}</label>
                    <input id="pm-width" className="input" type="number" min="1" step="1" value={form.width_mm} onChange={(e) => set({ width_mm: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-height">{fr ? 'Hauteur (mm)' : 'Height (mm)'}</label>
                    <input id="pm-height" className="input" type="number" min="1" step="1" value={form.height_mm} onChange={(e) => set({ height_mm: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-warranty">{fr ? 'Garantie (mois)' : 'Warranty (months)'}</label>
                    <input id="pm-warranty" className="input" type="number" min="0" max="240" step="1" value={form.warranty_months} onChange={(e) => set({ warranty_months: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-processing">{fr ? 'Délai de préparation (jours)' : 'Processing time (days)'}</label>
                    <input id="pm-processing" className="input" type="number" min="0" max="365" step="1" value={form.processing_days} onChange={(e) => set({ processing_days: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-origin">{fr ? 'Pays d’origine (ISO)' : 'Country of origin (ISO)'}</label>
                    <input id="pm-origin" className="input" maxLength={2} placeholder="CN" value={form.origin_country} onChange={(e) => set({ origin_country: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="field">
                    <label htmlFor="pm-condition">{fr ? 'État' : 'Condition'}</label>
                    <select id="pm-condition" className="select" value={form.condition} onChange={(e) => set({ condition: e.target.value })}>
                      <option value="new">{fr ? 'Neuf' : 'New'}</option>
                      <option value="refurbished">{fr ? 'Reconditionné' : 'Refurbished'}</option>
                      <option value="used">{fr ? 'Occasion' : 'Used'}</option>
                    </select>
                  </div>
                </>
              )}
              <div className="field">
                <label htmlFor="pm-inventory">{fr ? 'Stock (articles physiques)' : 'Inventory (physical items)'}</label>
                <input id="pm-inventory" className="input" type="number" min="0" step="1" value={form.inventory_count} disabled={!form.track_inventory} onChange={(e) => set({ inventory_count: e.target.value })} />
              </div>
            </div>
            <div className="adm-section-title"><h3>{fr ? 'Paramètres du fournisseur' : 'Supplier parameters'}</h3></div>
            <div className="field">
              <label htmlFor="pm-specs">{fr ? 'Paramètres importés (un « nom : valeur » par ligne)' : 'Imported parameters (one "name: value" per line)'}</label>
              <textarea id="pm-specs" className="textarea" rows={6} placeholder={'Net weight: 294 g\nDimension: 127 x 88 x 65 mm\nCountry of origin: China'} value={form.specs} onChange={(e) => set({ specs: e.target.value })} />
              <span className="hint">{fr
                ? 'Tous les paramètres de la fiche source sont conservés, quel que soit le fournisseur. « Remplir les champs vides » lit ce texte et complète poids, dimensions, origine, garantie, HS, code-barres, MOQ et lot.'
                : 'Every parameter of the source page is kept, whatever the supplier. “Fill empty fields” reads this text and completes weight, dimensions, origin, warranty, HS, barcode, MOQ and pack size.'}</span>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
              <Btn variant="secondary" size="sm" onClick={fillFromSpecs}>{fr ? 'Remplir les champs vides' : 'Fill empty fields'}</Btn>
              {form.specs.trim() && (
                <span className="hint">{fr
                  ? `${form.specs.split(/\r?\n/).filter((line) => /:\s*\S/.test(line)).length} paramètre(s) détecté(s)`
                  : `${form.specs.split(/\r?\n/).filter((line) => /:\s*\S/.test(line)).length} parameter(s) detected`}</span>
              )}
            </div>
            <div className="adm-section-title"><h3>{fr ? 'Règles de stock' : 'Stock rules'}</h3></div>
            <div style={{ display: 'grid', gap: 12 }}>
              <Switch
                checked={form.track_inventory}
                onChange={(v) => set({ track_inventory: v })}
                label={<span>{fr ? 'Suivre le stock' : 'Track inventory'}<span style={{ display: 'block', fontSize: 12, color: 'var(--adm-ink-3)', fontWeight: 400 }}>{fr ? 'Décrémente le stock aux commandes payées et vérifie la disponibilité à la réservation.' : 'Decrement stock on paid orders and enforce availability at reservation.'}</span></span>}
              />
              <Switch
                checked={form.backorder_allowed}
                onChange={(v) => set({ backorder_allowed: v })}
                label={<span>{fr ? 'Autoriser les commandes en rupture' : 'Allow backorders'}<span style={{ display: 'block', fontSize: 12, color: 'var(--adm-ink-3)', fontWeight: 400 }}>{fr ? 'Les clients peuvent encore commander quand le stock atteint zéro.' : 'Customers can still order when stock reaches zero.'}</span></span>}
              />
              <Switch
                checked={form.allow_fractional}
                onChange={(v) => set({ allow_fractional: v })}
                label={<span>{fr ? 'Autoriser les quantités fractionnaires' : 'Allow fractional quantities'}<span style={{ display: 'block', fontSize: 12, color: 'var(--adm-ink-3)', fontWeight: 400 }}>{fr ? 'Pour les services vendus à l’heure, au jour ou par unités partielles.' : 'For services sold by hours, days or partial units.'}</span></span>}
              />
            </div>
            </>
            )}
            {isDigital && <p className="modal-note">{fr
              ? 'Les biens numériques ne passent par aucune zone de livraison et ne demandent ni fournisseur ni poids : la livraison est le lien de téléchargement.'
              : 'Digital goods go through no shipping zone and need neither a supplier nor a weight: the delivery is the download link.'}</p>}
            {isPhysical && !form.supplier_id && (
              <div style={{ marginTop: 12 }}><Alert kind="warn">{fr
                ? 'Assignez un fournisseur d’expédition actif dans l’onglet Essentiel avant de publier ce produit physique.'
                : 'Assign an active fulfilment supplier on the Basics tab before publishing this physical product.'}</Alert></div>
            )}
          </>
        )}

        {tab === 'advanced' && (
          <>
            <div className="adm-upload-box" style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong>{fr ? 'Importer des images ou vidéos' : 'Upload images or videos'}</strong>
                  <p className="hint">{fr ? 'Images JPG, PNG, WebP, GIF (10 Mo max) · vidéos MP4/WebM (30 Mo max). Enregistrez le produit d’abord.' : 'JPG, PNG, WebP, GIF images (10 MB max) · MP4/WebM videos (30 MB max). Save the product first.'}</p>
                </div>
                <label className={`btn btn-secondary${mediaBusy || !form.id ? ' disabled' : ''}`} style={{ cursor: mediaBusy || !form.id ? 'not-allowed' : 'pointer' }}>
                  <Upload size={14} aria-hidden="true" /> {mediaBusy ? (fr ? 'Envoi…' : 'Uploading…') : (fr ? 'Choisir des médias' : 'Choose media')}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" multiple hidden disabled={mediaBusy || !form.id} onChange={(e) => { void uploadProductMedia(e.target.files); e.currentTarget.value = ''; }} />
                </label>
              </div>
              {!form.id && <span className="hint">{fr ? 'Créez d’abord la fiche, puis rouvrez-la pour envoyer ses médias.' : 'Create the listing first, then reopen it to upload media.'}</span>}
            </div>
            {sourceListing && (
              <section className="adm-card-pad" style={{ marginBottom: 16, background: 'var(--adm-info-soft)', borderRadius: 10 }}>
                <strong>{fr ? 'Données de la source IA (à vérifier)' : 'AI source listing data (verify before publishing)'}</strong>
                <p className="hint" style={{ marginTop: 4 }}>{fr ? 'Ces valeurs proviennent de la recherche IA et ne sont pas confirmées par Alibaba ni par le fournisseur. Vérifiez la fiche source avant publication.' : 'These values came from AI research and are not confirmed by Alibaba or the supplier. Verify the original listing before publishing.'}</p>
                <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(100px, 150px) minmax(0, 1fr)', gap: '5px 12px', margin: '10px 0 0', fontSize: 13 }}>
                  {(['title', 'summary', 'supplier_sku', 'cost_price', 'currency', 'moq', 'lead_time_days', 'category_slug', 'specs'] as const).map((key) => sourceListing[key] != null && sourceListing[key] !== '' ? <Fragment key={key}><dt style={{ color: 'var(--adm-ink-3)' }}>{key}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{String(sourceListing[key])}</dd></Fragment> : null)}
                  {sourceUrl && <><dt style={{ color: 'var(--adm-ink-3)' }}>{fr ? 'Annonce source' : 'Source listing'}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}><a href={sourceUrl} target="_blank" rel="noreferrer" className="adm-link-btn">{sourceUrl}</a></dd></>}
                  {sourceImageUrl && <><dt style={{ color: 'var(--adm-ink-3)' }}>{fr ? 'Image source' : 'Source image'}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}><a href={sourceImageUrl} target="_blank" rel="noreferrer" className="adm-link-btn">{sourceImageUrl}</a></dd></>}
                </dl>
              </section>
            )}
            <div className="adm-form-grid">
              <div className="field span-2">
                <label htmlFor="pm-image">{fr ? 'URL de l’image principale' : 'Main image URL'}</label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <input id="pm-image" className="input" type="url" placeholder="https://…" value={form.image_url} onChange={(e) => set({ image_url: e.target.value })} />
                  </div>
                  <div className="adm-thumb-preview" style={{ width: 96, flex: 'none' }}>
                    {form.image_url ? <img src={form.image_url} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /> : <ImageIcon size={20} aria-hidden="true" />}
                  </div>
                </div>
              </div>
              <div className="field span-2">
                <label htmlFor="pm-gallery">{fr ? 'URLs des médias de galerie (images ou vidéos, une par ligne)' : 'Gallery media URLs (images or videos, one per line)'}</label>
                <textarea id="pm-gallery" className="textarea" rows={3} placeholder={'https://…\nhttps://…'} value={form.gallery} onChange={(e) => set({ gallery: e.target.value })} />
                <span className="hint">{fr ? 'Jusqu’à 20 médias (images et vidéos MP4/WebM). Affichés dans la galerie du produit ; le premier est la photo principale.' : 'Up to 20 items (images and MP4/WebM videos). Shown in the product gallery; the first one is the main photo.'}</span>
                <Btn variant="secondary" size="sm" loading={mediaBusy} disabled={!form.supplier_url.trim()} onClick={() => void pullSupplierMedia()} icon={<Download size={14} aria-hidden="true" />}>
                  {fr ? 'Récupérer les photos et vidéos du fournisseur' : 'Fetch the supplier photos and videos'}
                </Btn>
                <span className="hint">{fr ? 'Lit la fiche fournisseur (AliExpress/CJ) et remplit la galerie : utile quand l’import n’a ramené que quelques images.' : 'Reads the supplier record (AliExpress/CJ) and fills the gallery: handy when the import brought only a few images.'}</span>
              </div>
              <div className="field span-2">
                <label htmlFor="pm-videos">{fr ? 'Vidéos produit (une URL MP4/WebM par ligne)' : 'Product videos (one MP4/WebM URL per line)'}</label>
                <textarea id="pm-videos" className="textarea" rows={2} placeholder={'https://…/demo.mp4'} value={form.video_urls} onChange={(e) => set({ video_urls: e.target.value })} />
                <span className="hint">{fr ? 'Jusqu’à 4 vidéos, affichées dans la galerie.' : 'Up to 4 videos, shown in the product gallery.'}</span>
              </div>
              <div className="field">
                <label htmlFor="pm-hs">{fr ? 'Code SH (douane)' : 'HS code (customs)'}</label>
                <input id="pm-hs" className="input" maxLength={12} value={form.hs_code} onChange={(e) => set({ hs_code: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-barcode">{fr ? 'Code-barres (EAN/UPC)' : 'Barcode (EAN/UPC)'}</label>
                <input id="pm-barcode" className="input" maxLength={14} value={form.barcode} onChange={(e) => set({ barcode: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-supplier-sku">{fr ? 'SKU fournisseur' : 'Supplier SKU'}</label>
                <input id="pm-supplier-sku" className="input" maxLength={60} value={form.supplier_sku} onChange={(e) => set({ supplier_sku: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-supplier-url">{fr ? 'Page source du fournisseur' : 'Supplier source page'}</label>
                <input id="pm-supplier-url" className="input" type="url" value={form.supplier_url} onChange={(e) => set({ supplier_url: e.target.value })} />
              </div>
              <div className="field span-2">
                <label htmlFor="pm-tags">{fr ? 'Tags (séparés par des virgules)' : 'Tags (comma-separated)'}</label>
                <input id="pm-tags" className="input" placeholder="dropshipping, kit, template" value={form.tags} onChange={(e) => set({ tags: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-publish-at">{fr ? 'Publier le (facultatif)' : 'Publish at (optional)'}</label>
                <input id="pm-publish-at" className="input" type="datetime-local" value={form.publish_at} onChange={(e) => set({ publish_at: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pm-unpublish-at">{fr ? 'Dépublier le (facultatif)' : 'Unpublish at (optional)'}</label>
                <input id="pm-unpublish-at" className="input" type="datetime-local" value={form.unpublish_at} onChange={(e) => set({ unpublish_at: e.target.value })} />
              </div>
            </div>
            <p className="modal-note">{fr
              ? 'Les planifications sont enregistrées avec le produit ; la publication dépend toujours du statut défini sur Publié.'
              : 'Scheduling fields are stored with the product; publication still depends on the status being set to Published.'}</p>
          </>
        )}
      </form>
    </Modal>
  );
}
