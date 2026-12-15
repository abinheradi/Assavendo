'use client';

import { Save } from 'lucide-react';
import { Btn, Modal } from '../ui';

export interface SupplierForm {
  id: string;
  name: string;
  contact_email: string;
  shipping_regions: string;
  sla_days: string;
  api_secret_ref: string;
  status: string;
}

export function blankSupplier(): SupplierForm {
  return { id: '', name: '', contact_email: '', shipping_regions: '', sla_days: '', api_secret_ref: '', status: 'active' };
}

export function SupplierModal({
  form,
  setForm,
  busy,
  onClose,
  onSave,
}: {
  form: SupplierForm;
  setForm: (f: SupplierForm) => void;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const set = (patch: Partial<SupplierForm>) => setForm({ ...form, ...patch });
  return (
    <Modal
      eyebrow="Partner network"
      title={form.id ? 'Edit supplier' : 'Add supplier'}
      desc="Suppliers receive physical order items. Only the secret reference is stored here."
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? 'Saving…' : form.id ? 'Save supplier' : 'Add supplier'}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="field">
            <label htmlFor="sm-name">Company or supplier name</label>
            <input id="sm-name" className="input" required minLength={2} maxLength={160} value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="sm-email">Operations contact email</label>
            <input id="sm-email" className="input" type="email" value={form.contact_email} onChange={(e) => set({ contact_email: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="sm-regions">Shipping regions (ISO country codes)</label>
            <input id="sm-regions" className="input" placeholder="FR, BE, DE" value={form.shipping_regions} onChange={(e) => set({ shipping_regions: e.target.value })} />
            <span className="hint">Comma-separated.</span>
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-sla">Target fulfilment SLA (days)</label>
              <input id="sm-sla" className="input" type="number" min="0" max="365" step="1" value={form.sla_days} onChange={(e) => set({ sla_days: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="sm-status">Status</label>
              <select id="sm-status" className="select" value={form.status} onChange={(e) => set({ status: e.target.value })}>
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="paused">Paused</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="sm-secret">Server secret reference</label>
            <input id="sm-secret" className="input" placeholder="SUPPLIER_API_KEY" value={form.api_secret_ref} onChange={(e) => set({ api_secret_ref: e.target.value.toUpperCase() })} />
            <span className="hint">Uppercase letters, digits and underscores (e.g. SUPPLIER_API_KEY). Only the variable name is saved.</span>
          </div>
          <p className="modal-note">Credentials must be stored as encrypted Vercel environment variables; only the variable name is saved here. Pausing a supplier deactivates physical products and zones that depend on it.</p>
        </div>
      </form>
    </Modal>
  );
}
