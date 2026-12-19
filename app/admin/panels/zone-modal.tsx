'use client';

import { Save } from 'lucide-react';
import type { AdminLang } from '../i18n';
import type { Row } from '../types';
import { Alert, Btn, Modal, Switch } from '../ui';
import { WORLDWIDE_TOKEN, isWorldwideWord } from '../../../lib/commerce/regions';

export interface ZoneForm {
  id: string;
  name: string;
  supplier_id: string;
  country_codes: string;
  amount: string;
  /** Price per started billing step of shipped weight (empty or 0 = flat fee rule). */
  price_per_kg: string;
  /** Billing step in grams (1000 = per kg). */
  billing_step_grams: string;
  free_shipping_threshold: string;
  min_delivery_days: string;
  max_delivery_days: string;
  active: boolean;
}

export function blankZone(supplierId: string): ZoneForm {
  return {
    id: '', name: '', supplier_id: supplierId, country_codes: 'FR, BE', amount: '', price_per_kg: '', billing_step_grams: '1000', free_shipping_threshold: '',
    min_delivery_days: '3', max_delivery_days: '10', active: true,
  };
}

export function ZoneModal({
  lang,
  form,
  setForm,
  suppliers,
  baseCurrency,
  busy,
  onClose,
  onSave,
}: {
  lang: AdminLang;
  form: ZoneForm;
  setForm: (f: ZoneForm) => void;
  suppliers: Row[];
  baseCurrency: string;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const fr = lang === 'fr';
  const set = (patch: Partial<ZoneForm>) => setForm({ ...form, ...patch });
  const activeSuppliers = suppliers.filter((s) => s.status === 'active');
  const countries = form.country_codes.split(/[\s,;|/]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
  const worldwide = countries.some((c) => isWorldwideWord(c));
  const badCountries = worldwide ? [] : countries.filter((c) => !/^[A-Z]{2}$/.test(c));
  const setWorldwide = () => set({ country_codes: WORLDWIDE_TOKEN, name: form.name.trim() || (fr ? 'Monde entier' : 'Worldwide') });
  const minDays = Number(form.min_delivery_days);
  const maxDays = Number(form.max_delivery_days);
  const rangeInvalid = Number.isFinite(minDays) && Number.isFinite(maxDays) && maxDays < minDays;

  return (
    <Modal
      eyebrow={fr ? 'Règle de livraison' : 'Delivery rule'}
      title={form.id ? (fr ? 'Modifier la zone de livraison' : 'Edit shipping zone') : (fr ? 'Ajouter une zone de livraison' : 'Add shipping zone')}
      desc={fr
        ? 'Un prix et un délai de livraison spécifiques à un fournisseur pour un ensemble de pays de destination.'
        : 'A supplier-specific price and delivery window for a set of destination countries.'}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Annuler' : 'Cancel'}</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? (fr ? 'Enregistrement…' : 'Saving…') : (fr ? 'Enregistrer la règle' : 'Save shipping rule')}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="field">
            <label htmlFor="zm-name">{fr ? 'Nom de la zone' : 'Zone name'}</label>
            <input id="zm-name" className="input" required minLength={2} maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="zm-supplier">{fr ? 'Fournisseur d’expédition' : 'Fulfilment supplier'}</label>
            <select id="zm-supplier" className="select" required value={form.supplier_id} onChange={(e) => set({ supplier_id: e.target.value })}>
              <option value="">{fr ? 'Choisir un fournisseur' : 'Choose a supplier'}</option>
              {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {activeSuppliers.length === 0 && <span className="hint">{fr ? 'Ajoutez et activez d’abord un fournisseur.' : 'Add and activate a supplier first.'}</span>}
          </div>
          <div className="field">
            <label htmlFor="zm-countries">{fr ? 'Pays de destination (codes ISO 2 lettres)' : 'Destination countries (2-letter ISO codes)'}</label>
            <input id="zm-countries" className="input" required placeholder="FR, BE, DE — ou ALL" value={form.country_codes} onChange={(e) => set({ country_codes: e.target.value.toUpperCase() })} />
            <span className="hint">{fr
              ? 'Séparés par des virgules. Écrivez ALL (ou MONDE) pour couvrir tous les pays : la règle s’applique alors à chaque destination, y compris celles ajoutées plus tard.'
              : 'Comma-separated. Type ALL (or WORLD) to cover every country: the rule then applies to any destination, including ones added later.'}</span>
            {badCountries.length > 0 && <span className="err">{fr ? 'Codes invalides : ' : 'Invalid codes: '}{badCountries.join(', ')}</span>}
            {worldwide && (
              <span className="hint" style={{ color: 'var(--adm-ok, #15803d)', fontWeight: 600 }}>
                {fr ? 'Tous les pays sont sélectionnés.' : 'All countries are selected.'}
              </span>
            )}
            <div style={{ marginTop: 8 }}>
              <Btn variant="secondary" size="sm" onClick={setWorldwide} type="button">{fr ? 'Tous les pays' : 'All countries'}</Btn>
            </div>
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="zm-amount">{fr ? `Frais de port (${baseCurrency})` : `Shipping fee (${baseCurrency})`}</label>
              <input id="zm-amount" className="input" required type="number" min="0" step="0.01" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="zm-kg">{fr ? `Prix par kg (${baseCurrency})` : `Price per kg (${baseCurrency})`}</label>
              <input id="zm-kg" className="input" type="number" min="0" step="0.01" value={form.price_per_kg} onChange={(e) => set({ price_per_kg: e.target.value })} placeholder={fr ? '0 = forfait' : '0 = flat fee'} />
              <span className="hint">{fr
                ? 'Ajouté aux frais de port pour chaque kilo (ou tranche) expédié. Le poids total du panier compte les quantités : deux fois le même produit pèse deux fois plus.'
                : 'Added to the shipping fee for every started kilogram (or step) shipped. The cart weight counts quantities: the same product twice weighs twice as much.'}</span>
            </div>
            <div className="field">
              <label htmlFor="zm-step">{fr ? 'Tranche de facturation (grammes)' : 'Billing step (grams)'}</label>
              <input id="zm-step" className="input" type="number" min="1" max="100000" step="1" value={form.billing_step_grams} onChange={(e) => set({ billing_step_grams: e.target.value })} placeholder="1000" />
              <span className="hint">{fr ? '1000 = facturation au kilo entamé.' : '1000 = billed per started kilogram.'}</span>
            </div>
            <div className="field">
              <label htmlFor="zm-free">{fr ? `Port gratuit dès (${baseCurrency})` : `Free shipping from (${baseCurrency})`}</label>
              <input id="zm-free" className="input" type="number" min="0" step="0.01" value={form.free_shipping_threshold} onChange={(e) => set({ free_shipping_threshold: e.target.value })} placeholder={fr ? 'Jamais' : 'Never'} />
            </div>
            <div className="field">
              <label htmlFor="zm-min">{fr ? 'Délai minimum (jours ouvrés)' : 'Minimum business days'}</label>
              <input id="zm-min" className="input" required type="number" min="0" max="365" step="1" value={form.min_delivery_days} onChange={(e) => set({ min_delivery_days: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="zm-max">{fr ? 'Délai maximum (jours ouvrés)' : 'Maximum business days'}</label>
              <input id="zm-max" className="input" required type="number" min="0" max="365" step="1" value={form.max_delivery_days} onChange={(e) => set({ max_delivery_days: e.target.value })} />
            </div>
          </div>
          {rangeInvalid && <Alert kind="error">{fr ? 'Le délai maximum ne peut pas être inférieur au minimum.' : 'Maximum business days cannot be less than the minimum.'}</Alert>}
          <Switch checked={form.active} onChange={(v) => set({ active: v })} label={fr ? 'Activer cette règle de livraison' : 'Activate this shipping rule'} />
        </div>
      </form>
    </Modal>
  );
}
