'use client';
import './admin.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { formatMoney, majorToMinor, minorToMajor } from '../../lib/money';
import { ArrowLeft, ArrowRight, Check, ClipboardList, Globe2, Inbox, LayoutDashboard, LockKeyhole, LogOut, Mail, Package, PackageCheck, Plus, RefreshCw, Save, Search, Settings, ShieldCheck, Ticket, Trash2, Truck, Users, X } from 'lucide-react';

type Data = {
  products: any[]; suppliers: any[]; shippingZones: any[]; fulfillments: any[]; settings: any[];
  orders: any[]; categories: any[]; coupons: any[]; contactRequests: any[];
  stats: { products: number; orders: number; customers: number; paidOrders: number; revenue30BaseMinor: number; revenueTotalBaseMinor: number };
  admin: { email: string };
};

const PRODUCT_TYPES = [
  ['digital_download', 'Digital download'],
  ['digital_license', 'Digital license'],
  ['digital_subscription', 'Digital subscription'],
  ['web_service', 'Web service'],
  ['physical_dropship', 'Physical dropship'],
  ['bundle', 'Bundle'],
] as const;

const STATUSES: Array<[string, string]> = [
  ['draft', 'Draft'], ['pending_review', 'Pending review'], ['published', 'Published'], ['suspended', 'Suspended'], ['archived', 'Archived'],
];

const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partial_refund', 'disputed'];
const FULFILLMENT_STATUSES = ['unfulfilled', 'partial', 'fulfilled', 'cancelled'];

const initialProduct = {
  id: '', slug: '', sku: '', title_en: '', title_fr: '', short_description_en: '', short_description_fr: '',
  description_en: '', description_fr: '', product_type: 'digital_download', status: 'draft', visible: true, b2b_only: false,
  base_price: '', compare_at_price: '', base_currency: 'USD', category_id: '', supplier_id: '', image_url: '',
  inventory_count: '', track_inventory: false, min_order_quantity: '1', order_multiple: '1', pack_size: '1', unit_label: 'unit',
};

const emptyCoupon = {
  id: '', code: '', description_en: '', description_fr: '', kind: 'percentage', value: '', currency: '',
  applies_to: 'all', min_subtotal: '', max_discount: '', stackable_with_tiers: false, first_order_only: false,
  max_redemptions: '', max_per_customer: '', starts_at: '', ends_at: '', active: true,
};

