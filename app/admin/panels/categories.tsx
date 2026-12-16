'use client';

import { useState } from 'react';
import { FolderTree, Plus, Save, Trash2 } from 'lucide-react';
import type { AdminLang } from '../i18n';
import type { Row } from '../types';
import { Btn, Chip, Empty, Modal } from '../ui';

interface CategoryDraft {
  id: string;
  slug: string;
  name_en: string;
  name_fr: string;
  sort_order: string;
  active: boolean;
}

const BLANK: CategoryDraft = { id: '', slug: '', name_en: '', name_fr: '', sort_order: '0', active: true };

export function CategoriesPanel({
  lang,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  lang: AdminLang;
  categories: Row[];
  onClose: () => void;
  onSave: (payload: { slug: string; name_en: string; name_fr: string; sort_order: number; active: boolean }, id?: string) => Promise<void>;
  onDelete: (row: { id: string; name_en: string }) => Promise<void>;
}) {
  const fr = lang === 'fr';
  const [draft, setDraft] = useState<CategoryDraft>(BLANK);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<CategoryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        slug: draft.slug.trim().toLowerCase(),
        name_en: draft.name_en.trim(),
        name_fr: draft.name_fr.trim(),
        sort_order: Number(draft.sort_order) || 0,
        active: draft.active,
      }, draft.id || undefined);
      setDraft(BLANK);
    } catch { /* toast handled by caller */ } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      eyebrow="Catalogue"
      title={fr ? 'Catégories' : 'Categories'}
      desc={fr
        ? 'Regroupez les produits par catégories bilingues. Désactivez plutôt que de supprimer quand des produits les référencent encore.'
        : 'Group products into bilingual categories. Deactivate instead of deleting when products still reference them.'}
      onClose={onClose}
      size="md"
      footer={<Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>}
    >
      {categories.length ? (
        <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 460 }}>
            <thead><tr><th>Slug</th><th>English</th><th>Français</th><th>{fr ? 'Ordre' : 'Order'}</th><th>{fr ? 'Statut' : 'Status'}</th><th><span className="sr-only">{fr ? 'Actions' : 'Actions'}</span></th></tr></thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id}>
                  <td><code style={{ fontSize: 12 }}>{c.slug}</code></td>
                  <td><span className="cell-main">{c.name_en}</span></td>
                  <td>{c.name_fr}</td>
                  <td>{c.sort_order}</td>
                  <td><Chip tone={c.active ? 'ok' : 'muted'}>{c.active ? (fr ? 'Active' : 'Active') : (fr ? 'Masquée' : 'Hidden')}</Chip></td>
                  <td>
                    <div className="adm-row-actions">
                      <button type="button" className="adm-link-btn" onClick={() => setDraft({ id: c.id, slug: c.slug || '', name_en: c.name_en || '', name_fr: c.name_fr || '', sort_order: String(c.sort_order ?? 0), active: c.active !== false })}>{fr ? 'Modifier' : 'Edit'}</button>
                      <button type="button" className="adm-link-btn danger" onClick={() => void onDelete({ id: c.id, name_en: c.name_en || c.slug })} aria-label={`${fr ? 'Supprimer' : 'Delete'} ${c.name_en}`}><Trash2 size={14} aria-hidden="true" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<FolderTree size={20} />} title={fr ? 'Aucune catégorie pour l’instant' : 'No categories yet'} text={fr ? 'Créez une catégorie pour regrouper les produits dans la navigation de la boutique.' : 'Create a category to group products in the storefront navigation.'} />
      )}

      <div className="adm-section-title"><h3>{draft.id ? (fr ? 'Modifier la catégorie' : 'Edit category') : (fr ? 'Nouvelle catégorie' : 'New category')}</h3></div>
      <form onSubmit={submit}>
        <div className="adm-form-grid">
          <div className="field">
            <label htmlFor="cat-slug">Slug</label>
            <input id="cat-slug" className="input" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={draft.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })} />
          </div>
          <div className="field">
            <label htmlFor="cat-order">{fr ? 'Ordre de tri' : 'Sort order'}</label>
            <input id="cat-order" className="input" type="number" step="1" value={draft.sort_order} onChange={(e) => set({ sort_order: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cat-en">{fr ? 'Nom — Anglais' : 'Name — English'}</label>
            <input id="cat-en" className="input" required maxLength={120} value={draft.name_en} onChange={(e) => set({ name_en: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cat-fr">Nom — Français</label>
            <input id="cat-fr" className="input" required maxLength={120} value={draft.name_fr} onChange={(e) => set({ name_fr: e.target.value })} />
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
          <label className="adm-check" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />
            <span>{fr ? 'Active' : 'Active'}</span>
          </label>
          {draft.id && <Btn variant="ghost" size="sm" onClick={() => setDraft(BLANK)}>{fr ? 'Annuler la modification' : 'Cancel edit'}</Btn>}
          <span style={{ flex: 1 }} />
          <Btn type="submit" variant="primary" size="sm" loading={saving} icon={<Save size={14} aria-hidden="true" />}>
            {saving ? (fr ? 'Enregistrement…' : 'Saving…') : draft.id ? (fr ? 'Enregistrer la catégorie' : 'Save category') : (fr ? 'Ajouter une catégorie' : 'Add category')}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
