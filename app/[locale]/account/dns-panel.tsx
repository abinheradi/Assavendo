'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, Waypoints } from 'lucide-react';

/**
 * Gestion des DNS par le client, dans son compte.
 *
 * Le client ne lit jamais le nom de notre fournisseur DNS ni un code d'erreur technique : il voit
 * ses enregistrements, leur état réel (« actif », « en attente ») et une seule action quand il faut
 * activer la gestion. Tout le reste — zone, serveurs de noms, appel d'API — est fait côté serveur.
 */

type Loc = 'fr' | 'en';

const T = {
  title: { fr: 'Gérer les DNS', en: 'Manage DNS' },
  intro: {
    fr: 'Ajoutez ici les enregistrements de votre domaine : adresse du site, sous-domaine, e-mail, vérification. Ils sont appliqués en quelques secondes.',
    en: 'Add your domain records here: website address, subdomain, e-mail, verification. They apply within seconds.',
  },
  needActivation: {
    fr: 'La gestion DNS de ce domaine n’est pas encore activée. Un clic crée la zone et pointe le domaine vers nos serveurs de noms.',
    en: 'DNS management is not enabled for this domain yet. One click creates the zone and points the domain at our name servers.',
  },
  activate: { fr: 'Activer la gestion DNS', en: 'Enable DNS management' },
  notRegistered: {
    fr: 'Votre domaine est en cours d’enregistrement. La gestion DNS s’ouvrira d’elle-même dès qu’il sera créé — sous un jour ouvré — sans aucune démarche de votre part.',
    en: 'Your domain is still being registered. DNS management opens by itself as soon as it exists — within one business day — with nothing for you to do.',
  },
  activating: { fr: 'Activation…', en: 'Enabling…' },
  activationRequested: {
    fr: 'Activation demandée. La bascule prend de quelques minutes à 24 heures : les enregistrements fonctionneront dès qu’elle sera terminée.',
    en: 'Activation requested. The switch takes a few minutes to 24 hours: records work as soon as it completes.',
  },
  manualPending: {
    fr: 'Demande enregistrée. Notre équipe l’applique sous peu — vous n’avez rien d’autre à faire.',
    en: 'Request saved. Our team applies it shortly — nothing else to do.',
  },
  automaticOff: {
    fr: 'Les demandes sont appliquées par notre équipe, sous peu. Vous pouvez déjà tout préparer ici.',
    en: 'Requests are applied by our team shortly. You can prepare everything here already.',
  },
  records: { fr: 'Enregistrements', en: 'Records' },
  noRecords: { fr: 'Aucun enregistrement pour l’instant.', en: 'No records yet.' },
  add: { fr: 'Ajouter cet enregistrement', en: 'Add this record' },
  adding: { fr: 'Ajout…', en: 'Adding…' },
  type: { fr: 'Type', en: 'Type' },
  host: { fr: 'Nom', en: 'Host' },
  hostHint: {
    fr: '@ pour le domaine lui-même, ou un sous-domaine (www, mail, _dmarc).',
    en: '@ for the domain itself, or a subdomain (www, mail, _dmarc).',
  },
  content: { fr: 'Valeur', en: 'Value' },
  contentHintA: { fr: 'Exemple : 76.76.21.21', en: 'Example: 76.76.21.21' },
  contentHintCname: { fr: 'Exemple : boutique.exemple.com', en: 'Example: shop.example.com' },
  contentHintMx: { fr: 'Exemple : mx1.exemple.com', en: 'Example: mx1.example.com' },
  contentHintTxt: { fr: 'Exemple : google-site-verification=…', en: 'Example: google-site-verification=…' },
  contentHintCaa: { fr: 'Exemple : 0 issue "letsencrypt.org"', en: 'Example: 0 issue "letsencrypt.org"' },
  contentHintAaaa: { fr: 'Exemple : 2606:4700:4700::1111', en: 'Example: 2606:4700:4700::1111' },
  ttl: { fr: 'Mise en cache', en: 'Cache' },
  priority: { fr: 'Priorité', en: 'Priority' },
  priorityHint: { fr: 'Plus le nombre est petit, plus le serveur est prioritaire.', en: 'The smaller the number, the higher the priority.' },
  remove: { fr: 'Supprimer', en: 'Delete' },
  statusActive: { fr: 'actif', en: 'active' },
  statusPending: { fr: 'en attente', en: 'pending' },
  statusError: { fr: 'à reprendre', en: 'to retry' },
  loadFailed: { fr: 'Impossible de charger les enregistrements. Réessayez.', en: 'The records could not be loaded. Try again.' },
  actionFailed: { fr: 'L’opération n’a pas abouti. Réessayez dans un instant.', en: 'The operation did not complete. Try again in a moment.' },
  zoneActive: { fr: 'Zone active : les modifications sont appliquées en direct.', en: 'Zone active: changes apply immediately.' },
  zonePending: {
    fr: 'Zone en cours d’activation : la bascule des serveurs de noms peut prendre jusqu’à 24 heures.',
    en: 'Zone activating: the name-server switch can take up to 24 hours.',
  },
  deleteConfirm: { fr: 'Supprimer cet enregistrement ?', en: 'Delete this record?' },
} as const;

