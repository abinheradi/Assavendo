'use client';

import { Save } from 'lucide-react';
import type { AdminLang } from '../i18n';
import { Btn, Modal, Switch } from '../ui';

export interface SupplierForm {
  id: string;
  name: string;
  contact_email: string;
  shipping_regions: string;
  sla_days: string;
  api_secret_ref: string;
  status: string;
  /* ---- Per-source integration settings ---- */
  adapter: string;
  auth_type: string;
  api_base_url: string;
  feed_url: string;
  api_key_ref: string;
  currency: string;
  default_margin_percent: string;
  default_moq: string;
  default_pack_size: string;
  warehouse_country: string;
  handling_days: string;
  sync_enabled: boolean;
  /** Paid supplier orders are placed by the API without a human. */
  auto_order_enabled: boolean;
  sync_interval_minutes: string;
  payment_terms: string;
  returns_policy: string;
  notes: string;
  /** "field: source column" lines, one per line. */
  column_mapping: string;
  /** "canonical field: label1 | label2" lines — vocabulary of this source. */
  parameter_mapping: string;
}

export function blankSupplier(): SupplierForm {
  return {
    id: '',
    name: '',
    contact_email: '',
    shipping_regions: '',
    sla_days: '',
    api_secret_ref: '',
    status: 'active',
    adapter: 'manual',
    auth_type: 'api_key',
    api_base_url: '',
    feed_url: '',
    api_key_ref: '',
    currency: 'USD',
    default_margin_percent: '',
    default_moq: '',
    default_pack_size: '',
    warehouse_country: '',
    handling_days: '',
    sync_enabled: false,
    auto_order_enabled: false,
    sync_interval_minutes: '',
    payment_terms: '',
    returns_policy: '',
    notes: '',
    column_mapping: '',
    parameter_mapping: '',
  };
}

/** "title: name" lines → object (used for the feed column mapping). */
export function parseColumnMapping(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:]{1,60})\s*:\s*(.{1,80})\s*$/);
    if (!match) continue;
    const key = match[1].trim();
    const value = match[2].trim();
    if (key && value) out[key] = value;
  }
  return out;
}

export function columnMappingText(mapping: Record<string, unknown> | null | undefined): string {
  if (!mapping || typeof mapping !== 'object') return '';
  return Object.entries(mapping)
    .filter(([, value]) => typeof value === 'string' && value)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join('\n');
}

/** "weight_grams: Peso netto | Gewicht" lines → { weight_grams: ['Peso netto', 'Gewicht'] } */
export function parseParameterMapping(raw: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([a-z_]{3,30})\s*[:=]\s*(.{2,400})$/i);
    if (!match) continue;
    const field = match[1].trim().toLowerCase();
    const labels = match[2].split('|').map((x) => x.trim()).filter((x) => x.length >= 2).slice(0, 12);
    if (labels.length) out[field] = labels;
  }
  return out;
}

export function parameterMappingText(mapping: Record<string, unknown> | null | undefined): string {
  if (!mapping || typeof mapping !== 'object') return '';
  return Object.entries(mapping)
    .map(([field, value]) => {
      const labels = (Array.isArray(value) ? value : typeof value === 'string' ? String(value).split('|') : [])
        .map((label) => String(label ?? '').trim())
        .filter(Boolean);
      return labels.length ? `${field}: ${labels.join(' | ')}` : null;
    })
    .filter(Boolean)
    .join('\n');
}

export function supplierToForm(row: Record<string, unknown>): SupplierForm {
  const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));
  return {
    id: text(row.id),
    name: text(row.name),
    contact_email: text(row.contact_email),
    shipping_regions: Array.isArray(row.shipping_regions) ? (row.shipping_regions as unknown[]).join(', ') : '',
    sla_days: text(row.sla_days),
    api_secret_ref: text(row.api_secret_ref),
    status: text(row.status) || 'pending',
    adapter: text(row.adapter) || 'manual',
    auth_type: text(row.auth_type) || 'api_key',
    api_base_url: text(row.api_base_url),
    feed_url: text(row.feed_url),
    api_key_ref: text(row.api_key_ref),
    currency: text(row.currency) || 'USD',
    default_margin_percent: text(row.default_margin_percent),
    default_moq: text(row.default_moq),
    default_pack_size: text(row.default_pack_size),
    warehouse_country: text(row.warehouse_country),
    handling_days: text(row.handling_days),
    sync_enabled: row.sync_enabled === true,
    auto_order_enabled: row.auto_order_enabled === true,
    sync_interval_minutes: text(row.sync_interval_minutes),
    payment_terms: text(row.payment_terms),
    returns_policy: text(row.returns_policy),
    notes: text(row.notes),
    column_mapping: columnMappingText(row.column_mapping as Record<string, unknown> | null),
    parameter_mapping: parameterMappingText(row.parameter_mapping as Record<string, unknown> | null),
  };
}