export default function AdminConsole() {
  const supabase = useMemo(() => {
    const u = process.env.NEXT_PUBLIC_SUPABASE_URL, k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return u && k ? createBrowserClient(u, k) : null;
  }, []);
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [tab, setTab] = useState('overview'), [query, setQuery] = useState('');
  const [product, setProduct] = useState<any | null>(null);
  const [catalog, setCatalog] = useState<{ variants: any[]; tiers: any[]; files: any[] } | null>(null);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [newTier, setNewTier] = useState({ min_quantity: '', max_quantity: '', unit_price: '', variant_id: '' });
  const [newVariant, setNewVariant] = useState({ name_en: '', name_fr: '', sku: '', price_override: '' });
  const [newFile, setNewFile] = useState({ title: '', storage_path: '', variant_id: '', access_days: '', max_downloads: '', version: 'v1' });
  const [supplierOpen, setSupplierOpen] = useState(false), [supplier, setSupplier] = useState({ name: '', contact_email: '', shipping_regions: '', sla_days: '', api_secret_ref: '' });
  const [zoneOpen, setZoneOpen] = useState(false), [zone, setZone] = useState<any | null>(null);
  const [fulfillmentEdit, setFulfillmentEdit] = useState<any | null>(null);
  const [couponOpen, setCouponOpen] = useState<any | null>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [messageView, setMessageView] = useState<any | null>(null);
  const [totp, setTotp] = useState<any>(null), [factorId, setFactorId] = useState(''), [challengeId, setChallengeId] = useState(''), [otp, setOtp] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [settings, setSettings] = useState({
    base_currency: 'USD', default_locale: 'fr', fx_margin_percent: '0', display_rounding: 'none',
    quote_ttl_minutes: '15', dropshipping_enabled: false, coupons_stack_with_tiers: false, tax_mode: 'manual_review_required',
    store_country: 'GB', store_legal_name: '', store_company_number: '', store_registered_address: '', store_vat_number: '', store_contact_email: '',
  });

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/admin/dashboard', { cache: 'no-store' });
      const b = await r.json();
      if (!r.ok) {
        setError(b.error || 'Could not load dashboard.');
        if (b.mfaRequired) setTab('security');
        return;
      }
      setData(b);
      const list = Array.isArray(b.contactRequests) ? b.contactRequests : [];
      setRequests(list);
      setMessageView((v: any) => (v ? list.find((r: any) => r.id === v.id) ?? v : v));
      setUserEmail(b.admin.email || '');
      const read = (key: string, fallback: any) => b.settings.find((x: any) => x.key === key)?.value ?? fallback;
      const str = (v: any) => String(typeof v === 'string' ? v : JSON.stringify(v)).replaceAll('"', '');
      setSettings({
        base_currency: str(read('base_currency', 'USD')),
        default_locale: str(read('default_locale', 'fr')),
        fx_margin_percent: str(read('fx_margin_percent', 0)),
        display_rounding: str(read('display_rounding', 'none')),
        quote_ttl_minutes: str(read('quote_ttl_minutes', 15)),
        dropshipping_enabled: read('dropshipping_enabled', false) === true || read('dropshipping_enabled', false) === 'true',
        coupons_stack_with_tiers: read('coupons_stack_with_tiers', false) === true || read('coupons_stack_with_tiers', false) === 'true',
        tax_mode: str(read('tax_mode', 'manual_review_required')),
        store_country: str(read('store_country', 'GB')),
        store_legal_name: str(read('store_legal_name', '')),
        store_company_number: str(read('store_company_number', '')),
        store_registered_address: str(read('store_registered_address', '')),
        store_vat_number: str(read('store_vat_number', '')),
        store_contact_email: str(read('store_contact_email', '')),
      });
    } catch {
      setError('Connection error. Please try again.');
    } finally { setBusy(false); }
  }, []);

  const startMfa = useCallback(async () => {
    if (!supabase) return; setError('');
    try {
      const { data: assurance, error: aErr } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aErr) throw aErr;
      if (assurance?.currentLevel === 'aal2') { setTotp(null); await load(); return; }
      const { data: factorData, error: fErr } = await supabase.auth.mfa.listFactors();
      if (fErr) throw fErr;
      let requiredFactorId = factorData.totp.find((x: any) => x.status === 'verified')?.id;
      if (!requiredFactorId) {
        const { data: enrolled, error: eErr } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Assavendo admin authenticator' });
        if (eErr) throw eErr;
        requiredFactorId = enrolled.id;
        setTotp({ qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
      }
      const { data: challenge, error: cErr } = await supabase.auth.mfa.challenge({ factorId: requiredFactorId });
      if (cErr) throw cErr;
      setFactorId(requiredFactorId); setChallengeId(challenge.id); setTab('security');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start MFA verification.'); }
  }, [supabase, load]);

  useEffect(() => {
    if (!supabase) { setError('Supabase is not configured for this deployment.'); return; }
    supabase.auth.getSession().then(({ data: s }) => {
      if (s.session) { setUserEmail(s.session.user.email || ''); void startMfa(); }
    });
  }, [supabase, startMfa]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setError('');
    const { data: result, error: e2 } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (e2) { setError('Sign-in failed. Check your email and password.'); return; }
    setUserEmail(result.user.email || '');
    await startMfa();
  }
  async function verifyMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setError('');
    const { error: e2 } = await supabase.auth.mfa.verify({ factorId, challengeId, code: otp.replace(/\s/g, '') });
    setBusy(false);
    if (e2) { setError('That verification code was not accepted. Try the current six-digit code.'); return; }
    setTotp(null); setOtp(''); await load();
  }
  async function signOut() {
    await supabase?.auth.signOut();
    setData(null); setPassword(''); setTab('overview'); setError('');
  }
  async function api(path: string, method: string, body: any) {
    setError(''); setNotice('');
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || 'Request failed');
    return result;
  }

  const loadCatalog = useCallback(async (productId: string) => {
    setCatalogBusy(true);
    try {
      const r = await fetch(`/api/admin/catalog?productId=${productId}`, { cache: 'no-store' });
      const b = await r.json();
      if (r.ok) setCatalog({ variants: b.variants || [], tiers: b.tiers || [], files: b.files || [] });
    } catch { /* ignore */ } finally { setCatalogBusy(false); }
  }, []);

  function openProduct(p: any) {
    setProduct({
      ...p,
      base_price: p.id ? minorToMajor(p.base_price_minor, p.base_currency).toFixed(p.base_currency === 'JPY' ? 0 : 2) : '',
      compare_at_price: p.compare_at_price_minor ? minorToMajor(p.compare_at_price_minor, p.base_currency).toFixed(2) : '',
      inventory_count: p.inventory_count ?? '', sku: p.sku || '', short_description_en: p.short_description_en || '',
      short_description_fr: p.short_description_fr || '', min_order_quantity: String(p.min_order_quantity ?? 1),
      order_multiple: String(p.order_multiple ?? 1), pack_size: String(p.pack_size ?? 1), unit_label: p.unit_label || 'unit',
      visible: p.visible !== false, b2b_only: p.b2b_only === true, track_inventory: p.track_inventory === true,
    });
    setCatalog(null); setNewTier({ min_quantity: '', max_quantity: '', unit_price: '', variant_id: '' });
    setNewVariant({ name_en: '', name_fr: '', sku: '', price_override: '' });
    setNewFile({ title: '', storage_path: '', variant_id: '', access_days: '', max_downloads: '', version: 'v1' });
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    setBusy(true);
    try {
      const payload: any = {
        slug: product.slug, sku: product.sku || null, title_en: product.title_en, title_fr: product.title_fr,
        short_description_en: product.short_description_en, short_description_fr: product.short_description_fr,
        description_en: product.description_en, description_fr: product.description_fr,
        base_price_minor: majorToMinor(product.base_price, product.base_currency),
        compare_at_price_minor: product.compare_at_price ? majorToMinor(product.compare_at_price, product.base_currency) : null,
        base_currency: product.base_currency, product_type: product.product_type, status: product.status,
        visible: product.visible, b2b_only: product.b2b_only, category_id: product.category_id || null,
        supplier_id: product.supplier_id || null, image_url: product.image_url || null,
        inventory_count: product.inventory_count === '' ? null : Number(product.inventory_count),
        track_inventory: product.track_inventory, min_order_quantity: Number(product.min_order_quantity) || 1,
        order_multiple: Number(product.order_multiple) || 1, pack_size: Number(product.pack_size) || 1, unit_label: product.unit_label || 'unit',
      };
      if (product.id) await api('/api/admin/products', 'PATCH', { id: product.id, changes: payload });
      else await api('/api/admin/products', 'POST', payload);
      setNotice(product.id ? 'Product updated.' : 'Product created.');
      await load();
      if (product.id) {
        setProduct({ ...product, ...payload, base_price_minor: payload.base_price_minor });
        if (catalog) await loadCatalog(product.id);
      } else {
        setProduct(null);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save product.'); } finally { setBusy(false); }
  }

  async function addCatalogItem(entity: 'variant' | 'tier' | 'file') {
    if (!product?.id) return;
    setBusy(true);
    try {
      if (entity === 'tier') {
        await api('/api/admin/catalog', 'POST', { entity, product_id: product.id, data: {
          variant_id: newTier.variant_id || null, min_quantity: Number(newTier.min_quantity),
          max_quantity: newTier.max_quantity === '' ? null : Number(newTier.max_quantity),
          unit_price_minor: majorToMinor(newTier.unit_price, product.base_currency),
        } });
        setNewTier({ min_quantity: '', max_quantity: '', unit_price: '', variant_id: '' });
        setNotice('Volume tier added.');
      } else if (entity === 'variant') {
        await api('/api/admin/catalog', 'POST', { entity, product_id: product.id, data: {
          name_en: newVariant.name_en, name_fr: newVariant.name_fr, sku: newVariant.sku || null,
          price_override_minor: newVariant.price_override === '' ? null : majorToMinor(newVariant.price_override, product.base_currency),
        } });
        setNewVariant({ name_en: '', name_fr: '', sku: '', price_override: '' });
        setNotice('Variant added.');
      } else {
        await api('/api/admin/catalog', 'POST', { entity, product_id: product.id, data: {
          title: newFile.title, storage_path: newFile.storage_path, variant_id: newFile.variant_id || null,
          version: newFile.version || 'v1', access_days: newFile.access_days === '' ? null : Number(newFile.access_days),
          max_downloads: newFile.max_downloads === '' ? null : Number(newFile.max_downloads),
        } });
        setNewFile({ title: '', storage_path: '', variant_id: '', access_days: '', max_downloads: '', version: 'v1' });
        setNotice('Digital file attached.');
      }
      await loadCatalog(product.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not add item.'); } finally { setBusy(false); }
  }

  async function removeCatalogItem(entity: 'variant' | 'tier' | 'file', id: string) {
    if (!product?.id) return;
    setBusy(true);
    try { await api('/api/admin/catalog', 'DELETE', { entity, id }); await loadCatalog(product.id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove item.'); } finally { setBusy(false); }
  }

  async function updateOrder(id: string, changes: Record<string, unknown>) {
    setBusy(true);
    try { await api('/api/admin/orders', 'PATCH', { id, ...changes }); setNotice('Order updated.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not update order.'); } finally { setBusy(false); }
  }

  async function saveCoupon(e: React.FormEvent) {
    e.preventDefault();
    if (!couponOpen) return;
    setBusy(true);
    try {
      const payload: any = {
        description_en: couponOpen.description_en || '', description_fr: couponOpen.description_fr || '',
        kind: couponOpen.kind, value: couponOpen.kind === 'percentage' ? Number(couponOpen.value) : majorToMinor(couponOpen.value, couponOpen.currency || settings.base_currency),
        currency: couponOpen.kind === 'fixed_amount' ? (couponOpen.currency || settings.base_currency) : null,
        applies_to: couponOpen.applies_to,
        min_subtotal_minor: couponOpen.min_subtotal ? majorToMinor(couponOpen.min_subtotal, settings.base_currency) : 0,
        max_discount_minor: couponOpen.max_discount ? majorToMinor(couponOpen.max_discount, settings.base_currency) : null,
        stackable_with_tiers: couponOpen.stackable_with_tiers, first_order_only: couponOpen.first_order_only,
        max_redemptions: couponOpen.max_redemptions === '' ? null : Number(couponOpen.max_redemptions),
        max_per_customer: couponOpen.max_per_customer === '' ? null : Number(couponOpen.max_per_customer),
        starts_at: couponOpen.starts_at || null, ends_at: couponOpen.ends_at || null, active: couponOpen.active,
      };
      if (couponOpen.id) {
        await api('/api/admin/coupons', 'PATCH', { id: couponOpen.id, changes: payload });
        setNotice('Coupon updated.');
      } else {
        await api('/api/admin/coupons', 'POST', { ...payload, code: couponOpen.code });
        setNotice('Coupon created.');
      }
      setCouponOpen(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save coupon.'); } finally { setBusy(false); }
  }

  async function deleteCoupon(id: string) {
    if (typeof window !== 'undefined' && !window.confirm('Delete this coupon?')) return;
    setBusy(true);
    try { await api('/api/admin/coupons', 'DELETE', { id }); setNotice('Coupon deleted.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not delete coupon.'); } finally { setBusy(false); }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const email = settings.store_contact_email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setError(`Public contact email “${email}” is not a valid address (expected name@domain.tld, no spaces).`);
      return;
    }
    if (!/^[A-Z]{2}$/.test(settings.store_country.trim().toUpperCase())) {
      setError('Store country must be a two-letter ISO code (e.g. GB).');
      return;
    }
    setBusy(true);
    try {
      await api('/api/admin/settings', 'PUT', { settings: [
        { key: 'base_currency', value: settings.base_currency.toUpperCase() },
        { key: 'default_locale', value: settings.default_locale },
        { key: 'fx_margin_percent', value: Number(settings.fx_margin_percent) },
        { key: 'display_rounding', value: settings.display_rounding },
        { key: 'quote_ttl_minutes', value: Number(settings.quote_ttl_minutes) },
        { key: 'dropshipping_enabled', value: settings.dropshipping_enabled },
        { key: 'coupons_stack_with_tiers', value: settings.coupons_stack_with_tiers },
        { key: 'tax_mode', value: settings.tax_mode },
        { key: 'store_country', value: settings.store_country.toUpperCase() },
        { key: 'store_legal_name', value: settings.store_legal_name.trim() },
        { key: 'store_company_number', value: settings.store_company_number.trim() },
        { key: 'store_registered_address', value: settings.store_registered_address.trim() },
        { key: 'store_vat_number', value: settings.store_vat_number.trim() },
        { key: 'store_contact_email', value: settings.store_contact_email.trim() },
      ] });
      setNotice('Store settings saved.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save settings.'); } finally { setBusy(false); }
  }

  async function addSupplier(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/admin/suppliers', 'POST', { ...supplier, shipping_regions: supplier.shipping_regions.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean), sla_days: supplier.sla_days || null, status: 'active' });
      setSupplier({ name: '', contact_email: '', shipping_regions: '', sla_days: '', api_secret_ref: '' });
      setSupplierOpen(false); setNotice('Supplier saved.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not add supplier.'); } finally { setBusy(false); }
  }

  async function saveShippingZone(e: React.FormEvent) {
    e.preventDefault();
    if (!zone) return;
    setBusy(true);
    try {
      const payload = {
        ...zone,
        country_codes: String(zone.country_codes).split(',').map((x: string) => x.trim().toUpperCase()).filter(Boolean),
        amount_minor: majorToMinor(zone.amount, settings.base_currency),
        base_currency: settings.base_currency,
        free_shipping_threshold_minor: zone.free_shipping_threshold ? majorToMinor(zone.free_shipping_threshold, settings.base_currency) : null,
      };
      delete payload.amount; delete payload.free_shipping_threshold;
      if (zone.id) await api('/api/admin/shipping', 'PATCH', payload);
      else await api('/api/admin/shipping', 'POST', payload);
      setZone(null); setZoneOpen(false); setNotice(zone.id ? 'Shipping rule updated.' : 'Shipping rule created.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save shipping rule.'); } finally { setBusy(false); }
  }

  async function removeShippingZone(id: string) {
    try { await api('/api/admin/shipping', 'DELETE', { id }); setNotice('Shipping rule removed.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove shipping rule.'); }
  }

  async function saveFulfillment(e: React.FormEvent) {
    e.preventDefault();
    if (!fulfillmentEdit) return;
    setBusy(true);
    try { await api('/api/admin/fulfillment', 'PATCH', fulfillmentEdit); setFulfillmentEdit(null); setNotice('Supplier fulfilment updated.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not update fulfilment.'); } finally { setBusy(false); }
  }

  async function toggleSupplier(id: string, status: string) {
    try { await api('/api/admin/suppliers', 'PATCH', { id, status: status === 'active' ? 'paused' : 'active' }); setNotice('Supplier status updated.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not update supplier.'); }
  }

  const filtered = useMemo(
    () => data?.products.filter((p: any) => `${p.title_en} ${p.title_fr} ${p.slug} ${p.sku || ''}`.toLowerCase().includes(query.toLowerCase())) ?? [],
    [data, query],
  );
  const nav = [
    ['overview', 'Overview', LayoutDashboard], ['products', 'Products', Package], ['orders', 'Orders', ClipboardList], ['messages', 'Messages', Inbox],
    ['coupons', 'Coupons', Ticket], ['suppliers', 'Suppliers', Truck], ['shipping', 'Shipping', PackageCheck],
    ['fulfillment', 'Fulfilment', Truck], ['settings', 'Store settings', Settings], ['security', 'Security', ShieldCheck],
  ] as const;

  async function updateMessage(id: string, patch: { status?: string; adminNote?: string }) {
    try {
      const res = await api('/api/admin/contact-requests', 'PATCH', { id, ...patch });
      setRequests((list) => list.map((r: any) => (r.id === id ? { ...r, ...res.request } : r)));
      setMessageView((v: any) => (v && v.id === id ? { ...v, ...res.request } : v));
      setNotice('Message updated.');
      void load();
    } catch (e: any) { setError(e.message || 'Could not update message.'); }
  }
  async function deleteMessage(id: string) {
    if (!window.confirm('Delete this message permanently?')) return;
    try {
      await api('/api/admin/contact-requests', 'DELETE', { id });
      setRequests((list) => list.filter((r: any) => r.id !== id));
      setMessageView((v: any) => (v && v.id === id ? null : v));
      setNotice('Message deleted.');
      void load();
    } catch (e: any) { setError(e.message || 'Could not delete message.'); }
  }
  function openMessage(r: any) {
    setMessageView(r);
    if (r.status === 'new') void updateMessage(r.id, { status: 'read' });
  }

  if (!data) {
    return (
      <main className="admin-shell">
        <section className="admin-login">
          <a className="wordmark" href="/">assa<span>vendo</span><i>®</i></a>
          {totp ? (
            <>
              <div className="admin-lock"><ShieldCheck size={22} /></div>
              <p className="eyebrow">MULTI-FACTOR VERIFICATION</p>
              <h1>Secure your admin access.</h1>
              <p className="admin-lede">{totp.qr ? 'Scan this QR code in your authenticator app, then confirm with the current six-digit code.' : 'Enter the current code from your authenticator to continue.'}</p>
              {totp.qr && <><div className="mfa-qr"><img src={totp.qr} alt="Authenticator enrollment QR code" /></div><div className="secret-box"><span>Manual setup key</span><code>{totp.secret}</code></div></>}
              <form onSubmit={verifyMfa}>
                <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required placeholder="000 000" value={otp} onChange={(e) => setOtp(e.target.value)} style={{ width: '100%' }} />
                <button className="admin-primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify and continue'}<ArrowRight size={15} /></button>
              </form>
            </>
          ) : (
            <>
              <div className="admin-lock"><LockKeyhole size={22} /></div>
              <p className="eyebrow">STORE ADMINISTRATION</p>
              <h1>Welcome back.</h1>
              <p className="admin-lede">Sign in with your administrator account. A verified authenticator step is required.</p>
              <form onSubmit={signIn}>
                <label>Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
                <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
                <button className="admin-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}<ArrowRight size={15} /></button>
              </form>
            </>
          )}
          {error && <p className="admin-error" role="alert">{error}</p>}
          <a className="back-store" href="/"><ArrowLeft size={13} style={{ display: 'inline', verticalAlign: '-2px' }} /> Back to storefront</a>
        </section>
      </main>
    );
  }

  const paidRate = data.stats.revenueTotalBaseMinor;
  return (
    <main className="admin-app">
      <aside className="admin-sidebar">
        <a className="wordmark" href="/">assa<span>vendo</span><i>®</i></a>
        <p className="admin-side-caption">STORE WORKSPACE</p>
        <nav>
          {nav.map(([id, label, Icon]) => (
            <button key={id} className={'admin-nav' + (tab === id ? ' active' : '')} onClick={() => setTab(id)}>
              <Icon size={16} /> {label}
              {id === 'orders' && data.orders.filter((o: any) => o.payment_status === 'paid' && o.fulfillment_status === 'unfulfilled').length > 0 && (
                <span className="nav-count">{data.orders.filter((o: any) => o.payment_status === 'paid' && o.fulfillment_status === 'unfulfilled').length}</span>
              )}
              {id === 'messages' && requests.filter((r: any) => r.status === 'new').length > 0 && (
                <span className="nav-count">{requests.filter((r: any) => r.status === 'new').length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-bottom">
          <div className="admin-user">
            <div className="admin-avatar">{(userEmail || 'A').slice(0, 1).toUpperCase()}</div>
            <div><b>{userEmail}</b><span>Administrator</span></div>
          </div>
          <button className="admin-nav" onClick={signOut}><LogOut size={17} /> Sign out</button>
          <a href="/" className="store-link"><ArrowLeft size={14} /> View storefront</a>
        </div>
      </aside>
      <section className="admin-main">
        <header className="admin-topbar">
          <div><span className="admin-mobile-mark">ASSAVENDO /</span><span className="admin-crumb">{nav.find((x) => x[0] === tab)?.[1]}</span></div>
          <div className="admin-top-actions">
            <span className="online-dot" /> Store workspace
            <button onClick={() => void load()} aria-label="Refresh dashboard"><RefreshCw size={16} /></button>
            <button className="admin-mobile-out" onClick={signOut}><LogOut size={16} /></button>
          </div>
        </header>
        <div className="admin-content">
          {error && <div className="admin-alert" role="alert">{error}<button onClick={() => setError('')}><X size={15} /></button></div>}
          {notice && <div className="admin-success"><Check size={15} />{notice}<button onClick={() => setNotice('')}><X size={15} /></button></div>}

          {tab === 'overview' && (
            <>
              <div className="admin-heading">
                <div><div className="eyebrow">STORE OVERVIEW</div><h1>Your store, at a glance.</h1><p>Live figures from verified orders and the catalogue.</p></div>
                <button className="admin-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>
              </div>
              <div className="stat-grid">
                <div className="stat-card"><div className="stat-title">PAID REVENUE (30D) <Globe2 size={16} /></div><strong>{formatMoney(data.stats.revenue30BaseMinor, settings.base_currency)}</strong><span>confirmed payments, base currency</span></div>
                <div className="stat-card"><div className="stat-title">PAID ORDERS <ClipboardList size={16} /></div><strong>{data.stats.paidOrders}</strong><span>of {data.stats.orders} orders total</span></div>
                <div className="stat-card"><div className="stat-title">PRODUCTS <Package size={16} /></div><strong>{data.stats.products}</strong><span>{data.products.filter((p: any) => p.status === 'published').length} published</span></div>
                <div className="stat-card"><div className="stat-title">CUSTOMERS <Users size={16} /></div><strong>{data.stats.customers}</strong><span>registered profiles</span></div>
              </div>
              <div className="admin-two-col">
                <section className="admin-card">
                  <div className="admin-card-head"><div><h2>Recent orders</h2><p>The latest checkout activity.</p></div><button className="admin-text-btn" onClick={() => setTab('orders')}>All orders <ArrowRight size={14} /></button></div>
                  {data.orders.slice(0, 6).length ? data.orders.slice(0, 6).map((o: any) => (
                    <div className="recent-order" key={o.id}>
                      <div><b>{o.order_number || '#' + o.id.slice(0, 8).toUpperCase()}</b><span>{new Date(o.created_at).toLocaleDateString()} {o.customer_email ? `· ${o.customer_email}` : ''}</span></div>
                      <span className={'status-chip ' + o.payment_status}>{o.payment_status}</span>
                      <strong>{formatMoney(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency)}</strong>
                    </div>
                  )) : <div className="admin-empty"><ClipboardList size={20} /><b>No orders yet</b><span>Confirmed purchases will appear here.</span></div>}
                </section>
                <section className="admin-card setup-card">
                  <div className="admin-card-head"><div><h2>Readiness checklist</h2><p>Key items before taking live orders.</p></div><ShieldCheck size={18} /></div>
                  <div className="setup-check">
                    <span className={data.stats.products ? 'check-ok' : 'check-pending'}>{data.stats.products ? <Check size={13} /> : <Globe2 size={13} />}</span>
                    <div><b>{data.stats.products ? 'Catalogue populated' : 'Add your first product'}</b><span>{data.stats.products ? `${data.products.filter((p: any) => p.status === 'published').length} items published.` : 'The storefront stays empty until products are published.'}</span></div>
                    {!data.stats.products && <button onClick={() => { openProduct({ ...initialProduct }); setTab('products'); }}>Add</button>}
                  </div>
                  <div className="setup-check">
                    <span className={data.suppliers.some((s: any) => s.status === 'active') ? 'check-ok' : 'check-pending'}>{data.suppliers.some((s: any) => s.status === 'active') ? <Check size={13} /> : <Truck size={13} />}</span>
                    <div><b>Active fulfilment supplier</b><span>{data.suppliers.some((s: any) => s.status === 'active') ? 'Physical orders can be routed.' : 'Required before publishing physical products.'}</span></div>
                  </div>
                  <div className="setup-check">
                    <span className={data.orders.some((o: any) => o.payment_status === 'paid') ? 'check-ok' : 'check-pending'}>{data.orders.some((o: any) => o.payment_status === 'paid') ? <Check size={13} /> : <LockKeyhole size={13} />}</span>
                    <div><b>Payments confirmed</b><span>{data.orders.some((o: any) => o.payment_status === 'paid') ? 'Stripe webhook is delivering paid orders.' : 'Configure Stripe keys and the signed webhook.'}</span></div>
                  </div>
                </section>
              </div>
            </>
          )}

          {tab === 'products' && (
            <>
              <div className="admin-heading">
                <div><div className="eyebrow">CATALOG MANAGEMENT</div><h1>Products</h1><p>Create and manage bilingual products, services and digital goods.</p></div>
                <button className="admin-primary compact" onClick={() => openProduct({ ...initialProduct })}><Plus size={16} /> Add product</button>
              </div>
              <div className="table-toolbar">
                <div className="admin-search"><Search size={16} /><input placeholder="Search products…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
                <span>{filtered.length} items</span>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>PRODUCT</th><th>TYPE</th><th>BASE PRICE</th><th>STOCK</th><th>STATUS</th><th></th></tr></thead>
                  <tbody>
                    {filtered.map((p: any) => (
                      <tr key={p.id}>
                        <td><b>{p.title_en}</b><small>{p.title_fr} · /{p.slug}{p.sku ? ` · ${p.sku}` : ''}</small></td>
                        <td><span className="type-pill">{String(p.product_type || p.kind).replaceAll('_', ' ')}</span>{p.b2b_only && <small>B2B only</small>}</td>
                        <td>{formatMoney(p.base_price_minor, p.base_currency)}</td>
                        <td>{p.track_inventory ? (p.inventory_count ?? 0) : '∞'}</td>
                        <td><span className={'status-chip ' + p.status}>{p.status.replaceAll('_', ' ')}</span></td>
                        <td><button className="row-action" onClick={() => openProduct(p)}>Edit</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.length === 0 && <div className="admin-empty"><Package size={20} /><b>Your catalogue is ready for its first listing.</b><span>Add a real product or service; no sample listings are preloaded.</span></div>}
              </div>
            </>
          )}

          {tab === 'orders' && (
            <>
              <div className="admin-heading"><div><div className="eyebrow">ORDERS & CUSTOMER CARE</div><h1>Orders</h1><p>Payment, fulfilment and order statuses are tracked separately. Paid orders come from verified Stripe webhooks.</p></div></div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>ORDER</th><th>DATE</th><th>AMOUNT</th><th>SHIP TO</th><th>PAYMENT</th><th>FULFILMENT</th><th>STATUS</th></tr></thead>
                  <tbody>
                    {data.orders.map((o: any) => (
                      <tr key={o.id}>
                        <td><b>{o.order_number || '#' + o.id.slice(0, 8).toUpperCase()}</b><small>{o.customer_email || '—'}{o.locale ? ` · ${o.locale}` : ''}</small></td>
                        <td>{new Date(o.created_at).toLocaleString()}</td>
                        <td>{formatMoney(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency)}</td>
                        <td>{o.shipping_country || '—'}{Number(o.shipping_total_minor) ? ` · ${formatMoney(o.shipping_total_minor, o.base_currency)}` : ''}</td>
                        <td><span className={'status-chip ' + o.payment_status}>{o.payment_status}</span></td>
                        <td><select className="order-select" value={o.fulfillment_status} onChange={(e) => void updateOrder(o.id, { fulfillmentStatus: e.target.value })} disabled={busy}>{FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></td>
                        <td><select className="order-select" value={o.status} onChange={(e) => void updateOrder(o.id, { status: e.target.value })} disabled={busy}>{ORDER_STATUSES.filter((s) => s !== 'paid' || o.payment_status === 'paid').map((s) => <option key={s} value={s}>{s}</option>)}</select></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.orders.length && <div className="admin-empty"><ClipboardList size={20} /><b>No orders recorded</b><span>Orders will appear after the verified checkout webhook is configured.</span></div>}
              </div>
            </>
          )}

          {tab === 'messages' && (
            <>
              <div className="admin-heading"><div><div className="eyebrow">DIAGNOSTIC CONTACT REQUESTS</div><h1>Messages</h1><p>Requests sent from the problem pages, the test results and the contact page. Each one carries the problem or the tool that triggered it.</p></div></div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>FROM</th><th>DATE</th><th>TOPIC</th><th>REFERENCE</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
                  <tbody>
                    {requests.map((r: any) => (
                      <tr key={r.id}>
                        <td><b>{r.name}</b><small>{r.email}{r.phone ? ` · ${r.phone}` : ''}</small></td>
                        <td>{new Date(r.created_at).toLocaleString()}<small>{r.locale.toUpperCase()} · {r.source}</small></td>
                        <td><b>{r.problem_title || r.message.slice(0, 60)}</b><small>{r.message.slice(0, 100)}</small></td>
                        <td>{r.problem_slug ? <small>problem: {r.problem_slug}</small> : <small>—</small>}{r.test_tool ? <small>test: {r.test_tool}{r.test_target ? ` · ${r.test_target}` : ''}</small> : null}</td>
                        <td><select className="order-select" value={r.status} onChange={(e) => void updateMessage(r.id, { status: e.target.value })} disabled={busy}>{['new', 'read', 'answered', 'archived'].map((st) => <option key={st} value={st}>{st}</option>)}</select></td>
                        <td><div className="admin-row-actions"><button className="admin-text-btn" onClick={() => openMessage(r)}><Mail size={14} /> Open</button><button className="admin-text-btn danger" onClick={() => void deleteMessage(r.id)}><Trash2 size={14} /></button></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!requests.length && <div className="admin-empty"><Inbox size={20} /><b>No contact requests yet</b><span>Requests sent from the diagnostic problems, the test results and the contact page will appear here.</span></div>}
              </div>
              {messageView && (
                <div className="admin-card">
                  <div className="admin-card-head"><div><h2>{messageView.name} · {messageView.email}</h2><p>{new Date(messageView.created_at).toLocaleString()} · {messageView.locale.toUpperCase()} · {messageView.source}</p></div><button className="admin-text-btn" onClick={() => setMessageView(null)}><X size={14} /> Close</button></div>
                  {(messageView.problem_slug || messageView.test_tool) && (
                    <p className="admin-muted">Reference: {messageView.problem_slug ? `problem ${messageView.problem_slug}` : ''} {messageView.test_tool ? `test ${messageView.test_tool}${messageView.test_target ? ` on ${messageView.test_target}` : ''}` : ''}</p>
                  )}
                  {messageView.website && <p className="admin-muted">Website: {messageView.website}</p>}
                  <p className="admin-message-body">{messageView.message}</p>
                  <div className="admin-row-actions">
                    <a className="admin-secondary" href={`mailto:${messageView.email}?subject=${encodeURIComponent('Re: your Assavendo diagnostic request')}`}>Reply by email</a>
                    <select className="order-select" value={messageView.status} onChange={(e) => void updateMessage(messageView.id, { status: e.target.value })}>{['new', 'read', 'answered', 'archived'].map((st) => <option key={st} value={st}>{st}</option>)}</select>
                  </div>
                  <label>Internal note (not visible to the visitor)<textarea rows={3} defaultValue={messageView.admin_note || ''} onBlur={(e) => { if (e.target.value !== (messageView.admin_note || '')) void updateMessage(messageView.id, { adminNote: e.target.value }); }} /></label>
                </div>
              )}
            </>
          )}

          {tab === 'coupons' && (
            <>
              <div className="admin-heading">
                <div><div className="eyebrow">PROMOTIONS</div><h1>Coupons</h1><p>Percentage or fixed-amount discounts, scoped to products, categories or product types.</p></div>
                <button className="admin-primary compact" onClick={() => setCouponOpen({ ...emptyCoupon })}><Plus size={16} /> Add coupon</button>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>CODE</th><th>DISCOUNT</th><th>SCOPE</th><th>LIMITS</th><th>PERIOD</th><th>STATUS</th><th></th></tr></thead>
                  <tbody>
                    {data.coupons.map((c: any) => (
                      <tr key={c.id}>
                        <td><b>{c.code}</b><small>{c.description_fr || c.description_en || '—'}</small></td>
                        <td>{c.kind === 'percentage' ? `${Number(c.value)}%` : formatMoney(c.value, c.currency || settings.base_currency)}</td>
                        <td>{c.applies_to === 'all' ? 'All products' : c.applies_to.replaceAll('_', ' ')}</td>
                        <td>{c.max_redemptions ? `${c.max_redemptions} max` : '—'}{c.first_order_only ? ' · first order' : ''}</td>
                        <td>{c.starts_at ? new Date(c.starts_at).toLocaleDateString() : '…'} → {c.ends_at ? new Date(c.ends_at).toLocaleDateString() : '∞'}</td>
                        <td><span className={'status-chip ' + (c.active ? 'active' : 'draft')}>{c.active ? 'Active' : 'Disabled'}</span></td>
                        <td>
                          <button className="row-action" onClick={() => setCouponOpen({
                            id: c.id, code: c.code, description_en: c.description_en || '', description_fr: c.description_fr || '',
                            kind: c.kind, value: String(c.kind === 'percentage' ? c.value : minorToMajor(c.value, c.currency || settings.base_currency)),
                            currency: c.currency || '', applies_to: c.applies_to,
                            min_subtotal: c.min_subtotal_minor ? String(minorToMajor(c.min_subtotal_minor, settings.base_currency)) : '',
                            max_discount: c.max_discount_minor ? String(minorToMajor(c.max_discount_minor, settings.base_currency)) : '',
                            stackable_with_tiers: c.stackable_with_tiers === true, first_order_only: c.first_order_only === true,
                            max_redemptions: c.max_redemptions ?? '', max_per_customer: c.max_per_customer ?? '',
                            starts_at: c.starts_at ? c.starts_at.slice(0, 16) : '', ends_at: c.ends_at ? c.ends_at.slice(0, 16) : '', active: c.active,
                          })}>Edit</button>
                          <button className="row-action" onClick={() => void deleteCoupon(c.id)}>Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.coupons.length && <div className="admin-empty"><Ticket size={20} /><b>No coupons yet</b><span>Create a promo code to offer a discount at checkout.</span></div>}
              </div>
            </>
          )}

          {tab === 'suppliers' && (
            <>
              <div className="admin-heading">
                <div><div className="eyebrow">PARTNER NETWORK</div><h1>Suppliers</h1><p>Record suppliers and the regions they can fulfil to.</p></div>
                <button className="admin-primary compact" onClick={() => setSupplierOpen(true)}><Plus size={16} /> Add supplier</button>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>SUPPLIER</th><th>CONTACT</th><th>REGIONS</th><th>SLA</th><th>STATUS</th><th></th></tr></thead>
                  <tbody>
                    {data.suppliers.map((s: any) => (
                      <tr key={s.id}>
                        <td><b>{s.name}</b><small>Secret reference: configured server-side only</small></td>
                        <td>{s.contact_email || '—'}</td>
                        <td>{Array.isArray(s.shipping_regions) ? s.shipping_regions.join(', ') || '—' : '—'}</td>
                        <td>{s.sla_days ? `${s.sla_days} days` : '—'}</td>
                        <td><span className={'status-chip ' + s.status}>{s.status}</span></td>
                        <td><button className="row-action" onClick={() => void toggleSupplier(s.id, s.status)}>{s.status === 'active' ? 'Pause' : 'Activate'}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.suppliers.length && <div className="admin-empty"><Truck size={20} /><b>No suppliers added</b><span>Add a vetted supplier; integration secrets stay outside the database.</span></div>}
              </div>
            </>
          )}

          {tab === 'fulfillment' && (
            <>
              <div className="admin-heading">
                <div><div className="eyebrow">DROP-SHIP OPERATIONS</div><h1>Supplier fulfilment</h1><p>Paid physical order items are grouped into supplier jobs; update references and tracking as they progress.</p></div>
                <button className="admin-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>
              </div>
              <div className="settings-warning"><Truck size={16} /> This queue creates an auditable hand-off. Automatic submission to supplier APIs is not enabled until a supplier adapter and credentials are verified.</div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>ORDER / DESTINATION</th><th>SUPPLIER</th><th>ITEMS</th><th>STATUS</th><th>TRACKING</th><th></th></tr></thead>
                  <tbody>
                    {data.fulfillments.map((f: any) => (
                      <tr key={f.id}>
                        <td><b>{f.orders?.order_number || '#' + f.order_id.slice(0, 8).toUpperCase()}</b><small>{f.orders?.shipping_country || '—'} · {new Date(f.created_at).toLocaleDateString()}</small></td>
                        <td>{f.suppliers?.name || 'Supplier'}</td>
                        <td>{(f.items_snapshot || []).map((x: any) => `${x.title} ×${x.quantity}`).join(', ')}</td>
                        <td><span className={'status-chip ' + f.status}>{f.status}</span></td>
                        <td>{f.tracking_url ? <a href={f.tracking_url} target="_blank" rel="noreferrer">{f.tracking_number || 'Track shipment'}</a> : f.tracking_number || '—'}</td>
                        <td><button className="row-action" onClick={() => setFulfillmentEdit({ ...f, last_error: f.last_error || '' })}>Update</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.fulfillments.length && <div className="admin-empty"><Truck size={20} /><b>No supplier jobs yet</b><span>Verified paid physical orders will be queued here.</span></div>}
              </div>
            </>
          )}

          {tab === 'shipping' && (
            <>
              <div className="admin-heading">
                <div><div className="eyebrow">FULFILMENT POLICIES</div><h1>Shipping zones</h1><p>Set a supplier-specific price and delivery window for each destination zone.</p></div>
                <button className="admin-primary compact" disabled={!data.suppliers.some((s: any) => s.status === 'active')} onClick={() => { setZone({ name: '', supplier_id: data.suppliers.find((s: any) => s.status === 'active')?.id || '', country_codes: 'FR, BE', amount: '', free_shipping_threshold: '', min_delivery_days: 3, max_delivery_days: 10, active: true }); setZoneOpen(true); }}><Plus size={16} /> Add zone</button>
              </div>
              <div className="settings-warning"><Truck size={16} /> Rules are stored in the accounting currency. Countries without an active matching rule are rejected at physical checkout.</div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>ZONE</th><th>SUPPLIER</th><th>COUNTRIES</th><th>RATE</th><th>DELIVERY</th><th>STATUS</th><th></th></tr></thead>
                  <tbody>
                    {data.shippingZones.map((z: any) => (
                      <tr key={z.id}>
                        <td><b>{z.name}</b></td>
                        <td>{data.suppliers.find((s: any) => s.id === z.supplier_id)?.name || 'Unknown supplier'}</td>
                        <td>{(z.country_codes || []).join(', ')}</td>
                        <td>{formatMoney(z.amount_minor, z.base_currency)}{z.free_shipping_threshold_minor ? <small>Free from {formatMoney(z.free_shipping_threshold_minor, z.base_currency)}</small> : null}</td>
                        <td>{z.min_delivery_days}–{z.max_delivery_days} days</td>
                        <td><span className={'status-chip ' + (z.active ? 'active' : 'draft')}>{z.active ? 'Active' : 'Draft'}</span></td>
                        <td>
                          <button className="row-action" onClick={() => { setZone({ ...z, country_codes: (z.country_codes || []).join(', '), amount: minorToMajor(z.amount_minor, z.base_currency).toFixed(2), free_shipping_threshold: z.free_shipping_threshold_minor ? minorToMajor(z.free_shipping_threshold_minor, z.base_currency).toFixed(2) : '' }); setZoneOpen(true); }}>Edit</button>
                          <button className="row-action" onClick={() => void removeShippingZone(z.id)}>Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.shippingZones.length && <div className="admin-empty"><Truck size={20} /><b>No shipping zones configured</b><span>Add a supplier and destination zone before accepting physical orders.</span></div>}
              </div>
            </>
          )}

          {tab === 'settings' && (
            <>
              <div className="admin-heading"><div><div className="eyebrow">BUSINESS RULES</div><h1>Store settings</h1><p>Foundational defaults for pricing, display and fulfilment.</p></div></div>
              <form className="settings-form admin-card" onSubmit={saveSettings}>
                <div className="settings-row"><div><b>Accounting base currency</b><span>All catalog prices are stored as minor units in this currency. Changes require care: existing products keep their own currency.</span></div><label><input value={settings.base_currency} maxLength={3} onChange={(e) => setSettings({ ...settings, base_currency: e.target.value.toUpperCase() })} /><small>ISO 4217</small></label></div>
                <div className="settings-row"><div><b>Default locale</b><span>Used when no language preference is detected.</span></div><label><select value={settings.default_locale} onChange={(e) => setSettings({ ...settings, default_locale: e.target.value })} style={{ height: 34 }}><option value="fr">Français</option><option value="en">English</option></select></label></div>
                <div className="settings-row"><div><b>FX margin (%)</b><span>Applied on top of the market rate for display conversion. Accounting stays in base currency.</span></div><label><input type="number" min="0" max="50" step="0.1" value={settings.fx_margin_percent} onChange={(e) => setSettings({ ...settings, fx_margin_percent: e.target.value })} /><small>%</small></label></div>
                <div className="settings-row"><div><b>Display rounding</b><span>Cosmetic rounding of converted display prices only; charged amounts remain traceable.</span></div><label><select value={settings.display_rounding} onChange={(e) => setSettings({ ...settings, display_rounding: e.target.value })} style={{ height: 34 }}><option value="none">None</option><option value="nearest_unit">Nearest unit</option><option value="ending_99">Ending .99</option></select></label></div>
                <div className="settings-row"><div><b>Quote validity (minutes)</b><span>How long a price quote is locked during checkout.</span></div><label><input type="number" min="1" max="120" step="1" value={settings.quote_ttl_minutes} onChange={(e) => setSettings({ ...settings, quote_ttl_minutes: e.target.value })} /><small>min</small></label></div>
                <div className="settings-row"><div><b>Coupons stack with volume tiers</b><span>When disabled, coupons are refused on lines that already received a tier discount.</span></div><label className="switch-label"><input type="checkbox" checked={settings.coupons_stack_with_tiers} onChange={(e) => setSettings({ ...settings, coupons_stack_with_tiers: e.target.checked })} /><span>{settings.coupons_stack_with_tiers ? 'Enabled' : 'Disabled'}</span></label></div>
                <div className="settings-row"><div><b>Allow dropshipping</b><span>Keep disabled until a supplier integration, shipping rules and returns process are tested.</span></div><label className="switch-label"><input type="checkbox" checked={settings.dropshipping_enabled} onChange={(e) => setSettings({ ...settings, dropshipping_enabled: e.target.checked })} /><span>{settings.dropshipping_enabled ? 'Enabled' : 'Disabled'}</span></label></div>
                <div className="settings-row"><div><b>Store operator (legal identity)</b><span>Published on the legal pages and invoices. Required before opening sales: UK company name, Companies House number, registered office and VAT number if applicable.</span></div></div>
                <div className="settings-row"><div><b>Legal name</b><span>Registered company or sole trader name.</span></div><label><input style={{ width: 240 }} maxLength={200} value={settings.store_legal_name} onChange={(e) => setSettings({ ...settings, store_legal_name: e.target.value })} /></label></div>
                <div className="settings-row"><div><b>Company number</b><span>Companies House registration number.</span></div><label><input style={{ width: 240 }} maxLength={40} value={settings.store_company_number} onChange={(e) => setSettings({ ...settings, store_company_number: e.target.value })} /></label></div>
                <div className="settings-row"><div><b>Registered address</b><span>Registered office address shown in legal notices.</span></div><label><input style={{ width: 240 }} maxLength={400} value={settings.store_registered_address} onChange={(e) => setSettings({ ...settings, store_registered_address: e.target.value })} /></label></div>
                <div className="settings-row"><div><b>VAT number</b><span>Optional; displayed when provided.</span></div><label><input style={{ width: 240 }} maxLength={40} value={settings.store_vat_number} onChange={(e) => setSettings({ ...settings, store_vat_number: e.target.value })} /></label></div>
                <div className="settings-row"><div><b>Public contact email</b><span>Shown on legal pages and used for customer requests.</span></div><label><input type="email" style={{ width: 240 }} maxLength={254} placeholder="contact@exemple.com" value={settings.store_contact_email} onChange={(e) => setSettings({ ...settings, store_contact_email: e.target.value })} /></label></div>
                <div className="settings-row"><div><b>Store country</b><span>Country of establishment for legal and tax purposes.</span></div><label><input style={{ width: 70 }} maxLength={2} value={settings.store_country} onChange={(e) => setSettings({ ...settings, store_country: e.target.value.toUpperCase() })} /><small>ISO 3166</small></label></div>
                <div className="settings-warning"><ShieldCheck size={16} /> A setting switch does not activate a payment, tax, FX or supplier provider. Those connectors must be configured and tested separately.</div>
                <button className="admin-primary compact" disabled={busy}><Save size={16} />{busy ? 'Saving…' : 'Save settings'}</button>
              </form>
            </>
          )}

          {tab === 'security' && (
            <>
              <div className="admin-heading"><div><div className="eyebrow">ACCOUNT PROTECTION</div><h1>Security check</h1><p>Administrator access requires a verified time-based authenticator (TOTP).</p></div></div>
              <div className="security-card admin-card">
                {totp?.qr && <><div className="mfa-qr"><img src={totp.qr} alt="Authenticator enrollment QR code" /></div><b>Scan this QR code</b><p>Add it to an authenticator app, then enter the six-digit code below.</p><div className="secret-box"><span>Manual setup key</span><code>{totp.secret}</code></div></>}
                {!totp?.qr && <><div className="value-icon lilac"><ShieldCheck size={22} /></div><b>Authenticator verified</b><p>Your session is protected with multi-factor verification.</p></>}
                {totp?.qr && (
                  <form onSubmit={verifyMfa}>
                    <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} required placeholder="000 000" value={otp} onChange={(e) => setOtp(e.target.value)} />
                    <button className="admin-primary compact" disabled={busy}>{busy ? 'Verifying…' : 'Verify and continue'}<ArrowRight size={15} /></button>
                  </form>
                )}
                {error && <p className="admin-error">{error}</p>}
              </div>
            </>
          )}
        </div>
      </section>

      {product && (
        <div className="admin-modal-back" onClick={() => setProduct(null)}>
          <form className="admin-modal" onClick={(e) => e.stopPropagation()} onSubmit={saveProduct} style={{ width: 'min(100%, 900px)' }}>
            <div className="modal-head">
              <div><span className="eyebrow">{product.id ? 'EDIT LISTING' : 'NEW LISTING'}</span><h2>{product.id ? product.title_en || 'Product details' : 'Add a product'}</h2></div>
              <button type="button" onClick={() => setProduct(null)}><X size={19} /></button>
            </div>
            <div className="modal-grid">
              <label>Product name — English<input required maxLength={180} value={product.title_en} onChange={(e) => setProduct({ ...product, title_en: e.target.value })} /></label>
              <label>Nom du produit — Français<input required maxLength={180} value={product.title_fr} onChange={(e) => setProduct({ ...product, title_fr: e.target.value })} /></label>
              <label>URL slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={product.slug} onChange={(e) => setProduct({ ...product, slug: e.target.value })} /></label>
              <label>SKU<input maxLength={60} value={product.sku} onChange={(e) => setProduct({ ...product, sku: e.target.value })} /></label>
              <label>Product type
                <select value={product.product_type} onChange={(e) => setProduct({ ...product, product_type: e.target.value })}>
                  {PRODUCT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Status
                <select value={product.status} onChange={(e) => setProduct({ ...product, status: e.target.value })}>
                  {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Price in base currency<input required type="number" min="0" step="0.01" value={product.base_price} onChange={(e) => setProduct({ ...product, base_price: e.target.value })} /></label>
              <label>Compare-at price (optional)<input type="number" min="0" step="0.01" value={product.compare_at_price || ''} onChange={(e) => setProduct({ ...product, compare_at_price: e.target.value })} /></label>
              <label>ISO currency<input required maxLength={3} value={product.base_currency} onChange={(e) => setProduct({ ...product, base_currency: e.target.value.toUpperCase() })} /></label>
              <label>Unit label<input maxLength={40} value={product.unit_label} onChange={(e) => setProduct({ ...product, unit_label: e.target.value })} placeholder="unit, seat, license…" /></label>
              <label>Fulfilment supplier<select value={product.supplier_id || ''} onChange={(e) => setProduct({ ...product, supplier_id: e.target.value })}><option value="">No supplier</option>{data.suppliers.filter((s: any) => s.status === 'active').map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label>Category<select value={product.category_id || ''} onChange={(e) => setProduct({ ...product, category_id: e.target.value })}><option value="">Uncategorised</option>{data.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name_en}</option>)}</select></label>
              <label>Min order quantity<input type="number" min="0.001" step="any" value={product.min_order_quantity} onChange={(e) => setProduct({ ...product, min_order_quantity: e.target.value })} /></label>
              <label>Order multiple<input type="number" min="0.001" step="any" value={product.order_multiple} onChange={(e) => setProduct({ ...product, order_multiple: e.target.value })} /></label>
              <label>Pack size<input type="number" min="1" step="1" value={product.pack_size} onChange={(e) => setProduct({ ...product, pack_size: e.target.value })} /></label>
              <label>Inventory (physical items)<input type="number" min="0" step="1" value={product.inventory_count} onChange={(e) => setProduct({ ...product, inventory_count: e.target.value })} disabled={!product.track_inventory} /></label>
              <label className="modal-wide">Image URL<input type="url" value={product.image_url || ''} onChange={(e) => setProduct({ ...product, image_url: e.target.value })} /></label>
              <label className="modal-wide">Short description — English<input maxLength={300} value={product.short_description_en} onChange={(e) => setProduct({ ...product, short_description_en: e.target.value })} /></label>
              <label className="modal-wide">Description courte — Français<input maxLength={300} value={product.short_description_fr} onChange={(e) => setProduct({ ...product, short_description_fr: e.target.value })} /></label>
              <label className="modal-wide">Description — English<textarea rows={3} value={product.description_en || ''} onChange={(e) => setProduct({ ...product, description_en: e.target.value })} /></label>
              <label className="modal-wide">Description — Français<textarea rows={3} value={product.description_fr || ''} onChange={(e) => setProduct({ ...product, description_fr: e.target.value })} /></label>
              <label className="publish-toggle"><input type="checkbox" checked={product.visible} onChange={(e) => setProduct({ ...product, visible: e.target.checked })} /> Visible in the storefront</label>
              <label className="publish-toggle"><input type="checkbox" checked={product.b2b_only} onChange={(e) => setProduct({ ...product, b2b_only: e.target.checked })} /> B2B only (reserved for professional accounts)</label>
              <label className="publish-toggle"><input type="checkbox" checked={product.track_inventory} onChange={(e) => setProduct({ ...product, track_inventory: e.target.checked })} /> Track inventory</label>
            </div>
            <div className="modal-actions">
              {product.id && !catalog && (
                <button type="button" className="admin-secondary" onClick={() => void loadCatalog(product.id)} disabled={catalogBusy}>
                  {catalogBusy ? 'Loading…' : 'Variants, tiers & digital files'}
                </button>
              )}
              <button type="button" className="admin-secondary" onClick={() => setProduct(null)}>Close</button>
              <button className="admin-primary compact" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save listing'}</button>
            </div>
          </form>
        </div>
      )}

      {product?.id && catalog && (
        <div className="admin-modal-back" onClick={() => { setProduct(null); setCatalog(null); }}>
          <div className="admin-modal" onClick={(e) => e.stopPropagation()} style={{ width: 'min(100%, 900px)' }}>
            <div className="modal-head">
              <div><span className="eyebrow">VARIANTS · TIERS · FILES</span><h2>{product.title_en}</h2></div>
              <button type="button" onClick={() => { setProduct(null); setCatalog(null); }}><X size={19} /></button>
            </div>
            {catalogBusy && <p className="admin-lede">Loading…</p>}
            <h3 style={{ fontSize: 13, margin: '14px 0 8px' }}>Volume price tiers</h3>
            <table className="admin-table" style={{ minWidth: 0 }}>
              <thead><tr><th>MIN QTY</th><th>MAX QTY</th><th>UNIT PRICE</th><th>VARIANT</th><th></th></tr></thead>
              <tbody>
                {catalog.tiers.map((t: any) => (
                  <tr key={t.id}>
                    <td>{String(t.min_quantity)}</td><td>{t.max_quantity ?? '∞'}</td>
                    <td>{formatMoney(t.unit_price_minor, product.base_currency)}</td>
                    <td>{catalog.variants.find((v: any) => v.id === t.variant_id)?.name_en || 'All variants'}</td>
                    <td><button type="button" className="row-action" onClick={() => void removeCatalogItem('tier', t.id)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="modal-grid" style={{ marginTop: 10 }}>
              <label>Min qty<input type="number" min="0.001" step="any" value={newTier.min_quantity} onChange={(e) => setNewTier({ ...newTier, min_quantity: e.target.value })} /></label>
              <label>Max qty (optional)<input type="number" min="0.001" step="any" value={newTier.max_quantity} onChange={(e) => setNewTier({ ...newTier, max_quantity: e.target.value })} /></label>
              <label>Unit price ({product.base_currency})<input type="number" min="0" step="0.01" value={newTier.unit_price} onChange={(e) => setNewTier({ ...newTier, unit_price: e.target.value })} /></label>
              <label>Variant<select value={newTier.variant_id} onChange={(e) => setNewTier({ ...newTier, variant_id: e.target.value })}><option value="">All variants</option>{catalog.variants.map((v: any) => <option key={v.id} value={v.id}>{v.name_en}</option>)}</select></label>
            </div>
            <button type="button" className="admin-secondary" style={{ marginTop: 8 }} disabled={busy || !newTier.min_quantity || !newTier.unit_price} onClick={() => void addCatalogItem('tier')}><Plus size={14} /> Add tier</button>

            <h3 style={{ fontSize: 13, margin: '20px 0 8px' }}>Variants</h3>
            <table className="admin-table" style={{ minWidth: 0 }}>
              <thead><tr><th>NAME EN</th><th>NAME FR</th><th>SKU</th><th>PRICE OVERRIDE</th><th></th></tr></thead>
              <tbody>
                {catalog.variants.map((v: any) => (
                  <tr key={v.id}>
                    <td>{v.name_en}</td><td>{v.name_fr}</td><td>{v.sku || '—'}</td>
                    <td>{v.price_override_minor != null ? formatMoney(v.price_override_minor, product.base_currency) : '—'}</td>
                    <td><button type="button" className="row-action" onClick={() => void removeCatalogItem('variant', v.id)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="modal-grid" style={{ marginTop: 10 }}>
              <label>Name EN<input value={newVariant.name_en} onChange={(e) => setNewVariant({ ...newVariant, name_en: e.target.value })} /></label>
              <label>Name FR<input value={newVariant.name_fr} onChange={(e) => setNewVariant({ ...newVariant, name_fr: e.target.value })} /></label>
              <label>SKU<input value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} /></label>
              <label>Price override<input type="number" min="0" step="0.01" value={newVariant.price_override} onChange={(e) => setNewVariant({ ...newVariant, price_override: e.target.value })} /></label>
            </div>
            <button type="button" className="admin-secondary" style={{ marginTop: 8 }} disabled={busy || !newVariant.name_en || !newVariant.name_fr} onClick={() => void addCatalogItem('variant')}><Plus size={14} /> Add variant</button>

            <h3 style={{ fontSize: 13, margin: '20px 0 8px' }}>Digital files</h3>
            <table className="admin-table" style={{ minWidth: 0 }}>
              <thead><tr><th>TITLE</th><th>STORAGE PATH</th><th>ACCESS</th><th>LIMITS</th><th></th></tr></thead>
              <tbody>
                {catalog.files.map((f: any) => (
                  <tr key={f.id}>
                    <td>{f.title}</td><td><code style={{ fontSize: 9 }}>{f.storage_bucket}/{f.storage_path}</code></td>
                    <td>{f.access_days ? `${f.access_days} days` : 'Unlimited'}</td>
                    <td>{f.max_downloads ?? '∞'}</td>
                    <td><button type="button" className="row-action" onClick={() => void removeCatalogItem('file', f.id)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="modal-grid" style={{ marginTop: 10 }}>
              <label>File title<input value={newFile.title} onChange={(e) => setNewFile({ ...newFile, title: e.target.value })} /></label>
              <label>Storage path<input placeholder="folder/file.zip" value={newFile.storage_path} onChange={(e) => setNewFile({ ...newFile, storage_path: e.target.value })} /></label>
              <label>Variant<select value={newFile.variant_id} onChange={(e) => setNewFile({ ...newFile, variant_id: e.target.value })}><option value="">All variants</option>{catalog.variants.map((v: any) => <option key={v.id} value={v.id}>{v.name_en}</option>)}</select></label>
              <label>Version<input value={newFile.version} onChange={(e) => setNewFile({ ...newFile, version: e.target.value })} /></label>
              <label>Access days (optional)<input type="number" min="1" step="1" value={newFile.access_days} onChange={(e) => setNewFile({ ...newFile, access_days: e.target.value })} /></label>
              <label>Max downloads (optional)<input type="number" min="1" step="1" value={newFile.max_downloads} onChange={(e) => setNewFile({ ...newFile, max_downloads: e.target.value })} /></label>
            </div>
            <button type="button" className="admin-secondary" style={{ marginTop: 8 }} disabled={busy || !newFile.title || !newFile.storage_path} onClick={() => void addCatalogItem('file')}><Plus size={14} /> Attach file</button>
            <p className="modal-note">Upload the file to the private <code>product-files</code> Supabase Storage bucket at this exact path. Files are only served through signed download tokens after payment.</p>
          </div>
        </div>
      )}

      {couponOpen && (
        <div className="admin-modal-back" onClick={() => setCouponOpen(null)}>
          <form className="admin-modal supplier-modal" onClick={(e) => e.stopPropagation()} onSubmit={saveCoupon}>
            <div className="modal-head">
              <div><span className="eyebrow">PROMOTION</span><h2>{couponOpen.id ? 'Edit coupon' : 'Add coupon'}</h2></div>
              <button type="button" onClick={() => setCouponOpen(null)}><X size={19} /></button>
            </div>
            <div className="modal-grid">
              <label>Code{couponOpen.id ? <input value={couponOpen.code} disabled /> : <input required pattern="[A-Za-z0-9_-]{3,32}" value={couponOpen.code} onChange={(e) => setCouponOpen({ ...couponOpen, code: e.target.value.toUpperCase() })} />}</label>
              <label>Kind<select value={couponOpen.kind} onChange={(e) => setCouponOpen({ ...couponOpen, kind: e.target.value })}><option value="percentage">Percentage (%)</option><option value="fixed_amount">Fixed amount</option></select></label>
              <label>{couponOpen.kind === 'percentage' ? 'Percent off' : `Amount off (${couponOpen.currency || settings.base_currency})`}
                <input required type="number" min="0.01" step="0.01" value={couponOpen.value} onChange={(e) => setCouponOpen({ ...couponOpen, value: e.target.value })} />
              </label>
              {couponOpen.kind === 'fixed_amount' && <label>Currency<input maxLength={3} value={couponOpen.currency || settings.base_currency} onChange={(e) => setCouponOpen({ ...couponOpen, currency: e.target.value.toUpperCase() })} /></label>}
              <label>Applies to<select value={couponOpen.applies_to} onChange={(e) => setCouponOpen({ ...couponOpen, applies_to: e.target.value })}><option value="all">All products</option><option value="product_types">Product types (segment)</option><option value="categories">Categories</option><option value="products">Specific products</option></select></label>
              <label>Min subtotal ({settings.base_currency})<input type="number" min="0" step="0.01" value={couponOpen.min_subtotal} onChange={(e) => setCouponOpen({ ...couponOpen, min_subtotal: e.target.value })} /></label>
              <label>Max discount ({settings.base_currency})<input type="number" min="0" step="0.01" value={couponOpen.max_discount} onChange={(e) => setCouponOpen({ ...couponOpen, max_discount: e.target.value })} /></label>
              <label>Max redemptions<input type="number" min="1" step="1" value={couponOpen.max_redemptions} onChange={(e) => setCouponOpen({ ...couponOpen, max_redemptions: e.target.value })} /></label>
              <label>Max per customer<input type="number" min="1" step="1" value={couponOpen.max_per_customer} onChange={(e) => setCouponOpen({ ...couponOpen, max_per_customer: e.target.value })} /></label>
              <label>Starts at<input type="datetime-local" value={couponOpen.starts_at} onChange={(e) => setCouponOpen({ ...couponOpen, starts_at: e.target.value })} /></label>
              <label>Ends at<input type="datetime-local" value={couponOpen.ends_at} onChange={(e) => setCouponOpen({ ...couponOpen, ends_at: e.target.value })} /></label>
              <label className="modal-wide">Description — English<input maxLength={200} value={couponOpen.description_en} onChange={(e) => setCouponOpen({ ...couponOpen, description_en: e.target.value })} /></label>
              <label className="modal-wide">Description — Français<input maxLength={200} value={couponOpen.description_fr} onChange={(e) => setCouponOpen({ ...couponOpen, description_fr: e.target.value })} /></label>
              <label className="publish-toggle"><input type="checkbox" checked={couponOpen.active} onChange={(e) => setCouponOpen({ ...couponOpen, active: e.target.checked })} /> Active</label>
              <label className="publish-toggle"><input type="checkbox" checked={couponOpen.stackable_with_tiers} onChange={(e) => setCouponOpen({ ...couponOpen, stackable_with_tiers: e.target.checked })} /> Stacks with volume tiers</label>
              <label className="publish-toggle"><input type="checkbox" checked={couponOpen.first_order_only} onChange={(e) => setCouponOpen({ ...couponOpen, first_order_only: e.target.checked })} /> First order only</label>
            </div>
            <p className="modal-note">Coupon scopes: when targeting product types, categories or products, the eligible lines are matched at cart level. Fixed-amount coupons only apply in their currency.</p>
            <div className="modal-actions">
              <button type="button" className="admin-secondary" onClick={() => setCouponOpen(null)}>Cancel</button>
              <button className="admin-primary compact" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save coupon'}</button>
            </div>
          </form>
        </div>
      )}

      {fulfillmentEdit && (
        <div className="admin-modal-back" onClick={() => setFulfillmentEdit(null)}>
          <form className="admin-modal supplier-modal" onClick={(e) => e.stopPropagation()} onSubmit={saveFulfillment}>
            <div className="modal-head">
              <div><span className="eyebrow">SUPPLIER HAND-OFF</span><h2>Update fulfilment</h2></div>
              <button type="button" onClick={() => setFulfillmentEdit(null)}><X size={19} /></button>
            </div>
            <div className="modal-grid">
              <label className="modal-wide">Job status<select value={fulfillmentEdit.status} onChange={(e) => setFulfillmentEdit({ ...fulfillmentEdit, status: e.target.value })}><option value={fulfillmentEdit.status}>{fulfillmentEdit.status}</option>{nextFulfillmentStates(fulfillmentEdit.status).map((s: string) => <option key={s} value={s}>{s}</option>)}</select></label>
              <label className="modal-wide">Supplier order reference<input maxLength={160} value={fulfillmentEdit.supplier_order_ref || ''} onChange={(e) => setFulfillmentEdit({ ...fulfillmentEdit, supplier_order_ref: e.target.value })} /></label>
              <label>Tracking number<input maxLength={160} value={fulfillmentEdit.tracking_number || ''} onChange={(e) => setFulfillmentEdit({ ...fulfillmentEdit, tracking_number: e.target.value })} /></label>
              <label>Tracking URL (HTTPS)<input type="url" placeholder="https://…" value={fulfillmentEdit.tracking_url || ''} onChange={(e) => setFulfillmentEdit({ ...fulfillmentEdit, tracking_url: e.target.value })} /></label>
              <label className="modal-wide">Issue note (for failed jobs)<textarea rows={2} maxLength={1000} value={fulfillmentEdit.last_error || ''} onChange={(e) => setFulfillmentEdit({ ...fulfillmentEdit, last_error: e.target.value })} /></label>
            </div>
            <div className="modal-actions">
              <button type="button" className="admin-secondary" onClick={() => setFulfillmentEdit(null)}>Cancel</button>
              <button className="admin-primary compact" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save fulfilment'}</button>
            </div>
          </form>
        </div>
      )}

      {zoneOpen && zone && (
        <div className="admin-modal-back" onClick={() => setZoneOpen(false)}>
          <form className="admin-modal supplier-modal" onClick={(e) => e.stopPropagation()} onSubmit={saveShippingZone}>
            <div className="modal-head">
              <div><span className="eyebrow">DELIVERY RULE</span><h2>{zone.id ? 'Edit shipping zone' : 'Add shipping zone'}</h2></div>
              <button type="button" onClick={() => setZoneOpen(false)}><X size={19} /></button>
            </div>
            <div className="modal-grid">
              <label className="modal-wide">Zone name<input required minLength={2} maxLength={120} value={zone.name} onChange={(e) => setZone({ ...zone, name: e.target.value })} /></label>
              <label className="modal-wide">Fulfilment supplier<select required value={zone.supplier_id} onChange={(e) => setZone({ ...zone, supplier_id: e.target.value })}><option value="">Choose a supplier</option>{data.suppliers.filter((s: any) => s.status === 'active').map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label className="modal-wide">Destination ISO country codes<input required placeholder="FR, BE, DE" value={zone.country_codes} onChange={(e) => setZone({ ...zone, country_codes: e.target.value })} /><small>Comma-separated; one rule should cover only countries with the same charge and delivery time.</small></label>
              <label>Shipping fee ({settings.base_currency})<input required type="number" min="0" step="0.01" value={zone.amount} onChange={(e) => setZone({ ...zone, amount: e.target.value })} /></label>
              <label>Free shipping from ({settings.base_currency})<input type="number" min="0" step="0.01" value={zone.free_shipping_threshold || ''} onChange={(e) => setZone({ ...zone, free_shipping_threshold: e.target.value })} /></label>
              <label>Minimum business days<input required type="number" min="0" max="365" value={zone.min_delivery_days} onChange={(e) => setZone({ ...zone, min_delivery_days: Number(e.target.value) })} /></label>
              <label>Maximum business days<input required type="number" min={zone.min_delivery_days} max="365" value={zone.max_delivery_days} onChange={(e) => setZone({ ...zone, max_delivery_days: Number(e.target.value) })} /></label>
              <label className="publish-toggle"><input type="checkbox" checked={zone.active} onChange={(e) => setZone({ ...zone, active: e.target.checked })} /> Activate this shipping rule</label>
            </div>
            <div className="modal-actions">
              <button type="button" className="admin-secondary" onClick={() => setZoneOpen(false)}>Cancel</button>
              <button className="admin-primary compact" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save shipping rule'}</button>
            </div>
          </form>
        </div>
      )}

      {supplierOpen && (
        <div className="admin-modal-back" onClick={() => setSupplierOpen(false)}>
          <form className="admin-modal supplier-modal" onClick={(e) => e.stopPropagation()} onSubmit={addSupplier}>
            <div className="modal-head">
              <div><span className="eyebrow">PARTNER NETWORK</span><h2>Add supplier</h2></div>
              <button type="button" onClick={() => setSupplierOpen(false)}><X size={19} /></button>
            </div>
            <div className="modal-grid">
              <label className="modal-wide">Company or supplier name<input required value={supplier.name} onChange={(e) => setSupplier({ ...supplier, name: e.target.value })} /></label>
              <label className="modal-wide">Operations contact email<input type="email" value={supplier.contact_email} onChange={(e) => setSupplier({ ...supplier, contact_email: e.target.value })} /></label>
              <label className="modal-wide">Shipping regions (comma-separated ISO country codes)<input placeholder="FR, BE, DE" value={supplier.shipping_regions} onChange={(e) => setSupplier({ ...supplier, shipping_regions: e.target.value })} /></label>
              <label>Target fulfilment SLA (days)<input type="number" min="0" max="365" value={supplier.sla_days} onChange={(e) => setSupplier({ ...supplier, sla_days: e.target.value })} /></label>
              <label>Server secret reference<input placeholder="SUPPLIER_API_KEY" value={supplier.api_secret_ref || ''} onChange={(e) => setSupplier({ ...supplier, api_secret_ref: e.target.value })} /></label>
            </div>
            <p className="modal-note">Credentials must be stored as encrypted Vercel environment variables; only the variable name is saved here.</p>
            <div className="modal-actions">
              <button type="button" className="admin-secondary" onClick={() => setSupplierOpen(false)}>Cancel</button>
              <button className="admin-primary compact" disabled={busy}><Plus size={15} />Add supplier</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

function nextFulfillmentStates(status: string) {
  const map: Record<string, string[]> = { pending: ['submitted', 'failed', 'cancelled'], submitted: ['accepted', 'failed', 'cancelled'], accepted: ['shipped', 'failed'], shipped: ['delivered', 'failed'], failed: ['submitted', 'cancelled'], delivered: [], cancelled: [] };
  return map[status] || [];
}
