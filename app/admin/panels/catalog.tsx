'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Plus, Save, Trash2, Upload } from 'lucide-react';
import { formatMoney, majorToMinor } from '../../../lib/money';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import type { ProductRow, Row } from '../types';
import { Alert, Btn, Chip, Empty, Modal } from '../ui';

type DnaPriceRow = {
  variantId: string;
  tld: string;
  available: boolean;
  costRegisterMinor: number | null;
  costRenewMinor: number | null;
  currentMinor: number | null;
  currentRenewMinor: number | null;
  proposedMinor: number | null;
  proposedRenewMinor: number | null;
  needsDocuments: boolean;
  featured: boolean;
  unchanged: boolean;
};

type NewTier = { min_quantity: string; max_quantity: string; unit_price: string; variant_id: string };
type NewVariant = { name_en: string; name_fr: string; sku: string; price_override: string };
type NewFile = { title: string; storage_path: string; variant_id: string; access_days: string; max_downloads: string; version: string };

const EMPTY_TIER: NewTier = { min_quantity: '', max_quantity: '', unit_price: '', variant_id: '' };
const EMPTY_VARIANT: NewVariant = { name_en: '', name_fr: '', sku: '', price_override: '' };
const EMPTY_FILE: NewFile = { title: '', storage_path: '', variant_id: '', access_days: '', max_downloads: '', version: 'v1' };

