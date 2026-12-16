'use client';
import './admin.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { formatMoney, majorToMinor, minorToMajor } from '../../lib/money';
import {
  ArrowLeft, ArrowRight, Check, ChevronRight, ClipboardList, Globe2, Inbox, LayoutDashboard, LockKeyhole, LogOut, Mail,
  Menu, Package, PackageCheck, Plus, RefreshCw, Save, Search, Settings, ShieldAlert, ShieldCheck, Ticket, TrendingUp, Truck,
  Users, X, Languages,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS, FULFILLMENT_STATUSES, MESSAGE_STATUSES, ORDER_STATUSES,
  PAYMENT_STATUSES, PRODUCT_STATUSES, PRODUCT_TYPES, TAX_CLASSES, canonicalSettings, changedSettingKeys,
  lastSettingsUpdate, parseSettings, settingsPayload, statusChipClass, titleCase, validateSettings,
  type AdminCtx, type AuditRow, type ConfirmOptions, type CustomerRow, type DashboardData, type MessageRow, type OrderRow,
  type ProductRow, type SettingRow, type SettingsState, type TabId,
} from './types';
import { AdminContext } from './context';
import { Alert, Btn, CheckDot, Chip, ConfirmDialog, Empty, Modal, Switch, Toasts, fmtDate, fromLocalInput, toLocalInput, type ToastItem } from './ui';
import { AuditPanel } from './panels/audit';
import { ProductModal, type ProductForm, blankProduct, productToForm } from './panels/product-modal';
import { OrderDetailModal } from './panels/order-detail';
import { CatalogPanel } from './panels/catalog';
import { CategoriesPanel } from './panels/categories';
import { CouponModal, blankCoupon, couponToForm, type CouponForm } from './panels/coupon-modal';
import { ZoneModal, blankZone, type ZoneForm } from './panels/zone-modal';
import { SupplierModal, blankSupplier, type SupplierForm } from './panels/supplier-modal';
import { FulfillmentModal, type FulfillmentForm } from './panels/fulfillment-modal';
import { SettingsPanel } from './panels/settings';
import { MessagesPanel } from './panels/messages';
import { CustomersPanel } from './panels/customers';
import { type AdminLang, persistAdminLang, readStoredAdminLang } from './i18n';

/* Sidebar navigation and page-head metadata are localized together so the
   sidebar, the topbar title and the page head never disagree on language.
   Table bodies, filters and modals remain English (see PR notes). */
function navGroups(lang: AdminLang): Array<{ label: string; items: Array<[TabId, string, typeof LayoutDashboard]> }> {
  const fr = lang === 'fr';
  return [
    {
      label: fr ? 'Boutique' : 'Store',
      items: [
        ['overview', fr ? 'Aperçu' : 'Overview', LayoutDashboard],
        ['orders', fr ? 'Commandes' : 'Orders', ClipboardList],
        ['products', fr ? 'Produits' : 'Products', Package],
        ['messages', fr ? 'Messages' : 'Messages', Inbox],
      ],
    },
    {
      label: fr ? 'Croissance' : 'Growth',
      items: [
        ['coupons', fr ? 'Codes promo' : 'Coupons', Ticket],
        ['customers', fr ? 'Clients' : 'Customers', Users],
      ],
    },
    {
      label: fr ? 'Opérations' : 'Operations',
      items: [
        ['suppliers', fr ? 'Fournisseurs' : 'Suppliers', Truck],
        ['shipping', fr ? 'Zones de livraison' : 'Shipping zones', PackageCheck],
        ['fulfillment', fr ? 'Expéditions' : 'Fulfilment', Truck],
      ],
    },
    {
      label: fr ? 'Configuration' : 'Configuration',
      items: [
        ['settings', fr ? 'Réglages' : 'Store settings', Settings],
        ['security', fr ? 'Sécurité' : 'Security', ShieldCheck],
      ],
    },
  ];
}

function tabMeta(lang: AdminLang): Record<TabId, { eyebrow: string; title: string; lede: string }> {
  if (lang === 'fr') {
    return {
      overview: { eyebrow: 'Vue d’ensemble', title: 'Votre boutique en un coup d’œil.', lede: 'Chiffres en direct issus des commandes vérifiées et du catalogue.' },
      products: { eyebrow: 'Gestion du catalogue', title: 'Produits', lede: 'Créer et gérer des produits, services et biens numériques bilingues.' },
      orders: { eyebrow: 'Commandes & service client', title: 'Commandes', lede: 'Paiement, expédition et statuts de commande suivis séparément. Les commandes payées proviennent des webhooks Stripe vérifiés.' },
      messages: { eyebrow: 'Demandes de contact diagnostic', title: 'Messages', lede: 'Demandes envoyées depuis les pages de problèmes, les résultats de tests et la page de contact. Chacune porte le problème ou l’outil qui l’a déclenchée.' },
      coupons: { eyebrow: 'Promotions', title: 'Codes promo', lede: 'Remises en pourcentage ou montant fixe, limitées à des produits, catégories ou types de produits.' },
      customers: { eyebrow: 'Répertoire clients', title: 'Clients', lede: 'Profils enregistrés et acheteurs invités, avec nombre de commandes et revenus confirmés.' },
      suppliers: { eyebrow: 'Réseau de partenaires', title: 'Fournisseurs', lede: 'Enregistrer les fournisseurs et les régions qu’ils peuvent livrer.' },
      fulfillment: { eyebrow: 'Opérations de dropshipping', title: 'Préparation fournisseur', lede: 'Les articles physiques payés sont regroupés en tâches fournisseur ; mettez à jour les références et le suivi au fil de l’eau.' },
      shipping: { eyebrow: 'Politiques d’expédition', title: 'Zones de livraison', lede: 'Définir un prix et un délai de livraison par fournisseur et par zone de destination.' },
      settings: { eyebrow: 'Règles commerciales', title: 'Réglages de la boutique', lede: 'Valeurs par défaut pour les prix, l’affichage, le paiement, la taxe et l’expédition.' },
      security: { eyebrow: 'Protection du compte', title: 'Vérification de sécurité', lede: 'L’accès administrateur exige un authentifieur temporel (TOTP) vérifié.' },
    };
  }
  return {
    overview: { eyebrow: 'Store overview', title: 'Your store, at a glance.', lede: 'Live figures from verified orders and the catalogue.' },
    products: { eyebrow: 'Catalogue management', title: 'Products', lede: 'Create and manage bilingual products, services and digital goods.' },
    orders: { eyebrow: 'Orders & customer care', title: 'Orders', lede: 'Payment, fulfilment and order statuses are tracked separately. Paid orders come from verified Stripe webhooks.' },
    messages: { eyebrow: 'Diagnostic contact requests', title: 'Messages', lede: 'Requests sent from the problem pages, the test results and the contact page. Each one carries the problem or the tool that triggered it.' },
    coupons: { eyebrow: 'Promotions', title: 'Coupons', lede: 'Percentage or fixed-amount discounts, scoped to products, categories or product types.' },
    customers: { eyebrow: 'Customer directory', title: 'Customers', lede: 'Registered profiles and guest buyers, with order counts and confirmed revenue.' },
    suppliers: { eyebrow: 'Partner network', title: 'Suppliers', lede: 'Record suppliers and the regions they can fulfil to.' },
    fulfillment: { eyebrow: 'Drop-ship operations', title: 'Supplier fulfilment', lede: 'Paid physical order items are grouped into supplier jobs; update references and tracking as they progress.' },
    shipping: { eyebrow: 'Fulfilment policies', title: 'Shipping zones', lede: 'Set a supplier-specific price and delivery window for each destination zone.' },
    settings: { eyebrow: 'Business rules', title: 'Store settings', lede: 'Foundational defaults for pricing, display, checkout, tax and fulfilment.' },
    security: { eyebrow: 'Account protection', title: 'Security check', lede: 'Administrator access requires a verified time-based authenticator (TOTP).' },
  };
}