type Key = keyof typeof T;
const L = (key: Key, locale: Loc) => T[key][locale];

const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'CAA'] as const;
type RecordType = (typeof TYPES)[number];

const TTL_CHOICES = [
  { value: 300, fr: '5 minutes', en: '5 minutes' },
  { value: 3600, fr: '1 heure (conseillé)', en: '1 hour (recommended)' },
  { value: 86400, fr: '1 jour', en: '1 day' },
];

interface DnsRecord {
  id: string;
  type: string;
  host: string;
  fqdn: string;
  content: string;
  ttl: number;
  priority: number | null;
  status: 'active' | 'pending' | 'error' | string;
  error: string | null;
}

interface Payload {
  domain: string;
  zone: { status: string; nameservers: string[]; activatedAt: string | null } | null;
  automatic: boolean;
  /** Faux tant que le domaine n'existe pas chez le registraire : la gestion s'ouvre ensuite. */
  registered?: boolean;
  records: DnsRecord[];
}

function contentHint(type: RecordType, locale: Loc): string {
  if (type === 'CNAME') return L('contentHintCname', locale);
  if (type === 'MX') return L('contentHintMx', locale);
  if (type === 'TXT') return L('contentHintTxt', locale);
  if (type === 'CAA') return L('contentHintCaa', locale);
  if (type === 'AAAA') return L('contentHintAaaa', locale);
  return L('contentHintA', locale);
}

