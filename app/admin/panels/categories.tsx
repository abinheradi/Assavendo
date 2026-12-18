'use client';

import { useState } from 'react';
import { FolderTree, Save, Trash2 } from 'lucide-react';
import type { AdminLang } from '../i18n';
import { PRODUCT_TYPES, type Row } from '../types';
import { Btn, Chip, Empty, Modal } from '../ui';
import { normalizeAttributes, type CategoryAttribute } from '../../../lib/commerce/category-roles';

interface CategoryDraft {
  id: string;
  slug: string;
  name_en: string;
  name_fr: string;
  sort_order: string;
  active: boolean;
  parent_id: string | null;
  product_type: string;
  unit_label: string;
  /** One attribute per line: key | Libellé FR | Libellé EN | type | options */
  attributes: string;
}

const BLANK: CategoryDraft = {
  id: '', slug: '', name_en: '', name_fr: '', sort_order: '0', active: true, parent_id: null,
  product_type: '', unit_label: '', attributes: '',
};

/** Attribute sheet ↔ the one-line-per-attribute text the admin actually edits. */
export function attributesToText(value: unknown): string {
  return normalizeAttributes(value)
    .map((a) => [a.key, a.fr, a.en, a.type, (a.options ?? []).join(',')].join(' | ').replace(/\s*\|\s*$/, ''))
    .join('\n');
}

export function textToAttributes(raw: string): CategoryAttribute[] {
  const out: unknown[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const parts = line.split('|').map((p) => p.trim());
    if (!parts[0]) continue;
    const [key, fr, en, type, options] = parts;
    out.push({
      key,
      fr: fr || key,
      en: en || fr || key,
      type: (type === 'number' || type === 'select' ? type : 'text'),
      options: options ? options.split(',').map((o) => o.trim()).filter(Boolean) : undefined,
    });
  }
  return normalizeAttributes(out);
}