export default function AdminConsole() {
  const supabase = useMemo(() => {
    const u = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return u && k ? createBrowserClient(u, k) : null;
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [requests, setRequests] = useState<MessageRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  /* A valid session that does not belong to an administrator. */
  const [accessDenied, setAccessDenied] = useState(false);
  /* Whether that session is still alive. Never true after a rejected
     admin sign-in: that session is destroyed immediately. */
  const [sessionAlive, setSessionAlive] = useState(false);
  /* A TOTP challenge is open for this admin session. Set for both first-time
     enrollment (QR) and returning sign-ins where the factor already exists —
     without it the login form would re-render as if nothing happened. */
  const [mfaPending, setMfaPending] = useState(false);
  const [tab, setTab] = useState<TabId>('overview');
  /* Admin interface language. Starts as 'en' so hydration matches the
     prerendered shell, then applies the stored/cookie preference. */
  const [lang, setLangState] = useState<AdminLang>('en');
  useEffect(() => { setLangState(readStoredAdminLang()); }, []);
  const setLang = useCallback((next: AdminLang) => {
    setLangState(next);
    persistAdminLang(next);
  }, []);
  const [query, setQuery] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const toastSeq = useRef(0);

  const [totp, setTotp] = useState<{ qr: string; secret: string } | null>(null);
  const [factorId, setFactorId] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [userEmail, setUserEmail] = useState('');

  /* Settings editing state */
  const [settings, setSettings] = useState<SettingsState>(DEFAULT_SETTINGS);
  const [settingsBaseline, setSettingsBaseline] = useState<SettingsState>(DEFAULT_SETTINGS);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [converting, setConverting] = useState(false);

  /* Modal state */
  const [product, setProduct] = useState<ProductForm | null>(null);
  const [catalogFor, setCatalogFor] = useState<ProductRow | null>(null);
  const [orderDetail, setOrderDetail] = useState<OrderRow | null>(null);
  const [couponOpen, setCouponOpen] = useState<CouponForm | null>(null);
  const [supplierOpen, setSupplierOpen] = useState<SupplierForm | null>(null);
  const [zoneOpen, setZoneOpen] = useState<ZoneForm | null>(null);
  const [fulfillmentEdit, setFulfillmentEdit] = useState<FulfillmentForm | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  const toast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = ++toastSeq.current;
    setToasts((list) => [...list.slice(-4), { id, kind, message }]);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => {
    setConfirmState({ ...opts, resolve });
  }), []);

  const applySettingsFromRows = useCallback((rows: SettingRow[] | undefined) => {
    const parsed = parseSettings(rows);
    setSettings(parsed);
    setSettingsBaseline(parsed);
  }, []);

  /* Asks the server whether the current session belongs to an administrator.
     The role lives in profiles.role and is only trusted from the server. */
  const checkAdminAccess = useCallback(async (): Promise<'admin' | 'customer' | 'signedOut'> => {
    const r = await fetch('/api/admin/session', { cache: 'no-store' });
    if (!r.ok) throw new Error('Could not verify account access.');
    const b = await r.json();
    if (!b.signedIn) return 'signedOut';
    return b.isAdmin ? 'admin' : 'customer';
  }, []);

  /* Sends a customer session to the storefront account area (locale-aware). */
  const goToAccount = useCallback(() => {
    const cookieLocale = /(?:^|;\s*)av_locale=(fr|en)(?:;|$)/.exec(document.cookie)?.[1];
    const locale = cookieLocale || (navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en');
    window.location.assign(`/${locale}/account`);
  }, []);

  /* "Use another account": end the rejected session so nothing stays
     authenticated in the background, then show a clean login form. */
  const switchAccount = useCallback(async () => {
    await supabase?.auth.signOut();
    setAccessDenied(false);
    setSessionAlive(false);
    setMfaPending(false);
    setTotp(null);
    setFactorId('');
    setChallengeId('');
    setOtp('');
    setError('');
    setEmail('');
    setPassword('');
  }, [supabase]);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await fetch('/api/admin/dashboard', { cache: 'no-store' });
      const b = await r.json();
      if (!r.ok) {
        if (r.status === 403 && !b.mfaRequired) {
          /* Valid session but not an administrator: leave the console
             and surface the dedicated access panel instead of an error. */
          setData(null);
          setSessionAlive(true);
          setAccessDenied(true);
          return;
        }
        setError(b.error || 'Could not load dashboard.');
        if (b.mfaRequired) setTab('security');
        return;
      }
      setData(b as DashboardData);
      const list = Array.isArray(b.contactRequests) ? (b.contactRequests as MessageRow[]) : [];
      setRequests(list);
      setUserEmail(b.admin?.email || '');
      applySettingsFromRows(b.settings);
    } catch {
      setError('Connection error. Please try again.');
    }
  }, [applySettingsFromRows]);

  const reload = useCallback(async () => {
    setLoading(true);
    await load();
    setLoading(false);
  }, [load]);

  const reloadSettings = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/dashboard', { cache: 'no-store' });
      if (!r.ok) return;
      const b = await r.json();
      if (Array.isArray(b.settings)) applySettingsFromRows(b.settings);
    } catch { /* ignore */ }
  }, [applySettingsFromRows]);

  const startMfa = useCallback(async () => {
    if (!supabase) return;
    setError('');
    try {
      const { data: assurance, error: aErr } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aErr) throw aErr;
      if (assurance?.currentLevel === 'aal2') {
        setTotp(null);
        setMfaPending(false);
        await load();
        return;
      }
      const { data: factorData, error: fErr } = await supabase.auth.mfa.listFactors();
      if (fErr) throw fErr;
      let requiredFactorId: string | undefined = factorData.totp.find((x: any) => x.status === 'verified')?.id;
      if (!requiredFactorId) {
        const { data: enrolled, error: eErr } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Assavendo admin authenticator' });
        if (eErr) throw eErr;
        requiredFactorId = enrolled.id;
        setTotp({ qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
      }
      const { data: challenge, error: cErr } = await supabase.auth.mfa.challenge({ factorId: requiredFactorId });
      if (cErr) throw cErr;
      setFactorId(requiredFactorId);
      setChallengeId(challenge.id);
      /* Always surface the code prompt: with a pre-existing factor no QR is
         generated, and falling back to the plain sign-in form made the whole
         attempt look like it did nothing. */
      setMfaPending(true);
      setTab('security');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start MFA verification.');
    }
  }, [supabase, load]);

  useEffect(() => {
    if (!supabase) {
      setError('Supabase is not configured for this deployment.');
      return;
    }
    supabase.auth.getSession().then(async ({ data: s }) => {
      if (!s.session) return;
      setUserEmail(s.session.user.email || '');
      try {
        /* Never run the MFA flow (nor enroll a factor) for a non-admin session. */
        const access = await checkAdminAccess();
        if (access === 'admin') await startMfa();
        else if (access === 'customer') { setSessionAlive(true); setAccessDenied(true); }
      } catch {
        setError('Could not verify account access. Please try again.');
      }
    });
  }, [supabase, startMfa, checkAdminAccess]);

  /* An incomplete admin sign-in must not survive the page: revoke the
     session as the page unloads (link away, browser back, tab close) so the
     storefront never shows a customer connection from an abandoned
     authenticator step. A session that already reached the second factor
     is kept — the endpoint only ends aal1 admin sessions. Switching apps
     to read the code does not unload the page, so the prompt stays usable. */
  useEffect(() => {
    if (!mfaPending) return;
    const onLeave = () => {
      try {
        navigator.sendBeacon?.('/api/admin/logout');
      } catch { /* best effort */ }
    };
    const onRestore = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      /* Coming back from the back/forward cache: the session was revoked
         while this page was stored, so reset to a clean sign-in form. */
      setMfaPending(false);
      setTotp(null);
      setFactorId('');
      setChallengeId('');
      setOtp('');
      setError('');
    };
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('pageshow', onRestore);
    return () => {
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('pageshow', onRestore);
    };
  }, [mfaPending]);

  /* Close the mobile drawer on Escape and lock background scrolling while it is open. */
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError('');
    setAccessDenied(false);
    const { data: result, error: e2 } = await supabase.auth.signInWithPassword({ email, password });
    if (e2) {
      setBusy(false);
      setError('Sign-in failed. Check your email and password.');
      return;
    }
    setUserEmail(result.user.email || '');
    try {
      /* Authorize before any MFA work: a customer account must never reach
         the authenticator step. */
      const access = await checkAdminAccess();
      if (access === 'admin') {
        /* Keep the button locked until the code prompt replaces the form so
           a second click cannot open a duplicate session. */
        await startMfa();
        setBusy(false);
        return;
      }
      setBusy(false);
      /* Rejected: destroy the session immediately so a failed admin
         attempt never leaves the user signed in on the storefront. */
      await supabase.auth.signOut();
      setSessionAlive(false);
      if (access === 'customer') {
        setAccessDenied(true);
        return;
      }
      setError('Your session expired. Please sign in again.');
    } catch {
      /* Fail closed: never leave an unverified session behind. */
      await supabase.auth.signOut().catch(() => {});
      setSessionAlive(false);
      setBusy(false);
      setError('Could not verify account access. Please try again.');
    }
  }

  async function verifyMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError('');
    const { error: e2 } = await supabase.auth.mfa.verify({ factorId, challengeId, code: otp.replace(/\s/g, '') });
    setBusy(false);
    if (e2) {
      setError('That verification code was not accepted. Try the current six-digit code.');
      return;
    }
    setTotp(null);
    setMfaPending(false);
    setOtp('');
    await load();
  }

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
    setData(null);
    setPassword('');
    setTab('overview');
    setError('');
    setAccessDenied(false);
    setSessionAlive(false);
    setMfaPending(false);
    setTotp(null);
    setFactorId('');
    setChallengeId('');
    setOtp('');
    setSettings(DEFAULT_SETTINGS);
    setSettingsBaseline(DEFAULT_SETTINGS);
  }, [supabase]);

  const api = useCallback(async (path: string, method: string, body?: unknown) => {
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || 'Request failed.');
    return result;
  }, []);

  const uploadFile = useCallback(async (file: File, productId: string) => {
    const form = new FormData();
    form.append('file', file);
    form.append('productId', productId);
    const r = await fetch('/api/admin/upload', { method: 'POST', body: form });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || 'Upload failed.');
    return result.file as { bucket: string; path: string; size: number; mime: string };
  }, []);

  const selectTab = useCallback((next: TabId) => {
    setTab(next);
    setDrawerOpen(false);
    setQuery('');
  }, []);

  /* ------------------------------------------------------------------ */
  /* Actions                                                            */
  /* ------------------------------------------------------------------ */

  async function saveProduct(form: ProductForm) {
    const currency = form.base_currency.trim().toUpperCase();
    const payload: Record<string, unknown> = {
      slug: form.slug.trim(),
      sku: form.sku.trim() || null,
      title_en: form.title_en.trim(),
      title_fr: form.title_fr.trim(),
      short_description_en: form.short_description_en,
      short_description_fr: form.short_description_fr,
      description_en: form.description_en,
      description_fr: form.description_fr,
      base_price_minor: majorToMinor(form.base_price === '' ? 0 : form.base_price, currency),
      compare_at_price_minor: form.compare_at_price === '' ? null : majorToMinor(form.compare_at_price, currency),
      base_currency: currency,
      product_type: form.product_type,
      status: form.status,
      visible: form.visible,
      b2b_only: form.b2b_only,
      category_id: form.category_id || null,
      supplier_id: form.supplier_id || null,
      image_url: form.image_url.trim() || null,
      unit_label: form.unit_label.trim() || 'unit',
      min_order_quantity: Number(form.min_order_quantity) || 1,
      order_multiple: Number(form.order_multiple) || 1,
      max_order_quantity: form.max_order_quantity === '' ? null : Number(form.max_order_quantity),
      pack_size: Number(form.pack_size) || 1,
      inventory_count: form.inventory_count === '' ? null : Number(form.inventory_count),
      track_inventory: form.track_inventory,
      backorder_allowed: form.backorder_allowed,
      allow_fractional: form.allow_fractional,
      weight_grams: form.weight_grams === '' ? null : Number(form.weight_grams),
      tax_class: form.tax_class.trim().toLowerCase() || 'standard',
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      gallery: form.gallery.split('\n').map((t) => t.trim()).filter(Boolean),
      publish_at: fromLocalInput(form.publish_at),
      unpublish_at: fromLocalInput(form.unpublish_at),
      cost_price_minor: form.cost_price === '' ? null : majorToMinor(form.cost_price, currency),
      pricing_mode: form.pricing_mode,
      margin_percent: form.margin_percent === '' ? null : Number(form.margin_percent),
      tier_mode: form.tier_mode,
    };
    setBusy(true);
    try {
      if (form.id) {
        const res = await api('/api/admin/products', 'PATCH', { id: form.id, changes: payload });
        toast('success', 'Product updated.');
        await load();
        if (res.product) setProduct(productToForm({ ...res.product, base_currency: currency }));
      } else {
        const res = await api('/api/admin/products', 'POST', payload);
        toast('success', 'Product created.');
        await load();
        if (res.product) setProduct(productToForm(res.product));
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save product.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteProduct(form: ProductForm) {
    if (!form.id) return;
    const ok = await confirm({
      title: 'Delete this product?',
      message: `“${form.title_en || form.slug}” will be permanently removed unless it appears in past orders — in that case it is archived instead.`,
      confirmLabel: 'Delete product',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await api('/api/admin/products', 'DELETE', { id: form.id });
      toast('success', res.archived ? 'Product archived (it is referenced by orders).' : 'Product deleted.');
      setProduct(null);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not delete product.');
    } finally {
      setBusy(false);
    }
  }

  async function quickUpdateProduct(row: ProductRow, changes: Record<string, unknown>, successMessage: string) {
    try {
      await api('/api/admin/products', 'PATCH', { id: row.id, changes });
      toast('success', successMessage);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not update product.');
    }
  }

  async function updateOrder(id: string, changes: Record<string, unknown>) {
    setBusy(true);
    try {
      await api('/api/admin/orders', 'PATCH', { id, ...changes });
      toast('success', 'Order updated.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not update order.');
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(keys: Array<keyof SettingsState>) {
    const errs = validateSettings(settings);
    if (Object.keys(errs).length) {
      const first = keys.find((k) => errs[k]);
      toast('error', errs[first || Object.keys(errs)[0]] || 'Check the highlighted settings.');
      return;
    }
    setSettingsBusy(true);
    try {
      const payload = settingsPayload(settings, keys);
      await api('/api/admin/settings', 'PUT', { settings: payload });
      toast('success', 'Store settings saved.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save settings.');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function convertBaseCurrency(nextCurrency: string) {
    const next = nextCurrency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(next)) {
      toast('error', 'Currency must be a three-letter ISO code (e.g. EUR).');
      return;
    }
    if (next === settings.base_currency) return;
    const ok = await confirm({
      title: `Convert accounting currency to ${next}?`,
      message: `Every product price, cost, shipping fee, free-shipping threshold and fixed-amount coupon will be converted from ${settings.base_currency} to ${next} at the current market rate, in one atomic operation. This cannot be undone automatically.`,
      confirmLabel: `Convert to ${next}`,
      danger: true,
    });
    if (!ok) return;
    setConverting(true);
    try {
      const res = await api('/api/admin/settings', 'POST', { base_currency: next });
      toast('success', `Accounting currency converted from ${res.previous_currency} to ${res.base_currency} at rate ${Number(res.rate).toFixed(4)}.`);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not convert the accounting currency.');
    } finally {
      setConverting(false);
    }
  }

  async function saveCoupon(form: CouponForm) {
    const baseCurrency = settings.base_currency;
    const payload: Record<string, unknown> = {
      description_en: form.description_en || '',
      description_fr: form.description_fr || '',
      kind: form.kind,
      value: form.kind === 'percentage' ? Number(form.value) : majorToMinor(form.value, form.currency || baseCurrency),
      currency: form.kind === 'fixed_amount' ? (form.currency || baseCurrency).toUpperCase() : null,
      applies_to: form.applies_to,
      product_types: form.product_types,
      category_ids: form.category_ids,
      product_ids: form.product_ids,
      min_subtotal_minor: form.min_subtotal ? majorToMinor(form.min_subtotal, baseCurrency) : 0,
      max_discount_minor: form.max_discount ? majorToMinor(form.max_discount, baseCurrency) : null,
      stackable_with_tiers: form.stackable_with_tiers,
      first_order_only: form.first_order_only,
      max_redemptions: form.max_redemptions === '' ? null : Number(form.max_redemptions),
      max_per_customer: form.max_per_customer === '' ? null : Number(form.max_per_customer),
      starts_at: fromLocalInput(form.starts_at),
      ends_at: fromLocalInput(form.ends_at),
      active: form.active,
    };
    setBusy(true);
    try {
      if (form.id) {
        await api('/api/admin/coupons', 'PATCH', { id: form.id, changes: payload });
        toast('success', 'Coupon updated.');
      } else {
        await api('/api/admin/coupons', 'POST', { ...payload, code: form.code.trim().toUpperCase() });
        toast('success', 'Coupon created.');
      }
      setCouponOpen(null);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save coupon.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteCoupon(row: { id: string; code: string }) {
    const ok = await confirm({ title: 'Delete this coupon?', message: `Coupon ${row.code} will be removed. Existing redemptions stay recorded.`, confirmLabel: 'Delete coupon', danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      await api('/api/admin/coupons', 'DELETE', { id: row.id });
      toast('success', 'Coupon deleted.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not delete coupon.');
    } finally {
      setBusy(false);
    }
  }

  async function saveSupplier(form: SupplierForm) {
    const regions = form.shipping_regions.split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
    const payload = {
      name: form.name.trim(),
      contact_email: form.contact_email.trim(),
      shipping_regions: regions,
      sla_days: form.sla_days === '' ? null : Number(form.sla_days),
      api_secret_ref: form.api_secret_ref.trim(),
      status: form.status,
    };
    setBusy(true);
    try {
      if (form.id) {
        await api('/api/admin/suppliers', 'PATCH', { id: form.id, ...payload });
        toast('success', 'Supplier updated.');
      } else {
        await api('/api/admin/suppliers', 'POST', payload);
        toast('success', 'Supplier added.');
      }
      setSupplierOpen(null);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save supplier.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleSupplier(row: { id: string; name: string; status: string }) {
    const next = row.status === 'active' ? 'paused' : 'active';
    if (next === 'paused') {
      const ok = await confirm({
        title: `Pause ${row.name}?`,
        message: 'Physical products and shipping zones that depend on this supplier will be deactivated so customers cannot order what cannot be fulfilled.',
        confirmLabel: 'Pause supplier',
      });
      if (!ok) return;
    }
    try {
      await api('/api/admin/suppliers', 'PATCH', { id: row.id, status: next });
      toast('success', `Supplier ${next === 'active' ? 'activated' : 'paused'}.`);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not update supplier.');
    }
  }

  async function saveShippingZone(form: ZoneForm) {
    const baseCurrency = settings.base_currency;
    const payload = {
      supplier_id: form.supplier_id,
      name: form.name.trim(),
      country_codes: form.country_codes.split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean),
      amount_minor: majorToMinor(form.amount === '' ? 0 : form.amount, baseCurrency),
      base_currency: baseCurrency,
      free_shipping_threshold_minor: form.free_shipping_threshold === '' ? null : majorToMinor(form.free_shipping_threshold, baseCurrency),
      min_delivery_days: Number(form.min_delivery_days),
      max_delivery_days: Number(form.max_delivery_days),
      active: form.active,
      ...(form.id ? { id: form.id } : {}),
    };
    setBusy(true);
    try {
      if (form.id) {
        await api('/api/admin/shipping', 'PATCH', payload);
        toast('success', 'Shipping rule updated.');
      } else {
        await api('/api/admin/shipping', 'POST', payload);
        toast('success', 'Shipping rule created.');
      }
      setZoneOpen(null);
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save shipping rule.');
    } finally {
      setBusy(false);
    }
  }

  async function removeShippingZone(row: { id: string; name: string }) {
    const ok = await confirm({ title: `Remove “${row.name}”?`, message: 'Customers shipping to these countries will need another active rule at checkout.', confirmLabel: 'Remove rule', danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      await api('/api/admin/shipping', 'DELETE', { id: row.id });
      toast('success', 'Shipping rule removed.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not remove shipping rule.');
    } finally {
      setBusy(false);
    }
  }

  async function saveFulfillment(form: FulfillmentForm) {
    setBusy(true);
    try {
      await api('/api/admin/fulfillment', 'PATCH', {
        id: form.id,
        status: form.status,
        supplier_order_ref: form.supplier_order_ref,
        tracking_number: form.tracking_number,
        tracking_url: form.tracking_url,
        last_error: form.last_error,
      });
      setFulfillmentEdit(null);
      toast('success', 'Supplier fulfilment updated.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not update fulfilment.');
    } finally {
      setBusy(false);
    }
  }

  async function updateMessage(id: string, patch: { status?: string; adminNote?: string }) {
    try {
      const res = await api('/api/admin/contact-requests', 'PATCH', { id, ...patch });
      setRequests((list) => list.map((r) => (r.id === id ? { ...r, ...res.request } : r)));
      void load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not update message.');
    }
  }
  async function updateMessageAndReload(id: string, patch: { status?: string; adminNote?: string }) {
    await updateMessage(id, patch);
    if (patch.status || patch.adminNote !== undefined) toast('success', 'Message updated.');
  }

  async function deleteMessage(id: string) {
    const ok = await confirm({ title: 'Delete this message?', message: 'The contact request will be permanently removed.', confirmLabel: 'Delete message', danger: true });
    if (!ok) return;
    try {
      await api('/api/admin/contact-requests', 'DELETE', { id });
      setRequests((list) => list.filter((r) => r.id !== id));
      toast('success', 'Message deleted.');
      void load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not delete message.');
    }
  }

  async function saveCategory(payload: { slug: string; name_en: string; name_fr: string; sort_order: number; active: boolean }, id?: string) {
    try {
      if (id) await api('/api/admin/categories', 'PATCH', { id, changes: payload });
      else await api('/api/admin/categories', 'POST', payload);
      toast('success', id ? 'Category updated.' : 'Category created.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save category.');
      throw e;
    }
  }

  async function deleteCategory(row: { id: string; name_en: string }) {
    const ok = await confirm({ title: `Delete “${row.name_en}”?`, message: 'Categories still used by products cannot be deleted.', confirmLabel: 'Delete category', danger: true });
    if (!ok) return;
    try {
      await api('/api/admin/categories', 'DELETE', { id: row.id });
      toast('success', 'Category deleted.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not delete category.');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Derived values                                                     */
  /* ------------------------------------------------------------------ */

  const dirtyKeys = useMemo(() => changedSettingKeys(settings, settingsBaseline), [settings, settingsBaseline]);
  const dirty = dirtyKeys.length > 0;

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data?.products ?? [];
    if (!q) return list;
    return list.filter((p) => `${p.title_en} ${p.title_fr} ${p.slug} ${p.sku || ''} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q));
  }, [data, query]);

  const ctx: AdminCtx | null = useMemo(() => {
    if (!data) return null;
    return {
      data,
      settings,
      api,
      toast,
      confirm,
      reload,
      reloadSettings,
      go: selectTab,
      uploadFile,
      signOut,
    };
  }, [data, settings, api, toast, confirm, reload, reloadSettings, selectTab, uploadFile, signOut]);

  /* ------------------------------------------------------------------ */
  /* Login / MFA                                                        */
  /* ------------------------------------------------------------------ */

  if (!data) {
    return (
      <div className="adm">
        <main className="adm-login-shell">
          <section className="adm-login-art">
            <div>
              <a className="adm-wordmark" href="/">assa<span>vendo</span>®</a>
              <h2>Run the store from one calm, complete workspace.</h2>
              <p>Catalogue, orders, supplier hand-offs, promotions and business rules — bilingual, auditable and built for the way you actually operate.</p>
              <ul className="adm-login-points">
                <li><Check size={16} aria-hidden="true" /> Order, payment and fulfilment statuses tracked independently</li>
                <li><Check size={16} aria-hidden="true" /> Dual-language listings with volume tiers and digital files</li>
                <li><Check size={16} aria-hidden="true" /> Two-step verification required for every administrator</li>
              </ul>
            </div>
            <div className="adm-login-art-foot">Assavendo store administration · protected access</div>
          </section>
          <section className="adm-login-card-wrap">
            <div className="adm-login-card">
              <a className="adm-wordmark" href="/">assa<span>vendo</span>®</a>
              {accessDenied ? (
                <>
                  <div className="adm-login-lock"><ShieldAlert size={22} /></div>
                  <div className="eyebrow">Customer account</div>
                  <h1>Administrator access only.</h1>
                  <p className="adm-lede">
                    {userEmail ? <><b>{userEmail}</b></> : 'This account'}{' '}
                    {sessionAlive
                      ? 'is signed in as a customer and doesn’t have access to the store administration. Continue to your customer account, or sign out.'
                      : 'doesn’t have administrator access — the sign-in was rejected and no session was kept, so you are not signed in anywhere. To use your customer account, sign in from the storefront.'}
                  </p>
                  <div className="adm-login-form">
                    <Btn variant="primary" icon={<ArrowRight size={15} />} onClick={goToAccount}>
                      {sessionAlive ? 'Continue to my account' : 'Go to customer sign-in'}
                    </Btn>
                    <Btn variant="secondary" onClick={() => void switchAccount()}>
                      {sessionAlive ? 'Sign out' : 'Use another account'}
                    </Btn>
                  </div>
                </>
              ) : (totp || mfaPending) ? (
                <>
                  <div className="adm-login-lock"><ShieldCheck size={22} /></div>
                  <div className="eyebrow">Multi-factor verification</div>
                  <h1>Confirm it’s you.</h1>
                  <p className="adm-lede">
                    {totp?.qr
                      ? 'Scan this QR code in your authenticator app, then confirm with the current six-digit code.'
                      : 'Enter the current six-digit code from your authenticator to continue.'}
                  </p>
                  {totp?.qr && (
                    <>
                      <div className="adm-mfa-qr"><img src={totp.qr} alt="Authenticator enrollment QR code" /></div>
                      <div className="adm-secret"><span>Manual setup key</span><code>{totp.secret}</code></div>
                    </>
                  )}
                  <form className="adm-login-form" onSubmit={verifyMfa}>
                    <div className="field"><label htmlFor="adm-otp">Six-digit code</label></div>
                    <input id="adm-otp" className="adm-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required placeholder="000 000" value={otp} onChange={(e) => setOtp(e.target.value)} />
                    <Btn type="submit" variant="primary" loading={busy} icon={<ArrowRight size={15} />}>{busy ? 'Verifying…' : 'Verify and continue'}</Btn>
                    <Btn variant="secondary" onClick={() => void switchAccount()}>Cancel sign-in</Btn>
                  </form>
                </>
              ) : (
                <>
                  <div className="adm-login-lock"><LockKeyhole size={22} /></div>
                  <div className="eyebrow">Store administration</div>
                  <h1>Welcome back.</h1>
                  <p className="adm-lede">Sign in with your administrator account. A verified authenticator step is required.</p>
                  <form className="adm-login-form" onSubmit={signIn}>
                    <div className="field">
                      <label htmlFor="adm-email">Email</label>
                      <input id="adm-email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor="adm-password">Password</label>
                      <input id="adm-password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                    </div>
                    <Btn type="submit" variant="primary" loading={busy} icon={!busy ? <ArrowRight size={15} /> : undefined}>{busy ? 'Signing in…' : 'Sign in'}</Btn>
                  </form>
                </>
              )}
              {error && <div style={{ marginTop: 12 }}><Alert kind="error">{error}</Alert></div>}
              <a className="adm-back-store" href="/"><ArrowLeft size={13} aria-hidden="true" /> Back to storefront</a>
              <div className="adm-login-foot">
                <ShieldCheck size={14} aria-hidden="true" />
                <span>Only accounts granted the administrator role can access this workspace. Sessions expire automatically.</span>
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  const meta = tabMeta(lang)[tab];
  const paidOrders = (data.orders ?? []) as OrderRow[];
  const pendingFulfilment = paidOrders.filter((o) => o.payment_status === 'paid' && (o.fulfillment_status === 'unfulfilled' || o.fulfillment_status === 'partial')).length;
  const newMessages = requests.filter((r) => r.status === 'new').length;

  return (
    <AdminContext.Provider value={ctx}>
      <div className="adm">
        <div className="adm-app">
          {drawerOpen && <div className="adm-sidebar-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
          <aside className={`adm-sidebar${drawerOpen ? ' open' : ''}`} id="adm-sidebar" aria-label="Administration navigation">
            <div className="adm-side-head">
              <a className="adm-wordmark" href="/">assa<span>vendo</span>®</a>
              <button type="button" className="adm-side-close" onClick={() => setDrawerOpen(false)} aria-label="Close navigation">
                <X size={20} />
              </button>
            </div>
            {navGroups(lang).map((group) => (
              <div key={group.label}>
                <div className="adm-nav-group-title">{group.label}</div>
                <nav className="adm-nav-group" aria-label={group.label}>
                  {group.items.map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      className={`adm-nav-btn${tab === id ? ' active' : ''}`}
                      onClick={() => selectTab(id)}
                      aria-current={tab === id ? 'page' : undefined}
                    >
                      <Icon size={17} aria-hidden="true" />
                      {label}
                      {id === 'orders' && pendingFulfilment > 0 && <span className="adm-nav-count">{pendingFulfilment}</span>}
                      {id === 'messages' && newMessages > 0 && <span className="adm-nav-count">{newMessages}</span>}
                    </button>
                  ))}
                </nav>
              </div>
            ))}
            <div className="adm-side-foot">
              <div className="adm-side-user">
                <div className="adm-avatar">{(userEmail || 'A').slice(0, 1).toUpperCase()}</div>
                <div><b>{userEmail || 'Administrator'}</b><span>Administrator</span></div>
              </div>
              <button type="button" className="adm-side-link" onClick={() => void signOut()} style={{ width: '100%' }}>
                <LogOut size={16} aria-hidden="true" /> Sign out
              </button>
              <a href="/" className="adm-side-link"><ArrowLeft size={15} aria-hidden="true" /> View storefront</a>
            </div>
          </aside>

          <section className="adm-main">
            <header className="adm-topbar">
              <button
                type="button"
                className="adm-top-btn adm-menu-btn"
                onClick={() => setDrawerOpen((v) => !v)}
                aria-label="Open navigation"
                aria-expanded={drawerOpen}
                aria-controls="adm-sidebar"
              >
                <Menu size={19} />
              </button>
              <div className="adm-topbar-title">
                <b>{meta.title}</b>
                <span>{meta.eyebrow}</span>
              </div>
              <div className="adm-top-actions">
                <span className="adm-live"><i aria-hidden="true" /> {lang === 'fr' ? 'Espace boutique' : 'Store workspace'}</span>
                <button
                  type="button"
                  className="adm-top-btn"
                  style={{ width: 'auto', padding: '0 10px', gap: 6 }}
                  onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')}
                  aria-label={lang === 'fr' ? 'Passer l’interface en anglais' : 'Switch the interface to French'}
                  title={lang === 'fr' ? 'English' : 'Français'}
                >
                  <Languages size={16} aria-hidden="true" />
                  <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.04em' }}>{lang.toUpperCase()}</span>
                </button>
                <button type="button" className="adm-top-btn" onClick={() => void reload()} aria-label="Refresh dashboard" title="Refresh dashboard">
                  <RefreshCw size={17} className={loading ? 'spin' : ''} />
                </button>
                <button type="button" className="adm-top-btn" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
                  <LogOut size={17} />
                </button>
              </div>
            </header>

            <div className="adm-content">
              {loading && !data && <Alert kind="info">Loading store data…</Alert>}
              {error && (
                <div style={{ marginBottom: 14 }}>
                  <Alert kind="error">
                    {error}
                    <button type="button" onClick={() => setError('')} style={{ marginLeft: 8, textDecoration: 'underline' }}>Dismiss</button>
                  </Alert>
                </div>
              )}

              {tab === 'overview' && (
                <OverviewTab
                  lang={lang}
                  data={data}
                  requests={requests}
                  baseCurrency={settings.base_currency}
                  onRefresh={() => void reload()}
                  onAddProduct={() => { setProduct(blankProduct(settings.base_currency)); selectTab('products'); }}
                  onOpenOrder={(o) => setOrderDetail(o)}
                  onGo={selectTab}
                  onConvertCurrency={() => void convertBaseCurrency}
                  dirty={dirty}
                />
              )}

              {tab === 'products' && (
                <>
                  <div className="adm-head">
                    <div>
                      <div className="adm-eyebrow">{meta.eyebrow}</div>
                      <h1>{meta.title}</h1>
                      <p>{meta.lede}</p>
                    </div>
                    <div className="adm-head-actions">
                      <Btn variant="secondary" icon={<Settings size={15} aria-hidden="true" />} onClick={() => setCategoryOpen(true)}>{lang === 'fr' ? 'Catégories' : 'Categories'}</Btn>
                      <Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setProduct(blankProduct(settings.base_currency))}>{lang === 'fr' ? 'Ajouter un produit' : 'Add product'}</Btn>
                    </div>
                  </div>
                  <div className="adm-toolbar">
                    <label className="adm-search" style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: '#fff', borderRadius: 9, padding: '0 11px', height: 38 }}>
                      <Search size={16} aria-hidden="true" />
                      <span className="sr-only">Search products</span>
                      <input placeholder="Search products…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
                    </label>
                    <span className="adm-count-label">{filteredProducts.length} item{filteredProducts.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr><th>Product</th><th>Type</th><th className="cell-num">Base price</th><th className="cell-num">Stock</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
                      </thead>
                      <tbody>
                        {filteredProducts.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <span className="cell-main">{p.title_en}</span>
                              <span className="cell-sub">{p.title_fr} · /{p.slug}{p.sku ? ` · ${p.sku}` : ''}</span>
                            </td>
                            <td>
                              <Chip tone="info">{titleCase(p.product_type || p.kind)}</Chip>
                              {p.b2b_only && <span className="cell-sub">B2B only</span>}
                            </td>
                            <td className="cell-num">{formatMoney(p.base_price_minor, p.base_currency)}</td>
                            <td className="cell-num">{p.track_inventory ? (p.inventory_count ?? 0) : '∞'}</td>
                            <td>
                              <Chip tone={statusChipClass(p.status) as any}>{titleCase(p.status)}</Chip>
                              {!p.visible && <span className="cell-sub">Hidden</span>}
                            </td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setProduct(productToForm(p))}>Edit</button>
                                {p.id && <button type="button" className="adm-link-btn" onClick={() => setCatalogFor(p)}>Catalog</button>}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filteredProducts.length === 0 && (
                      <Empty
                        icon={<Package size={20} />}
                        title={query ? 'No products match your search' : 'Your catalogue is ready for its first listing.'}
                        text={query ? 'Try another title, slug or SKU.' : 'Add a real product or service; no sample listings are preloaded.'}
                        action={!query ? <Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setProduct(blankProduct(settings.base_currency))}>Add product</Btn> : undefined}
                      />
                    )}
                  </div>
                </>
              )}

              {tab === 'orders' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions"><Btn variant="secondary" icon={<RefreshCw size={15} aria-hidden="true" />} onClick={() => void reload()} loading={loading}>{lang === 'fr' ? 'Actualiser' : 'Refresh'}</Btn></div>
                  </div>
                  <OrdersSection
                    orders={paidOrders}
                    busy={busy}
                    onUpdate={updateOrder}
                    onOpen={(o) => setOrderDetail(o)}
                  />
                </>
              )}

              {tab === 'messages' && (
                <MessagesPanel
                  lang={lang}
                  requests={requests}
                  onUpdate={updateMessageAndReload}
                  onDelete={deleteMessage}
                />
              )}

              {tab === 'coupons' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions"><Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setCouponOpen(blankCoupon(settings.base_currency))}>{lang === 'fr' ? 'Ajouter un code promo' : 'Add coupon'}</Btn></div>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead><tr><th>Code</th><th>Discount</th><th>Scope</th><th>Limits</th><th>Period</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {data.coupons.map((c: any) => (
                          <tr key={c.id}>
                            <td><span className="cell-main">{c.code}</span><span className="cell-sub">{c.description_fr || c.description_en || '—'}</span></td>
                            <td>{c.kind === 'percentage' ? `${Number(c.value)}%` : formatMoney(c.value, c.currency || settings.base_currency)}</td>
                            <td>{c.applies_to === 'all' ? 'All products' : titleCase(c.applies_to)}</td>
                            <td>{c.max_redemptions ? `${c.max_redemptions} max` : '—'}{c.first_order_only ? ' · first order' : ''}</td>
                            <td>{c.starts_at ? fmtDate(c.starts_at) : '…'} → {c.ends_at ? fmtDate(c.ends_at) : '∞'}</td>
                            <td><Chip tone={c.active ? 'ok' : 'muted'}>{c.active ? 'Active' : 'Disabled'}</Chip></td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setCouponOpen(couponToForm(c, settings.base_currency))}>Edit</button>
                                <button type="button" className="adm-link-btn danger" onClick={() => void deleteCoupon(c)}>Delete</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.coupons.length && (
                      <Empty icon={<Ticket size={20} />} title="No coupons yet" text="Create a promo code to offer a discount at checkout." action={<Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setCouponOpen(blankCoupon(settings.base_currency))}>Add coupon</Btn>} />
                    )}
                  </div>
                </>
              )}

              {tab === 'customers' && (
                <CustomersPanel lang={lang} customers={data.customers || []} baseCurrency={settings.base_currency} onOpenOrders={() => selectTab('orders')} />
              )}

              {tab === 'suppliers' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions"><Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setSupplierOpen(blankSupplier())}>{lang === 'fr' ? 'Ajouter un fournisseur' : 'Add supplier'}</Btn></div>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead><tr><th>Supplier</th><th>Contact</th><th>Regions</th><th>SLA</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {data.suppliers.map((s: any) => (
                          <tr key={s.id}>
                            <td><span className="cell-main">{s.name}</span><span className="cell-sub">Secret: {s.api_secret_ref ? 'configured server-side' : 'not configured'}</span></td>
                            <td>{s.contact_email || '—'}</td>
                            <td>{(Array.isArray(s.shipping_regions) ? s.shipping_regions : []).join(', ') || '—'}</td>
                            <td>{s.sla_days != null ? `${s.sla_days} days` : '—'}</td>
                            <td><Chip tone={statusChipClass(s.status) as any}>{titleCase(s.status)}</Chip></td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setSupplierOpen({ id: s.id, name: s.name || '', contact_email: s.contact_email || '', shipping_regions: (Array.isArray(s.shipping_regions) ? s.shipping_regions : []).join(', '), sla_days: s.sla_days != null ? String(s.sla_days) : '', api_secret_ref: s.api_secret_ref || '', status: s.status || 'pending' })}>Edit</button>
                                <button type="button" className="adm-link-btn" onClick={() => void toggleSupplier(s)}>{s.status === 'active' ? 'Pause' : 'Activate'}</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.suppliers.length && (
                      <Empty icon={<Truck size={20} />} title="No suppliers added" text="Add a vetted supplier; integration secrets stay outside the database." action={<Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setSupplierOpen(blankSupplier())}>Add supplier</Btn>} />
                    )}
                  </div>
                </>
              )}

              {tab === 'fulfillment' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions"><Btn variant="secondary" icon={<RefreshCw size={15} aria-hidden="true" />} onClick={() => void reload()} loading={loading}>{lang === 'fr' ? 'Actualiser' : 'Refresh'}</Btn></div>
                  </div>
                  <div style={{ marginBottom: 14 }}>
                    <Alert kind="warn">{lang === 'fr'
                      ? 'Cette file crée une transmission traçable. La soumission automatique aux API fournisseurs n’est pas activée tant qu’un adaptateur fournisseur et ses identifiants ne sont pas vérifiés.'
                      : 'This queue creates an auditable hand-off. Automatic submission to supplier APIs is not enabled until a supplier adapter and credentials are verified.'}</Alert>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead><tr><th>Order / destination</th><th>Supplier</th><th>Items</th><th>Status</th><th>Tracking</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {(data.fulfillments || []).map((f: any) => (
                          <tr key={f.id}>
                            <td><span className="cell-main">{f.orders?.order_number || '#' + String(f.order_id).slice(0, 8).toUpperCase()}</span><span className="cell-sub">{f.orders?.shipping_country || '—'} · {fmtDate(f.created_at)}</span></td>
                            <td>{f.suppliers?.name || 'Supplier'}</td>
                            <td style={{ maxWidth: 240 }}>{(f.items_snapshot || []).map((x: any) => `${x.title} ×${x.quantity}`).join(', ') || '—'}</td>
                            <td><Chip tone={statusChipClass(f.status) as any}>{titleCase(f.status)}</Chip></td>
                            <td>{f.tracking_url ? <a href={f.tracking_url} target="_blank" rel="noreferrer" className="adm-link-btn">{f.tracking_number || 'Track shipment'}</a> : f.tracking_number || '—'}</td>
                            <td>
                              <button type="button" className="adm-link-btn" onClick={() => setFulfillmentEdit({ id: f.id, status: f.status, supplier_order_ref: f.supplier_order_ref || '', tracking_number: f.tracking_number || '', tracking_url: f.tracking_url || '', last_error: f.last_error || '', orderNumber: f.orders?.order_number || '', supplierName: f.suppliers?.name || '' })}>Update</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.fulfillments?.length && (
                      <Empty icon={<Truck size={20} />} title="No supplier jobs yet" text="Verified paid physical orders will be queued here." />
                    )}
                  </div>
                </>
              )}

              {tab === 'shipping' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions">
                      <Btn
                        variant="accent"
                        icon={<Plus size={16} aria-hidden="true" />}
                        disabled={!data.suppliers.some((s: any) => s.status === 'active')}
                        onClick={() => setZoneOpen(blankZone(data.suppliers.find((s: any) => s.status === 'active')?.id || ''))}
                      >
                        {lang === 'fr' ? 'Ajouter une zone' : 'Add zone'}
                      </Btn>
                    </div>
                  </div>
                  <div style={{ marginBottom: 14 }}>
                    <Alert kind="info">{lang === 'fr'
                      ? `Les règles sont enregistrées dans la devise comptable (${settings.base_currency}). Les pays sans règle active correspondante sont refusés au paiement des produits physiques.`
                      : `Rules are stored in the accounting currency (${settings.base_currency}). Countries without an active matching rule are rejected at physical checkout.`}</Alert>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead><tr><th>Zone</th><th>Supplier</th><th>Countries</th><th className="cell-num">Rate</th><th>Delivery</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {data.shippingZones.map((z: any) => (
                          <tr key={z.id}>
                            <td><span className="cell-main">{z.name}</span></td>
                            <td>{data.suppliers.find((s: any) => s.id === z.supplier_id)?.name || 'Unknown supplier'}</td>
                            <td>{(z.country_codes || []).join(', ')}</td>
                            <td className="cell-num">
                              {formatMoney(z.amount_minor, z.base_currency)}
                              {z.free_shipping_threshold_minor ? <span className="cell-sub">Free from {formatMoney(z.free_shipping_threshold_minor, z.base_currency)}</span> : null}
                            </td>
                            <td>{z.min_delivery_days}–{z.max_delivery_days} days</td>
                            <td><Chip tone={z.active ? 'ok' : 'muted'}>{z.active ? 'Active' : 'Draft'}</Chip></td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setZoneOpen({
                                  id: z.id, name: z.name || '', supplier_id: z.supplier_id || '',
                                  country_codes: (z.country_codes || []).join(', '),
                                  amount: minorToMajor(z.amount_minor, z.base_currency).toFixed(2),
                                  free_shipping_threshold: z.free_shipping_threshold_minor ? minorToMajor(z.free_shipping_threshold_minor, z.base_currency).toFixed(2) : '',
                                  min_delivery_days: String(z.min_delivery_days ?? 0), max_delivery_days: String(z.max_delivery_days ?? 0), active: z.active !== false,
                                })}>Edit</button>
                                <button type="button" className="adm-link-btn danger" onClick={() => void removeShippingZone(z)}>Remove</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.shippingZones.length && (
                      <Empty icon={<PackageCheck size={20} />} title="No shipping zones configured" text="Add a supplier and destination zone before accepting physical orders." />
                    )}
                  </div>
                </>
              )}

              {tab === 'settings' && (
                <SettingsPanel
                  lang={lang}
                  settings={settings}
                  dirtyKeys={dirtyKeys}
                  lastUpdate={lastSettingsUpdate(data.settings)}
                  saving={settingsBusy}
                  converting={converting}
                  onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
                  onReset={() => setSettings(settingsBaseline)}
                  onSave={(keys) => void saveSettings(keys)}
                  onConvertCurrency={(next) => void convertBaseCurrency(next)}
                />
              )}

              {tab === 'security' && (
                <SecurityTab
                  lang={lang}
                  data={data}
                  totp={totp}
                  otp={otp}
                  setOtp={setOtp}
                  busy={busy}
                  onVerify={(e) => void verifyMfa(e)}
                  onOpenAudit={() => setAuditOpen(true)}
                />
              )}
            </div>
          </section>
        </div>

        {/* ------------------------------ Modals ------------------------------ */}

        {product && (
          <ProductModal
            form={product}
            setForm={setProduct}
            suppliers={data.suppliers}
            categories={data.categories}
            baseCurrency={settings.base_currency}
            busy={busy}
            onClose={() => setProduct(null)}
            onSave={(e) => { e.preventDefault(); void saveProduct(product); }}
            onDelete={() => void deleteProduct(product)}
            onOpenCatalog={() => { if (product.id) { const row = data.products.find((p) => p.id === product.id); if (row) { setProduct(null); setCatalogFor(row); } } }}
          />
        )}

        {catalogFor && (
          <CatalogPanel
            product={catalogFor}
            onClose={() => setCatalogFor(null)}
            onChanged={() => void load()}
          />
        )}

        {orderDetail && (
          <OrderDetailModal
            order={orderDetail}
            onClose={() => setOrderDetail(null)}
            onUpdated={() => void load()}
          />
        )}

        {couponOpen && (
          <CouponModal
            form={couponOpen}
            setForm={setCouponOpen}
            products={data.products}
            categories={data.categories}
            baseCurrency={settings.base_currency}
            busy={busy}
            onClose={() => setCouponOpen(null)}
            onSave={(e) => { e.preventDefault(); void saveCoupon(couponOpen); }}
          />
        )}

        {fulfillmentEdit && (
          <FulfillmentModal
            form={fulfillmentEdit}
            setForm={setFulfillmentEdit}
            busy={busy}
            onClose={() => setFulfillmentEdit(null)}
            onSave={(e) => { e.preventDefault(); void saveFulfillment(fulfillmentEdit); }}
          />
        )}

        {zoneOpen && (
          <ZoneModal
            form={zoneOpen}
            setForm={setZoneOpen}
            suppliers={data.suppliers}
            baseCurrency={settings.base_currency}
            busy={busy}
            onClose={() => setZoneOpen(null)}
            onSave={(e) => { e.preventDefault(); void saveShippingZone(zoneOpen); }}
          />
        )}

        {supplierOpen && (
          <SupplierModal
            form={supplierOpen}
            setForm={setSupplierOpen}
            busy={busy}
            onClose={() => setSupplierOpen(null)}
            onSave={(e) => { e.preventDefault(); void saveSupplier(supplierOpen); }}
          />
        )}

        {categoryOpen && (
          <CategoriesPanel
            categories={data.categories}
            onClose={() => setCategoryOpen(false)}
            onSave={saveCategory}
            onDelete={deleteCategory}
          />
        )}

        {auditOpen && <AuditPanel rows={data.audit || []} onClose={() => setAuditOpen(false)} />}

        {confirmState && (
          <ConfirmDialog
            options={confirmState}
            onCancel={() => { confirmState.resolve(false); setConfirmState(null); }}
            onConfirm={() => { confirmState.resolve(true); setConfirmState(null); }}
          />
        )}
        <Toasts toasts={toasts} onDismiss={dismissToast} />
      </div>
    </AdminContext.Provider>
  );
}

/* ========================================================================== */
/* Overview tab                                                               */
/* ========================================================================== */

function OverviewTab({
  lang,
  data,
  requests,
  baseCurrency,
  onRefresh,
  onAddProduct,
  onOpenOrder,
  onGo,
  dirty,
}: {
  lang: AdminLang;
  data: DashboardData;
  requests: MessageRow[];
  baseCurrency: string;
  onRefresh: () => void;
  onAddProduct: () => void;
  onOpenOrder: (o: OrderRow) => void;
  onGo: (tab: TabId) => void;
  onConvertCurrency?: () => void;
  dirty: boolean;
}) {
  const stats = data.stats;
  const activeSuppliers = data.suppliers.filter((s: any) => s.status === 'active').length;
  const paidAny = data.orders.some((o) => o.payment_status === 'paid');
  const checklist: Array<{ ok: boolean; title: string; text: string; action?: { label: string; fn: () => void } }> = [
    {
      ok: stats.products > 0,
      title: stats.products ? 'Catalogue populated' : 'Add your first product',
      text: stats.products ? `${stats.publishedProducts} item${stats.publishedProducts === 1 ? '' : 's'} published.` : 'The storefront stays empty until products are published.',
      action: !stats.products ? { label: 'Add', fn: onAddProduct } : undefined,
    },
    {
      ok: activeSuppliers > 0,
      title: 'Active fulfilment supplier',
      text: activeSuppliers > 0 ? 'Physical orders can be routed.' : 'Required before publishing physical products.',
      action: activeSuppliers === 0 ? { label: 'Suppliers', fn: () => onGo('suppliers') } : undefined,
    },
    {
      ok: paidAny,
      title: 'Payments confirmed',
      text: paidAny ? 'Stripe webhook is delivering paid orders.' : 'Configure Stripe keys and the signed webhook.',
    },
  ];

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">{lang === 'fr' ? 'Vue d’ensemble' : 'Store overview'}</div>
          <h1>{lang === 'fr' ? 'Votre boutique en un coup d’œil.' : 'Your store, at a glance.'}</h1>
          <p>{lang === 'fr' ? 'Chiffres en direct issus des commandes vérifiées et du catalogue.' : 'Live figures from verified orders and the catalogue.'}</p>
        </div>
        <div className="adm-head-actions">
          <Btn variant="secondary" icon={<RefreshCw size={15} aria-hidden="true" />} onClick={onRefresh}>{lang === 'fr' ? 'Actualiser' : 'Refresh'}</Btn>
          <Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={onAddProduct}>{lang === 'fr' ? 'Ajouter un produit' : 'Add product'}</Btn>
        </div>
      </div>

      <div className="adm-stats">
        <div className="adm-stat">
          <div className="adm-stat-top">Paid revenue (30d) <TrendingUp size={16} aria-hidden="true" /></div>
          <strong>{formatMoney(stats.revenue30BaseMinor, baseCurrency)}</strong>
          <span>confirmed payments, base currency</span>
        </div>
        <div className="adm-stat">
          <div className="adm-stat-top">Paid orders <ClipboardList size={16} aria-hidden="true" /></div>
          <strong>{stats.paidOrders}</strong>
          <span>of {stats.orders} order{stats.orders === 1 ? '' : 's'} total</span>
        </div>
        <div className="adm-stat">
          <div className="adm-stat-top">Products <Package size={16} aria-hidden="true" /></div>
          <strong>{stats.products}</strong>
          <span>{stats.publishedProducts} published</span>
        </div>
        <div className="adm-stat">
          <div className="adm-stat-top">Customers <Users size={16} aria-hidden="true" /></div>
          <strong>{stats.customers}</strong>
          <span>registered profiles</span>
        </div>
      </div>

      <div className="adm-grid-main">
        <section className="adm-card">
          <div className="adm-card-head">
            <div><h2>Recent orders</h2><p>The latest checkout activity.</p></div>
            <button type="button" className="adm-link-btn" onClick={() => onGo('orders')}>All orders <ArrowRight size={14} aria-hidden="true" /></button>
          </div>
          <div className="adm-card-section">
            {data.orders.slice(0, 6).length ? (
              data.orders.slice(0, 6).map((o) => (
                <button key={o.id} type="button" className="adm-recent-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => onOpenOrder(o)}>
                  <div>
                    <b>{o.order_number || '#' + o.id.slice(0, 8).toUpperCase()}</b>
                    <span>{fmtDate(o.created_at, 'en', true)}{o.customer_email ? ` · ${o.customer_email}` : ''}</span>
                  </div>
                  <Chip tone={statusChipClass(o.payment_status) as any}>{titleCase(o.payment_status)}</Chip>
                  <strong>{formatMoney(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency)}</strong>
                </button>
              ))
            ) : (
              <Empty icon={<ClipboardList size={20} />} title="No orders yet" text="Confirmed purchases will appear here." />
            )}
          </div>
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <div><h2>Readiness checklist</h2><p>Key items before taking live orders.</p></div>
            <ShieldCheck size={18} aria-hidden="true" style={{ color: '#89769b' }} />
          </div>
          <div className="adm-card-section">
            {checklist.map((item) => (
              <div className="adm-setup-item" key={item.title}>
                <CheckDot ok={item.ok} />
                <div><b>{item.title}</b><span>{item.text}</span></div>
                {item.action && <Btn size="sm" variant="secondary" onClick={item.action.fn}>{item.action.label}</Btn>}
              </div>
            ))}
          </div>
        </section>
      </div>

      <div style={{ height: 16 }} />

      <div className="adm-grid-2">
        <section className="adm-card">
          <div className="adm-card-head"><div><h2>Operational pulse</h2><p>Live status across messages, suppliers and shipping.</p></div></div>
          <div className="adm-card-section">
            <dl className="adm-kv">
              <dt>New messages</dt>
              <dd>
                {stats.newMessages > 0 ? <Chip tone="brand">{stats.newMessages} awaiting reply</Chip> : <span style={{ color: 'var(--adm-ink-3)' }}>None — inbox is clear</span>}
                {requests.length > 0 && <button type="button" className="adm-link-btn" style={{ marginLeft: 10 }} onClick={() => onGo('messages')}>Open inbox <ChevronRight size={13} aria-hidden="true" /></button>}
              </dd>
              <dt>Fulfilment queue</dt>
              <dd>{stats.pendingFulfilment > 0 ? <Chip tone="warn">{stats.pendingFulfilment} paid order{stats.pendingFulfilment === 1 ? '' : 's'} waiting</Chip> : <span style={{ color: 'var(--adm-ink-3)' }}>No paid orders awaiting supplier hand-off</span>}</dd>
              <dt>Suppliers</dt>
              <dd>{stats.activeSuppliers} active / {data.suppliers.length} total</dd>
              <dt>Shipping zones</dt>
              <dd>{stats.activeZones} active / {data.shippingZones.length} total</dd>
              <dt>Accounting currency</dt>
              <dd>{baseCurrency}</dd>
            </dl>
          </div>
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <div><h2>Payment integration</h2><p>Checkout remains safe until live keys are configured.</p></div>
            <Globe2 size={18} aria-hidden="true" style={{ color: '#89769b' }} />
          </div>
          <div className="adm-card-section">
            <p style={{ fontSize: 13, color: 'var(--adm-ink-2)', lineHeight: 1.6, marginBottom: 12 }}>
              Stripe keys and the signed webhook are configured in Vercel environment variables. Orders are marked paid only when the verified webhook confirms payment.
            </p>
            {dirty && <Alert kind="warn">You have unsaved store settings.</Alert>}
          </div>
        </section>
      </div>
    </>
  );
}

/* ========================================================================== */
/* Orders section                                                             */
/* ========================================================================== */

function OrdersSection({
  orders,
  busy,
  onUpdate,
  onOpen,
}: {
  orders: OrderRow[];
  busy: boolean;
  onUpdate: (id: string, changes: Record<string, unknown>) => Promise<void>;
  onOpen: (o: OrderRow) => void;
}) {
  const [status, setStatus] = useState<'all' | 'awaiting' | 'paid' | 'unpaid' | 'cancelled' | 'refunded'>('all');
  const [q, setQ] = useState('');

  const counts = useMemo(() => ({
    all: orders.length,
    awaiting: orders.filter((o) => o.payment_status === 'paid' && (o.fulfillment_status === 'unfulfilled' || o.fulfillment_status === 'partial')).length,
    paid: orders.filter((o) => o.payment_status === 'paid').length,
    unpaid: orders.filter((o) => o.payment_status === 'pending' || o.payment_status === 'failed').length,
    cancelled: orders.filter((o) => o.status === 'cancelled').length,
    refunded: orders.filter((o) => o.payment_status === 'refunded' || o.payment_status === 'partial_refund').length,
  }), [orders]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return orders.filter((o) => {
      if (status === 'awaiting' && !(o.payment_status === 'paid' && (o.fulfillment_status === 'unfulfilled' || o.fulfillment_status === 'partial'))) return false;
      if (status === 'paid' && o.payment_status !== 'paid') return false;
      if (status === 'unpaid' && !(o.payment_status === 'pending' || o.payment_status === 'failed')) return false;
      if (status === 'cancelled' && o.status !== 'cancelled') return false;
      if (status === 'refunded' && !(o.payment_status === 'refunded' || o.payment_status === 'partial_refund')) return false;
      if (!term) return true;
      return `${o.order_number || ''} ${o.customer_email || ''} ${o.shipping_country || ''} ${o.id}`.toLowerCase().includes(term);
    });
  }, [orders, status, q]);

  const segments: Array<[typeof status, string, number]> = [
    ['all', 'All', counts.all],
    ['awaiting', 'To fulfil', counts.awaiting],
    ['paid', 'Paid', counts.paid],
    ['unpaid', 'Unpaid', counts.unpaid],
    ['refunded', 'Refunded', counts.refunded],
    ['cancelled', 'Cancelled', counts.cancelled],
  ];

  return (
    <>
      <div className="adm-toolbar">
        <div className="adm-segment" role="group" aria-label="Filter orders by status">
          {segments.map(([value, label, count]) => (
            <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>
              {label} <span className="n">{count}</span>
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: '#fff', borderRadius: 9, padding: '0 11px', height: 38, flex: '1 1 200px', maxWidth: 320 }}>
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search orders</span>
          <input placeholder="Order number, email, country…" value={q} onChange={(e) => setQ(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
        </label>
        <span className="adm-count-label">{filtered.length} of {orders.length}</span>
      </div>
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr><th>Order</th><th>Date</th><th className="cell-num">Amount</th><th>Ship to</th><th>Payment</th><th>Fulfilment</th><th>Status</th><th><span className="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            {filtered.map((o) => (
              <tr key={o.id}>
                <td>
                  <span className="cell-main">{o.order_number || '#' + o.id.slice(0, 8).toUpperCase()}</span>
                  <span className="cell-sub">{o.customer_email || '—'}{o.locale ? ` · ${o.locale.toUpperCase()}` : ''}</span>
                </td>
                <td>{fmtDate(o.created_at, 'en', true)}</td>
                <td className="cell-num">{formatMoney(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency)}</td>
                <td>{o.shipping_country || '—'}{Number(o.shipping_total_minor) ? <span className="cell-sub">{formatMoney(o.shipping_total_minor ?? 0, o.base_currency)} shipping</span> : null}</td>
                <td><Chip tone={statusChipClass(o.payment_status) as any}>{titleCase(o.payment_status)}</Chip></td>
                <td>
                  <select
                    className="select select-sm"
                    aria-label={`Fulfilment status for order ${o.order_number || o.id.slice(0, 8)}`}
                    value={o.fulfillment_status}
                    onChange={(e) => void onUpdate(o.id, { fulfillmentStatus: e.target.value })}
                    disabled={busy}
                  >
                    {FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                  </select>
                </td>
                <td>
                  <select
                    className="select select-sm"
                    aria-label={`Order status for order ${o.order_number || o.id.slice(0, 8)}`}
                    value={o.status}
                    onChange={(e) => void onUpdate(o.id, { status: e.target.value })}
                    disabled={busy}
                  >
                    {ORDER_STATUSES.filter((s) => s !== 'paid' || o.payment_status === 'paid').map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                  </select>
                </td>
                <td><button type="button" className="adm-link-btn" onClick={() => onOpen(o)}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <Empty
            icon={<ClipboardList size={20} />}
            title={orders.length ? 'No orders match these filters' : 'No orders recorded'}
            text={orders.length ? 'Try another status or clear the search.' : 'Orders will appear after the verified checkout webhook is configured.'}
          />
        )}
      </div>
    </>
  );
}

/* ========================================================================== */
/* Security tab                                                               */
/* ========================================================================== */

function SecurityTab({
  lang,
  data,
  totp,
  otp,
  setOtp,
  busy,
  onVerify,
  onOpenAudit,
}: {
  lang: AdminLang;
  data: DashboardData;
  totp: { qr: string; secret: string } | null;
  otp: string;
  setOtp: (v: string) => void;
  busy: boolean;
  onVerify: (e: React.FormEvent) => void;
  onOpenAudit: () => void;
}) {
  return (
    <>
      <div className="adm-head">
        <div><div className="adm-eyebrow">{lang === 'fr' ? 'Protection du compte' : 'Account protection'}</div><h1>{lang === 'fr' ? 'Vérification de sécurité' : 'Security check'}</h1><p>{lang === 'fr' ? 'L’accès administrateur exige un authentifieur temporel (TOTP) vérifié.' : 'Administrator access requires a verified time-based authenticator (TOTP).'}</p></div>
        <div className="adm-head-actions"><Btn variant="secondary" icon={<ClipboardList size={15} aria-hidden="true" />} onClick={onOpenAudit}>{lang === 'fr' ? 'Journal d’audit' : 'Audit log'}</Btn></div>
      </div>
      <div className="adm-grid-2">
        <section className="adm-card adm-card-pad" style={{ textAlign: 'center' }}>
          {totp?.qr && (
            <>
              <div className="adm-mfa-qr"><img src={totp.qr} alt="Authenticator enrollment QR code" /></div>
              <b style={{ display: 'block', fontSize: 16 }}>Scan this QR code</b>
              <p style={{ fontSize: 13, color: 'var(--adm-ink-2)', margin: '6px 0 4px' }}>Add it to an authenticator app, then enter the six-digit code below.</p>
              <div className="adm-secret"><span>Manual setup key</span><code>{totp.secret}</code></div>
            </>
          )}
          {!totp?.qr && (
            <>
              <div className="adm-login-lock" style={{ margin: '0 auto 12px' }}><ShieldCheck size={22} /></div>
              <b style={{ display: 'block', fontSize: 16 }}>Authenticator verified</b>
              <p style={{ fontSize: 13, color: 'var(--adm-ink-2)', margin: '6px 0 0' }}>Your session is protected with multi-factor verification.</p>
            </>
          )}
          {totp?.qr && (
            <form onSubmit={onVerify} style={{ display: 'grid', gap: 10, marginTop: 14, maxWidth: 260, marginLeft: 'auto', marginRight: 'auto' }}>
              <label htmlFor="sec-otp" className="sr-only">Six-digit code</label>
              <input id="sec-otp" className="adm-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} required placeholder="000 000" value={otp} onChange={(e) => setOtp(e.target.value)} />
              <Btn type="submit" variant="primary" loading={busy} icon={!busy ? <ArrowRight size={15} aria-hidden="true" /> : undefined}>{busy ? 'Verifying…' : 'Verify and continue'}</Btn>
            </form>
          )}
        </section>
        <section className="adm-card">
          <div className="adm-card-head"><div><h2>Session details</h2><p>What this workspace currently holds.</p></div></div>
          <div className="adm-card-section">
            <dl className="adm-kv">
              <dt>Administrator</dt><dd>{data.admin?.email || '—'}</dd>
              <dt>Two-step verification</dt><dd>{totp?.qr ? 'Enrollment pending' : 'Verified (TOTP)'}</dd>
              <dt>Recent audit entries</dt><dd>{(data.audit || []).length}</dd>
            </dl>
            <p style={{ fontSize: 12.5, color: 'var(--adm-ink-3)', marginTop: 12, lineHeight: 1.55 }}>
              Sensitive changes (products, settings, orders, suppliers) are recorded in the audit log on the recent entries panel.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
