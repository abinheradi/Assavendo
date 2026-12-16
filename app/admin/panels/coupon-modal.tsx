'use client';

import { Save } from 'lucide-react';
import { minorToMajor } from '../../../lib/money';
import type { AdminLang } from '../i18n';
import { statusLabel } from '../labels';
import { COUPON_APPLIES, PRODUCT_TYPES, type Row } from '../types';
import { Btn, Modal, Switch, toLocalInput } from '../ui';

export interface CouponForm {
  id: string;
  code: string;
  description_en: string;
  description_fr: string;
  kind: string;
  value: string;
  currency: string;
  applies_to: string;
  product_types: string[];
  category_ids: string[];
  product_ids: string[];
  min_subtotal: string;
  max_discount: string;
  stackable_with_tiers: boolean;
  first_order_only: boolean;
  max_redemptions: string;
  max_per_customer: string;
  starts_at: string;
  ends_at: string;
  active: boolean;
}

export function blankCoupon(currency: string): CouponForm {
  return {
    id: '', code: '', description_en: '', description_fr: '', kind: 'percentage', value: '', currency,
    applies_to: 'all', product_types: [], category_ids: [], product_ids: [], min_subtotal: '', max_discount: '',
    stackable_with_tiers: false, first_order_only: false, max_redemptions: '', max_per_customer: '',
    starts_at: '', ends_at: '', active: true,
  };
}

export function couponToForm(c: Row, baseCurrency: string): CouponForm {
  const cur = c.currency || baseCurrency;
  return {
    id: c.id,
    code: c.code || '',
    description_en: c.description_en || '',
    description_fr: c.description_fr || '',
    kind: c.kind || 'percentage',
    value: String(c.kind === 'percentage' ? c.value : minorToMajor(c.value, cur)),
    currency: cur,
    applies_to: c.applies_to || 'all',
    product_types: Array.isArray(c.product_types) ? c.product_types : [],
    category_ids: Array.isArray(c.category_ids) ? c.category_ids : [],
    product_ids: Array.isArray(c.product_ids) ? c.product_ids : [],
    min_subtotal: c.min_subtotal_minor ? String(minorToMajor(c.min_subtotal_minor, baseCurrency)) : '',
    max_discount: c.max_discount_minor ? String(minorToMajor(c.max_discount_minor, baseCurrency)) : '',
    stackable_with_tiers: c.stackable_with_tiers === true,
    first_order_only: c.first_order_only === true,
    max_redemptions: c.max_redemptions != null ? String(c.max_redemptions) : '',
    max_per_customer: c.max_per_customer != null ? String(c.max_per_customer) : '',
    starts_at: toLocalInput(c.starts_at),
    ends_at: toLocalInput(c.ends_at),
    active: c.active !== false,
  };
}

const APPLIES_FR: Record<string, string> = {
  all: 'Tous les produits',
  product_types: 'Types de produits sélectionnés',
  categories: 'Catégories sélectionnées',
  products: 'Produits sélectionnés',
};

