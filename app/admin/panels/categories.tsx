'use client';

import { useState } from 'react';
import { FolderTree, Plus, Save, Trash2 } from 'lucide-react';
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
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  categories: Row[];
  onClose: () => void;
  onSave: (payload: { slug: string; name_en: string; name_fr: string; sort_order: number; active: boolean }, id?: string) => Promise<void>;
  onDelete: (row: { id: string; name_en: string }) => Promise<void>;
}) {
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
      title="Categories"
      desc="Group products into bilingual categories. Deactivate instead of deleting when products still reference them."
      onClose={onClose}
      size="md"
      footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}
    >
      {categories.length ? (
        <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 460 }}>
            <thead><tr><th>Slug</th><th>English</th><th>Français</th><th>Order</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id}>
                  <td><code style={{ fontSize: 12 }}>{c.slug}</code></td>
                  <td><span className="cell-main">{c.name_en}</span></td>
                  <td>{c.name_fr}</td>
                  <td>{c.sort_order}</td>
                  <td><Chip tone={c.active ? 'ok' : 'muted'}>{c.active ? 'Active' : 'Hidden'}</Chip></td>
                  <td>
                    <div className="adm-row-actions">
                      <button type="button" className="adm-link-btn" onClick={() => setDraft({ id: c.id, slug: c.slug || '', name_en: c.name_en || '', name_fr: c.name_fr || '', sort_order: String(c.sort_order ?? 0), active: c.active !== false })}>Edit</button>
                      <button type="button" className="adm-link-btn danger" onClick={() => void onDelete({ id: c.id, name_en: c.name_en || c.slug })} aria-label={`Delete ${c.name_en}`}><Trash2 size={14} aria-hidden="true" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<FolderTree size={20} />} title="No categories yet" text="Create a category to group products in the storefront navigation." />
      )}

      <div className="adm-section-title"><h3>{draft.id ? 'Edit category' : 'New category'}</h3></div>
      <form onSubmit={submit}>
        <div className="adm-form-grid">
          <div className="field">
            <label htmlFor="cat-slug">Slug</label>
            <input id="cat-slug" className="input" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={draft.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })} />
          </div>
          <div className="field">
            <label htmlFor="cat-order">Sort order</label>
            <input id="cat-order" className="input" type="number" step="1" value={draft.sort_order} onChange={(e) => set({ sort_order: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cat-en">Name — English</label>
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
            <span>Active</span>
          </label>
          {draft.id && <Btn variant="ghost" size="sm" onClick={() => setDraft(BLANK)}>Cancel edit</Btn>}
          <span style={{ flex: 1 }} />
          <Btn type="submit" variant="primary" size="sm" loading={saving} icon={<Save size={14} aria-hidden="true" />}>
            {saving ? 'Saving…' : draft.id ? 'Save category' : 'Add category'}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
