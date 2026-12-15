'use client';

import { Save } from 'lucide-react';
import type { Row } from '../types';
import { Alert, Btn, Modal, Switch } from '../ui';

export interface ZoneForm {
  id: string;
  name: string;
  supplier_id: string;
  country_codes: string;
  amount: string;
  free_shipping_threshold: string;
  min_delivery_days: string;
  max_delivery_days: string;
  active: boolean;
}

export function blankZone(supplierId: string): ZoneForm {
  return {
    id: '', name: '', supplier_id: supplierId, country_codes: 'FR, BE', amount: '', free_shipping_threshold: '',
    min_delivery_days: '3', max_delivery_days: '10', active: true,
  };
}

export function ZoneModal({
  form,
  setForm,
  suppliers,
  baseCurrency,
  busy,
  onClose,
  onSave,
}: {
  form: ZoneForm;
  setForm: (f: ZoneForm) => void;
  suppliers: Row[];
  baseCurrency: string;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const set = (patch: Partial<ZoneForm>) => setForm({ ...form, ...patch });
  const activeSuppliers = suppliers.filter((s) => s.status === 'active');
  const countries = form.country_codes.split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
  const badCountries = countries.filter((c) => !/^[A-Z]{2}$/.test(c));
  const minDays = Number(form.min_delivery_days);
  const maxDays = Number(form.max_delivery_days);
  const rangeInvalid = Number.isFinite(minDays) && Number.isFinite(maxDays) && maxDays < minDays;

  return (
    <Modal
      eyebrow="Delivery rule"
      title={form.id ? 'Edit shipping zone' : 'Add shipping zone'}
      desc="A supplier-specific price and delivery window for a set of destination countries."
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? 'Saving…' : 'Save shipping rule'}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="field">
            <label htmlFor="zm-name">Zone name</label>
            <input id="zm-name" className="input" required minLength={2} maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="zm-supplier">Fulfilment supplier</label>
            <select id="zm-supplier" className="select" required value={form.supplier_id} onChange={(e) => set({ supplier_id: e.target.value })}>
              <option value="">Choose a supplier</option>
              {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {activeSuppliers.length === 0 && <span className="hint">Add and activate a supplier first.</span>}
          </div>
          <div className="field">
            <label htmlFor="zm-countries">Destination ISO country codes</label>
            <input id="zm-countries" className="input" required placeholder="FR, BE, DE" value={form.country_codes} onChange={(e) => set({ country_codes: e.target.value.toUpperCase() })} />
            <span className="hint">Comma-separated; one rule should cover only countries with the same charge and delivery time.</span>
            {badCountries.length > 0 && <span className="err">Invalid codes: {badCountries.join(', ')}</span>}
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="zm-amount">Shipping fee ({baseCurrency})</label>
              <input id="zm-amount" className="input" required type="number" min="0" step="0.01" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="zm-free">Free shipping from ({baseCurrency})</label>
              <input id="zm-free" className="input" type="number" min="0" step="0.01" value={form.free_shipping_threshold} onChange={(e) => set({ free_shipping_threshold: e.target.value })} placeholder="Never" />
            </div>
            <div className="field">
              <label htmlFor="zm-min">Minimum business days</label>
              <input id="zm-min" className="input" required type="number" min="0" max="365" step="1" value={form.min_delivery_days} onChange={(e) => set({ min_delivery_days: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="zm-max">Maximum business days</label>
              <input id="zm-max" className="input" required type="number" min="0" max="365" step="1" value={form.max_delivery_days} onChange={(e) => set({ max_delivery_days: e.target.value })} />
            </div>
          </div>
          {rangeInvalid && <Alert kind="error">Maximum business days cannot be less than the minimum.</Alert>}
          <Switch checked={form.active} onChange={(v) => set({ active: v })} label="Activate this shipping rule" />
        </div>
      </form>
    </Modal>
  );
}
