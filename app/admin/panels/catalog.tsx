'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Plus, Save, Trash2, Upload } from 'lucide-react';
import { formatMoney, majorToMinor } from '../../../lib/money';
import { useAdmin } from '../context';
import type { ProductRow, Row } from '../types';
import { Alert, Btn, Chip, Empty, Modal } from '../ui';

type NewTier = { min_quantity: string; max_quantity: string; unit_price: string; variant_id: string };
type NewVariant = { name_en: string; name_fr: string; sku: string; price_override: string };
type NewFile = { title: string; storage_path: string; variant_id: string; access_days: string; max_downloads: string; version: string };

const EMPTY_TIER: NewTier = { min_quantity: '', max_quantity: '', unit_price: '', variant_id: '' };
const EMPTY_VARIANT: NewVariant = { name_en: '', name_fr: '', sku: '', price_override: '' };
const EMPTY_FILE: NewFile = { title: '', storage_path: '', variant_id: '', access_days: '', max_downloads: '', version: 'v1' };

export function CatalogPanel({
  product,
  onClose,
  onChanged,
}: {
  product: ProductRow;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { api, toast, uploadFile } = useAdmin();
  const currency = product.base_currency || 'USD';
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [variants, setVariants] = useState<Row[]>([]);
  const [tiers, setTiers] = useState<Row[]>([]);
  const [files, setFiles] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [newTier, setNewTier] = useState<NewTier>(EMPTY_TIER);
  const [newVariant, setNewVariant] = useState<NewVariant>(EMPTY_VARIANT);
  const [newFile, setNewFile] = useState<NewFile>(EMPTY_FILE);
  const [dirtyTiers, setDirtyTiers] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const r = await fetch(`/api/admin/catalog?productId=${product.id}`, { cache: 'no-store' });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error || 'Could not load the product catalogue.');
      setVariants(b.variants || []);
      setTiers(b.tiers || []);
      setFiles(b.files || []);
      setDirtyTiers(false);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the product catalogue.');
    } finally {
      setLoading(false);
    }
  }, [product.id]);

  useEffect(() => { void loadCatalog(); }, [loadCatalog]);

  async function addTier() {
    if (!newTier.min_quantity || !newTier.unit_price) return;
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'POST', {
        entity: 'tier',
        product_id: product.id,
        data: {
          variant_id: newTier.variant_id || null,
          min_quantity: Number(newTier.min_quantity),
          max_quantity: newTier.max_quantity === '' ? null : Number(newTier.max_quantity),
          unit_price_minor: majorToMinor(newTier.unit_price, currency),
        },
      });
      setNewTier(EMPTY_TIER);
      toast('success', 'Volume tier added.');
      await loadCatalog();
      onChanged();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not add tier.');
    } finally {
      setBusy(false);
    }
  }

  async function addVariant() {
    if (!newVariant.name_en || !newVariant.name_fr) return;
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'POST', {
        entity: 'variant',
        product_id: product.id,
        data: {
          name_en: newVariant.name_en,
          name_fr: newVariant.name_fr,
          sku: newVariant.sku || null,
          price_override_minor: newVariant.price_override === '' ? null : majorToMinor(newVariant.price_override, currency),
        },
      });
      setNewVariant(EMPTY_VARIANT);
      toast('success', 'Variant added.');
      await loadCatalog();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not add variant.');
    } finally {
      setBusy(false);
    }
  }

  async function addFile() {
    if (!newFile.title || !newFile.storage_path) return;
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'POST', {
        entity: 'file',
        product_id: product.id,
        data: {
          title: newFile.title,
          storage_path: newFile.storage_path,
          variant_id: newFile.variant_id || null,
          version: newFile.version || 'v1',
          access_days: newFile.access_days === '' ? null : Number(newFile.access_days),
          max_downloads: newFile.max_downloads === '' ? null : Number(newFile.max_downloads),
        },
      });
      setNewFile(EMPTY_FILE);
      toast('success', 'Digital file attached.');
      await loadCatalog();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not attach file.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(file: File | null) {
    if (!file) return;
    setUploading(true);
    try {
      const stored = await uploadFile(file, product.id);
      setNewFile((f) => ({
        ...f,
        title: f.title || file.name.replace(/\.[^.]+$/, '').slice(0, 160),
        storage_path: stored.path,
      }));
      toast('success', `Uploaded ${file.name} to the private product-files bucket.`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function removeItem(entity: 'variant' | 'tier' | 'file', row: Row) {
    setBusy(true);
    try {
      await api('/api/admin/catalog', 'DELETE', { entity, id: row.id });
      toast('success', entity === 'tier' ? 'Tier removed.' : entity === 'variant' ? 'Variant removed.' : 'File detached.');
      await loadCatalog();
      onChanged();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not remove item.');
    } finally {
      setBusy(false);
    }
  }

  function patchTier(id: string, patch: Partial<Row>) {
    setTiers((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    setDirtyTiers(true);
  }

  async function saveTiers() {
    setBusy(true);
    try {
      const payload = tiers.map((t) => ({
        variant_id: t.variant_id || null,
        min_quantity: Number(t.min_quantity),
        max_quantity: t.max_quantity === null || t.max_quantity === '' ? null : Number(t.max_quantity),
        unit_price_minor: Number(t.unit_price_minor),
      }));
      await api('/api/admin/catalog', 'PUT', { mode: 'tiers', productId: product.id, tiers: payload });
      toast('success', 'Volume tiers saved.');
      await loadCatalog();
      onChanged();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not save tiers.');
    } finally {
      setBusy(false);
    }
  }

  const variantName = (id: string | null | undefined) => variants.find((v) => v.id === id)?.name_en || 'All variants';

  return (
    <Modal
      eyebrow="Variants · tiers · files"
      title={product.title_en}
      desc={`/${product.slug} · ${currency}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          {dirtyTiers && (
            <div className="left">
              <Btn variant="primary" size="sm" icon={<Save size={14} aria-hidden="true" />} loading={busy} onClick={() => void saveTiers()}>Save tier changes</Btn>
            </div>
          )}
          <Btn variant="secondary" onClick={onClose}>Close</Btn>
        </>
      }
    >
      {loadError && <Alert kind="error">{loadError}</Alert>}
      {loading && <p style={{ color: 'var(--adm-ink-3)', fontSize: 13 }}>Loading catalogue…</p>}
      {!loading && (
        <>
          <div className="adm-section-title"><h3>Volume price tiers</h3></div>
          {tiers.length ? (
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 560 }}>
                <thead><tr><th>Min qty</th><th>Max qty</th><th>Unit price ({currency})</th><th>Variant</th><th><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>
                  {tiers.map((t) => (
                    <tr key={t.id}>
                      <td><input className="input input-sm" type="number" min="0.001" step="any" aria-label="Minimum quantity" value={String(t.min_quantity)} onChange={(e) => patchTier(t.id, { min_quantity: e.target.value })} /></td>
                      <td><input className="input input-sm" type="number" min="0.001" step="any" aria-label="Maximum quantity" placeholder="∞" value={t.max_quantity == null ? '' : String(t.max_quantity)} onChange={(e) => patchTier(t.id, { max_quantity: e.target.value === '' ? null : e.target.value })} /></td>
                      <td>
                        <div className="adm-inline-edit">
                          <input
                            className="input input-sm"
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label="Unit price"
                            value={(Number(t.unit_price_minor) / (10 ** (currency === 'JPY' ? 0 : 2))).toFixed(currency === 'JPY' ? 0 : 2)}
                            onChange={(e) => patchTier(t.id, { unit_price_minor: majorToMinor(e.target.value, currency) })}
                          />
                          <span style={{ fontSize: 12, color: 'var(--adm-ink-3)' }}>{formatMoney(t.unit_price_minor, currency)}</span>
                        </div>
                      </td>
                      <td>{variantName(t.variant_id)}</td>
                      <td>
                        <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} aria-label="Remove tier" onClick={() => void removeItem('tier', t)} disabled={busy} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Plus size={18} />} title="No volume tiers" text="Add quantity breaks to reward larger orders." />
          )}
          <div className="adm-form-grid" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="nt-min">Min qty</label>
              <input id="nt-min" className="input" type="number" min="0.001" step="any" value={newTier.min_quantity} onChange={(e) => setNewTier({ ...newTier, min_quantity: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nt-max">Max qty (optional)</label>
              <input id="nt-max" className="input" type="number" min="0.001" step="any" value={newTier.max_quantity} onChange={(e) => setNewTier({ ...newTier, max_quantity: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nt-price">Unit price ({currency})</label>
              <input id="nt-price" className="input" type="number" min="0" step="0.01" value={newTier.unit_price} onChange={(e) => setNewTier({ ...newTier, unit_price: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nt-variant">Variant</label>
              <select id="nt-variant" className="select" value={newTier.variant_id} onChange={(e) => setNewTier({ ...newTier, variant_id: e.target.value })}>
                <option value="">All variants</option>
                {variants.map((v) => <option key={v.id} value={v.id}>{v.name_en}</option>)}
              </select>
            </div>
          </div>
          <Btn variant="secondary" size="sm" style={{ marginTop: 10 }} disabled={busy || !newTier.min_quantity || !newTier.unit_price} icon={<Plus size={14} aria-hidden="true" />} onClick={() => void addTier()}>
            Add tier
          </Btn>

          <div className="adm-section-title"><h3>Variants</h3></div>
          {variants.length ? (
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
                <thead><tr><th>Name EN</th><th>Name FR</th><th>SKU</th><th>Price override</th><th><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>
                  {variants.map((v) => (
                    <tr key={v.id}>
                      <td><span className="cell-main">{v.name_en}</span></td>
                      <td>{v.name_fr}</td>
                      <td>{v.sku || '—'}</td>
                      <td>{v.price_override_minor != null ? formatMoney(v.price_override_minor, currency) : '—'}</td>
                      <td><Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} aria-label="Remove variant" onClick={() => void removeItem('variant', v)} disabled={busy} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Plus size={18} />} title="No variants" text="Variants let you offer sizes, formats or licence tiers." />
          )}
          <div className="adm-form-grid" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="nv-en">Name EN</label>
              <input id="nv-en" className="input" value={newVariant.name_en} onChange={(e) => setNewVariant({ ...newVariant, name_en: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nv-fr">Name FR</label>
              <input id="nv-fr" className="input" value={newVariant.name_fr} onChange={(e) => setNewVariant({ ...newVariant, name_fr: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nv-sku">SKU</label>
              <input id="nv-sku" className="input" value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="nv-price">Price override ({currency})</label>
              <input id="nv-price" className="input" type="number" min="0" step="0.01" value={newVariant.price_override} onChange={(e) => setNewVariant({ ...newVariant, price_override: e.target.value })} />
            </div>
          </div>
          <Btn variant="secondary" size="sm" style={{ marginTop: 10 }} disabled={busy || !newVariant.name_en || !newVariant.name_fr} icon={<Plus size={14} aria-hidden="true" />} onClick={() => void addVariant()}>
            Add variant
          </Btn>

          <div className="adm-section-title"><h3>Digital files</h3></div>
          {files.length ? (
            <div style={{ display: 'grid' }}>
              {files.map((f) => (
                <div className="adm-file-row" key={f.id}>
                  <FileText size={18} aria-hidden="true" style={{ color: 'var(--adm-ink-3)', flex: 'none' }} />
                  <div>
                    <b>{f.title}</b>
                    <span><code>{f.storage_bucket}/{f.storage_path}</code> · {f.version || 'v1'} · {f.access_days ? `${f.access_days} days` : 'unlimited access'} · {f.max_downloads ?? '∞'} downloads · {variantName(f.variant_id)}</span>
                  </div>
                  <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} aria-label="Remove file" onClick={() => void removeItem('file', f)} disabled={busy} />
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={<FileText size={18} />} title="No digital files attached" text="Upload the deliverable or paste its storage path in the private product-files bucket." />
          )}
          <div className="adm-upload-box" style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                <Upload size={14} aria-hidden="true" /> {uploading ? 'Uploading…' : 'Upload file'}
                <input type="file" style={{ display: 'none' }} disabled={uploading} onChange={(e) => { void handleUpload(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </label>
              <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>or attach an existing object below (200 MB maximum per file).</span>
            </div>
            <div className="adm-form-grid">
              <div className="field">
                <label htmlFor="nf-title">File title</label>
                <input id="nf-title" className="input" value={newFile.title} onChange={(e) => setNewFile({ ...newFile, title: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-path">Storage path</label>
                <input id="nf-path" className="input" placeholder="folder/file.zip" value={newFile.storage_path} onChange={(e) => setNewFile({ ...newFile, storage_path: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-variant">Variant</label>
                <select id="nf-variant" className="select" value={newFile.variant_id} onChange={(e) => setNewFile({ ...newFile, variant_id: e.target.value })}>
                  <option value="">All variants</option>
                  {variants.map((v) => <option key={v.id} value={v.id}>{v.name_en}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="nf-version">Version</label>
                <input id="nf-version" className="input" value={newFile.version} onChange={(e) => setNewFile({ ...newFile, version: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-days">Access days (optional)</label>
                <input id="nf-days" className="input" type="number" min="1" step="1" value={newFile.access_days} onChange={(e) => setNewFile({ ...newFile, access_days: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="nf-max">Max downloads (optional)</label>
                <input id="nf-max" className="input" type="number" min="1" step="1" value={newFile.max_downloads} onChange={(e) => setNewFile({ ...newFile, max_downloads: e.target.value })} />
              </div>
            </div>
            <div>
              <Btn variant="secondary" size="sm" disabled={busy || !newFile.title || !newFile.storage_path} icon={<Plus size={14} aria-hidden="true" />} onClick={() => void addFile()}>
                Attach file
              </Btn>
            </div>
          </div>
          <p className="modal-note">Files live in the private <code>product-files</code> Supabase Storage bucket and are served only through signed download tokens after payment. Uploads are limited to 200 MB.</p>
          <div style={{ marginTop: 8 }}><Chip tone="info">Product ID {product.id.slice(0, 8)}</Chip></div>
        </>
      )}
    </Modal>
  );
}