function byOrder(a: Row, b: Row) {
  return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.name_en || a.slug).localeCompare(String(b.name_en || b.slug));
}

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
  onSave: (payload: {
    slug: string; name_en: string; name_fr: string; sort_order: number; active: boolean; parent_id: string | null;
    product_type: string | null; unit_label: string | null; attribute_schema: CategoryAttribute[];
  }, id?: string) => Promise<void>;
  onDelete: (row: { id: string; name_en: string }) => Promise<void>;
}) {
  const fr = lang === 'fr';
  const [draft, setDraft] = useState<CategoryDraft>(BLANK);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<CategoryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const byId = new Map(categories.map((c) => [String(c.id), c]));
  const childrenOf = (id: string) => categories.filter((c) => c.parent_id === id).sort(byOrder);
  const depthOf = (c: Row): number => {
    let depth = 0;
    let current: Row | undefined = c;
    while (current?.parent_id && depth < 3) {
      current = byId.get(String(current.parent_id));
      depth += 1;
    }
    return depth;
  };
  const roots = categories.filter((c) => !c.parent_id || !byId.has(String(c.parent_id))).sort(byOrder);
  const parentName = (id: string | null) => {
    if (!id) return null;
    const p = byId.get(id);
    return p ? (fr ? p.name_fr : p.name_en) || p.slug : null;
  };
  /* Flat rows: each branch rendered depth-first, children indented under their parent. */
  const rows: Array<{ c: Row; depth: number }> = [];
  const pushTree = (node: Row, depth: number) => {
    rows.push({ c: node, depth });
    if (depth < 2) for (const child of childrenOf(String(node.id))) pushTree(child, depth + 1);
  };
  for (const root of roots) pushTree(root, depthOf(root));
  /* Orphans (parent missing) still render, at root level. */
  const listed = new Set(rows.map((r) => r.c.id));
  for (const c of categories.slice().sort(byOrder)) if (!listed.has(c.id)) rows.push({ c, depth: 0 });

  /* A parent may sit at depth 0 or 1 (so the child stays within 3 levels);
     a node that already has subcategories may only be attached to a family. */
  const hasChildren = (id: string) => categories.some((c) => c.parent_id === id);
  const parentOptions = categories
    .filter((c) => String(c.id) !== draft.id && depthOf(c) <= 1 && (depthOf(c) === 0 || !hasChildren(draft.id)))
    .sort(byOrder);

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
        parent_id: draft.parent_id || null,
        product_type: draft.product_type || null,
        unit_label: draft.unit_label.trim() || null,
        attribute_schema: textToAttributes(draft.attributes),
      }, draft.id || undefined);
      setDraft(BLANK);
    } catch { /* toast handled by caller */ } finally {
      setSaving(false);
    }
  }

  const editing = Boolean(draft.id);
  const addingChild = !editing && Boolean(draft.parent_id);
  const depthOfId = (id: string | null) => {
    const node = id ? byId.get(id) : undefined;
    return node ? depthOf(node) : 0;
  };
  const addingUnderFamily = addingChild && depthOfId(draft.parent_id) === 0;
  const sectionTitle = editing
    ? (fr ? 'Modifier la catégorie' : 'Edit category')
    : addingChild
      ? `${addingUnderFamily ? (fr ? 'Nouvelle catégorie de' : 'New category of') : (fr ? 'Nouvelle sous-catégorie de' : 'New subcategory of')} « ${parentName(draft.parent_id) ?? '—'} »`
      : (fr ? 'Nouvelle catégorie' : 'New category');

  return (
    <Modal
      eyebrow="Catalogue"
      title={fr ? 'Catégories' : 'Categories'}
      desc={fr
        ? 'Regroupez les produits par catégories bilingues, avec sous-catégories si besoin. Désactivez plutôt que de supprimer quand des produits les référencent encore.'
        : 'Group products into bilingual categories, with subcategories when needed. Deactivate instead of deleting when products still reference them.'}
      onClose={onClose}
      size="md"
      footer={<Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>}
    >
      {rows.length ? (
        <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 460 }}>
            <thead><tr><th>Slug</th><th>English</th><th>Français</th><th>{fr ? 'Rôle' : 'Role'}</th><th>{fr ? 'Ordre' : 'Order'}</th><th>{fr ? 'Statut' : 'Status'}</th><th><span className="sr-only">{fr ? 'Actions' : 'Actions'}</span></th></tr></thead>
            <tbody>
              {rows.map(({ c, depth }) => (
                <tr key={c.id}>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, paddingLeft: depth * 18 }}>
                      {depth > 0 && <span aria-hidden="true" style={{ color: 'var(--adm-ink-3)' }}>└</span>}
                      <code style={{ fontSize: 12 }}>{c.slug}</code>
                    </span>
                  </td>
                  <td><span className="cell-main">{c.name_en}</span></td>
                  <td>{c.name_fr}</td>
                  <td>
                    {c.product_type
                      ? <Chip tone="info">{String(c.product_type).replace(/_/g, ' ')}</Chip>
                      : <span className="hint">{fr ? 'hérité' : 'inherited'}</span>}
                  </td>
                  <td>{c.sort_order}</td>
                  <td>
                    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                      <Chip tone={c.active ? 'ok' : 'muted'}>{c.active ? 'Active' : (fr ? 'Masquée' : 'Hidden')}</Chip>
                      {depth > 0 && <Chip tone="info">{depth === 1 ? (fr ? 'Catégorie' : 'Category') : (fr ? 'Sous-catégorie' : 'Subcategory')}</Chip>}
                    </span>
                  </td>
                  <td>
                    <div className="adm-row-actions">
                      {depth < 2 && (
                        <button type="button" className="adm-link-btn" onClick={() => setDraft({ ...BLANK, parent_id: c.id, sort_order: String(childrenOf(String(c.id)).length) })}>+ {depth === 0 ? (fr ? 'Catégorie' : 'Category') : (fr ? 'Sous-catégorie' : 'Subcategory')}</button>
                      )}
                      <button type="button" className="adm-link-btn" onClick={() => setDraft({
                        id: c.id,
                        slug: c.slug || '',
                        name_en: c.name_en || '',
                        name_fr: c.name_fr || '',
                        sort_order: String(c.sort_order ?? 0),
                        active: c.active !== false,
                        parent_id: c.parent_id ?? null,
                        product_type: String(c.product_type ?? ''),
                        unit_label: String(c.unit_label ?? ''),
                        attributes: attributesToText(c.attribute_schema),
                      })}>{fr ? 'Modifier' : 'Edit'}</button>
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

      <div className="adm-section-title"><h3>{sectionTitle}</h3></div>
      <form onSubmit={submit}>
        <div className="adm-form-grid">
          <div className="field">
            <label htmlFor="cat-parent">{fr ? 'Catégorie parente' : 'Parent category'}</label>
            <select id="cat-parent" className="select" value={draft.parent_id ?? ''} onChange={(e) => set({ parent_id: e.target.value || null })}>
              <option value="">{fr ? '— Famille (aucune parente) —' : '— Family (no parent) —'}</option>
              {parentOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {depthOf(r) === 0 ? '' : '\u00a0\u00a0\u00a0└ '}
                  {fr ? r.name_fr : r.name_en}
                </option>
              ))}
            </select>
            <span className="hint">{fr ? 'Trois niveaux : famille → catégorie → sous-catégorie. Une catégorie qui a déjà des sous-catégories ne peut être placée que sous une famille.' : 'Three levels: family → category → subcategory. A category that already has subcategories can only sit under a family.'}</span>
          </div>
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

        <div className="adm-section-title"><h3>{fr ? 'Rôle de la catégorie' : 'Category role'}</h3></div>
        <div className="adm-form-grid">
          <div className="field">
            <label htmlFor="cat-type">{fr ? 'Type de produit de cette catégorie' : 'Product type of this category'}</label>
            <select id="cat-type" className="select" value={draft.product_type} onChange={(e) => set({ product_type: e.target.value })}>
              <option value="">{fr ? 'Hérité de la catégorie parente' : 'Inherited from the parent'}</option>
              {PRODUCT_TYPES.map(([value, label]) => <option key={value} value={value}>{fr ? label : label}</option>)}
            </select>
            <span className="hint">{fr
              ? 'Un produit créé dans cette catégorie reçoit ce type : un téléchargement ne demandera ni fournisseur ni poids, une prestation ne demandera pas d’expédition.'
              : 'A product created in this category gets this type: a download asks for no supplier or weight, a service asks for no shipping.'}</span>
          </div>
          <div className="field">
            <label htmlFor="cat-unit">{fr ? 'Unité de vente' : 'Selling unit'}</label>
            <input id="cat-unit" className="input" maxLength={40} placeholder={fr ? 'unité, licence, heure…' : 'unit, licence, hour…'} value={draft.unit_label} onChange={(e) => set({ unit_label: e.target.value })} />
            <span className="hint">{fr ? 'Reprise dans le formulaire produit quand elle n’est pas déjà remplie.' : 'Applied to the product form when it is not filled in yet.'}</span>
          </div>
        </div>
        <div className="field">
          <label htmlFor="cat-attributes">{fr ? 'Caractéristiques propres à cette catégorie' : 'Characteristics specific to this category'}</label>
          <textarea
            id="cat-attributes"
            className="textarea"
            rows={5}
            placeholder={'format | Format | Format | select | PDF,EPUB\npages | Nombre de pages | Pages | number'}
            value={draft.attributes}
            onChange={(e) => set({ attributes: e.target.value })}
          />
          <span className="hint">{fr
            ? 'Une ligne par caractéristique : clé | libellé français | libellé anglais | texte, nombre ou select | options séparées par des virgules. Les sous-catégories héritent de celles de la catégorie parente.'
            : 'One line per characteristic: key | French label | English label | text, number or select | comma-separated options. Subcategories inherit from their parent.'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
          <label className="adm-check" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />
            <span>{fr ? 'Active' : 'Active'}</span>
          </label>
          {(draft.id || draft.parent_id) && <Btn variant="ghost" size="sm" onClick={() => setDraft(BLANK)}>{fr ? 'Annuler' : 'Cancel'}</Btn>}
          <span style={{ flex: 1 }} />
          <Btn type="submit" variant="primary" size="sm" loading={saving} icon={<Save size={14} aria-hidden="true" />}>
            {saving ? (fr ? 'Enregistrement…' : 'Saving…') : editing ? (fr ? 'Enregistrer la catégorie' : 'Save category') : addingChild ? (fr ? 'Ajouter la sous-catégorie' : 'Add subcategory') : (fr ? 'Ajouter une catégorie' : 'Add category')}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
