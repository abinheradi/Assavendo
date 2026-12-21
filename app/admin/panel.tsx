'use client';
import './admin.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { formatMoney, majorToMinor, minorToMajor } from '../../lib/money';
import {
  ArrowLeft, ArrowRight, Check, ChevronRight, ClipboardList, Globe2, Inbox, LayoutDashboard, LockKeyhole, LogOut, Mail,
  Menu, Package, PackageCheck, Plus, RefreshCw, Save, Search, Settings, ShieldAlert, ShieldCheck, Ticket, TrendingUp, Truck,
  Users, X, Languages, BrainCircuit, ImageDown, Sun, Moon, BellRing,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS, FULFILLMENT_STATUSES, MESSAGE_STATUSES, ORDER_STATUSES,
  PAYMENT_STATUSES, PRODUCT_STATUSES, PRODUCT_TYPES, TAX_CLASSES, canonicalSettings, changedSettingKeys,
  lastSettingsUpdate, parseSettings, settingsPayload, statusChipClass, titleCase, validateSettings,
  type AdminCtx, type AuditRow, type ConfirmOptions, type CustomerRow, type DashboardData, type MessageRow, type OrderRow,
  TAB_IDS,
  type ProductRow, type SettingRow, type SettingsState, type TabId,
} from './types';
import { AdminContext, useAdmin } from './context';
import { Alert, Btn, CheckDot, Chip, ConfirmDialog, Empty, Modal, Switch, Toasts, fmtDate, fromLocalInput, toLocalInput, type ToastItem } from './ui';
import { AuditPanel } from './panels/audit';
import { ProductModal, type ProductForm, blankProduct, parseSpecLines, productToForm } from './panels/product-modal';
import { describeCountries, normalizeCountryCodes } from '../../lib/commerce/regions';
import { OrderDetailModal } from './panels/order-detail';
import { CatalogPanel } from './panels/catalog';
import { CategoriesPanel } from './panels/categories';
import { PaymentDiagnostics } from './panels/payment-diagnostics';
import { CouponModal, blankCoupon, couponToForm, type CouponForm } from './panels/coupon-modal';
import { ZoneModal, blankZone, type ZoneForm } from './panels/zone-modal';
import { SectionNav } from './panels/section-nav';
import { AlertsPanel } from './panels/alerts';
import { ProductStatusBlocks } from './panels/product-blocks';
import { SupplierModal, blankSupplier, parseColumnMapping, parseParameterMapping, supplierToForm, type SupplierForm } from './panels/supplier-modal';
import { FulfillmentModal, type FulfillmentForm } from './panels/fulfillment-modal';
import { SettingsPanel } from './panels/settings';
import { MessagesPanel } from './panels/messages';
import { CustomersPanel } from './panels/customers';
import { AiPanel } from './panels/ai';
import { type AdminLang, persistAdminLang, readStoredAdminLang } from './i18n';
import { statusLabel } from './labels';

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
      label: fr ? 'Supervision' : 'Monitoring',
      items: [
        ['alerts', fr ? 'Alertes' : 'Alerts', BellRing],
      ],
    },
    {
      label: fr ? 'Croissance' : 'Growth',
      items: [
        ['coupons', fr ? 'Codes promo' : 'Coupons', Ticket],
        ['customers', fr ? 'Clients' : 'Customers', Users],
        ['ai', fr ? 'Automatisation IA' : 'AI automation', BrainCircuit],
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
      alerts: { eyebrow: 'Supervision', title: 'Alertes techniques', lede: 'Ce qui a échoué et demande une action : domaine payé non enregistré, solde revendeur épuisé, livraison incomplète.' },
      messages: { eyebrow: 'Demandes de contact diagnostic', title: 'Messages', lede: 'Demandes envoyées depuis les pages de problèmes, les résultats de tests et la page de contact. Chacune porte le problème ou l’outil qui l’a déclenchée.' },
      coupons: { eyebrow: 'Promotions', title: 'Codes promo', lede: 'Remises en pourcentage ou montant fixe, limitées à des produits, catégories ou types de produits.' },
      customers: { eyebrow: 'Répertoire clients', title: 'Clients', lede: 'Profils enregistrés et acheteurs invités, avec nombre de commandes et revenus confirmés.' },
      ai: { eyebrow: 'IA & automatisation', title: 'Automatisation IA', lede: 'Vos comptes IA travaillent ensemble : le fournisseur prêt est utilisé, et en cas de panne ou de crédit épuisé un autre prend le relais. Recherche de produits selon vos fournisseurs et brouillons à relire.' },
      suppliers: { eyebrow: 'Réseau de partenaires', title: 'Fournisseurs', lede: 'Enregistrer les fournisseurs et les régions qu’ils peuvent livrer.' },
      fulfillment: { eyebrow: 'Opérations de dropshipping', title: 'Préparation fournisseur', lede: 'Les articles physiques payés sont regroupés en tâches fournisseur ; mettez à jour les références et le suivi au fil de l’eau.' },
      shipping: { eyebrow: 'Politiques d’expédition', title: 'Zones de livraison', lede: 'Définir un prix et un délai de livraison par fournisseur et par zone de destination.' },
      settings: { eyebrow: 'Règles commerciales', title: 'Réglages de la boutique', lede: 'Valeurs par défaut pour les prix, l’affichage, le paiement, la taxe et l’expédition.' },
      security: { eyebrow: 'Protection du compte', title: 'Vérification de sécurité', lede: 'L’accès administrateur exige un authentifieur temporel (TOTP) vérifié.' },
    };
  }
  return {
    overview: { eyebrow: 'Store overview', title: 'Your store, at a glance.', lede: 'Live figures from verified orders and the catalogue.' },
    alerts: { eyebrow: 'Monitoring', title: 'Technical alerts', lede: 'What failed and needs action: paid domain not registered, reseller balance empty, partial fulfilment.' },
    products: { eyebrow: 'Catalogue management', title: 'Products', lede: 'Create and manage bilingual products, services and digital goods.' },
    orders: { eyebrow: 'Orders & customer care', title: 'Orders', lede: 'Payment, fulfilment and order statuses are tracked separately. Paid orders come from verified Stripe webhooks.' },
    messages: { eyebrow: 'Diagnostic contact requests', title: 'Messages', lede: 'Requests sent from the problem pages, the test results and the contact page. Each one carries the problem or the tool that triggered it.' },
    coupons: { eyebrow: 'Promotions', title: 'Coupons', lede: 'Percentage or fixed-amount discounts, scoped to products, categories or product types.' },
    customers: { eyebrow: 'Customer directory', title: 'Customers', lede: 'Registered profiles and guest buyers, with order counts and confirmed revenue.' },
    ai: { eyebrow: 'AI & automation', title: 'AI automation', lede: 'Your AI accounts work together: the ready provider is used and, on failure or exhausted credit, another takes over. Product research per supplier with drafts to review.' },
    suppliers: { eyebrow: 'Partner network', title: 'Suppliers', lede: 'Record suppliers and the regions they can fulfil to.' },
    fulfillment: { eyebrow: 'Drop-ship operations', title: 'Supplier fulfilment', lede: 'Paid physical order items are grouped into supplier jobs; update references and tracking as they progress.' },
    shipping: { eyebrow: 'Fulfilment policies', title: 'Shipping zones', lede: 'Set a supplier-specific price and delivery window for each destination zone.' },
    settings: { eyebrow: 'Business rules', title: 'Store settings', lede: 'Foundational defaults for pricing, display, checkout, tax and fulfilment.' },
    security: { eyebrow: 'Account protection', title: 'Security check', lede: 'Administrator access requires a verified time-based authenticator (TOTP).' },
  };
}