export function CouponModal({
  lang,
  form,
  setForm,
  products,
  categories,
  baseCurrency,
  busy,
  onClose,
  onSave,
}: {
  lang: AdminLang;
  form: CouponForm;
  setForm: (f: CouponForm) => void;
  products: Row[];
  categories: Row[];
  baseCurrency: string;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const fr = lang === 'fr';
  const set = (patch: Partial<CouponForm>) => setForm({ ...form, ...patch });
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  return (
    <Modal
      eyebrow={fr ? 'Promotion' : 'Promotion'}
      title={form.id ? (fr ? 'Modifier le code promo' : 'Edit coupon') : (fr ? 'Ajouter un code promo' : 'Add coupon')}
      desc={fr
        ? 'Remise en pourcentage ou montant fixe avec portée, limites et fenêtre de validité.'
        : 'Percentage or fixed-amount discount with scope, limits and validity window.'}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Annuler' : 'Cancel'}</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? (fr ? 'Enregistrement…' : 'Saving…') : (fr ? 'Enregistrer le code promo' : 'Save coupon')}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div className="adm-form-grid">
          <div className="field">
            <label htmlFor="cp-code">Code</label>
            {form.id ? (
              <input id="cp-code" className="input" value={form.code} disabled />
            ) : (
              <input id="cp-code" className="input" required pattern="[A-Za-z0-9_-]{3,32}" value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
            )}
            <span className="hint">{fr ? '3 à 32 caractères : lettres, chiffres, underscore ou tiret.' : '3–32 characters: letters, digits, underscore or hyphen.'}</span>
          </div>
          <div className="field">
            <label htmlFor="cp-kind">{fr ? 'Type de remise' : 'Discount kind'}</label>
            <select id="cp-kind" className="select" value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
              <option value="percentage">{fr ? 'Pourcentage (%)' : 'Percentage (%)'}</option>
              <option value="fixed_amount">{fr ? 'Montant fixe' : 'Fixed amount'}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="cp-value">{form.kind === 'percentage' ? (fr ? 'Remise en %' : 'Percent off') : (fr ? `Remise en (${form.currency || baseCurrency})` : `Amount off (${form.currency || baseCurrency})`)}</label>
            <input id="cp-value" className="input" required type="number" min="0.01" max={form.kind === 'percentage' ? 100 : undefined} step="0.01" value={form.value} onChange={(e) => set({ value: e.target.value })} />
          </div>
          {form.kind === 'fixed_amount' && (
            <div className="field">
              <label htmlFor="cp-currency">{fr ? 'Devise' : 'Currency'}</label>
              <input id="cp-currency" className="input" maxLength={3} value={form.currency || baseCurrency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
            </div>
          )}
          <div className="field">
            <label htmlFor="cp-applies">{fr ? 'S’applique à' : 'Applies to'}</label>
            <select id="cp-applies" className="select" value={form.applies_to} onChange={(e) => set({ applies_to: e.target.value })}>
              {COUPON_APPLIES.map(([v, l]) => <option key={v} value={v}>{fr ? (APPLIES_FR[v] ?? l) : l}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cp-min">{fr ? `Sous-total minimum (${baseCurrency})` : `Minimum subtotal (${baseCurrency})`}</label>
            <input id="cp-min" className="input" type="number" min="0" step="0.01" value={form.min_subtotal} onChange={(e) => set({ min_subtotal: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cp-max">{fr ? `Remise maximale (${baseCurrency})` : `Maximum discount (${baseCurrency})`}</label>
            <input id="cp-max" className="input" type="number" min="0" step="0.01" value={form.max_discount} onChange={(e) => set({ max_discount: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cp-max-red">{fr ? 'Utilisations max' : 'Max redemptions'}</label>
            <input id="cp-max-red" className="input" type="number" min="1" step="1" value={form.max_redemptions} onChange={(e) => set({ max_redemptions: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cp-max-cust">{fr ? 'Max par client' : 'Max per customer'}</label>
            <input id="cp-max-cust" className="input" type="number" min="1" step="1" value={form.max_per_customer} onChange={(e) => set({ max_per_customer: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cp-start">{fr ? 'Début' : 'Starts at'}</label>
            <input id="cp-start" className="input" type="datetime-local" value={form.starts_at} onChange={(e) => set({ starts_at: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cp-end">{fr ? 'Fin' : 'Ends at'}</label>
            <input id="cp-end" className="input" type="datetime-local" value={form.ends_at} onChange={(e) => set({ ends_at: e.target.value })} />
          </div>
          <div className="field span-2">
            <label htmlFor="cp-desc-en">{fr ? 'Description — Anglais' : 'Description — English'}</label>
            <input id="cp-desc-en" className="input" maxLength={200} value={form.description_en} onChange={(e) => set({ description_en: e.target.value })} />
          </div>
          <div className="field span-2">
            <label htmlFor="cp-desc-fr">Description — Français</label>
            <input id="cp-desc-fr" className="input" maxLength={200} value={form.description_fr} onChange={(e) => set({ description_fr: e.target.value })} />
          </div>
        </div>

        {form.applies_to === 'product_types' && (
          <>
            <div className="adm-section-title"><h3>{fr ? 'Types de produits éligibles' : 'Eligible product types'}</h3></div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 18px' }}>
              {PRODUCT_TYPES.map(([value, label]) => (
                <label key={value} className="adm-check" style={{ alignItems: 'center' }}>
                  <input type="checkbox" checked={form.product_types.includes(value)} onChange={() => set({ product_types: toggle(form.product_types, value) })} />
                  <span>{fr ? statusLabel(value, lang) : label}</span>
                </label>
              ))}
            </div>
          </>
        )}

        {form.applies_to === 'categories' && (
          <>
            <div className="adm-section-title"><h3>{fr ? 'Catégories éligibles' : 'Eligible categories'}</h3></div>
            {categories.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 18px' }}>
                {categories.map((c) => (
                  <label key={c.id} className="adm-check" style={{ alignItems: 'center' }}>
                    <input type="checkbox" checked={form.category_ids.includes(c.id)} onChange={() => set({ category_ids: toggle(form.category_ids, c.id) })} />
                    <span>{c.name_en}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="modal-note">{fr ? 'Aucune catégorie pour l’instant. Créez-les depuis Produits → Catégories.' : 'No categories exist yet. Create them from Products → Categories.'}</p>
            )}
          </>
        )}

        {form.applies_to === 'products' && (
          <>
            <div className="adm-section-title"><h3>{fr ? 'Produits éligibles' : 'Eligible products'}</h3></div>
            {products.length ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '8px 16px', maxHeight: 220, overflowY: 'auto' }}>
                {products.map((p) => (
                  <label key={p.id} className="adm-check" style={{ alignItems: 'center' }}>
                    <input type="checkbox" checked={form.product_ids.includes(p.id)} onChange={() => set({ product_ids: toggle(form.product_ids, p.id) })} />
                    <span>{p.title_en}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="modal-note">{fr ? 'Aucun produit pour l’instant.' : 'No products exist yet.'}</p>
            )}
          </>
        )}

        <div className="adm-section-title"><h3>{fr ? 'Comportement' : 'Behaviour'}</h3></div>
        <div style={{ display: 'grid', gap: 12 }}>
          <Switch checked={form.active} onChange={(v) => set({ active: v })} label={fr ? 'Actif' : 'Active'} />
          <Switch checked={form.stackable_with_tiers} onChange={(v) => set({ stackable_with_tiers: v })} label={fr ? 'Cumulable avec les paliers de volume' : 'Stacks with volume tiers'} />
          <Switch checked={form.first_order_only} onChange={(v) => set({ first_order_only: v })} label={fr ? 'Première commande uniquement' : 'First order only'} />
        </div>
        <p className="modal-note">{fr
          ? 'Sur les types de produits, catégories ou produits ciblés, les lignes éligibles sont appariées au niveau du panier. Les coupons à montant fixe ne s’appliquent que dans leur devise.'
          : 'When targeting product types, categories or products, eligible lines are matched at cart level. Fixed-amount coupons only apply in their currency.'}</p>
      </form>
    </Modal>
  );
}