const ADAPTERS = [
  { value: 'manual', fr: 'Manuel (commande par e-mail)', en: 'Manual (email ordering)' },
  { value: 'cj', fr: 'CJ Dropshipping (API)', en: 'CJ Dropshipping (API)' },
  { value: 'aliexpress', fr: 'AliExpress (API)', en: 'AliExpress (API)' },
  { value: 'feed', fr: 'Flux produit (CSV/XML)', en: 'Product feed (CSV/XML)' },
  { value: 'api', fr: 'API générique', en: 'Generic API' },
];

export function SupplierModal({
  lang,
  form,
  setForm,
  busy,
  onClose,
  onSave,
}: {
  lang: AdminLang;
  form: SupplierForm;
  setForm: (f: SupplierForm) => void;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const fr = lang === 'fr';
  const set = (patch: Partial<SupplierForm>) => setForm({ ...form, ...patch });
  const sectionTitle = { fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: '.08em', color: 'var(--adm-ink-3)', margin: '4px 0 0' };
  return (
    <Modal
      eyebrow={fr ? 'Réseau de partenaires' : 'Partner network'}
      title={form.id ? (fr ? 'Modifier le fournisseur' : 'Edit supplier') : (fr ? 'Ajouter un fournisseur' : 'Add supplier')}
      desc={fr
        ? 'Chaque source a ses propres réglages : adaptateur, authentification, devise, marge, délais et expédition. Seuls les noms de variables d’environnement sont enregistrés, jamais les secrets.'
        : 'Each source has its own settings: adapter, authentication, currency, margin, lead times and shipping. Only environment variable names are stored, never secrets.'}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Annuler' : 'Cancel'}</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? (fr ? 'Enregistrement…' : 'Saving…') : form.id ? (fr ? 'Enregistrer le fournisseur' : 'Save supplier') : (fr ? 'Ajouter le fournisseur' : 'Add supplier')}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div style={{ display: 'grid', gap: 16 }}>
          <p style={sectionTitle}>{fr ? '1. Identité et statut' : '1. Identity and status'}</p>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-name">{fr ? 'Nom de l’entreprise ou du fournisseur' : 'Company or supplier name'}</label>
              <input id="sm-name" className="input" required minLength={2} maxLength={160} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="sm-status">{fr ? 'Statut' : 'Status'}</label>
              <select id="sm-status" className="select" value={form.status} onChange={(e) => set({ status: e.target.value })}>
                <option value="active">{fr ? 'Actif' : 'Active'}</option>
                <option value="pending">{fr ? 'En attente' : 'Pending'}</option>
                <option value="paused">{fr ? 'En pause' : 'Paused'}</option>
              </select>
            </div>
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-email">{fr ? 'E-mail de contact opérationnel' : 'Operations contact email'}</label>
              <input id="sm-email" className="input" type="email" value={form.contact_email} onChange={(e) => set({ contact_email: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="sm-regions">{fr ? 'Régions de livraison (ISO)' : 'Shipping regions (ISO)'}</label>
              <input id="sm-regions" className="input" placeholder={fr ? 'TZ, KE, UG — ou ALL' : 'TZ, KE, UG — or ALL'} value={form.shipping_regions} onChange={(e) => set({ shipping_regions: e.target.value })} />
              <span className="hint">{fr ? 'Écrivez ALL pour « tous les pays ».' : 'Type ALL for “all countries”.'}</span>
              <span className="hint">{fr ? 'Codes pays séparés par des virgules.' : 'Comma-separated country codes.'}</span>
            </div>
          </div>

          <p style={sectionTitle}>{fr ? '2. Intégration de la source' : '2. Source integration'}</p>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-adapter">{fr ? 'Adaptateur' : 'Adapter'}</label>
              <select id="sm-adapter" className="select" value={form.adapter} onChange={(e) => set({ adapter: e.target.value })}>
                {ADAPTERS.map((a) => <option key={a.value} value={a.value}>{fr ? a.fr : a.en}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sm-auth">{fr ? 'Authentification' : 'Authentication'}</label>
              <select id="sm-auth" className="select" value={form.auth_type} onChange={(e) => set({ auth_type: e.target.value })}>
                <option value="api_key">{fr ? 'Clé API (en-tête)' : 'API key (header)'}</option>
                <option value="bearer">Bearer token</option>
                <option value="basic">{fr ? 'Basic (utilisateur / mot de passe)' : 'Basic (user / password)'}</option>
                <option value="none">{fr ? 'Aucune (flux public)' : 'None (public feed)'}</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="sm-api">{fr ? 'URL de base de l’API' : 'API base URL'}</label>
            <input id="sm-api" className="input" placeholder="https://developers.cjdropshipping.com/api2.0" value={form.api_base_url} onChange={(e) => set({ api_base_url: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="sm-feed">{fr ? 'URL du flux produit (CSV/XML) — facultatif' : 'Product feed URL (CSV/XML) — optional'}</label>
            <input id="sm-feed" className="input" placeholder="https://supplier.example/catalog.csv" value={form.feed_url} onChange={(e) => set({ feed_url: e.target.value })} />
            <span className="hint">{fr
              ? 'Un flux est un fichier CSV/XML que le fournisseur publie avec ses références, prix et stocks : il permet de mettre le catalogue à jour en un clic (« Synchroniser »). Sans flux, la case reste vide et les produits s’importent un par un depuis leur lien, via le bouton « Importer un produit ». CJ Dropshipping fonctionne ainsi (API, sans flux).'
              : 'A feed is a CSV/XML file the supplier publishes with its references, prices and stock: it refreshes the catalogue in one click (“Sync feed”). Without a feed, leave this empty and import products one by one from their link with “Import a product”. CJ Dropshipping works that way (API, no feed).'}</span>
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-key">{fr ? 'Variable d’environnement — clé API' : 'Environment variable — API key'}</label>
              <input id="sm-key" className="input" placeholder="CJ_API_KEY" value={form.api_key_ref} onChange={(e) => set({ api_key_ref: e.target.value.toUpperCase() })} />
            </div>
            <div className="field">
              <label htmlFor="sm-secret">{fr ? 'Variable d’environnement — secret' : 'Environment variable — secret'}</label>
              <input id="sm-secret" className="input" placeholder="CJ_API_SECRET" value={form.api_secret_ref} onChange={(e) => set({ api_secret_ref: e.target.value.toUpperCase() })} />
              <span className="hint">{fr ? 'Majuscules, chiffres et underscores uniquement.' : 'Uppercase letters, digits and underscores only.'}</span>
            </div>
          </div>
          <div className="field">
            <label htmlFor="sm-mapping">{fr ? 'Correspondance des colonnes du flux' : 'Feed column mapping'}</label>
            <textarea id="sm-mapping" className="input" rows={4} placeholder={'title: product_name\ncost_price: price\nsupplier_sku: sku\nweight_grams: weight'} value={form.column_mapping} onChange={(e) => set({ column_mapping: e.target.value })} />
            <span className="hint">{fr ? 'Une ligne par champ : « champ interne : colonne source ».' : 'One line per field: "internal field: source column".'}</span>
          </div>
          <div className="field">
            <label htmlFor="sm-params">{fr ? 'Vocabulaire des paramètres de cette source' : 'Parameter vocabulary of this source'}</label>
            <textarea id="sm-params" className="input" rows={4} placeholder={'weight_grams: Net weight | Poids net | Peso netto\ndimensions: Dimension | Size | Abmessungen\norigin_country: Country of origin | Herkunftsland'} value={form.parameter_mapping} onChange={(e) => set({ parameter_mapping: e.target.value })} />
            <span className="hint">{fr
              ? 'Champs reconnus : weight_grams, dimensions, origin_country, warranty_months, moq, pack_size, hs_code, barcode. Les libellés de la source passent avant le vocabulaire intégré (FR/EN/DE/NL) : l’import lit la fiche comme le fournisseur la nomme.'
              : 'Recognised fields: weight_grams, dimensions, origin_country, warranty_months, moq, pack_size, hs_code, barcode. Source labels take precedence over the built-in FR/EN/DE/NL vocabulary, so the import reads the page the way the supplier names it.'}</span>
          </div>

          <p style={sectionTitle}>{fr ? '3. Prix et devise' : '3. Pricing and currency'}</p>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-currency">{fr ? 'Devise de facturation' : 'Billing currency'}</label>
              <input id="sm-currency" className="input" maxLength={3} placeholder="USD" value={form.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
            </div>
            <div className="field">
              <label htmlFor="sm-margin">{fr ? 'Marge par défaut (%)' : 'Default margin (%)'}</label>
              <input id="sm-margin" className="input" type="number" min="0" max="500" step="0.1" value={form.default_margin_percent} onChange={(e) => set({ default_margin_percent: e.target.value })} />
              <span className="hint">{fr ? 'Appliquée aux nouveaux brouillons de cette source.' : 'Applied to new drafts from this source.'}</span>
            </div>
          </div>

          <p style={sectionTitle}>{fr ? '4. Logistique et délais' : '4. Logistics and lead times'}</p>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-warehouse">{fr ? 'Pays d’expédition (ISO)' : 'Ships-from country (ISO)'}</label>
              <input id="sm-warehouse" className="input" maxLength={2} placeholder="CN" value={form.warehouse_country} onChange={(e) => set({ warehouse_country: e.target.value.toUpperCase() })} />
            </div>
            <div className="field">
              <label htmlFor="sm-handling">{fr ? 'Préparation (jours)' : 'Handling time (days)'}</label>
              <input id="sm-handling" className="input" type="number" min="0" max="60" step="1" value={form.handling_days} onChange={(e) => set({ handling_days: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <Switch
              checked={form.auto_order_enabled}
              onChange={(value) => set({ auto_order_enabled: value })}
              ariaLabel={fr ? 'Automatiser les commandes fournisseur' : 'Automate supplier orders'}
              label={
                <span>
                  <strong>{fr ? 'Passer les commandes automatiquement' : 'Place supplier orders automatically'}</strong>
                  <span className="hint" style={{ display: 'block' }}>
                    {fr
                      ? 'Une commande payée avec l’option « transporteur fournisseur » est transmise et payée chez le fournisseur sans intervention. Nécessite l’API configurée et un crédit suffisant ; les expéditions express restent manuelles.'
                      : 'A paid order using the “supplier carrier” option is created and paid at the supplier without a human. Requires a configured API and enough credit; express shipments stay manual.'}
                  </span>
                </span>
              }
            />
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-sla">{fr ? 'SLA de livraison cible (jours)' : 'Target delivery SLA (days)'}</label>
              <input id="sm-sla" className="input" type="number" min="0" max="365" step="1" value={form.sla_days} onChange={(e) => set({ sla_days: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="sm-moq">{fr ? 'Quantité minimum (MOQ)' : 'Minimum order quantity (MOQ)'}</label>
              <input id="sm-moq" className="input" type="number" min="1" step="1" value={form.default_moq} onChange={(e) => set({ default_moq: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="sm-pack">{fr ? 'Conditionnement (unités par pack)' : 'Pack size (units per pack)'}</label>
            <input id="sm-pack" className="input" type="number" min="1" max="1000" step="1" value={form.default_pack_size} onChange={(e) => set({ default_pack_size: e.target.value })} />
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-terms">{fr ? 'Conditions de paiement' : 'Payment terms'}</label>
              <input id="sm-terms" className="input" maxLength={500} placeholder={fr ? 'Paiement à 30 jours' : 'Net 30'} value={form.payment_terms} onChange={(e) => set({ payment_terms: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="sm-returns">{fr ? 'Politique de retour' : 'Returns policy'}</label>
              <input id="sm-returns" className="input" maxLength={500} placeholder={fr ? 'Retour sous 30 jours' : 'Returns within 30 days'} value={form.returns_policy} onChange={(e) => set({ returns_policy: e.target.value })} />
            </div>
          </div>

          <p style={sectionTitle}>{fr ? '5. Synchronisation' : '5. Synchronisation'}</p>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-sync">{fr ? 'Synchronisation automatique du catalogue' : 'Automatic catalogue sync'}</label>
              <select id="sm-sync" className="select" value={form.sync_enabled ? 'yes' : 'no'} onChange={(e) => set({ sync_enabled: e.target.value === 'yes' })}>
                <option value="no">{fr ? 'Désactivée' : 'Disabled'}</option>
                <option value="yes">{fr ? 'Activée' : 'Enabled'}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sm-interval">{fr ? 'Fréquence (minutes)' : 'Frequency (minutes)'}</label>
              <input id="sm-interval" className="input" type="number" min="5" max="10080" step="5" value={form.sync_interval_minutes} onChange={(e) => set({ sync_interval_minutes: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="sm-notes">{fr ? 'Notes internes' : 'Internal notes'}</label>
            <textarea id="sm-notes" className="input" rows={2} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
          </div>

          <p className="modal-note">{fr
            ? 'Les identifiants doivent être stockés dans des variables d’environnement Vercel chiffrées ; seul le nom de variable est enregistré ici. Mettre un fournisseur en pause désactive les produits physiques et les zones qui en dépendent.'
            : 'Credentials must be stored as encrypted Vercel environment variables; only the variable name is saved here. Pausing a supplier deactivates physical products and zones that depend on it.'}</p>
        </div>
      </form>
    </Modal>
  );
}