/* French translations for the static toast texts emitted by this console. */
const TOAST_FR: Record<string, string> = {
  'Product updated.': 'Produit mis à jour.',
  'Product created.': 'Produit créé.',
  'Could not save product.': 'Impossible d’enregistrer le produit.',
  'Product archived (it is referenced by orders).': 'Produit archivé (référencé par des commandes).',
  'Product deleted.': 'Produit supprimé.',
  'Could not delete product.': 'Impossible de supprimer le produit.',
  'Could not update product.': 'Impossible de mettre à jour le produit.',
  'Order updated.': 'Commande mise à jour.',
  'Could not update order.': 'Impossible de mettre à jour la commande.',
  'Check the highlighted settings.': 'Vérifiez les réglages surlignés.',
  'Store settings saved.': 'Réglages enregistrés.',
  'Could not save settings.': 'Impossible d’enregistrer les réglages.',
  'Currency must be a three-letter ISO code (e.g. EUR).': 'La devise doit être un code ISO à trois lettres (ex. EUR).',
  'Could not convert the accounting currency.': 'Impossible de convertir la devise comptable.',
  'Coupon updated.': 'Code promo mis à jour.',
  'Coupon created.': 'Code promo créé.',
  'Could not save coupon.': 'Impossible d’enregistrer le code promo.',
  'Coupon deleted.': 'Code promo supprimé.',
  'Could not delete coupon.': 'Impossible de supprimer le code promo.',
  'Supplier updated.': 'Fournisseur mis à jour.',
  'Supplier added.': 'Fournisseur ajouté.',
  'Could not save supplier.': 'Impossible d’enregistrer le fournisseur.',
  'Could not update supplier.': 'Impossible de mettre à jour le fournisseur.',
  'Shipping rule updated.': 'Règle de livraison mise à jour.',
  'Shipping rule created.': 'Règle de livraison créée.',
  'Could not save shipping rule.': 'Impossible d’enregistrer la règle de livraison.',
  'Shipping rule removed.': 'Règle de livraison retirée.',
  'Could not remove shipping rule.': 'Impossible de retirer la règle de livraison.',
  'Supplier fulfilment updated.': 'Préparation fournisseur mise à jour.',
  'Could not update fulfilment.': 'Impossible de mettre à jour la préparation.',
  'Could not update message.': 'Impossible de mettre à jour le message.',
  'Message updated.': 'Message mis à jour.',
  'Message deleted.': 'Message supprimé.',
  'Could not delete message.': 'Impossible de supprimer le message.',
  'Category updated.': 'Catégorie mise à jour.',
  'Category created.': 'Catégorie créée.',
  'Could not save category.': 'Impossible d’enregistrer la catégorie.',
  'Category deleted.': 'Catégorie supprimée.',
  'Could not delete category.': 'Impossible de supprimer la catégorie.',
  'Check the category slug (lowercase words separated by hyphens), the two names and the sort order.': 'Vérifiez le slug (mots en minuscules séparés par des tirets), les deux noms et l’ordre de tri.',
  'Check the category slug, the two names and the sort order.': 'Vérifiez le slug, les deux noms et l’ordre de tri.',
  'That category slug already exists.': 'Ce slug de catégorie existe déjà.',
  'A category can only be nested under a family or a category (three levels maximum).': 'Une catégorie ne peut être placée que sous une famille ou une catégorie (trois niveaux maximum).',
  'A category cannot be its own parent.': 'Une catégorie ne peut pas être sa propre parente.',
  'This category has subcategories: it can only stay at the top level.': 'Cette catégorie a des sous-catégories : elle ne peut rester qu’au premier niveau.',
  'Products still use this category. Move them first or deactivate the category instead.': 'Des produits utilisent encore cette catégorie. Déplacez-les d’abord ou désactivez plutôt la catégorie.',
  'This category still has subcategories. Delete or move them first.': 'Cette catégorie a encore des sous-catégories. Supprimez-les ou déplacez-les d’abord.',
};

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
  const tabFromUrl = useCallback((): TabId => {
    if (typeof window === 'undefined') return 'overview';
    const candidate = new URLSearchParams(window.location.search).get('tab');
    return candidate && (TAB_IDS as string[]).includes(candidate) ? (candidate as TabId) : 'overview';
  }, []);
  useEffect(() => {
    setTab(tabFromUrl());
    const onPop = () => setTab(tabFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [tabFromUrl]);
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
  const [syncingSupplier, setSyncingSupplier] = useState<string | null>(null);
  /** Supplier import lives in the AI panel; the suppliers screen opens it from here. */
  const [supplierImportRequest, setSupplierImportRequest] = useState(false);
  const [copyingImages, setCopyingImages] = useState(false);
  const [zoneOpen, setZoneOpen] = useState<ZoneForm | null>(null);
  const [productStatusJump, setProductStatusJump] = useState<string | null>(null);
  const [fulfillmentEdit, setFulfillmentEdit] = useState<FulfillmentForm | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  const toast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = ++toastSeq.current;
    /* Static toast texts are localized through TOAST_FR; messages that do
       not match (dynamic or server-provided) fall back as-is. */
    const text = lang === 'fr' ? (TOAST_FR[message] ?? message) : message;
    setToasts((list) => [...list.slice(-4), { id, kind, message: text }]);
  }, [lang]);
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
        setError(b.error || (lang === 'fr' ? 'Impossible de charger le tableau de bord.' : 'Could not load dashboard.'));
        if (b.mfaRequired) setTab('security');
        return;
      }
      setData(b as DashboardData);
      const list = Array.isArray(b.contactRequests) ? (b.contactRequests as MessageRow[]) : [];
      setRequests(list);
      setUserEmail(b.admin?.email || '');
      applySettingsFromRows(b.settings);
    } catch {
      setError(lang === 'fr' ? 'Erreur de connexion. Veuillez réessayer.' : 'Connection error. Please try again.');
    }
  }, [applySettingsFromRows, lang]);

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
      setError(e instanceof Error ? e.message : (lang === 'fr' ? 'Impossible de démarrer la vérification MFA.' : 'Could not start MFA verification.'));
    }
  }, [supabase, load]);

  useEffect(() => {
    if (!supabase) {
      setError(lang === 'fr' ? 'Supabase n’est pas configuré pour ce déploiement.' : 'Supabase is not configured for this deployment.');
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
        setError(lang === 'fr' ? 'Impossible de vérifier l’accès au compte. Veuillez réessayer.' : 'Could not verify account access. Please try again.');
      }
    });
  }, [supabase, startMfa, checkAdminAccess]);

  /* An incomplete admin sign-in must not survive the page: revoke the
     session as the page unloads (link away, browser back, tab close) so the
     storefront never shows a customer connection from an abandoned
     authenticator step. A session that already reached the second factor
     is kept, the endpoint only ends aal1 admin sessions. Switching apps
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
      setError(lang === 'fr' ? 'Échec de la connexion. Vérifiez votre e-mail et votre mot de passe.' : 'Sign-in failed. Check your email and password.');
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
      setError(lang === 'fr' ? 'Votre session a expiré. Veuillez vous reconnecter.' : 'Your session expired. Please sign in again.');
    } catch {
      /* Fail closed: never leave an unverified session behind. */
      await supabase.auth.signOut().catch(() => {});
      setSessionAlive(false);
      setBusy(false);
      setError(lang === 'fr' ? 'Impossible de vérifier l’accès au compte. Veuillez réessayer.' : 'Could not verify account access. Please try again.');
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
    /* GET/HEAD requests must not carry a body: the browser rejects them outright
       ("HEAD or GET Request cannot have a body"), which broke the order detail. */
    const upper = method.toUpperCase();
    const sendsBody = upper !== 'GET' && upper !== 'HEAD';
    const r = await fetch(path, {
      method: upper,
      headers: { 'Content-Type': 'application/json' },
      ...(sendsBody ? { body: JSON.stringify(body ?? {}) } : {}),
    });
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

  const uploadMedia = useCallback(async (file: File, productId: string) => {
    if (!supabase) throw new Error('Supabase browser client is not configured.');
    const prepared = await fetch('/api/admin/media-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId, filename: file.name, contentType: file.type, size: file.size }),
    });
    const payload = await prepared.json();
    if (!prepared.ok) throw new Error(payload.error || 'Could not prepare media upload.');
    const { error } = await supabase.storage.from(payload.bucket).uploadToSignedUrl(payload.path, payload.token, file, { contentType: payload.contentType, upsert: false });
    if (error) throw new Error(error.message || 'Media upload failed.');
    return { url: String(payload.publicUrl), path: String(payload.path), contentType: String(payload.contentType) };
  }, [supabase]);

  const selectTab = useCallback((next: TabId) => {
    setTab(next);
    setDrawerOpen(false);
    setQuery('');
    /* Keep the active panel in the URL: a refresh stays where you were and the
       browser Back button returns to the previous panel instead of the shop. */
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      if (url.searchParams.get('tab') !== next || url.toString() !== window.location.href) {
        window.history.pushState({ tab: next }, '', url.toString());
      }
    }
  }, []);

  /* ------------------------------------------------------------------ */
  /* Actions                                                            */
  /* ------------------------------------------------------------------ */

  /** The server refuses a few combinations on purpose; say where to fix them, in the admin's language. */
  function explainProductSaveError(error: unknown): string {
    const message = error instanceof Error ? error.message : '';
    if (/active fulfilment supplier/i.test(message)) {
      return lang === 'fr'
        ? 'Produit physique sans fournisseur d’expédition : ouvrez l’onglet « Expédition & stock », choisissez un fournisseur actif, puis enregistrez à nouveau.'
        : 'Physical product without a fulfilment supplier: open the “Shipping & stock” tab, pick an active supplier, then save again.';
    }
    if (/Choose an active supplier/i.test(message)) {
      return lang === 'fr'
        ? 'Le fournisseur choisi n’est pas actif : activez-le dans Fournisseurs, ou choisissez-en un autre.'
        : 'The chosen supplier is not active: activate it under Suppliers, or choose another one.';
    }
    if (/required fields, product type, status and price/i.test(message)) {
      return lang === 'fr'
        ? 'Vérifiez le nom, le slug (minuscules et tirets), le prix et le statut.'
        : 'Check the name, the slug (lower case and dashes), the price and the status.';
    }
    return message || (lang === 'fr' ? 'Enregistrement impossible.' : 'Could not save product.');
  }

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
      length_mm: form.length_mm === '' ? null : Number(form.length_mm),
      width_mm: form.width_mm === '' ? null : Number(form.width_mm),
      height_mm: form.height_mm === '' ? null : Number(form.height_mm),
      hs_code: form.hs_code.trim() || null,
      barcode: form.barcode.trim() || null,
      origin_country: form.origin_country.trim().toUpperCase() || null,
      condition: form.condition || null,
      warranty_months: form.warranty_months === '' ? null : Number(form.warranty_months),
      processing_days: form.processing_days === '' ? null : Number(form.processing_days),
      video_urls: form.video_urls.split('\n').map((t) => t.trim()).filter(Boolean),
      specs: parseSpecLines(form.specs),
      supplier_sku: form.supplier_sku.trim() || null,
      supplier_url: form.supplier_url.trim() || null,
      tax_class: form.tax_class.trim().toLowerCase() || 'standard',
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      gallery: form.gallery.split('\n').map((t) => t.trim()).filter(Boolean),
      publish_at: fromLocalInput(form.publish_at),
      unpublish_at: fromLocalInput(form.unpublish_at),
      cost_price_minor: form.cost_price === '' ? null : majorToMinor(form.cost_price, currency),
      pricing_mode: form.pricing_mode,
      margin_percent: form.margin_percent === '' ? null : Number(form.margin_percent),
      tier_mode: form.tier_mode,
      customer_input_kind: form.customer_input_kind || null,
      customer_input_label_fr: form.customer_input_label_fr.trim() || null,
      customer_input_label_en: form.customer_input_label_en.trim() || null,
      customer_input_help_fr: form.customer_input_help_fr.trim() || null,
      customer_input_help_en: form.customer_input_help_en.trim() || null,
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
      toast('error', explainProductSaveError(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteProduct(form: ProductForm) {
    if (!form.id) return;
    const ok = await confirm({
      title: lang === 'fr' ? 'Supprimer ce produit ?' : 'Delete this product?',
      message: lang === 'fr'
        ? `« ${form.title_en || form.slug} » sera définitivement supprimé, sauf s’il apparaît dans d’anciennes commandes, il sera alors archivé.`
        : `“${form.title_en || form.slug}” will be permanently removed unless it appears in past orders, in that case it is archived instead.`,
      confirmLabel: lang === 'fr' ? 'Supprimer le produit' : 'Delete product',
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
    const errs = validateSettings(settings, lang);
    if (Object.keys(errs).length) {
      const first = keys.find((k) => errs[k]);
      toast('error', errs[first || Object.keys(errs)[0]] || 'Check the highlighted settings.');
      return;
    }
    setSettingsBusy(true);
    try {
      const payload = settingsPayload(settings, keys);
      await api('/api/admin/settings', 'PUT', { settings: payload });
      /* La marge vient de changer : les prix affichés resteraient ceux de l'ancienne marge
         pendant dix minutes. On réaligne tout de suite, sinon l'exploitant croit que rien
         n'a été enregistré. */
      if (keys.includes('domain_margin_percent')) {
        try {
          await api('/api/admin/domains/prices?sync=1', 'GET');
          toast('success', Number(settings.domain_margin_percent) > 0
            ? (lang === 'fr' ? 'Réglages enregistrés, prix des extensions recalculés.' : 'Settings saved, extension prices recalculated.')
            : (lang === 'fr' ? 'Réglages enregistrés : prix remis au tarif DNA, sans marge.' : 'Settings saved: prices reset to the DNA rate, no margin.'));
        } catch {
          toast('success', lang === 'fr'
            ? 'Réglages enregistrés. Le recalcul des prix a échoué : relancez « Synchroniser la grille ».'
            : 'Settings saved. Price recalculation failed: run “Sync the grid” again.');
        }
      } else {
        toast('success', 'Store settings saved.');
      }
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
      title: lang === 'fr' ? `Convertir la devise comptable en ${next} ?` : `Convert accounting currency to ${next}?`,
      message: lang === 'fr'
        ? `Chaque prix produit, coût, frais de port, seuil de port gratuit et coupon à montant fixe sera converti de ${settings.base_currency} vers ${next} au taux de marché actuel, en une opération atomique. Cette action ne peut pas être annulée automatiquement.`
        : `Every product price, cost, shipping fee, free-shipping threshold and fixed-amount coupon will be converted from ${settings.base_currency} to ${next} at the current market rate, in one atomic operation. This cannot be undone automatically.`,
      confirmLabel: lang === 'fr' ? `Convertir en ${next}` : `Convert to ${next}`,
      danger: true,
    });
    if (!ok) return;
    setConverting(true);
    try {
      const res = await api('/api/admin/settings', 'POST', { base_currency: next });
      toast('success', lang === 'fr'
        ? `Devise comptable convertie de ${res.previous_currency} vers ${res.base_currency} au taux ${Number(res.rate).toFixed(4)}.`
        : `Accounting currency converted from ${res.previous_currency} to ${res.base_currency} at rate ${Number(res.rate).toFixed(4)}.`);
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
    const ok = await confirm({ title: lang === 'fr' ? 'Supprimer ce code promo ?' : 'Delete this coupon?', message: lang === 'fr' ? `Le code promo ${row.code} sera retiré. Les utilisations existantes restent enregistrées.` : `Coupon ${row.code} will be removed. Existing redemptions stay recorded.`, confirmLabel: lang === 'fr' ? 'Supprimer le code promo' : 'Delete coupon', danger: true });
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
    const regions = normalizeCountryCodes(form.shipping_regions);
    const numberOrNull = (value: string) => (value.trim() === '' ? null : Number(value));
    const payload = {
      name: form.name.trim(),
      contact_email: form.contact_email.trim(),
      shipping_regions: regions,
      sla_days: numberOrNull(form.sla_days),
      api_secret_ref: form.api_secret_ref.trim(),
      status: form.status,
      /* Per-source settings */
      adapter: form.adapter,
      auth_type: form.auth_type,
      api_base_url: form.api_base_url.trim(),
      feed_url: form.feed_url.trim(),
      api_key_ref: form.api_key_ref.trim(),
      currency: form.currency.trim().toUpperCase(),
      default_margin_percent: numberOrNull(form.default_margin_percent),
      default_moq: numberOrNull(form.default_moq),
      default_pack_size: numberOrNull(form.default_pack_size),
      warehouse_country: form.warehouse_country.trim().toUpperCase(),
      handling_days: numberOrNull(form.handling_days),
      sync_enabled: form.sync_enabled,
      auto_order_enabled: form.auto_order_enabled,
      sync_interval_minutes: numberOrNull(form.sync_interval_minutes),
      payment_terms: form.payment_terms.trim(),
      returns_policy: form.returns_policy.trim(),
      notes: form.notes.trim(),
      column_mapping: parseColumnMapping(form.column_mapping),
      parameter_mapping: parseParameterMapping(form.parameter_mapping),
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

  /** Runs the feed synchronisation for one supplier and reports what changed. */
  /** Copies the supplier photos of every product into our own storage (bundled catalogue). */
  async function copyCatalogImages() {
    if (copyingImages) return;
    setCopyingImages(true);
    try {
      const res = await api('/api/admin/products/ingest-images', 'POST', { all: true, limit: 12 });
      const result = res as { products?: number; moved?: number; skipped?: number };
      toast('success', lang === 'fr'
        ? `${result.moved ?? 0} image(s) copiée(s) sur ${result.products ?? 0} produit(s)${result.skipped ? ` · ${result.skipped} ignorée(s)` : ''}. Relancez pour le reste du catalogue.`
        : `${result.moved ?? 0} image(s) copied across ${result.products ?? 0} product(s)${result.skipped ? ` · ${result.skipped} skipped` : ''}. Run again for the rest of the catalogue.`);
      void load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : String(error));
    } finally {
      setCopyingImages(false);
    }
  }

  async function syncSupplierNow(row: { id: string; name: string; feed_url?: string | null }) {
    if (!row.feed_url) {
      toast('error', lang === 'fr' ? 'Renseignez d’abord l’URL du flux produit de ce fournisseur.' : 'Set this supplier’s product feed URL first.');
      return;
    }
    setSyncingSupplier(row.id);
    try {
      const res = await api('/api/admin/suppliers/sync', 'POST', { id: row.id });
      const result = res.result as { fetched: number; updated: number; created: number; skipped: number; errors: string[] };
      const parts = lang === 'fr'
        ? [`${result.fetched} ligne(s) lue(s)`, `${result.updated} produit(s) mis à jour`, `${result.created} brouillon(s) créé(s)`, `${result.skipped} ignorée(s)`]
        : [`${result.fetched} row(s) read`, `${result.updated} product(s) updated`, `${result.created} draft(s) created`, `${result.skipped} skipped`];
      toast(result.errors?.length ? 'error' : 'success', [parts.join(' · '), result.errors?.[0] ?? ''].filter(Boolean).join(', '));
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not synchronise this supplier.');
    } finally {
      setSyncingSupplier(null);
    }
  }

  async function toggleSupplier(row: { id: string; name: string; status: string }) {
    const next = row.status === 'active' ? 'paused' : 'active';
    if (next === 'paused') {
      const ok = await confirm({
        title: lang === 'fr' ? `Mettre ${row.name} en pause ?` : `Pause ${row.name}?`,
        message: lang === 'fr'
          ? 'Les produits physiques et les zones de livraison qui dépendent de ce fournisseur seront désactivés pour que les clients ne puissent pas commander ce qui ne peut pas être préparé.'
          : 'Physical products and shipping zones that depend on this supplier will be deactivated so customers cannot order what cannot be fulfilled.',
        confirmLabel: lang === 'fr' ? 'Mettre en pause' : 'Pause supplier',
      });
      if (!ok) return;
    }
    try {
      await api('/api/admin/suppliers', 'PATCH', { id: row.id, status: next });
      toast('success', lang === 'fr'
        ? `Fournisseur ${next === 'active' ? 'activé' : 'mis en pause'}.`
        : `Supplier ${next === 'active' ? 'activated' : 'paused'}.`);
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
      country_codes: normalizeCountryCodes(form.country_codes),
      amount_minor: majorToMinor(form.amount === '' ? 0 : form.amount, baseCurrency),
      price_per_kg_minor: form.price_per_kg === '' ? 0 : majorToMinor(form.price_per_kg, baseCurrency),
      billing_step_grams: form.billing_step_grams === '' ? 1000 : Math.max(1, Math.round(Number(form.billing_step_grams))),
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
    const ok = await confirm({ title: lang === 'fr' ? `Retirer « ${row.name} » ?` : `Remove “${row.name}”?`, message: lang === 'fr' ? 'Les clients livrés dans ces pays devront disposer d’une autre règle active au paiement.' : 'Customers shipping to these countries will need another active rule at checkout.', confirmLabel: lang === 'fr' ? 'Retirer la règle' : 'Remove rule', danger: true });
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
    const ok = await confirm({ title: lang === 'fr' ? 'Supprimer ce message ?' : 'Delete this message?', message: lang === 'fr' ? 'La demande de contact sera définitivement supprimée.' : 'The contact request will be permanently removed.', confirmLabel: lang === 'fr' ? 'Supprimer le message' : 'Delete message', danger: true });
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

  async function saveCategory(payload: {
    slug: string; name_en: string; name_fr: string; sort_order: number; active: boolean; parent_id: string | null;
    product_type: string | null; unit_label: string | null;
    attribute_schema: Array<{ key: string; fr: string; en: string; type: 'text' | 'number' | 'select'; options?: string[]; required?: boolean }>;
  }, id?: string) {
    try {
      if (id) await api('/api/admin/categories', 'PATCH', { id, changes: payload });
      else await api('/api/admin/categories', 'POST', payload);
      toast('success', lang === 'fr'
        ? (id ? 'Catégorie mise à jour.' : 'Catégorie créée.')
        : (id ? 'Category updated.' : 'Category created.'));
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save category.');
      throw e;
    }
  }

  async function deleteCategory(row: { id: string; name_en: string }) {
    const ok = await confirm({ title: lang === 'fr' ? `Supprimer « ${row.name_en} » ?` : `Delete “${row.name_en}”?`, message: lang === 'fr' ? 'Les catégories encore utilisées par des produits, ou ayant des sous-catégories, ne peuvent pas être supprimées.' : 'Categories still used by products, or that still have subcategories, cannot be deleted.', confirmLabel: lang === 'fr' ? 'Supprimer la catégorie' : 'Delete category', danger: true });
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
      uploadMedia,
      signOut,
    };
  }, [data, settings, api, toast, confirm, reload, reloadSettings, selectTab, uploadFile, uploadMedia, signOut]);

  /* ------------------------------------------------------------------ */
  /* Thème clair / sombre                                               */
  /* ------------------------------------------------------------------ */

  /* Le choix est mémorisé et suit, à défaut, la préférence du système. Il porte sur la console
     entière (data-theme sur la racine) : aucun écran ne peut rester dans l'ancien thème. */
  const [adminTheme, setAdminTheme] = useState<'light' | 'dark'>('light');
  /* Compteur d'incidents non lus : visible dans le menu, sans avoir à ouvrir la rubrique. */
  const [alertsUnread, setAlertsUnread] = useState(0);

  const refreshAlertCount = useCallback(async () => {
    try {
      const res = await api('/api/admin/alerts?unread=1&limit=1', 'GET');
      setAlertsUnread(Number(res.unread ?? 0));
    } catch {
      /* un compteur muet ne doit jamais gêner le travail : l'e-mail d'alerte reste le filet */
    }
  }, [api]);

  useEffect(() => {
    if (data) void refreshAlertCount();
  }, [data, refreshAlertCount]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('av_adm_theme');
      if (stored === 'dark' || stored === 'light') {
        setAdminTheme(stored);
        return;
      }
    } catch {
      /* stockage indisponible : on garde la préférence système */
    }
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) setAdminTheme('dark');
  }, []);

  const toggleTheme = useCallback(() => {
    setAdminTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem('av_adm_theme', next);
      } catch {
        /* sans stockage, le choix ne survit pas à la session — sans bloquer */
      }
      return next;
    });
  }, []);

  /* ------------------------------------------------------------------ */
  /* Login / MFA                                                        */
  /* ------------------------------------------------------------------ */

  if (!data) {
    return (
      <div className="adm" data-theme={adminTheme}>
        <main className="adm-login-shell">
          <section className="adm-login-art">
            <div>
              <a className="adm-wordmark" href="/"><img src="/brand/logo-128.png" alt="" width={28} height={28} />assa<span>vendo</span>®</a>
              <h2>{lang === 'fr' ? 'Gérez la boutique depuis un espace calme et complet.' : 'Run the store from one calm, complete workspace.'}</h2>
              <p>{lang === 'fr' ? 'Catalogue, commandes, transmissions fournisseurs, promotions et règles commerciales, bilingue, auditable et conçu pour votre fonctionnement réel.' : 'Catalogue, orders, supplier hand-offs, promotions and business rules, bilingual, auditable and built for the way you actually operate.'}</p>
              <ul className="adm-login-points">
                <li><Check size={16} aria-hidden="true" /> {lang === 'fr' ? 'Statuts de commande, de paiement et de préparation suivis indépendamment' : 'Order, payment and fulfilment statuses tracked independently'}</li>
                <li><Check size={16} aria-hidden="true" /> {lang === 'fr' ? 'Annonces bilingues avec paliers de volume et fichiers numériques' : 'Dual-language listings with volume tiers and digital files'}</li>
                <li><Check size={16} aria-hidden="true" /> {lang === 'fr' ? 'Vérification en deux étapes exigée pour chaque administrateur' : 'Two-step verification required for every administrator'}</li>
              </ul>
            </div>
            <div className="adm-login-art-foot">{lang === 'fr' ? 'Administration de la boutique Assavendo · accès protégé' : 'Assavendo store administration · protected access'}</div>
          </section>
          <section className="adm-login-card-wrap">
            <div className="adm-login-card">
              <a className="adm-wordmark" href="/"><img src="/brand/logo-128.png" alt="" width={28} height={28} />assa<span>vendo</span>®</a>
              {accessDenied ? (
                <>
                  <div className="adm-login-lock"><ShieldAlert size={22} /></div>
                  <div className="eyebrow">{lang === 'fr' ? 'Compte client' : 'Customer account'}</div>
                  <h1>{lang === 'fr' ? 'Accès administrateur uniquement.' : 'Administrator access only.'}</h1>
                  <p className="adm-lede">
                    {userEmail ? <><b>{userEmail}</b></> : (lang === 'fr' ? 'Ce compte' : 'This account')}{' '}
                    {sessionAlive
                      ? (lang === 'fr' ? 'est connecté en tant que client et n’a pas accès à l’administration de la boutique. Continuez vers votre compte client, ou déconnectez-vous.' : 'is signed in as a customer and doesn’t have access to the store administration. Continue to your customer account, or sign out.')
                      : (lang === 'fr' ? 'n’a pas accès à l’administration, la connexion a été refusée et aucune session n’a été conservée, vous n’êtes connecté nulle part. Pour utiliser votre compte client, connectez-vous depuis la boutique.' : 'doesn’t have administrator access, the sign-in was rejected and no session was kept, so you are not signed in anywhere. To use your customer account, sign in from the storefront.')}
                  </p>
                  <div className="adm-login-form">
                    <Btn variant="primary" icon={<ArrowRight size={15} />} onClick={goToAccount}>
                      {sessionAlive ? (lang === 'fr' ? 'Continuer vers mon compte' : 'Continue to my account') : (lang === 'fr' ? 'Aller à la connexion client' : 'Go to customer sign-in')}
                    </Btn>
                    <Btn variant="secondary" onClick={() => void switchAccount()}>
                      {sessionAlive ? (lang === 'fr' ? 'Se déconnecter' : 'Sign out') : (lang === 'fr' ? 'Utiliser un autre compte' : 'Use another account')}
                    </Btn>
                  </div>
                </>
              ) : (totp || mfaPending) ? (
                <>
                  <div className="adm-login-lock"><ShieldCheck size={22} /></div>
                  <div className="eyebrow">{lang === 'fr' ? 'Vérification multi-facteurs' : 'Multi-factor verification'}</div>
                  <h1>{lang === 'fr' ? 'Confirmez que c’est vous.' : 'Confirm it’s you.'}</h1>
                  <p className="adm-lede">
                    {totp?.qr
                      ? (lang === 'fr' ? 'Scannez ce code QR dans votre application d’authentification, puis confirmez avec le code à six chiffres actuel.' : 'Scan this QR code in your authenticator app, then confirm with the current six-digit code.')
                      : (lang === 'fr' ? 'Saisissez le code à six chiffres actuel de votre authentificateur pour continuer.' : 'Enter the current six-digit code from your authenticator to continue.')}
                  </p>
                  {totp?.qr && (
                    <>
                      <div className="adm-mfa-qr"><img src={totp.qr} alt={lang === 'fr' ? 'Code QR d’enrollment de l’authentificateur' : 'Authenticator enrollment QR code'} /></div>
                      <div className="adm-secret"><span>{lang === 'fr' ? 'Clé de configuration manuelle' : 'Manual setup key'}</span><code>{totp.secret}</code></div>
                    </>
                  )}
                  <form className="adm-login-form" onSubmit={verifyMfa}>
                    <div className="field"><label htmlFor="adm-otp">{lang === 'fr' ? 'Code à six chiffres' : 'Six-digit code'}</label></div>
                    <input id="adm-otp" className="adm-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required placeholder="000 000" value={otp} onChange={(e) => setOtp(e.target.value)} />
                    <Btn type="submit" variant="primary" loading={busy} icon={<ArrowRight size={15} />}>{busy ? (lang === 'fr' ? 'Vérification…' : 'Verifying…') : (lang === 'fr' ? 'Vérifier et continuer' : 'Verify and continue')}</Btn>
                    <Btn variant="secondary" onClick={() => void switchAccount()}>{lang === 'fr' ? 'Annuler la connexion' : 'Cancel sign-in'}</Btn>
                  </form>
                </>
              ) : (
                <>
                  <div className="adm-login-lock"><LockKeyhole size={22} /></div>
                  <div className="eyebrow">{lang === 'fr' ? 'Administration de la boutique' : 'Store administration'}</div>
                  <h1>{lang === 'fr' ? 'Bon retour.' : 'Welcome back.'}</h1>
                  <p className="adm-lede">{lang === 'fr' ? 'Connectez-vous avec votre compte administrateur. Une étape d’authentification vérifiée est exigée.' : 'Sign in with your administrator account. A verified authenticator step is required.'}</p>
                  <form className="adm-login-form" onSubmit={signIn}>
                    <div className="field">
                      <label htmlFor="adm-email">{lang === 'fr' ? 'E-mail' : 'Email'}</label>
                      <input id="adm-email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor="adm-password">{lang === 'fr' ? 'Mot de passe' : 'Password'}</label>
                      <input id="adm-password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                    </div>
                    <Btn type="submit" variant="primary" loading={busy} icon={!busy ? <ArrowRight size={15} /> : undefined}>{busy ? (lang === 'fr' ? 'Connexion…' : 'Signing in…') : (lang === 'fr' ? 'Se connecter' : 'Sign in')}</Btn>
                  </form>
                </>
              )}
              {error && <div style={{ marginTop: 12 }}><Alert kind="error">{error}</Alert></div>}
              <a className="adm-back-store" href="/"><ArrowLeft size={13} aria-hidden="true" /> {lang === 'fr' ? 'Retour à la boutique' : 'Back to storefront'}</a>
              <div className="adm-login-foot">
                <ShieldCheck size={14} aria-hidden="true" />
                <span>{lang === 'fr' ? 'Seuls les comptes dotés du rôle administrateur peuvent accéder à cet espace. Les sessions expirent automatiquement.' : 'Only accounts granted the administrator role can access this workspace. Sessions expire automatically.'}</span>
              </div>
              <button
                type="button"
                className="adm-link-btn"
                style={{ marginTop: 12, fontSize: 12.5 }}
                onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')}
              >
                <Languages size={14} aria-hidden="true" /> {lang === 'fr' ? 'English' : 'Français'}
              </button>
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
      <div className="adm" data-theme={adminTheme}>
        <div className="adm-app">
          {drawerOpen && <div className="adm-sidebar-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
          <aside className={`adm-sidebar${drawerOpen ? ' open' : ''}`} id="adm-sidebar" aria-label={lang === 'fr' ? 'Navigation d’administration' : 'Administration navigation'}>
            <div className="adm-side-head">
              <a className="adm-wordmark" href="/"><img src="/brand/logo-128.png" alt="" width={28} height={28} />assa<span>vendo</span>®</a>
              <button type="button" className="adm-side-close" onClick={() => setDrawerOpen(false)} aria-label={lang === 'fr' ? 'Fermer la navigation' : 'Close navigation'}>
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
                      {id === 'alerts' && alertsUnread > 0 && <span className="adm-nav-count">{alertsUnread}</span>}
                    </button>
                  ))}
                </nav>
              </div>
            ))}
            <div className="adm-side-foot">
              <div className="adm-side-user">
                <div className="adm-avatar">{(userEmail || 'A').slice(0, 1).toUpperCase()}</div>
                <div><b>{userEmail || (lang === 'fr' ? 'Administrateur' : 'Administrator')}</b><span>{lang === 'fr' ? 'Administrateur' : 'Administrator'}</span></div>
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
                aria-label={lang === 'fr' ? 'Ouvrir la navigation' : 'Open navigation'}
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
                <button
                  type="button"
                  className="adm-top-btn"
                  onClick={toggleTheme}
                  aria-label={adminTheme === 'dark'
                    ? (lang === 'fr' ? 'Passer en thème clair' : 'Switch to light theme')
                    : (lang === 'fr' ? 'Passer en thème sombre' : 'Switch to dark theme')}
                  title={adminTheme === 'dark' ? (lang === 'fr' ? 'Thème clair' : 'Light theme') : (lang === 'fr' ? 'Thème sombre' : 'Dark theme')}
                >
                  {adminTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                <button type="button" className="adm-top-btn" onClick={() => void reload()} aria-label={lang === 'fr' ? 'Actualiser le tableau de bord' : 'Refresh dashboard'} title={lang === 'fr' ? 'Actualiser le tableau de bord' : 'Refresh dashboard'}>
                  <RefreshCw size={17} className={loading ? 'spin' : ''} />
                </button>
                <button type="button" className="adm-top-btn" onClick={() => void signOut()} aria-label={lang === 'fr' ? 'Se déconnecter' : 'Sign out'} title={lang === 'fr' ? 'Se déconnecter' : 'Sign out'}>
                  <LogOut size={17} />
                </button>
              </div>
            </header>

            <div className="adm-content">
              {loading && !data && <Alert kind="info">{lang === 'fr' ? 'Chargement des données de la boutique…' : 'Loading store data…'}</Alert>}
              {error && (
                <div style={{ marginBottom: 14 }}>
                  <Alert kind="error">
                    {error}
                    <button type="button" onClick={() => setError('')} style={{ marginLeft: 8, textDecoration: 'underline' }}>{lang === 'fr' ? 'Ignorer' : 'Dismiss'}</button>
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
                      <Btn variant="secondary" icon={<ImageDown size={15} aria-hidden="true" />} loading={copyingImages} onClick={() => void copyCatalogImages()}>{lang === 'fr' ? 'Copier les images' : 'Copy images'}</Btn>
                      <Btn variant="secondary" icon={<Settings size={15} aria-hidden="true" />} onClick={() => setCategoryOpen(true)}>{lang === 'fr' ? 'Catégories' : 'Categories'}</Btn>
                      <Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setProduct(blankProduct(settings.base_currency))}>{lang === 'fr' ? 'Ajouter un produit' : 'Add product'}</Btn>
                    </div>
                  </div>
                  <div className="adm-toolbar">
                    <label className="adm-search" style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: 'var(--adm-panel)', borderRadius: 9, padding: '0 11px', height: 38 }}>
                      <Search size={16} aria-hidden="true" />
                      <span className="sr-only">{lang === 'fr' ? 'Rechercher des produits' : 'Search products'}</span>
                      <input placeholder={lang === 'fr' ? 'Rechercher des produits…' : 'Search products…'} value={query} onChange={(e) => setQuery(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
                    </label>
                    <span className="adm-count-label">{lang === 'fr' ? `${filteredProducts.length} produit${filteredProducts.length === 1 ? '' : 's'}` : `${filteredProducts.length} item${filteredProducts.length === 1 ? '' : 's'}`}</span>
                  </div>
                  <SectionNav
                    ariaLabel={lang === 'fr' ? 'Statuts du catalogue' : 'Catalogue statuses'}
                    label={lang === 'fr' ? 'Statuts' : 'Statuses'}
                    onSelect={(id) => setProductStatusJump(id.replace(/^prod-/, ''))}
                    items={(['published', 'draft', 'pending_review', 'suspended', 'archived'] as const).map((status) => ({
                      id: `prod-${status}`,
                      label: statusLabel(status, lang),
                      hint: filteredProducts.filter((product) => (product.status || 'draft') === status).length,
                    }))}
                  />
                  <ProductStatusBlocks
                    lang={lang}
                    products={filteredProducts}
                    query={query}
                    openStatus={productStatusJump}
                    onOpenStatusChange={setProductStatusJump}
                    onEdit={(product) => setProduct(productToForm(product))}
                    onCatalog={(product) => setCatalogFor(product)}
                    onAdd={() => setProduct(blankProduct(settings.base_currency))}
                  />
                </>
              )}

              {tab === 'orders' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions"><Btn variant="secondary" icon={<RefreshCw size={15} aria-hidden="true" />} onClick={() => void reload()} loading={loading}>{lang === 'fr' ? 'Actualiser' : 'Refresh'}</Btn></div>
                  </div>
                  <SectionNav
                    ariaLabel={lang === 'fr' ? 'Blocs des commandes' : 'Order blocks'}
                    label={lang === 'fr' ? 'Aller à' : 'Jump to'}
                    items={[
                      { id: 'ord-list', label: lang === 'fr' ? 'Commandes' : 'Orders', hint: paidOrders.length },
                      { id: 'ord-diagnostics', label: lang === 'fr' ? 'Diagnostic des paiements' : 'Payment diagnostics' },
                    ]}
                  />
                  <div id="ord-list" className="adm-anchor-target">
                    <OrdersSection
                      lang={lang}
                      orders={paidOrders}
                      busy={busy}
                      onUpdate={updateOrder}
                      onOpen={(o) => setOrderDetail(o)}
                    />
                  </div>
                  <div id="ord-diagnostics" className="adm-anchor-target">
                    <PaymentDiagnostics lang={lang} />
                  </div>
                </>
              )}

              {tab === 'alerts' && (
                <AlertsPanel
                  lang={lang}
                  orders={paidOrders}
                  onOpenOrder={(orderId) => {
                    const found = paidOrders.find((o) => o.id === orderId);
                    if (found) setOrderDetail(found);
                  }}
                  onChanged={() => void refreshAlertCount()}
                />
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
                      <thead><tr><th>Code</th><th>{lang === 'fr' ? 'Remise' : 'Discount'}</th><th>{lang === 'fr' ? 'Portée' : 'Scope'}</th><th>{lang === 'fr' ? 'Limites' : 'Limits'}</th><th>{lang === 'fr' ? 'Période' : 'Period'}</th><th>{lang === 'fr' ? 'Statut' : 'Status'}</th><th><span className="sr-only">{lang === 'fr' ? 'Actions' : 'Actions'}</span></th></tr></thead>
                      <tbody>
                        {data.coupons.map((c: any) => (
                          <tr key={c.id}>
                            <td><span className="cell-main">{c.code}</span><span className="cell-sub">{c.description_fr || c.description_en || '—'}</span></td>
                            <td>{c.kind === 'percentage' ? `${Number(c.value)}%` : formatMoney(c.value, c.currency || settings.base_currency)}</td>
                            <td>{c.applies_to === 'all' ? (lang === 'fr' ? 'Tous les produits' : 'All products') : statusLabel(c.applies_to, lang)}</td>
                            <td>{c.max_redemptions ? (lang === 'fr' ? `${c.max_redemptions} max` : `${c.max_redemptions} max`) : '—'}{c.first_order_only ? (lang === 'fr' ? ' · 1re commande' : ' · first order') : ''}</td>
                            <td>{c.starts_at ? fmtDate(c.starts_at, lang) : '…'} → {c.ends_at ? fmtDate(c.ends_at, lang) : '∞'}</td>
                            <td><Chip tone={c.active ? 'ok' : 'muted'}>{c.active ? (lang === 'fr' ? 'Actif' : 'Active') : (lang === 'fr' ? 'Désactivé' : 'Disabled')}</Chip></td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setCouponOpen(couponToForm(c, settings.base_currency))}>{lang === 'fr' ? 'Modifier' : 'Edit'}</button>
                                <button type="button" className="adm-link-btn danger" onClick={() => void deleteCoupon(c)}>{lang === 'fr' ? 'Supprimer' : 'Delete'}</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.coupons.length && (
                      <Empty icon={<Ticket size={20} />} title={lang === 'fr' ? 'Aucun code promo pour l’instant' : 'No coupons yet'} text={lang === 'fr' ? 'Créez un code promo pour proposer une remise au paiement.' : 'Create a promo code to offer a discount at checkout.'} action={<Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setCouponOpen(blankCoupon(settings.base_currency))}>{lang === 'fr' ? 'Ajouter un code promo' : 'Add coupon'}</Btn>} />
                    )}
                  </div>
                </>
              )}

              {tab === 'customers' && (
                <CustomersPanel lang={lang} customers={data.customers || []} baseCurrency={settings.base_currency} onOpenOrders={() => selectTab('orders')} />
              )}

              {tab === 'ai' && (
                <AiPanel
                  lang={lang}
                  onOpenProducts={() => selectTab('products')}
                  openSupplierImport={supplierImportRequest}
                  onSupplierImportOpened={() => setSupplierImportRequest(false)}
                />
              )}

              {tab === 'suppliers' && (
                <>
                  <div className="adm-head">
                    <div><div className="adm-eyebrow">{meta.eyebrow}</div><h1>{meta.title}</h1><p>{meta.lede}</p></div>
                    <div className="adm-head-actions">
                      <Btn
                        variant="secondary"
                        icon={<PackageCheck size={15} aria-hidden="true" />}
                        onClick={() => { setSupplierImportRequest(true); selectTab('ai'); }}
                      >
                        {lang === 'fr' ? 'Importer un produit (AliExpress / CJ)' : 'Import a product (AliExpress / CJ)'}
                      </Btn>
                      <Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setSupplierOpen(blankSupplier())}>{lang === 'fr' ? 'Ajouter un fournisseur' : 'Add supplier'}</Btn>
                    </div>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead><tr><th>{lang === 'fr' ? 'Fournisseur' : 'Supplier'}</th><th>{lang === 'fr' ? 'Source' : 'Source'}</th><th>{lang === 'fr' ? 'Réglages' : 'Settings'}</th><th>{lang === 'fr' ? 'Régions' : 'Regions'}</th><th>SLA</th><th>{lang === 'fr' ? 'Statut' : 'Status'}</th><th><span className="sr-only">{lang === 'fr' ? 'Actions' : 'Actions'}</span></th></tr></thead>
                      <tbody>
                        {data.suppliers.map((s: any) => (
                          <tr key={s.id}>
                            <td><span className="cell-main">{s.name}</span><span className="cell-sub">{s.contact_email || (lang === 'fr' ? 'contact non renseigné' : 'no contact')} · {lang === 'fr' ? 'Secret : ' : 'Secret: '}{s.api_secret_ref || s.api_key_ref ? (lang === 'fr' ? 'configuré côté serveur' : 'configured server-side') : (lang === 'fr' ? 'non configuré' : 'not configured')}</span></td>
                            <td><span className="cell-main">{s.adapter || 'manual'}</span><span className="cell-sub">{s.auth_type || 'api_key'}{s.warehouse_country ? ` · ${s.warehouse_country}` : ''}{s.auto_order_enabled ? (lang === 'fr' ? ' · commandes auto' : ' · auto orders') : ''}</span></td>
                            <td>
                              <span className="cell-sub">{[s.currency && `${lang === 'fr' ? 'devise' : 'currency'} ${s.currency}`, s.default_margin_percent != null && `${lang === 'fr' ? 'marge' : 'margin'} ${s.default_margin_percent}%`, s.default_moq != null && `MOQ ${s.default_moq}`, s.handling_days != null && (lang === 'fr' ? `prépa ${s.handling_days} j` : `handling ${s.handling_days} d`), s.sync_enabled && (lang === 'fr' ? 'synchro active' : 'sync on')].filter(Boolean).join(' · ') || '—'}</span>
                              {s.last_sync_at && <span className="cell-sub">{lang === 'fr' ? 'Synchro : ' : 'Synced: '}{fmtDate(s.last_sync_at, lang)}</span>}
                            </td>
                            <td title={(Array.isArray(s.shipping_regions) ? s.shipping_regions : []).join(', ')}>{Array.isArray(s.shipping_regions) && s.shipping_regions.length ? describeCountries(s.shipping_regions, lang) : '—'}</td>
                            <td>{s.sla_days != null ? (lang === 'fr' ? `${s.sla_days} jours` : `${s.sla_days} days`) : '—'}</td>
                            <td><Chip tone={statusChipClass(s.status) as any}>{statusLabel(s.status, lang)}</Chip></td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setSupplierOpen(supplierToForm(s))}>{lang === 'fr' ? 'Modifier' : 'Edit'}</button>
                                {s.feed_url ? (
                                  <button type="button" className="adm-link-btn" disabled={syncingSupplier === s.id} onClick={() => void syncSupplierNow(s)}>{syncingSupplier === s.id ? (lang === 'fr' ? 'Synchro…' : 'Syncing…') : (lang === 'fr' ? 'Synchroniser le flux' : 'Sync feed')}</button>
                                ) : (
                                  <button
                                    type="button"
                                    className="adm-link-btn"
                                    onClick={() => { setSupplierImportRequest(true); selectTab('ai'); }}
                                    title={lang === 'fr'
                                      ? 'Ce fournisseur n’a pas de flux CSV/XML : ses produits s’importent un par un depuis leur lien.'
                                      : 'This supplier has no CSV/XML feed: its products are imported one by one from their link.'}
                                  >
                                    {lang === 'fr' ? 'Importer un produit' : 'Import a product'}
                                  </button>
                                )}
                                <button type="button" className="adm-link-btn" onClick={() => void toggleSupplier(s)}>{s.status === 'active' ? (lang === 'fr' ? 'Mettre en pause' : 'Pause') : (lang === 'fr' ? 'Activer' : 'Activate')}</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.suppliers.length && (
                      <Empty icon={<Truck size={20} />} title={lang === 'fr' ? 'Aucun fournisseur ajouté' : 'No suppliers added'} text={lang === 'fr' ? 'Ajoutez un fournisseur validé ; les secrets d’intégration restent hors de la base de données.' : 'Add a vetted supplier; integration secrets stay outside the database.'} action={<Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setSupplierOpen(blankSupplier())}>{lang === 'fr' ? 'Ajouter un fournisseur' : 'Add supplier'}</Btn>} />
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
                      <thead><tr><th>{lang === 'fr' ? 'Commande / destination' : 'Order / destination'}</th><th>{lang === 'fr' ? 'Fournisseur' : 'Supplier'}</th><th>{lang === 'fr' ? 'Articles' : 'Items'}</th><th>{lang === 'fr' ? 'Statut' : 'Status'}</th><th>{lang === 'fr' ? 'Suivi' : 'Tracking'}</th><th><span className="sr-only">{lang === 'fr' ? 'Actions' : 'Actions'}</span></th></tr></thead>
                      <tbody>
                        {(data.fulfillments || []).map((f: any) => (
                          <tr key={f.id}>
                            <td><span className="cell-main">{f.orders?.order_number || '#' + String(f.order_id).slice(0, 8).toUpperCase()}</span><span className="cell-sub">{f.orders?.shipping_country || '—'} · {fmtDate(f.created_at, lang)}</span></td>
                            <td>{f.suppliers?.name || (lang === 'fr' ? 'Fournisseur' : 'Supplier')}</td>
                            <td style={{ maxWidth: 240 }}>{(f.items_snapshot || []).map((x: any) => `${x.title} ×${x.quantity}`).join(', ') || '—'}</td>
                            <td><Chip tone={statusChipClass(f.status) as any}>{statusLabel(f.status, lang)}</Chip></td>
                            <td>{f.tracking_url ? <a href={f.tracking_url} target="_blank" rel="noreferrer" className="adm-link-btn">{f.tracking_number || (lang === 'fr' ? 'Suivre le colis' : 'Track shipment')}</a> : f.tracking_number || '—'}</td>
                            <td>
                              <button type="button" className="adm-link-btn" onClick={() => setFulfillmentEdit({ id: f.id, status: f.status, supplier_order_ref: f.supplier_order_ref || '', tracking_number: f.tracking_number || '', tracking_url: f.tracking_url || '', last_error: f.last_error || '', orderNumber: f.orders?.order_number || '', supplierName: f.suppliers?.name || '' })}>{lang === 'fr' ? 'Mettre à jour' : 'Update'}</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.fulfillments?.length && (
                      <Empty icon={<Truck size={20} />} title={lang === 'fr' ? 'Aucune tâche fournisseur pour l’instant' : 'No supplier jobs yet'} text={lang === 'fr' ? 'Les commandes physiques payées et vérifiées seront mises en file ici.' : 'Verified paid physical orders will be queued here.'} />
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
                  {!data.shippingZones.some((z: any) => z.active) && (
                    <div style={{ marginBottom: 14 }}>
                      <Alert kind="warn">{lang === 'fr'
                        ? 'Aucune règle active : l’express ne peut chiffrer aucune destination et les produits physiques ne pourront pas être réglés. Ajoutez au moins une zone (monde entier) avec un tarif.'
                        : 'No active rule: express cannot quote any destination and physical products cannot be paid. Add at least one worldwide zone with a rate.'}</Alert>
                    </div>
                  )}
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead><tr><th>{lang === 'fr' ? 'Zone' : 'Zone'}</th><th>{lang === 'fr' ? 'Fournisseur' : 'Supplier'}</th><th>{lang === 'fr' ? 'Pays' : 'Countries'}</th><th className="cell-num">{lang === 'fr' ? 'Tarif' : 'Rate'}</th><th>{lang === 'fr' ? 'Livraison' : 'Delivery'}</th><th>{lang === 'fr' ? 'Statut' : 'Status'}</th><th><span className="sr-only">{lang === 'fr' ? 'Actions' : 'Actions'}</span></th></tr></thead>
                      <tbody>
                        {data.shippingZones.map((z: any) => (
                          <tr key={z.id}>
                            <td><span className="cell-main">{z.name}</span></td>
                            <td>{data.suppliers.find((s: any) => s.id === z.supplier_id)?.name || (lang === 'fr' ? 'Fournisseur inconnu' : 'Unknown supplier')}</td>
                            <td title={(z.country_codes || []).join(', ')}>{describeCountries(z.country_codes, lang)}</td>
                            <td className="cell-num">
                              {formatMoney(z.amount_minor, z.base_currency)}
                              {Number(z.price_per_kg_minor || 0) > 0 ? <span className="cell-sub">{lang === 'fr' ? '+' : '+'}{formatMoney(z.price_per_kg_minor, z.base_currency)}{lang === 'fr' ? ` / ${Number(z.billing_step_grams || 1000) === 1000 ? 'kg' : `${z.billing_step_grams} g`}` : ` / ${Number(z.billing_step_grams || 1000) === 1000 ? 'kg' : `${z.billing_step_grams} g`}`}</span> : null}
                              {z.free_shipping_threshold_minor ? <span className="cell-sub">{lang === 'fr' ? `Gratuit dès ${formatMoney(z.free_shipping_threshold_minor, z.base_currency)}` : `Free from ${formatMoney(z.free_shipping_threshold_minor, z.base_currency)}`}</span> : null}
                            </td>
                            <td>{lang === 'fr' ? `${z.min_delivery_days}–${z.max_delivery_days} jours` : `${z.min_delivery_days}–${z.max_delivery_days} days`}</td>
                            <td><Chip tone={z.active ? 'ok' : 'muted'}>{z.active ? (lang === 'fr' ? 'Active' : 'Active') : (lang === 'fr' ? 'Brouillon' : 'Draft')}</Chip></td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => setZoneOpen({
                                  id: z.id, name: z.name || '', supplier_id: z.supplier_id || '',
                                  country_codes: (z.country_codes || []).join(', '),
                                  amount: minorToMajor(z.amount_minor, z.base_currency).toFixed(2),
                                  price_per_kg: Number(z.price_per_kg_minor || 0) > 0 ? minorToMajor(z.price_per_kg_minor, z.base_currency).toFixed(2) : '',
                                  billing_step_grams: String(z.billing_step_grams ?? 1000),
                                  free_shipping_threshold: z.free_shipping_threshold_minor ? minorToMajor(z.free_shipping_threshold_minor, z.base_currency).toFixed(2) : '',
                                  min_delivery_days: String(z.min_delivery_days ?? 0), max_delivery_days: String(z.max_delivery_days ?? 0), active: z.active !== false,
                                })}>{lang === 'fr' ? 'Modifier' : 'Edit'}</button>
                                <button type="button" className="adm-link-btn danger" onClick={() => void removeShippingZone(z)}>{lang === 'fr' ? 'Retirer' : 'Remove'}</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.shippingZones.length && (
                      <Empty icon={<PackageCheck size={20} />} title={lang === 'fr' ? 'Aucune zone de livraison configurée' : 'No shipping zones configured'} text={lang === 'fr' ? 'Ajoutez un fournisseur et une zone de destination avant d’accepter des commandes physiques.' : 'Add a supplier and destination zone before accepting physical orders.'} />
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
            lang={lang}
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
            lang={lang}
            product={catalogFor}
            onClose={() => setCatalogFor(null)}
            onChanged={() => void load()}
          />
        )}

        {orderDetail && (
          <OrderDetailModal
            lang={lang}
            order={orderDetail}
            onClose={() => setOrderDetail(null)}
            onUpdated={() => void load()}
          />
        )}

        {couponOpen && (
          <CouponModal
            lang={lang}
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
            lang={lang}
            form={fulfillmentEdit}
            setForm={setFulfillmentEdit}
            busy={busy}
            onClose={() => setFulfillmentEdit(null)}
            onSave={(e) => { e.preventDefault(); void saveFulfillment(fulfillmentEdit); }}
          />
        )}

        {zoneOpen && (
          <ZoneModal
            lang={lang}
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
            lang={lang}
            form={supplierOpen}
            setForm={setSupplierOpen}
            busy={busy}
            onClose={() => setSupplierOpen(null)}
            onSave={(e) => { e.preventDefault(); void saveSupplier(supplierOpen); }}
          />
        )}

        {categoryOpen && (
          <CategoriesPanel
            lang={lang}
            categories={data.categories}
            onClose={() => setCategoryOpen(false)}
            onSave={saveCategory}
            onDelete={deleteCategory}
          />
        )}

        {auditOpen && <AuditPanel lang={lang} rows={data.audit || []} onClose={() => setAuditOpen(false)} />}

        {confirmState && (
          <ConfirmDialog
            options={{
              ...confirmState,
              cancelLabel: confirmState.cancelLabel || (lang === 'fr' ? 'Annuler' : 'Cancel'),
              confirmLabel: confirmState.confirmLabel || (lang === 'fr' ? 'Confirmer' : 'Confirm'),
            }}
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
  const fr = lang === 'fr';
  const checklist: Array<{ ok: boolean; title: string; text: string; action?: { label: string; fn: () => void } }> = [
    {
      ok: stats.products > 0,
      title: stats.products ? (fr ? 'Catalogue renseigné' : 'Catalogue populated') : (fr ? 'Ajoutez votre premier produit' : 'Add your first product'),
      text: stats.products
        ? (fr ? `${stats.publishedProducts} article${stats.publishedProducts === 1 ? '' : 's'} publié${stats.publishedProducts === 1 ? '' : 's'}.` : `${stats.publishedProducts} item${stats.publishedProducts === 1 ? '' : 's'} published.`)
        : (fr ? 'La boutique reste vide tant que des produits ne sont pas publiés.' : 'The storefront stays empty until products are published.'),
      action: !stats.products ? { label: fr ? 'Ajouter' : 'Add', fn: onAddProduct } : undefined,
    },
    {
      ok: activeSuppliers > 0,
      title: fr ? 'Fournisseur d’expédition actif' : 'Active fulfilment supplier',
      text: activeSuppliers > 0 ? (fr ? 'Les commandes physiques peuvent être routées.' : 'Physical orders can be routed.') : (fr ? 'Requis avant de publier des produits physiques.' : 'Required before publishing physical products.'),
      action: activeSuppliers === 0 ? { label: fr ? 'Fournisseurs' : 'Suppliers', fn: () => onGo('suppliers') } : undefined,
    },
    {
      ok: stats.activeZones > 0,
      title: stats.activeZones > 0 ? (fr ? 'Règles de livraison actives' : 'Shipping rules active') : (fr ? 'Aucune règle de livraison active' : 'No active shipping rule'),
      text: stats.activeZones > 0
        ? (fr ? `${stats.activeZones} règle${stats.activeZones === 1 ? '' : 's'} chiffre${stats.activeZones === 1 ? '' : 'nt'} l’express.` : `${stats.activeZones} rule${stats.activeZones === 1 ? '' : 's'} price express delivery.`)
        : (fr ? 'Sans règle active, les produits physiques ne peuvent pas être réglés.' : 'Without an active rule, physical products cannot be paid.'),
      action: stats.activeZones === 0 ? { label: fr ? 'Zones' : 'Zones', fn: () => onGo('shipping') } : undefined,
    },
    {
      ok: paidAny,
      title: fr ? 'Paiements confirmés' : 'Payments confirmed',
      text: paidAny ? (fr ? 'Le webhook Stripe diffuse les commandes payées.' : 'Stripe webhook is delivering paid orders.') : (fr ? 'Configurez les clés Stripe et le webhook signé.' : 'Configure Stripe keys and the signed webhook.'),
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

      <SectionNav
        ariaLabel={fr ? 'Blocs de l’aperçu' : 'Overview blocks'}
        label={fr ? 'Aller à' : 'Jump to'}
        items={[
          { id: 'ov-orders', label: fr ? 'Commandes récentes' : 'Recent orders', hint: data.orders.length },
          { id: 'ov-checklist', label: fr ? 'Checklist de préparation' : 'Readiness checklist', hint: checklist.filter((item) => !item.ok).length || null, tone: checklist.some((item) => !item.ok) ? 'warn' : 'default' },
          { id: 'ov-pulse', label: fr ? 'Pouls opérationnel' : 'Operational pulse', hint: stats.newMessages > 0 ? stats.newMessages : null },
          { id: 'ov-payments', label: fr ? 'Intégration des paiements' : 'Payment integration', hint: paidAny ? '✓' : null },
        ]}
      />

      <div className="adm-stats">
        <div className="adm-stat">
          <div className="adm-stat-top">{fr ? 'Revenus payés (30 j)' : 'Paid revenue (30d)'} <TrendingUp size={16} aria-hidden="true" /></div>
          <strong>{formatMoney(stats.revenue30BaseMinor, baseCurrency)}</strong>
          <span>{fr ? 'paiements confirmés, devise de référence' : 'confirmed payments, base currency'}</span>
        </div>
        <div className="adm-stat">
          <div className="adm-stat-top">{fr ? 'Commandes payées' : 'Paid orders'} <ClipboardList size={16} aria-hidden="true" /></div>
          <strong>{stats.paidOrders}</strong>
          <span>{fr ? `sur ${stats.orders} commande${stats.orders === 1 ? '' : 's'} au total` : `of ${stats.orders} order${stats.orders === 1 ? '' : 's'} total`}</span>
        </div>
        <div className="adm-stat">
          <div className="adm-stat-top">{fr ? 'Produits' : 'Products'} <Package size={16} aria-hidden="true" /></div>
          <strong>{stats.products}</strong>
          <span>{fr ? `${stats.publishedProducts} publiés` : `${stats.publishedProducts} published`}</span>
        </div>
        <div className="adm-stat">
          <div className="adm-stat-top">{fr ? 'Clients' : 'Customers'} <Users size={16} aria-hidden="true" /></div>
          <strong>{stats.customers}</strong>
          <span>{fr ? 'profils enregistrés' : 'registered profiles'}</span>
        </div>
      </div>

      <div className="adm-grid-main">
        <section className="adm-card adm-anchor-target" id="ov-orders">
          <div className="adm-card-head">
            <div><h2>{fr ? 'Commandes récentes' : 'Recent orders'}</h2><p>{fr ? 'Dernières activités de paiement.' : 'The latest checkout activity.'}</p></div>
            <button type="button" className="adm-link-btn" onClick={() => onGo('orders')}>{fr ? 'Toutes les commandes' : 'All orders'} <ArrowRight size={14} aria-hidden="true" /></button>
          </div>
          <div className="adm-card-section is-scroll-tall">
            {data.orders.slice(0, 6).length ? (
              data.orders.slice(0, 6).map((o) => (
                <button key={o.id} type="button" className="adm-recent-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => onOpenOrder(o)}>
                  <div>
                    <b>{o.order_number || '#' + o.id.slice(0, 8).toUpperCase()}</b>
                    <span>{fmtDate(o.created_at, lang, true)}{o.customer_email ? ` · ${o.customer_email}` : ''}</span>
                  </div>
                  <Chip tone={statusChipClass(o.payment_status) as any}>{statusLabel(o.payment_status, lang)}</Chip>
                  <strong>{formatMoney(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency)}</strong>
                </button>
              ))
            ) : (
              <Empty icon={<ClipboardList size={20} />} title={fr ? 'Aucune commande pour l’instant' : 'No orders yet'} text={fr ? 'Les achats confirmés apparaîtront ici.' : 'Confirmed purchases will appear here.'} />
            )}
          </div>
        </section>

        <section className="adm-card adm-anchor-target" id="ov-checklist">
          <div className="adm-card-head">
            <div><h2>{fr ? 'Checklist de préparation' : 'Readiness checklist'}</h2><p>{fr ? 'Points clés avant de recevoir des commandes en direct.' : 'Key items before taking live orders.'}</p></div>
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
        <section className="adm-card adm-anchor-target" id="ov-pulse">
          <div className="adm-card-head"><div><h2>{fr ? 'Pouls opérationnel' : 'Operational pulse'}</h2><p>{fr ? 'État en direct des messages, fournisseurs et livraisons.' : 'Live status across messages, suppliers and shipping.'}</p></div></div>
          <div className="adm-card-section">
            <dl className="adm-kv">
              <dt>{fr ? 'Nouveaux messages' : 'New messages'}</dt>
              <dd>
                {stats.newMessages > 0 ? <Chip tone="brand">{fr ? `${stats.newMessages} en attente de réponse` : `${stats.newMessages} awaiting reply`}</Chip> : <span style={{ color: 'var(--adm-ink-3)' }}>{fr ? 'Aucun, la boîte est vide' : 'None, inbox is clear'}</span>}
                {requests.length > 0 && <button type="button" className="adm-link-btn" style={{ marginLeft: 10 }} onClick={() => onGo('messages')}>{fr ? 'Ouvrir la boîte' : 'Open inbox'} <ChevronRight size={13} aria-hidden="true" /></button>}
              </dd>
              <dt>{fr ? 'File de préparation' : 'Fulfilment queue'}</dt>
              <dd>{stats.pendingFulfilment > 0 ? <Chip tone="warn">{fr ? `${stats.pendingFulfilment} commande${stats.pendingFulfilment === 1 ? '' : 's'} payée${stats.pendingFulfilment === 1 ? '' : 's'} en attente` : `${stats.pendingFulfilment} paid order${stats.pendingFulfilment === 1 ? '' : 's'} waiting`}</Chip> : <span style={{ color: 'var(--adm-ink-3)' }}>{fr ? 'Aucune commande payée en attente de transmission fournisseur' : 'No paid orders awaiting supplier hand-off'}</span>}</dd>
              <dt>{fr ? 'Fournisseurs' : 'Suppliers'}</dt>
              <dd>{fr ? `${stats.activeSuppliers} actifs / ${data.suppliers.length} au total` : `${stats.activeSuppliers} active / ${data.suppliers.length} total`}</dd>
              <dt>{fr ? 'Zones de livraison' : 'Shipping zones'}</dt>
              <dd>{fr ? `${stats.activeZones} actives / ${data.shippingZones.length} au total` : `${stats.activeZones} active / ${data.shippingZones.length} total`}</dd>
              <dt>{fr ? 'Devise comptable' : 'Accounting currency'}</dt>
              <dd>{baseCurrency}</dd>
            </dl>
          </div>
        </section>

        <section className="adm-card adm-anchor-target" id="ov-payments">
          <div className="adm-card-head">
            <div><h2>{fr ? 'Intégration des paiements' : 'Payment integration'}</h2><p>{fr ? 'Le paiement reste sécurisé tant que les clés en direct ne sont pas configurées.' : 'Checkout remains safe until live keys are configured.'}</p></div>
            <Globe2 size={18} aria-hidden="true" style={{ color: '#89769b' }} />
          </div>
          <div className="adm-card-section">
            <p style={{ fontSize: 13, color: 'var(--adm-ink-2)', lineHeight: 1.6, marginBottom: 12 }}>
              {fr
                ? 'Les clés Stripe et le webhook signé sont configurés dans les variables d’environnement Vercel. Les commandes ne sont marquées payées que lorsque le webhook vérifié confirme le paiement.'
                : 'Stripe keys and the signed webhook are configured in Vercel environment variables. Orders are marked paid only when the verified webhook confirms payment.'}
            </p>
            {dirty && <Alert kind="warn">{fr ? 'Vous avez des réglages non enregistrés.' : 'You have unsaved store settings.'}</Alert>}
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
  lang,
  orders,
  busy,
  onUpdate,
  onOpen,
}: {
  lang: AdminLang;
  orders: OrderRow[];
  busy: boolean;
  onUpdate: (id: string, changes: Record<string, unknown>) => Promise<void>;
  onOpen: (o: OrderRow) => void;
}) {
  const fr = lang === 'fr';
  const { toast } = useAdmin();
  const [status, setStatus] = useState<'all' | 'awaiting' | 'paid' | 'unpaid' | 'cancelled' | 'refunded'>('all');
  const [q, setQ] = useState('');

  /** One-click copy of the whole delivery block, ready for the supplier's order form. */
  const copyDelivery = useCallback(async (order: OrderRow) => {
    const address = (order.shipping_address ?? order.billing_address ?? null) as Record<string, string | null> | null;
    if (!address) {
      toast('error', fr ? 'Aucune adresse enregistrée sur cette commande.' : 'No address stored on this order.');
      return;
    }
    const block = [
      address.full_name,
      address.company,
      address.line1,
      address.line2,
      [address.postal_code, address.city].filter(Boolean).join(' '),
      address.region,
      String(address.country ?? order.shipping_country ?? '').toUpperCase(),
      address.phone ? `Tél : ${address.phone}` : '',
      order.customer_email ? `E-mail : ${order.customer_email}` : '',
      order.order_number ? `Réf. commande : ${order.order_number}` : '',
    ].filter((line) => Boolean(line && String(line).trim())).join('\n');
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(block);
      else {
        const area = document.createElement('textarea');
        area.value = block;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      toast('success', fr ? 'Adresse de livraison copiée.' : 'Shipping address copied.');
    } catch {
      toast('error', fr ? 'Copie impossible : ouvrez la commande pour sélectionner l’adresse.' : 'Copy failed: open the order to select the address.');
    }
  }, [fr, toast]);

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
      const address = (o.shipping_address ?? null) as Record<string, string | null> | null;
      const haystack = [
        o.order_number || '',
        o.customer_email || '',
        o.shipping_country || '',
        address?.full_name || '',
        address?.city || '',
        address?.line1 || '',
        o.id,
      ].join(' ');
      return haystack.toLowerCase().includes(term);
    });
  }, [orders, status, q]);

  const segments: Array<[typeof status, string, number]> = [
    ['all', fr ? 'Tous' : 'All', counts.all],
    ['awaiting', fr ? 'À préparer' : 'To fulfil', counts.awaiting],
    ['paid', fr ? 'Payées' : 'Paid', counts.paid],
    ['unpaid', fr ? 'Impayées' : 'Unpaid', counts.unpaid],
    ['refunded', fr ? 'Remboursées' : 'Refunded', counts.refunded],
    ['cancelled', fr ? 'Annulées' : 'Cancelled', counts.cancelled],
  ];

  return (
    <>
      <div className="adm-toolbar">
        <div className="adm-segment" role="group" aria-label={fr ? 'Filtrer les commandes par statut' : 'Filter orders by status'}>
          {segments.map(([value, label, count]) => (
            <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>
              {label} <span className="n">{count}</span>
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: 'var(--adm-panel)', borderRadius: 9, padding: '0 11px', height: 38, flex: '1 1 200px', maxWidth: 320 }}>
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">{fr ? 'Rechercher des commandes' : 'Search orders'}</span>
          <input placeholder={fr ? 'Numéro de commande, e-mail, pays…' : 'Order number, email, country…'} value={q} onChange={(e) => setQ(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
        </label>
        <span className="adm-count-label">{fr ? `${filtered.length} sur ${orders.length}` : `${filtered.length} of ${orders.length}`}</span>
      </div>
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr><th>{fr ? 'Commande' : 'Order'}</th><th>{fr ? 'Date' : 'Date'}</th><th className="cell-num">{fr ? 'Montant' : 'Amount'}</th><th>{fr ? 'Livré à' : 'Ship to'}</th><th>{fr ? 'Paiement' : 'Payment'}</th><th>{fr ? 'Préparation' : 'Fulfilment'}</th><th>{fr ? 'Statut' : 'Status'}</th><th><span className="sr-only">{fr ? 'Ouvrir' : 'Open'}</span></th></tr>
          </thead>
          <tbody>
            {filtered.map((o) => (
              <tr key={o.id}>
                <td>
                  <span className="cell-main">{o.order_number || '#' + o.id.slice(0, 8).toUpperCase()}</span>
                  <span className="cell-sub">{o.customer_email || '—'}{o.locale ? ` · ${o.locale.toUpperCase()}` : ''}</span>
                </td>
                <td>{fmtDate(o.created_at, lang, true)}</td>
                <td className="cell-num">{formatMoney(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency)}</td>
                <td>
                  {(() => {
                    const address = (o.shipping_address ?? null) as Record<string, string | null> | null;
                    const place = [address?.city, String(address?.country ?? o.shipping_country ?? '').toUpperCase()].filter(Boolean).join(', ');
                    return (
                      <>
                        <span className="cell-main" style={{ fontWeight: 500 }}>{place || '—'}</span>
                        {address?.full_name ? (
                          <span className="cell-sub">
                            {address.full_name}
                            {address.phone ? ` · ${address.phone}` : ''}
                          </span>
                        ) : null}
                        {address ? (
                          <button
                            type="button"
                            className="adm-link-btn"
                            onClick={() => void copyDelivery(o)}
                            style={{ marginTop: 2 }}
                          >
                            {fr ? 'Copier l’adresse' : 'Copy address'}
                          </button>
                        ) : null}
                        {Number(o.shipping_total_minor) ? <span className="cell-sub">{formatMoney(o.shipping_total_minor ?? 0, o.base_currency)} {fr ? 'frais de port' : 'shipping'}</span> : null}
                      </>
                    );
                  })()}
                </td>
                <td><Chip tone={statusChipClass(o.payment_status) as any}>{statusLabel(o.payment_status, lang)}</Chip></td>
                <td>
                  <select
                    className="select select-sm"
                    aria-label={fr ? `Statut de préparation de la commande ${o.order_number || o.id.slice(0, 8)}` : `Fulfilment status for order ${o.order_number || o.id.slice(0, 8)}`}
                    value={o.fulfillment_status}
                    onChange={(e) => void onUpdate(o.id, { fulfillmentStatus: e.target.value })}
                    disabled={busy}
                  >
                    {FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
                  </select>
                </td>
                <td>
                  <select
                    className="select select-sm"
                    aria-label={fr ? `Statut de la commande ${o.order_number || o.id.slice(0, 8)}` : `Order status for order ${o.order_number || o.id.slice(0, 8)}`}
                    value={o.status}
                    onChange={(e) => void onUpdate(o.id, { status: e.target.value })}
                    disabled={busy}
                  >
                    {ORDER_STATUSES.filter((s) => s !== 'paid' || o.payment_status === 'paid').map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
                  </select>
                </td>
                <td><button type="button" className="adm-link-btn" onClick={() => onOpen(o)}>{fr ? 'Ouvrir' : 'Open'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <Empty
            icon={<ClipboardList size={20} />}
            title={orders.length ? (fr ? 'Aucune commande ne correspond à ces filtres' : 'No orders match these filters') : (fr ? 'Aucune commande enregistrée' : 'No orders recorded')}
            text={orders.length ? (fr ? 'Essayez un autre statut ou effacez la recherche.' : 'Try another status or clear the search.') : (fr ? 'Les commandes apparaîtront après la configuration du webhook de paiement vérifié.' : 'Orders will appear after the verified checkout webhook is configured.')}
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
              <div className="adm-mfa-qr"><img src={totp.qr} alt={lang === 'fr' ? 'Code QR d’enrollment de l’authentificateur' : 'Authenticator enrollment QR code'} /></div>
              <b style={{ display: 'block', fontSize: 16 }}>{lang === 'fr' ? 'Scannez ce code QR' : 'Scan this QR code'}</b>
              <p style={{ fontSize: 13, color: 'var(--adm-ink-2)', margin: '6px 0 4px' }}>{lang === 'fr' ? 'Ajoutez-le à une application d’authentification, puis saisissez le code à six chiffres ci-dessous.' : 'Add it to an authenticator app, then enter the six-digit code below.'}</p>
              <div className="adm-secret"><span>{lang === 'fr' ? 'Clé de configuration manuelle' : 'Manual setup key'}</span><code>{totp.secret}</code></div>
            </>
          )}
          {!totp?.qr && (
            <>
              <div className="adm-login-lock" style={{ margin: '0 auto 12px' }}><ShieldCheck size={22} /></div>
              <b style={{ display: 'block', fontSize: 16 }}>{lang === 'fr' ? 'Authentificateur vérifié' : 'Authenticator verified'}</b>
              <p style={{ fontSize: 13, color: 'var(--adm-ink-2)', margin: '6px 0 0' }}>{lang === 'fr' ? 'Votre session est protégée par une vérification multi-facteurs.' : 'Your session is protected with multi-factor verification.'}</p>
            </>
          )}
          {totp?.qr && (
            <form onSubmit={onVerify} style={{ display: 'grid', gap: 10, marginTop: 14, maxWidth: 260, marginLeft: 'auto', marginRight: 'auto' }}>
              <label htmlFor="sec-otp" className="sr-only">{lang === 'fr' ? 'Code à six chiffres' : 'Six-digit code'}</label>
              <input id="sec-otp" className="adm-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} required placeholder="000 000" value={otp} onChange={(e) => setOtp(e.target.value)} />
              <Btn type="submit" variant="primary" loading={busy} icon={!busy ? <ArrowRight size={15} aria-hidden="true" /> : undefined}>{busy ? (lang === 'fr' ? 'Vérification…' : 'Verifying…') : (lang === 'fr' ? 'Vérifier et continuer' : 'Verify and continue')}</Btn>
            </form>
          )}
        </section>
        <section className="adm-card">
          <div className="adm-card-head"><div><h2>{lang === 'fr' ? 'Détails de la session' : 'Session details'}</h2><p>{lang === 'fr' ? 'Ce que contient actuellement cet espace de travail.' : 'What this workspace currently holds.'}</p></div></div>
          <div className="adm-card-section">
            <dl className="adm-kv">
              <dt>{lang === 'fr' ? 'Administrateur' : 'Administrator'}</dt><dd>{data.admin?.email || '—'}</dd>
              <dt>{lang === 'fr' ? 'Vérification en deux étapes' : 'Two-step verification'}</dt><dd>{totp?.qr ? (lang === 'fr' ? 'Inscription en attente' : 'Enrollment pending') : (lang === 'fr' ? 'Vérifié (TOTP)' : 'Verified (TOTP)')}</dd>
              <dt>{lang === 'fr' ? 'Entrées d’audit récentes' : 'Recent audit entries'}</dt><dd>{(data.audit || []).length}</dd>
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