export default function DnsPanel({ locale, domain }: { locale: Loc; domain: string }) {
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [type, setType] = useState<RecordType>('A');
  const [host, setHost] = useState('@');
  const [content, setContent] = useState('');
  const [ttl, setTtl] = useState(3600);
  const [priority, setPriority] = useState(10);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/account/domains/dns?domain=${encodeURIComponent(domain)}&locale=${locale}`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || L('loadFailed', locale));
      setData(body as Payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : L('loadFailed', locale));
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [domain, locale]);

  useEffect(() => {
    if (!loaded) return;
    void load();
  }, [loaded, load]);

  async function post(payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/account/domains/dns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, domain, locale }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || L('actionFailed', locale));
      if (body?.message) setNotice(String(body.message));
      else if (body?.activation) setNotice(L('activationRequested', locale));
      else if (payload.action === 'create' || payload.action === 'update') {
        setNotice(body?.status === 'active' ? '' : L('manualPending', locale));
      }
      await load();
      return body;
    } catch (e) {
      setError(e instanceof Error ? e.message : L('actionFailed', locale));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const ok = await post({ action: 'create', type, host, content, ttl, priority: type === 'MX' ? priority : null });
    if (ok) {
      setContent('');
      setHost('@');
    }
  }

  async function remove(record: DnsRecord) {
    if (!window.confirm(L('deleteConfirm', locale))) return;
    await post({ action: 'delete', id: record.id });
  }

  const zone = data?.zone ?? null;
  const records = data?.records ?? [];

  return (
    <details className="domain-help" onToggle={(event) => { if ((event.currentTarget as HTMLDetailsElement).open) setLoaded(true); }}>
      <summary>
        <Waypoints size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
        {L('title', locale)}
      </summary>

      <p className="field-hint" style={{ marginTop: 8 }}>{L('intro', locale)}</p>
      {data && !data.automatic && <p className="field-hint">{L('automaticOff', locale)}</p>}

      {loading && !data && (
        <p className="muted" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader2 size={14} className="spin" /> {locale === 'fr' ? 'Chargement…' : 'Loading…'}
        </p>
      )}
      {error && <div className="alert alert-error" role="alert" style={{ marginTop: 8 }}>{error}</div>}
      {notice && <div className="alert alert-success" role="status" style={{ marginTop: 8 }}>{notice}</div>}

      {/* Domaine pas encore créé chez le registraire : on explique l'attente, on ne propose pas
          un bouton que le registraire refuserait d'appliquer. */}
      {data && data.registered === false && (
        <p className="field-hint" style={{ marginTop: 10 }}>{L('notRegistered', locale)}</p>
      )}

      {data && !zone && data.registered !== false && (
        <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
          <p className="field-hint" style={{ margin: 0 }}>{L('needActivation', locale)}</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ alignSelf: 'flex-start' }}
            disabled={busy}
            onClick={() => void post({ action: 'activate' })}
          >
            {busy ? L('activating', locale) : L('activate', locale)}
          </button>
        </div>
      )}

      {zone && (
        <p className="field-hint" style={{ marginTop: 8 }}>
          {zone.status === 'active' ? L('zoneActive', locale) : L('zonePending', locale)}
        </p>
      )}

      {data && (
        <>
          <div style={{ marginTop: 12 }}>
            <strong style={{ fontSize: '0.85rem' }}>{L('records', locale)}</strong>
            {records.length === 0 ? (
              <p className="field-hint" style={{ margin: '6px 0 0' }}>{L('noRecords', locale)}</p>
            ) : (
              <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                {records.map((record) => (
                  <div
                    key={record.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'auto 1fr auto',
                      gap: 10,
                      alignItems: 'center',
                      border: '1px solid var(--line)',
                      borderRadius: 10,
                      padding: '8px 10px',
                    }}
                  >
                    <span className="badge" style={{ fontSize: '0.72rem' }}>{record.type}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.85rem', overflowWrap: 'anywhere' }}>{record.fqdn}</div>
                      <div className="muted" style={{ fontSize: '0.78rem', overflowWrap: 'anywhere' }}>
                        {record.content}
                        {record.priority !== null ? ` · ${L('priority', locale)} ${record.priority}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className={`badge ${record.status === 'active' ? 'badge-success' : record.status === 'error' ? 'badge-danger' : 'badge-warning'}`} style={{ fontSize: '0.7rem' }}>
                        {record.status === 'active' ? L('statusActive', locale) : record.status === 'error' ? L('statusError', locale) : L('statusPending', locale)}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        title={L('remove', locale)}
                        aria-label={L('remove', locale)}
                        disabled={busy}
                        onClick={() => void remove(record)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={(event) => void submit(event)} style={{ marginTop: 14, display: 'grid', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor={`dns-type-${domain}`}>{L('type', locale)}</label>
                <select id={`dns-type-${domain}`} className="input" value={type} onChange={(e) => setType(e.target.value as RecordType)}>
                  {TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor={`dns-host-${domain}`}>{L('host', locale)}</label>
                <input id={`dns-host-${domain}`} className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="@ ou www" />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor={`dns-ttl-${domain}`}>{L('ttl', locale)}</label>
                <select id={`dns-ttl-${domain}`} className="input" value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>
                  {TTL_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice[locale]}</option>)}
                </select>
              </div>
              {type === 'MX' && (
                <div className="field" style={{ margin: 0 }}>
                  <label htmlFor={`dns-priority-${domain}`}>{L('priority', locale)}</label>
                  <input
                    id={`dns-priority-${domain}`}
                    className="input"
                    type="number"
                    min={0}
                    max={65535}
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                  />
                </div>
              )}
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor={`dns-content-${domain}`}>{L('content', locale)}</label>
              <input
                id={`dns-content-${domain}`}
                className="input"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={contentHint(type, locale)}
              />
            </div>
            <p className="field-hint" style={{ margin: 0 }}>{L('hostHint', locale)}</p>
            {type === 'MX' && <p className="field-hint" style={{ margin: 0 }}>{L('priorityHint', locale)}</p>}
            <button type="submit" className="btn btn-primary btn-sm" style={{ justifySelf: 'start' }} disabled={busy || content.trim() === ''}>
              <Plus size={14} /> {busy ? L('adding', locale) : L('add', locale)}
            </button>
          </form>
        </>
      )}
    </details>
  );
}
