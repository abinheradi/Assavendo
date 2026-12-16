'use client';

import { Save } from 'lucide-react';
import type { AdminLang } from '../i18n';
import { statusLabel } from '../labels';
import { FULFILLMENT_NEXT } from '../types';
import { Alert, Btn, Modal } from '../ui';

export interface FulfillmentForm {
  id: string;
  status: string;
  supplier_order_ref: string;
  tracking_number: string;
  tracking_url: string;
  last_error: string;
  orderNumber?: string;
  supplierName?: string;
}

export function FulfillmentModal({
  lang,
  form,
  setForm,
  busy,
  onClose,
  onSave,
}: {
  lang: AdminLang;
  form: FulfillmentForm;
  setForm: (f: FulfillmentForm) => void;
  busy: boolean;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const fr = lang === 'fr';
  const set = (patch: Partial<FulfillmentForm>) => setForm({ ...form, ...patch });
  const nextStates = FULFILLMENT_NEXT[form.status] || [];
  return (
    <Modal
      eyebrow={fr ? 'Transmission fournisseur' : 'Supplier hand-off'}
      title={fr ? 'Mettre à jour la préparation' : 'Update fulfilment'}
      desc={form.orderNumber ? `${fr ? 'Commande' : 'Order'} ${form.orderNumber}${form.supplierName ? ` · ${form.supplierName}` : ''}` : undefined}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Annuler' : 'Cancel'}</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} onClick={(e) => onSave(e as unknown as React.FormEvent)}>
            {busy ? (fr ? 'Enregistrement…' : 'Saving…') : (fr ? 'Enregistrer la préparation' : 'Save fulfilment')}
          </Btn>
        </>
      }
    >
      <form onSubmit={onSave}>
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="field">
            <label htmlFor="fm-status">{fr ? 'Statut de la tâche' : 'Job status'}</label>
            <select id="fm-status" className="select" value={form.status} onChange={(e) => set({ status: e.target.value })}>
              <option value={form.status}>{statusLabel(form.status, lang)} {fr ? '(actuel)' : '(current)'}</option>
              {nextStates.map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
            </select>
            {nextStates.length === 0 && <span className="hint">{fr ? 'Cette tâche est dans un état final et ne peut plus changer.' : 'This job is in a final state and cannot transition further.'}</span>}
          </div>
          <div className="field">
            <label htmlFor="fm-ref">{fr ? 'Référence de commande fournisseur' : 'Supplier order reference'}</label>
            <input id="fm-ref" className="input" maxLength={160} value={form.supplier_order_ref} onChange={(e) => set({ supplier_order_ref: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="fm-tracking">{fr ? 'Numéro de suivi' : 'Tracking number'}</label>
            <input id="fm-tracking" className="input" maxLength={160} value={form.tracking_number} onChange={(e) => set({ tracking_number: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="fm-url">{fr ? 'URL de suivi (HTTPS)' : 'Tracking URL (HTTPS)'}</label>
            <input id="fm-url" className="input" type="url" placeholder="https://…" value={form.tracking_url} onChange={(e) => set({ tracking_url: e.target.value })} />
            <span className="hint">{fr ? 'Doit utiliser le schéma https:// et faire 2000 caractères au maximum.' : 'Must use the https:// scheme and be 2000 characters or fewer.'}</span>
          </div>
          <div className="field">
            <label htmlFor="fm-error">{fr ? 'Note de problème (pour les tâches échouées)' : 'Issue note (for failed jobs)'}</label>
            <textarea id="fm-error" className="textarea" rows={2} maxLength={1000} value={form.last_error} onChange={(e) => set({ last_error: e.target.value })} />
          </div>
          {form.tracking_url && !/^https:\/\//i.test(form.tracking_url) && (
            <Alert kind="warn">{fr ? 'L’URL de suivi doit commencer par https://' : 'Tracking URL must start with https://'}</Alert>
          )}
        </div>
      </form>
    </Modal>
  );
}