export function CatalogPanel({
  lang,
  product,
  onClose,
  onChanged,
}: {
  lang: AdminLang;
  product: ProductRow;
  onClose: () => void;
  onChanged: () => void;
}) {
  const fr = lang === 'fr';
  const { api, toast, uploadFile } = useAdmin();
  const currency = product.base_currency || 'USD';
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [variants, setVariants] = useState<Row[]>([]);
  const [tiers, setTiers] = useState<Row[]>([]);
  const [files, setFiles] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [newTier, setNewTier] = useState<NewTier>(EMPTY_TIER);
  const [newVariant, setNewVariant] = useState<NewVariant>(EMPTY_VARIANT);
  const [newFile, setNewFile] = useState<NewFile>(EMPTY_FILE);
  const [dirtyTiers, setDirtyTiers] = useState(false);
  /* Grille des extensions : prix de vente calculés à partir du tarif revendeur DNA. */
  const isDomainGrid = product.slug === 'nom-de-domaine';
  const [priceRows, setPriceRows] = useState<DnaPriceRow[] | null>(null);
  const [priceMargin, setPriceMargin] = useState<number | null>(null);
  const [priceBusy, setPriceBusy] = useState(false);
  /* Dernière synchronisation du catalogue : ce que la grille annonce, ce qui est écrit en base. */
  /* Domaines vendus : ce qui approche de l'échéance, lu en base (aucun appel payant). */
  const [renewals, setRenewals] = useState<Array<{
    domain: string;
    state: string;
    status: string | null;
    expiresAt: string | null;
    days: number | null;
    renewalMode: string | null;
    orderNumber: string | null;
    customer: string | null;
  }>>([]);
  const [renewalHistory, setRenewalHistory] = useState<Array<{
    domain: string;
    termEnd: string | null;
    amountMinor: number | null;
    currency: string | null;
    status: string;
    attempt: number;
    error: string | null;
    invoiceUrl: string | null;
    updatedAt: string;
  }>>([]);
  /* Diagnostic Stripe : clé, webhook, portail, état du renouvellement. */
  const [stripeStatus, setStripeStatus] = useState<null | {
    ok: boolean;
    key: { present: boolean; mode: string; valid: boolean; livemode: boolean | null; error: string | null };
    publishable: { present: boolean; mode: string };
    webhook: {
      secretConfigured: boolean;
      expectedUrl: string | null;
      found: boolean;
      url: string | null;
      missingEvents: string[];
      error: string | null;
      lastEvent: { type: string; receivedAt: string } | null;
    };
    portal: { configured: boolean; error: string | null };
    renewal: { autopilot: boolean; customers?: number; cards?: number; registeredDomains?: number; autoRenewDomains?: number; dueSoon?: number };
  }>(null);
  const [stripeBusy, setStripeBusy] = useState(false);
  const [stripeError, setStripeError] = useState('');
  const [syncInfo, setSyncInfo] = useState<{
    ok?: boolean;
    detail?: string | null;
    created?: number;
    updated?: number;
    dropped?: number;
    catalogueTotal?: number | null;
    catalogueReturned?: number;
    activeVariants?: number | null;
    excludedNoPrice?: number;
    excludedNoYear?: number;
    excludedUnsupported?: number;
    writeErrors?: string[];
  } | null>(null);
  const [priceError, setPriceError] = useState('');

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const r = await fetch(`/api/admin/catalog?productId=${product.id}`, { cache: 'no-store' });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error || (fr ? 'Impossible de charger le catalogue du produit.' : 'Could not load the product catalogue.'));
      setVariants(b.variants || []);
      setTiers(b.tiers || []);
      setFiles(b.files || []);
      setDirtyTiers(false);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : (fr ? 'Impossible de charger le catalogue du produit.' : 'Could not load the product catalogue.'));
    } finally {
      setLoading(false);
    }
  }, [product.id, fr]);

  const loadPrices = useCallback(async () => {
    setPriceBusy(true);
    setPriceError('');
    try {
      const res = await api('/api/admin/domains/prices', 'GET');
      setPriceRows(Array.isArray(res.rows) ? res.rows : []);
      setRenewals(Array.isArray(res.renewals) ? res.renewals : []);
      if (res.lastSync && typeof res.lastSync === 'object') setSyncInfo(res.lastSync as typeof syncInfo);
      setPriceMargin(Number(res.marginPercent ?? 0));
    } catch (e) {
      setPriceError(e instanceof Error ? e.message : (fr ? 'Grille revendeur indisponible.' : 'Reseller grid unavailable.'));
    } finally {
      setPriceBusy(false);
    }
  }, [api, fr]);

  /* Rejoue une synchronisation complète : c'est le bouton qui rattrape une grille incomplète
     (« 368 extensions au lieu de 731 ») sans passer par une URL à la main. */
  const syncCatalogue = useCallback(async () => {
    setPriceBusy(true);
    setPriceError('');
    try {
      const res = await api('/api/admin/domains/prices?sync=1', 'GET');
      setSyncInfo((res.forced ?? null) as typeof syncInfo);
      setPriceRows(Array.isArray(res.rows) ? res.rows : []);
      setRenewals(Array.isArray(res.renewals) ? res.renewals : []);
      setRenewalHistory(Array.isArray(res.renewalHistory) ? res.renewalHistory : []);
      if (res.forced?.ok === false) {
        toast('error', res.forced.detail || (fr ? 'Synchronisation incomplète.' : 'Sync incomplete.'));
      } else {
        toast('success', fr
          ? `Catalogue synchronisé : ${res.forced?.activeVariants ?? 0} extension(s) vendables.`
          : `Catalogue synced: ${res.forced?.activeVariants ?? 0} sellable extension(s).`);
      }
      await loadCatalog();
      onChanged();
    } catch (e) {
      setPriceError(e instanceof Error ? e.message : (fr ? 'Synchronisation impossible.' : 'Could not sync.'));
    } finally {
      setPriceBusy(false);
    }
  }, [api, fr, loadCatalog, onChanged, toast]);

  /* Coche une extension dans la sélection vérifiée par la recherche. DNA plafonne un lot à
     30 noms : au-delà, le serveur refuse et le message le dit. */
  const toggleFeatured = useCallback(async (row: DnaPriceRow) => {
    try {
      await api('/api/admin/domains/featured', 'POST', { variantId: row.variantId, featured: row.featured !== true });
      setPriceRows((rows) => (rows ?? []).map((entry) => (entry.variantId === row.variantId ? { ...entry, featured: row.featured !== true } : entry)));
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible de modifier la sélection.' : 'Could not change the selection.'));
    }
  }, [api, fr, toast]);

  const checkStripe = useCallback(async () => {
    setStripeBusy(true);
    setStripeError('');
    try {
      const res = await api('/api/admin/stripe/status', 'GET');
      setStripeStatus(res);
    } catch (e) {
      setStripeError(e instanceof Error ? e.message : (fr ? 'Diagnostic Stripe indisponible.' : 'Stripe check unavailable.'));
    } finally {
      setStripeBusy(false);
    }
  }, [api, fr]);

  const applyPrices = useCallback(async () => {
    setPriceBusy(true);
    setPriceError('');
    try {
      const res = await api('/api/admin/domains/prices', 'POST', {});
      toast('success', fr ? `${res.updated} extension(s) mises à jour.` : `${res.updated} extension(s) updated.`);
      await loadPrices();
      await loadCatalog();
      onChanged();
    } catch (e) {
      setPriceError(e instanceof Error ? e.message : (fr ? 'Application impossible.' : 'Could not apply.'));
    } finally {
      setPriceBusy(false);
    }
  }, [api, fr, loadCatalog, loadPrices, onChanged, toast]);


  useEffect(() => { void loadCatalog(); }, [loadCatalog]);

  async function addTier() {
    if (!newTier.min_quantity || !newTier.unit_price) return;
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'POST', {
        entity: 'tier',
        product_id: product.id,
        data: {
          variant_id: newTier.variant_id || null,
          min_quantity: Number(newTier.min_quantity),
          max_quantity: newTier.max_quantity === '' ? null : Number(newTier.max_quantity),
          unit_price_minor: majorToMinor(newTier.unit_price, currency),
        },
      });
      setNewTier(EMPTY_TIER);
      toast('success', fr ? 'Palier ajouté.' : 'Volume tier added.');
      await loadCatalog();
      onChanged();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible d’ajouter le palier.' : 'Could not add tier.'));
    } finally {
      setBusy(false);
    }
  }

  async function addVariant() {
    if (!newVariant.name_en || !newVariant.name_fr) return;
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'POST', {
        entity: 'variant',
        product_id: product.id,
        data: {
          name_en: newVariant.name_en,
          name_fr: newVariant.name_fr,
          sku: newVariant.sku || null,
          price_override_minor: newVariant.price_override === '' ? null : majorToMinor(newVariant.price_override, currency),
        },
      });
      setNewVariant(EMPTY_VARIANT);
      toast('success', fr ? 'Variante ajoutée.' : 'Variant added.');
      await loadCatalog();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible d’ajouter la variante.' : 'Could not add variant.'));
    } finally {
      setBusy(false);
    }
  }

  async function addFile() {
    if (!newFile.title || !newFile.storage_path) return;
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'POST', {
        entity: 'file',
        product_id: product.id,
        data: {
          title: newFile.title,
          storage_path: newFile.storage_path,
          variant_id: newFile.variant_id || null,
          version: newFile.version || 'v1',
          access_days: newFile.access_days === '' ? null : Number(newFile.access_days),
          max_downloads: newFile.max_downloads === '' ? null : Number(newFile.max_downloads),
        },
      });
      setNewFile(EMPTY_FILE);
      toast('success', fr ? 'Fichier numérique attaché.' : 'Digital file attached.');
      await loadCatalog();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible de joindre le fichier.' : 'Could not attach file.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(file: File | null) {
    if (!file) return;
    setUploading(true);
    try {
      const stored = await uploadFile(file, product.id);
      setNewFile((f) => ({
        ...f,
        title: f.title || file.name.replace(/\.[^.]+$/, '').slice(0, 160),
        storage_path: stored.path,
      }));
      toast('success', fr
        ? `${file.name} envoyé dans le bac privé product-files.`
        : `Uploaded ${file.name} to the private product-files bucket.`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Échec de l’envoi.' : 'Upload failed.'));
    } finally {
      setUploading(false);
    }
  }

  async function removeItem(entity: 'variant' | 'tier' | 'file', row: Row) {
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'DELETE', { entity, id: row.id });
      toast('success', entity === 'tier'
        ? (fr ? 'Palier retiré.' : 'Tier removed.')
        : entity === 'variant'
          ? (fr ? 'Variante retirée.' : 'Variant removed.')
          : (fr ? 'Fichier détaché.' : 'File detached.'));
      await loadCatalog();
      onChanged();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible de retirer l’élément.' : 'Could not remove item.'));
    } finally {
      setBusy(false);
    }
  }

  function patchTier(id: string, patch: Partial<Row>) {
    setTiers((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    setDirtyTiers(true);
  }

  async function saveTiers() {
    setBusy(true);
    try {
      const payload = tiers.map((t) => ({
        variant_id: t.variant_id || null,
        min_quantity: Number(t.min_quantity),
        max_quantity: t.max_quantity === null || t.max_quantity === '' ? null : Number(t.max_quantity),
        unit_price_minor: Number(t.unit_price_minor),
      }));
      await api('/api/admin/catalog', 'PUT', { mode: 'tiers', productId: product.id, tiers: payload });
      toast('success', fr ? 'Paliers enregistrés.' : 'Volume tiers saved.');
      await loadCatalog();
      onChanged();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible d’enregistrer les paliers.' : 'Could not save tiers.'));
    } finally {
      setBusy(false);
    }
  }

  const variantName = (id: string | null | undefined) => variants.find((v) => v.id === id)?.name_en || (fr ? 'Toutes les variantes' : 'All variants');

  return (
    <Modal
      eyebrow={fr ? 'Variantes · paliers · fichiers' : 'Variants · tiers · files'}
      title={product.title_en}
      desc={`/${product.slug} · ${currency}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          {dirtyTiers && (
            <div className="left">
              <Btn variant="primary" size="sm" icon={<Save size={14} aria-hidden="true" />} loading={busy} onClick={() => void saveTiers()}>{fr ? 'Enregistrer les paliers' : 'Save tier changes'}</Btn>
            </div>
          )}
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>
        </>
      }
    >
      {loadError && <Alert kind="error">{loadError}</Alert>}
      {isDomainGrid && !loading && (
        <div className="adm-card" style={{ marginBottom: 18 }}>
          <div className="adm-card-head">
            <div>
              <h2 style={{ fontSize: 16 }}>{fr ? 'Prix des extensions' : 'Extension prices'}</h2>
              <p>
                {fr
                  ? 'Repris de la liste de prix DomainNameAPI du jour. La marge commerciale se règle dans le panneau DNA (Reseller Settings › Price List), pas ici : le prix du site doit être celui que DNA annonce.'
                  : 'Taken from today’s DomainNameAPI price list. Commercial margin is set in the DNA panel (Reseller Settings › Price List), not here: the site must show the price DNA quotes.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Btn size="sm" variant="secondary" loading={priceBusy} onClick={() => void loadPrices()}>
                {fr ? 'Charger la grille revendeur' : 'Load reseller grid'}
              </Btn>
              <Btn size="sm" variant="primary" loading={priceBusy} onClick={() => void syncCatalogue()}>
                {fr ? 'Synchroniser les extensions' : 'Sync extensions'}
              </Btn>
            </div>
          </div>
          {priceError && <div className="adm-card-section"><Alert kind="error">{priceError}</Alert></div>}
          {syncInfo && (
            <div className="adm-card-section" style={{ paddingTop: 10 }}>
              <Alert kind={syncInfo.ok === false || (syncInfo.writeErrors?.length ?? 0) > 0 ? 'error' : 'success'}>
                {fr
                  ? `${syncInfo.catalogueTotal ?? '—'} extensions annoncées · ${syncInfo.catalogueReturned ?? '—'} reçues · ${syncInfo.activeVariants ?? 0} vendables en base.`
                  : `${syncInfo.catalogueTotal ?? '—'} extensions announced · ${syncInfo.catalogueReturned ?? '—'} received · ${syncInfo.activeVariants ?? 0} sellable in the database.`}
                {(() => {
                  const noPrice = syncInfo.excludedNoPrice ?? 0;
                  const noYear = syncInfo.excludedNoYear ?? 0;
                  const unsupported = syncInfo.excludedUnsupported ?? 0;
                  if (!noPrice && !noYear && !unsupported) return null;
                  return fr
                    ? ` Écartées : ${noPrice} sans prix, ${noYear} sans inscription d'un an, ${unsupported} non prises en charge.`
                    : ` Excluded: ${noPrice} with no price, ${noYear} with no one-year term, ${unsupported} unsupported.`;
                })()}
                {syncInfo.detail ? ` — ${syncInfo.detail}` : ''}
              </Alert>
            </div>
          )}
          {priceRows && priceRows.length > 0 && (
            <div className="adm-card-section" style={{ paddingTop: 8 }}>
              <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 620 }}>
                  <thead>
                    <tr>
                      <th>{fr ? 'Extension' : 'Extension'}</th>
                      <th className="cell-num">{fr ? 'Coût revendeur' : 'Reseller cost'}</th>
                      <th className="cell-num">{fr ? 'Prix actuel' : 'Current price'}</th>
                      <th className="cell-num">{fr ? 'Prix proposé' : 'Proposed price'}</th>
                      <th className="cell-num" title={fr ? 'Extensions vérifiées en une recherche (30 au plus)' : 'Extensions checked in one search (30 max)'}>{fr ? 'Recherche' : 'Search'}</th>
                      <th className="cell-num">{fr ? 'Renouvellement' : 'Renewal'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceRows.map((row) => (
                      <tr key={String(row.variantId)}>
                        <td>
                          <span className="cell-main">{String(row.tld)}</span>
                          {row.needsDocuments ? <span className="cell-sub">{fr ? 'justificatifs possibles' : 'documents possible'}</span> : null}
                        </td>
                        <td className="cell-num">{row.costRegisterMinor == null ? '—' : formatMoney(Number(row.costRegisterMinor), currency)}</td>
                        <td className="cell-num">{row.currentMinor == null ? '—' : formatMoney(Number(row.currentMinor), currency)}</td>
                        <td className="cell-num">
                          <strong>{row.proposedMinor == null ? (fr ? 'extension inconnue' : 'unknown extension') : formatMoney(Number(row.proposedMinor), currency)}</strong>
                        </td>
                        <td className="cell-num">{row.proposedRenewMinor == null ? '—' : formatMoney(Number(row.proposedRenewMinor), currency)}</td>
                        <td className="cell-num">
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={row.featured === true}
                              onChange={() => void toggleFeatured(row)}
                              aria-label={fr ? `Vérifier .${String(row.tld).replace(/^\./, '')} dans la recherche` : `Check .${String(row.tld).replace(/^\./, '')} in search`}
                            />
                          </label>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
                <Btn variant="primary" size="sm" loading={priceBusy} onClick={() => void applyPrices()}>
                  {fr ? 'Appliquer ces prix' : 'Apply these prices'}
                </Btn>
                <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>
                  {priceMargin
                    ? (fr ? `Marge locale : ${priceMargin} %` : `Local margin: ${priceMargin}%`)
                    : (fr ? 'Prix DNA repris tels quels' : 'DNA prices used as-is')}
                </span>
              </div>
            </div>
          )}
          <div className="adm-card-section" style={{ paddingTop: 14, borderTop: '1px solid var(--adm-line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ fontSize: 15 }}>{fr ? 'Paiement et renouvellement (Stripe)' : 'Payment and renewal (Stripe)'}</h3>
                <p style={{ fontSize: 12.5, color: 'var(--adm-ink-3)', margin: '4px 0 0' }}>
                  {fr
                    ? 'Vérifie la clé, le webhook et le portail client, puis dit précisément ce qui manque.'
                    : 'Checks the key, the webhook and the customer portal, then states exactly what is missing.'}
                </p>
              </div>
              <Btn size="sm" variant="secondary" loading={stripeBusy} onClick={() => void checkStripe()}>
                {fr ? 'Vérifier Stripe' : 'Check Stripe'}
              </Btn>
            </div>
            {stripeError && <div style={{ marginTop: 10 }}><Alert kind="error">{stripeError}</Alert></div>}
            {stripeStatus && (
              <div style={{ display: 'grid', gap: 6, marginTop: 12, fontSize: 13 }}>
                {(() => {
                  const s = stripeStatus;
                  const live = s.key.mode === 'live';
                  const rows: Array<{ ok: boolean; label: string; detail: string }> = [
                    {
                      ok: s.key.valid && live,
                      label: fr ? 'Clé secrète' : 'Secret key',
                      detail: s.key.error
                        ? s.key.error
                        : live
                          ? (fr ? 'live — les vrais paiements sont encaissés' : 'live — real payments are collected')
                          : s.key.mode === 'test'
                            ? (fr ? 'clé de TEST : aucun mandat réel n’est enregistré' : 'TEST key: no real mandate is stored')
                            : (fr ? 'absente' : 'missing'),
                    },
                    {
                      ok: s.publishable.mode === s.key.mode && s.publishable.present,
                      label: fr ? 'Clé publiable' : 'Publishable key',
                      detail: s.publishable.present
                        ? (fr ? `mode ${s.publishable.mode} (doit être ${s.key.mode})` : `mode ${s.publishable.mode} (must be ${s.key.mode})`)
                        : (fr ? 'absente' : 'missing'),
                    },
                    {
                      ok: s.webhook.secretConfigured,
                      label: fr ? 'Clé de signature du webhook' : 'Webhook signing secret',
                      detail: s.webhook.secretConfigured ? 'whsec_…' : (fr ? 'STRIPE_WEBHOOK_SECRET absente' : 'STRIPE_WEBHOOK_SECRET missing'),
                    },
                    {
                      ok: s.webhook.found && s.webhook.missingEvents.length === 0,
                      label: fr ? 'Point d’entrée webhook' : 'Webhook endpoint',
                      detail: !s.webhook.found
                        ? (fr ? `aucun point d’entrée sur ${s.webhook.expectedUrl ?? '/api/stripe/webhook'}` : `no endpoint on ${s.webhook.expectedUrl ?? '/api/stripe/webhook'}`)
                        : s.webhook.missingEvents.length
                          ? (fr ? `événements manquants : ${s.webhook.missingEvents.join(', ')}` : `missing events: ${s.webhook.missingEvents.join(', ')}`)
                          : (fr ? 'tous les événements attendus sont cochés' : 'all expected events are enabled'),
                    },
                    {
                      ok: Boolean(s.webhook.lastEvent),
                      label: fr ? 'Dernier événement reçu' : 'Last event received',
                      detail: s.webhook.lastEvent
                        ? `${s.webhook.lastEvent.type} · ${new Date(s.webhook.lastEvent.receivedAt).toLocaleString(fr ? 'fr-FR' : 'en-GB')}`
                        : (fr ? 'aucun pour le moment' : 'none yet'),
                    },
                    {
                      ok: s.portal.configured,
                      label: fr ? 'Portail client' : 'Customer portal',
                      detail: s.portal.configured
                        ? (fr ? 'ouvrable — le client peut gérer sa carte' : 'available — the customer can manage their card')
                        : s.portal.error === 'no_customer_yet'
                          ? (fr ? 'pas encore de client enregistré : il faut une première vente' : 'no customer yet: a first sale is needed')
                          : (fr ? `non ouvrable : ${s.portal.error ?? 'configuration incomplète'}` : `unavailable: ${s.portal.error ?? 'incomplete setup'}`),
                    },
                    {
                      ok: s.renewal.autopilot,
                      label: fr ? 'Débits automatiques' : 'Automatic charges',
                      detail: s.renewal.autopilot
                        ? (fr ? 'RENEWALS_AUTOPILOT=1 — les renouvellements sont débités' : 'RENEWALS_AUTOPILOT=1 — renewals are charged')
                        : (fr ? 'RENEWALS_AUTOPILOT absent : constat seulement, aucun débit' : 'RENEWALS_AUTOPILOT missing: dry observation only'),
                    },
                  ];
                  return (
                    <>
                      {rows.map((row) => (
                        <div key={row.label} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                          <span aria-hidden="true" style={{ color: row.ok ? 'var(--adm-success, #1f6b45)' : 'var(--adm-danger, #b3261e)', fontWeight: 700 }}>
                            {row.ok ? '✓' : '×'}
                          </span>
                          <span style={{ fontWeight: 600, minWidth: 200 }}>{row.label}</span>
                          <span style={{ color: 'var(--adm-ink-3)' }}>{row.detail}</span>
                        </div>
                      ))}
                      <div style={{ color: 'var(--adm-ink-3)', marginTop: 4 }}>
                        {fr
                          ? `${s.renewal.customers ?? 0} client(s) de facturation · ${s.renewal.cards ?? 0} carte(s) enregistrée(s) · ${s.renewal.autoRenewDomains ?? 0} domaine(s) en renouvellement automatique (${s.renewal.dueSoon ?? 0} sous 14 jours).`
                          : `${s.renewal.customers ?? 0} billing customer(s) · ${s.renewal.cards ?? 0} saved card(s) · ${s.renewal.autoRenewDomains ?? 0} domain(s) on automatic renewal (${s.renewal.dueSoon ?? 0} within 14 days).`}
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
          <div className="adm-card-section" style={{ paddingTop: 14, borderTop: '1px solid var(--adm-line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: 15 }}>{fr ? 'Domaines vendus — prochaines échéances' : 'Sold domains — next expiries'}</h3>
              <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>
                {fr
                  ? 'Le renouvellement automatique se règle par le client dans son compte.'
                  : 'Customers control automatic renewal from their account.'}
              </span>
            </div>
            {renewals.length === 0 ? (
              <p style={{ color: 'var(--adm-ink-3)', fontSize: 13, marginTop: 8 }}>
                {fr ? 'Aucun domaine vendu pour le moment.' : 'No domain sold yet.'}
              </p>
            ) : (
              <div className="adm-table-wrap" style={{ boxShadow: 'none', marginTop: 10 }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 640 }}>
                  <thead>
                    <tr>
                      <th>{fr ? 'Domaine' : 'Domain'}</th>
                      <th>{fr ? 'Client' : 'Customer'}</th>
                      <th className="cell-num">{fr ? 'Échéance' : 'Expiry'}</th>
                      <th className="cell-num">{fr ? 'Reste' : 'Left'}</th>
                      <th className="cell-num">{fr ? 'Renouvellement' : 'Renewal'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renewals.map((row) => {
                      const urgent = row.days !== null && row.days <= 30;
                      return (
                        <tr key={row.domain}>
                          <td>
                            <span className="cell-main">{row.domain}</span>
                            <span className="cell-sub">{row.state === 'registered' ? (row.status ?? '—') : (fr ? 'en attente' : 'pending')}</span>
                          </td>
                          <td>
                            <span className="cell-main">{row.customer ?? '—'}</span>
                            <span className="cell-sub">{row.orderNumber ?? ''}</span>
                          </td>
                          <td className="cell-num">{row.expiresAt ? new Date(row.expiresAt).toLocaleDateString(fr ? 'fr-FR' : 'en-GB') : '—'}</td>
                          <td className="cell-num">
                            {row.days === null ? '—' : (
                              <span style={{ color: urgent ? 'var(--adm-danger, #b3261e)' : undefined, fontWeight: urgent ? 600 : 400 }}>
                                {row.days < 0 ? (fr ? `expiré (${-row.days} j)` : `expired (${-row.days} d)`) : `${row.days} j`}
                              </span>
                            )}
                          </td>
                          <td className="cell-num">
                            {row.renewalMode === 'AutoRenew' ? (fr ? 'automatique' : 'automatic')
                              : row.renewalMode === 'AutoExpire' ? (fr ? 'expire' : 'expires')
                                : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="adm-card-section" style={{ paddingTop: 14, borderTop: '1px solid var(--adm-line)' }}>
            <h3 style={{ fontSize: 15 }}>{fr ? 'Historique des renouvellements' : 'Renewal history'}</h3>
            {renewalHistory.length === 0 ? (
              <p style={{ color: 'var(--adm-ink-3)', fontSize: 13, marginTop: 8 }}>
                {fr ? 'Aucun renouvellement traité pour le moment.' : 'No renewal processed yet.'}
              </p>
            ) : (
              <div className="adm-table-wrap" style={{ boxShadow: 'none', marginTop: 10 }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 640 }}>
                  <thead>
                    <tr>
                      <th>{fr ? 'Domaine' : 'Domain'}</th>
                      <th className="cell-num">{fr ? 'Échéance' : 'Term'}</th>
                      <th className="cell-num">{fr ? 'Montant' : 'Amount'}</th>
                      <th>{fr ? 'État' : 'Status'}</th>
                      <th>{fr ? 'Détail' : 'Detail'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renewalHistory.map((row, index) => (
                      <tr key={`${row.domain}-${row.termEnd}-${index}`}>
                        <td><span className="cell-main">{row.domain}</span></td>
                        <td className="cell-num">{row.termEnd ?? '—'}</td>
                        <td className="cell-num">
                          {row.amountMinor == null ? '—' : formatMoney(row.amountMinor, (row.currency || 'USD').toUpperCase())}
                        </td>
                        <td>
                          <span
                            className="cell-main"
                            style={{
                              color: row.status === 'paid' ? 'var(--adm-success, #1f6b45)'
                                : row.status === 'failed' ? 'var(--adm-danger, #b3261e)'
                                  : undefined,
                            }}
                          >
                            {row.status}
                          </span>
                          {row.attempt > 1 ? <span className="cell-sub">{fr ? `tentative ${row.attempt}` : `attempt ${row.attempt}`}</span> : null}
                        </td>
                        <td>
                          {row.error ? <span className="cell-sub">{row.error}</span> : null}
                          {row.invoiceUrl ? (
                            <a href={row.invoiceUrl} target="_blank" rel="noopener noreferrer" className="cell-sub" style={{ textDecoration: 'underline' }}>
                              {fr ? 'facture' : 'invoice'}
                            </a>
                          ) : null}
                          {!row.error && !row.invoiceUrl ? '—' : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      {loading && <p style={{ color: 'var(--adm-ink-3)', fontSize: 13 }}>{fr ? 'Chargement du catalogue…' : 'Loading catalogue…'}</p>}
      {!loading && (
        <>
          <div className="adm-section-title"><h3>{fr ? 'Paliers de prix de volume' : 'Volume price tiers'}</h3></div>
          {tiers.length ? (
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 560 }}>
                <thead><tr><th>{fr ? 'Qté min' : 'Min qty'}</th><th>{fr ? 'Qté max' : 'Max qty'}</th><th>{fr ? `Prix unitaire (${currency})` : `Unit price (${currency})`}</th><th>{fr ? 'Variante' : 'Variant'}</th><th><span className="sr-only">{fr ? 'Retirer' : 'Remove'}</span></th></tr></thead>
                <tbody>
                  {tiers.map((t) => (
                    <tr key={t.id}>
                      <td><input className="input input-sm" type="number" min="0.001" step="any" aria-label={fr ? 'Quantité minimale' : 'Minimum quantity'} value={String(t.min_quantity)} onChange={(e) => patchTier(t.id, { min_quantity: e.target.value })} /></td>
                      <td><input className="input input-sm" type="number" min="0.001" step="any" aria-label={fr ? 'Quantité maximale' : 'Maximum quantity'} placeholder="∞" value={t.max_quantity == null ? '' : String(t.max_quantity)} onChange={(e) => patchTier(t.id, { max_quantity: e.target.value === '' ? null : e.target.value })} /></td>
                      <td>
                        <div className="adm-inline-edit">
                          <input
                            className="input input-sm"
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={fr ? 'Prix unitaire' : 'Unit price'}
                            value={(Number(t.unit_price_minor) / (10 ** (currency === 'JPY' ? 0 : 2))).toFixed(currency === 'JPY' ? 0 : 2)}
                            onChange={(e) => patchTier(t.id, { unit_price_minor: majorToMinor(e.target.value, currency) })}
                          />
                          <span style={{ fontSize: 12, color: 'var(--adm-ink-3)' }}>{formatMoney(t.unit_price_minor, currency)}</span>
                        </div>
                      </td>
                      <td>{variantName(t.variant_id)}</td>
                      <td>
                        <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} aria-label={fr ? 'Retirer le palier' : 'Remove tier'} onClick={() => void removeItem('tier', t)} disabled={busy} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Plus size={18} />} title={fr ? 'Aucun palier de volume' : 'No volume tiers'} text={fr ? 'Ajoutez des ruptures de quantité pour récompenser les grosses commandes.' : 'Add quantity breaks to reward larger orders.'} />
          )}
          <div className="adm-form-grid" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="nt-min">{fr ? 'Qté min' : 'Min qty'}</label>
              <input id="nt-min" className="input" type="number" min="0.001" step="any" value={newTier.min_quantity} onChange={(e) => setNewTier({ ...newTier, min_quantity: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nt-max">{fr ? 'Qté max (facultatif)' : 'Max qty (optional)'}</label>
              <input id="nt-max" className="input" type="number" min="0.001" step="any" value={newTier.max_quantity} onChange={(e) => setNewTier({ ...newTier, max_quantity: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nt-price">{fr ? `Prix unitaire (${currency})` : `Unit price (${currency})`}</label>
              <input id="nt-price" className="input" type="number" min="0" step="0.01" value={newTier.unit_price} onChange={(e) => setNewTier({ ...newTier, unit_price: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nt-variant">{fr ? 'Variante' : 'Variant'}</label>
              <select id="nt-variant" className="select" value={newTier.variant_id} onChange={(e) => setNewTier({ ...newTier, variant_id: e.target.value })}>
                <option value="">{fr ? 'Toutes les variantes' : 'All variants'}</option>
                {variants.map((v) => <option key={v.id} value={v.id}>{v.name_en}</option>)}
              </select>
            </div>
          </div>
          <Btn variant="secondary" size="sm" style={{ marginTop: 10 }} disabled={busy || !newTier.min_quantity || !newTier.unit_price} icon={<Plus size={14} aria-hidden="true" />} onClick={() => void addTier()}>
            {fr ? 'Ajouter un palier' : 'Add tier'}
          </Btn>

          <div className="adm-section-title"><h3>{fr ? 'Variantes' : 'Variants'}</h3></div>
          {variants.length ? (
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
                <thead><tr><th>{fr ? 'Nom EN' : 'Name EN'}</th><th>{fr ? 'Nom FR' : 'Name FR'}</th><th>SKU</th><th>{fr ? 'Prix de remplacement' : 'Price override'}</th><th><span className="sr-only">{fr ? 'Retirer' : 'Remove'}</span></th></tr></thead>
                <tbody>
                  {variants.map((v) => (
                    <tr key={v.id}>
                      <td><span className="cell-main">{v.name_en}</span></td>
                      <td>{v.name_fr}</td>
                      <td>{v.sku || '—'}</td>
                      <td>{v.price_override_minor != null ? formatMoney(v.price_override_minor, currency) : '—'}</td>
                      <td><Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} aria-label={fr ? 'Retirer la variante' : 'Remove variant'} onClick={() => void removeItem('variant', v)} disabled={busy} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Plus size={18} />} title={fr ? 'Aucune variante' : 'No variants'} text={fr ? 'Les variantes permettent d’offrir des tailles, formats ou paliers de licence.' : 'Variants let you offer sizes, formats or licence tiers.'} />
          )}
          <div className="adm-form-grid" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="nv-en">{fr ? 'Nom EN' : 'Name EN'}</label>
              <input id="nv-en" className="input" value={newVariant.name_en} onChange={(e) => setNewVariant({ ...newVariant, name_en: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nv-fr">{fr ? 'Nom FR' : 'Name FR'}</label>
              <input id="nv-fr" className="input" value={newVariant.name_fr} onChange={(e) => setNewVariant({ ...newVariant, name_fr: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nv-sku">SKU</label>
              <input id="nv-sku" className="input" value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nv-price">{fr ? `Prix de remplacement (${currency})` : `Price override (${currency})`}</label>
              <input id="nv-price" className="input" type="number" min="0" step="0.01" value={newVariant.price_override} onChange={(e) => setNewVariant({ ...newVariant, price_override: e.target.value })} />
            </div>
          </div>
          <Btn variant="secondary" size="sm" style={{ marginTop: 10 }} disabled={busy || !newVariant.name_en || !newVariant.name_fr} icon={<Plus size={14} aria-hidden="true" />} onClick={() => void addVariant()}>
            {fr ? 'Ajouter une variante' : 'Add variant'}
          </Btn>

          <div className="adm-section-title"><h3>{fr ? 'Fichiers numériques' : 'Digital files'}</h3></div>
          {files.length ? (
            <div style={{ display: 'grid' }}>
              {files.map((f) => (
                <div className="adm-file-row" key={f.id}>
                  <FileText size={18} aria-hidden="true" style={{ color: 'var(--adm-ink-3)', flex: 'none' }} />
                  <div>
                    <b>{f.title}</b>
                    <span><code>{f.storage_bucket}/{f.storage_path}</code> · {f.version || 'v1'} · {f.access_days ? (fr ? `${f.access_days} jours` : `${f.access_days} days`) : (fr ? 'accès illimité' : 'unlimited access')} · {f.max_downloads ?? '∞'} {fr ? 'téléchargements' : 'downloads'} · {variantName(f.variant_id)}</span>
                  </div>
                  <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} aria-label={fr ? 'Retirer le fichier' : 'Remove file'} onClick={() => void removeItem('file', f)} disabled={busy} />
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={<FileText size={18} />} title={fr ? 'Aucun fichier numérique attaché' : 'No digital files attached'} text={fr ? 'Envoyez le livrable ou collez son chemin de stockage dans le bac privé product-files.' : 'Upload the deliverable or paste its storage path in the private product-files bucket.'} />
          )}
          <div className="adm-upload-box" style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                <Upload size={14} aria-hidden="true" /> {uploading ? (fr ? 'Envoi…' : 'Uploading…') : (fr ? 'Envoyer un fichier' : 'Upload file')}
                <input type="file" style={{ display: 'none' }} disabled={uploading} onChange={(e) => { void handleUpload(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </label>
              <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{fr ? 'ou joignez un objet existant ci-dessous (200 Mo maximum par fichier).' : 'or attach an existing object below (200 MB maximum per file).'}</span>
            </div>
            <div className="adm-form-grid">
              <div className="field">
                <label htmlFor="nf-title">{fr ? 'Titre du fichier' : 'File title'}</label>
                <input id="nf-title" className="input" value={newFile.title} onChange={(e) => setNewFile({ ...newFile, title: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-path">{fr ? 'Chemin de stockage' : 'Storage path'}</label>
                <input id="nf-path" className="input" placeholder="folder/file.zip" value={newFile.storage_path} onChange={(e) => setNewFile({ ...newFile, storage_path: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-variant">{fr ? 'Variante' : 'Variant'}</label>
                <select id="nf-variant" className="select" value={newFile.variant_id} onChange={(e) => setNewFile({ ...newFile, variant_id: e.target.value })}>
                  <option value="">{fr ? 'Toutes les variantes' : 'All variants'}</option>
                  {variants.map((v) => <option key={v.id} value={v.id}>{v.name_en}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="nf-version">{fr ? 'Version' : 'Version'}</label>
                <input id="nf-version" className="input" value={newFile.version} onChange={(e) => setNewFile({ ...newFile, version: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-days">{fr ? 'Jours d’accès (facultatif)' : 'Access days (optional)'}</label>
                <input id="nf-days" className="input" type="number" min="1" step="1" value={newFile.access_days} onChange={(e) => setNewFile({ ...newFile, access_days: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-max">{fr ? 'Téléchargements max (facultatif)' : 'Max downloads (optional)'}</label>
                <input id="nf-max" className="input" type="number" min="1" step="1" value={newFile.max_downloads} onChange={(e) => setNewFile({ ...newFile, max_downloads: e.target.value })} />
              </div>
            </div>
            <div>
              <Btn variant="secondary" size="sm" disabled={busy || !newFile.title || !newFile.storage_path} icon={<Plus size={14} aria-hidden="true" />} onClick={() => void addFile()}>
                {fr ? 'Joindre le fichier' : 'Attach file'}
              </Btn>
            </div>
          </div>
          <p className="modal-note">{fr
            ? <>Les fichiers sont stockés dans le bac privé <code>product-files</code> de Supabase Storage et ne sont servis que par des jetons de téléchargement signés après paiement. Les envois sont limités à 200 Mo.</>
            : <>Files live in the private <code>product-files</code> Supabase Storage bucket and are served only through signed download tokens after payment. Uploads are limited to 200 MB.</>}</p>
          <div style={{ marginTop: 8 }}><Chip tone="info">{fr ? 'ID produit' : 'Product ID'} {product.id.slice(0, 8)}</Chip></div>
        </>
      )}
    </Modal>
  );
}
