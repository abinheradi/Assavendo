'use client';

import { useState } from 'react';
import { Link2, PackageCheck, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { AdminLang } from '../i18n';
import type { Row } from '../types';
import { Alert, Btn, Modal } from '../ui';
import { useAdmin } from '../context';

interface ImportedVariant {
  sku: string | null;
  name: string;
  priceMinor: number | null;
  stock: number | null;
}

interface ImportedProduct {
  provider: 'aliexpress' | 'cj';
  providerLabel: string;
  sourceUrl: string;
  externalId: string;
  title: string;
  description: string;
  images: string[];
  videos: string[];
  videosSkippedPaid?: number;
  categoryHints: string[];
  priceMinor: number | null;
  currency: string;
  moq: number | null;
  specs: Array<{ label: string; value: string }>;
  variants: ImportedVariant[];
  shippingDays: { min: number; max: number } | null;
  stock: number | null;
  fetchedAt: string;
  weightGrams?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  originCountry?: string | null;
  warrantyMonths?: number | null;
  processingDays?: number | null;
  hsCode?: string | null;
}

interface SupplierConfig {
  key: string;
  label: string;
  configured: boolean;
  missing: string[];
}

/**
 * Imports a product straight from a supplier API (AliExpress Open Platform or CJ
 * Dropshipping API v2). Every field — title, photos, price, variants, MOQ,
 * specifications — comes from the supplier's own response, never from a guess.
 */
export function SupplierImportModal({
  lang,
  suppliers,
  onClose,
  onCreated,
}: {
  lang: AdminLang;
  suppliers: Row[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const fr = lang === 'fr';
  const { api, toast } = useAdmin();
  const [url, setUrl] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [configs, setConfigs] = useState<SupplierConfig[]>([]);
  const [preview, setPreview] = useState<{ product: ImportedProduct; description: string } | null>(null);

  const run = async (createDraft: boolean) => {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/admin/suppliers/import', 'POST', {
        url: url.trim(),
        createDraft,
        ...(supplierId ? { supplierId } : {}),
      });
      if (Array.isArray(res.suppliers)) setConfigs(res.suppliers as SupplierConfig[]);
      if (createDraft) {
        const category = res.category as { name?: string | null; parentName?: string | null; created?: boolean } | undefined;
        const where = category?.name
          ? ` — ${fr ? 'catégorie' : 'category'} ${category.parentName ? `${category.parentName} › ` : ''}${category.name}${category.created ? (fr ? ' (créée)' : ' (created)') : ''}`
          : '';
        const imported = res.imported as ImportedProduct | undefined;
        const media = imported
          ? ` — ${imported.images.length} ${fr ? 'photo(s)' : 'photo(s)'} · ${imported.videos.length} ${fr ? 'vidéo(s)' : 'video(s)'
          } · ${imported.priceMinor !== null ? `${(imported.priceMinor / 100).toFixed(2)} ${imported.currency}` : (fr ? 'prix non fourni' : 'no price returned')}`
          : '';
        const variants = res.variants as { created?: number } | undefined;
        const shipping = res.shipping as { created?: boolean; zone?: string | null } | undefined;
        const extra = [
          variants?.created ? (fr ? `${variants.created} variante(s) ajoutée(s)` : `${variants.created} variant(s) added`) : '',
          shipping?.created ? (fr ? `règle de livraison « ${shipping.zone} » créée` : `shipping rule « ${shipping.zone} » created`) : '',
        ].filter(Boolean).join(' · ');
        toast('success', fr
          ? `Brouillon créé${where}${media}${extra ? ` — ${extra}` : ''}.`
          : `Draft created${where}${media}${extra ? ` — ${extra}` : ''}.`);
        onCreated();
        onClose();
        return;
      }
      setPreview({ product: res.product as ImportedProduct, description: String(res.description ?? '') });
    } catch (err) {
      setError(err instanceof Error ? err.message : fr ? 'Import impossible.' : 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  const missing = configs.filter((c) => !c.configured);

  return (
    <Modal
      eyebrow="Fournisseurs"
      title={fr ? 'Importer depuis une API fournisseur' : 'Import from a supplier API'}
      desc={fr
        ? 'Collez le lien d’un produit AliExpress ou CJ Dropshipping : le titre, les photos, le prix, les variantes, le MOQ et les caractéristiques sont repris tels quels depuis la fiche officielle du fournisseur.'
        : 'Paste an AliExpress or CJ Dropshipping product link: title, photos, price, variants, MOQ and specifications are taken verbatim from the supplier record.'}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>
          <Btn variant="accent" loading={busy} disabled={!url.trim()} onClick={() => void run(Boolean(preview))} icon={<PackageCheck size={15} aria-hidden="true" />}>
            {preview
              ? (fr ? 'Créer le brouillon produit' : 'Create draft product')
              : (fr ? 'Récupérer la fiche' : 'Fetch the record')}
          </Btn>
        </>
      }
    >
      <div className="field">
        <label htmlFor="sup-url">{fr ? 'Lien du produit' : 'Product link'}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="sup-url"
            className="input"
            placeholder="https://www.aliexpress.com/item/1005006xxxxx.html  ·  https://cjdropshipping.com/product/nom-du-produit-p-2611171026511612600.html"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setPreview(null); }}
            autoComplete="off"
          />
        </div>
        <span className="hint">{fr ? 'AliExpress et CJ Dropshipping sont pris en charge via leurs API officielles (aucun scraping).' : 'AliExpress and CJ Dropshipping are supported through their official APIs (no scraping).'}</span>
      </div>

      <div style={{ border: '1px solid var(--adm-line)', borderRadius: 10, padding: '12px 14px', margin: '4px 0 4px', background: 'var(--adm-bg-2, #faf8f4)' }}>
        <strong style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
          {fr ? 'Où trouver ce lien ?' : 'Where do I find this link?'}
        </strong>
        <div style={{ fontSize: 13, lineHeight: 1.55 }}>
          <p style={{ margin: '0 0 10px' }}>
            <strong>Longueur de l’adresse ? Aucune importance.</strong>{' '}
            {fr
              ? 'Tant que vous copiez l’adresse de la page produit, l’identifiant est retrouvé. Les trois formes ci-dessous sont acceptées.'
              : 'As long as you copy the address of the product page, the id is found. The three forms below are accepted.'}
          </p>
          <p style={{ margin: '0 0 10px' }}>
            <strong>CJ Dropshipping</strong> — {fr
              ? 'ouvrez le produit sur cjdropshipping.com, puis copiez la barre d’adresse. Elle se termine par « -p-… .html » :'
              : 'open the product on cjdropshipping.com, then copy the address bar. It ends with “-p-… .html”:'}
            <br />
            <code style={{ fontSize: 12, overflowWrap: 'anywhere', display: 'block', marginTop: 2 }}>
              https://cjdropshipping.com/product/transparent-…-p-2611171026511612600.html
            </code>
            <span className="hint">
              {fr
                ? 'Les autres adresses CJ conviennent aussi : « product-detail.html?pid=CJABCDE-1234 » ou l’identifiant seul.'
                : 'Other CJ addresses work too: “product-detail.html?pid=CJABCDE-1234”, or the bare id.'}
            </span>
          </p>
          <p style={{ margin: '0 0 10px' }}>
            <strong>AliExpress</strong> — {fr
              ? 'ouvrez la page du produit et copiez l’adresse : le numéro de l’article suit « /item/ ».'
              : 'open the product page and copy the address: the item number follows “/item/”.'}
            <br />
            <code style={{ fontSize: 12, overflowWrap: 'anywhere', display: 'block', marginTop: 2 }}>
              https://www.aliexpress.com/item/1005006123456789.html
            </code>
            <span className="hint">
              {fr ? 'Le numéro seul suffit aussi (1005006123456789).' : 'The bare number works too (1005006123456789).'}
            </span>
          </p>
          <p style={{ margin: 0, color: 'var(--adm-ink-3)' }}>
            {fr
              ? 'Rien n’est deviné : le titre, les photos, le prix, les variantes et le MOQ sont relus depuis la fiche officielle du fournisseur au moment de l’import.'
              : 'Nothing is guessed: title, photos, price, variants and MOQ are read from the supplier’s official record at import time.'}
          </p>
        </div>
      </div>

      <div className="field">
        <label htmlFor="sup-supplier">{fr ? 'Fournisseur d’expédition (optionnel)' : 'Fulfilment supplier (optional)'}</label>
        <select id="sup-supplier" className="select" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
          <option value="">{fr ? 'Aucun' : 'None'}</option>
          {suppliers.filter((s) => s.status === 'active').map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {missing.length > 0 && (
        <Alert kind="warn">
          {fr
            ? <>Clés API manquantes pour {missing.map((m) => m.label).join(', ')} : {missing.flatMap((m) => m.missing).join(', ')}. Ajoutez-les dans les variables d’environnement Vercel, puis réessayez.</>
            : <>Missing API keys for {missing.map((m) => m.label).join(', ')}: {missing.flatMap((m) => m.missing).join(', ')}. Add them to the Vercel environment variables and retry.</>}
        </Alert>
      )}

      {preview && (
        <>
          <div className="adm-section-title"><h3>{fr ? 'Fiche récupérée' : 'Fetched record'}</h3></div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            {preview.product.images[0] && (
              <img
                src={preview.product.images[0]}
                alt={preview.product.title}
                style={{ width: 96, height: 96, objectFit: 'contain', background: 'var(--adm-bg-2, #f5f3ee)', borderRadius: 10 }}
              />
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <strong style={{ overflowWrap: 'anywhere' }}>{preview.product.title}</strong>
              <span className="hint">
                {preview.product.providerLabel}
                {preview.product.priceMinor !== null ? ` · ${(preview.product.priceMinor / 100).toFixed(2)} ${preview.product.currency}` : ''}
                {preview.product.moq ? ` · MOQ ${preview.product.moq}` : ''}
                {` · ${preview.product.images.length} ${fr ? 'image(s)' : 'image(s)'}`}
                {preview.product.videos.length ? ` · ${preview.product.videos.length} ${fr ? 'vidéo(s)' : 'video(s)'}` : ''}
                {preview.product.variants.length ? ` · ${preview.product.variants.length} ${fr ? 'variante(s)' : 'variant(s)'}` : ''}
              </span>
              {preview.product.videos.length === 0 && Boolean(preview.product.videosSkippedPaid) && (
                <span className="hint" style={{ color: 'var(--adm-danger, #b42318)' }}>
                  {fr
                    ? `${preview.product.videosSkippedPaid} vidéo(s) payante(s) chez le fournisseur : achetée(s) dans votre compte CJ, elles seront reprises à l’import suivant.`
                    : `${preview.product.videosSkippedPaid} paid supplier video(s): buy the licence in your CJ account and the next import picks them up.`}
                </span>
              )}
              {preview.product.priceMinor === null && (
                <span className="hint" style={{ color: 'var(--adm-danger, #b42318)' }}>
                  {fr
                    ? 'Prix absent de la réponse fournisseur : renseignez le prix de vente dans la fiche produit.'
                    : 'No price in the supplier response: set the selling price on the product.'}
                </span>
              )}
              {(() => {
                const facts = [
                  preview.product.weightGrams ? `${preview.product.weightGrams} g` : '',
                  preview.product.lengthMm && preview.product.widthMm && preview.product.heightMm
                    ? `${preview.product.lengthMm}×${preview.product.widthMm}×${preview.product.heightMm} mm`
                    : '',
                  preview.product.originCountry ? (fr ? `expédié depuis ${preview.product.originCountry}` : `ships from ${preview.product.originCountry}`) : '',
                  preview.product.processingDays != null ? (fr ? `préparation ${preview.product.processingDays} j` : `handling ${preview.product.processingDays} d`) : '',
                  preview.product.warrantyMonths ? (fr ? `garantie ${preview.product.warrantyMonths} mois` : `warranty ${preview.product.warrantyMonths} mo`) : '',
                  preview.product.hsCode ? `HS ${preview.product.hsCode}` : '',
                ].filter(Boolean);
                if (!facts.length) return null;
                return <span className="hint">{fr ? 'Expédition' : 'Shipping'} : {facts.join(' · ')}</span>;
              })()}
              {preview.product.categoryHints?.length > 0 && (
                <span className="hint">{fr ? 'Catégorie fournisseur' : 'Supplier category'} : {preview.product.categoryHints.join(' › ')}</span>
              )}
              <a className="hint" href={preview.product.sourceUrl} target="_blank" rel="noreferrer noopener" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Link2 size={12} aria-hidden="true" /> {fr ? 'Voir l’annonce d’origine' : 'Open the original listing'}
              </a>
            </div>
          </div>

          {preview.product.specs.length > 0 && (
            <div className="adm-table-wrap" style={{ boxShadow: 'none', maxHeight: 220 }}>
              <table className="adm-table adm-table-compact">
                <thead><tr><th>{fr ? 'Caractéristique' : 'Specification'}</th><th>{fr ? 'Valeur' : 'Value'}</th></tr></thead>
                <tbody>
                  {preview.product.specs.slice(0, 25).map((spec, i) => (
                    <tr key={`${spec.label}-${i}`}><td>{spec.label}</td><td>{spec.value}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Alert kind="info">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} aria-hidden="true" />
              {fr
                ? 'Le brouillon est créé en statut « Brouillon », masqué en boutique : vérifiez le prix de vente, la marge et le fournisseur avant publication.'
                : 'The draft is created as “Draft” and hidden from the storefront: check the selling price, margin and supplier before publishing.'}
            </span>
          </Alert>
        </>
      )}

      {!preview && !error && (
        <Alert kind="info">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <TriangleAlert size={14} aria-hidden="true" />
            {fr
              ? 'Aucun scraping : si le fournisseur refuse la requête, l’erreur exacte de son API est affichée ici.'
              : 'No scraping: if the supplier rejects the request, its exact API error is shown here.'}
          </span>
        </Alert>
      )}
    </Modal>
  );
}
