'use client';

import { Save } from 'lucide-react';
import type { AdminLang } from '../i18n';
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
  return (
    <Modal
      eyebrow={fr ? 'Réseau de partenaires' : 'Partner network'}
      title={form.id ? (fr ? 'Modifier le fournisseur' : 'Edit supplier') : (fr ? 'Ajouter un fournisseur' : 'Add supplier')}
      desc={fr
        ? 'Les fournisseurs reçoivent les articles physiques. Seule la référence du secret est enregistrée ici.'
        : 'Suppliers receive physical order items. Only the secret reference is stored here.'}
      onClose={onClose}
      size="sm"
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
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="field">
            <label htmlFor="sm-name">{fr ? 'Nom de l’entreprise ou du fournisseur' : 'Company or supplier name'}</label>
            <input id="sm-name" className="input" required minLength={2} maxLength={160} value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="sm-email">{fr ? 'E-mail de contact opérationnel' : 'Operations contact email'}</label>
            <input id="sm-email" className="input" type="email" value={form.contact_email} onChange={(e) => set({ contact_email: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="sm-regions">{fr ? 'Régions de livraison (codes pays ISO)' : 'Shipping regions (ISO country codes)'}</label>
            <input id="sm-regions" className="input" placeholder="FR, BE, DE" value={form.shipping_regions} onChange={(e) => set({ shipping_regions: e.target.value })} />
            <span className="hint">{fr ? 'Séparés par des virgules.' : 'Comma-separated.'}</span>
          </div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="sm-sla">{fr ? 'SLA de préparation cible (jours)' : 'Target fulfilment SLA (days)'}</label>
              <input id="sm-sla" className="input" type="number" min="0" max="365" step="1" value={form.sla_days} onChange={(e) => set({ sla_days: e.target.value })} />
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
          <div className="field">
            <label htmlFor="sm-secret">{fr ? 'Référence du secret serveur' : 'Server secret reference'}</label>
            <input id="sm-secret" className="input" placeholder="SUPPLIER_API_KEY" value={form.api_secret_ref} onChange={(e) => set({ api_secret_ref: e.target.value.toUpperCase() })} />
            <span className="hint">{fr ? 'Lettres majuscules, chiffres et underscores (ex. SUPPLIER_API_KEY). Seul le nom de variable est enregistré.' : 'Uppercase letters, digits and underscores (e.g. SUPPLIER_API_KEY). Only the variable name is saved.'}</span>
          </div>
          <p className="modal-note">{fr
            ? 'Les identifiants doivent être stockés dans des variables d’environnement Vercel chiffrées ; seul le nom de variable est enregistré ici. Mettre un fournisseur en pause désactive les produits physiques et les zones qui en dépendent.'
            : 'Credentials must be stored as encrypted Vercel environment variables; only the variable name is saved here. Pausing a supplier deactivates physical products and zones that depend on it.'}</p>
        </div>
      </form>
    </Modal>
  );
}
