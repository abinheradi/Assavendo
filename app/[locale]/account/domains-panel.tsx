'use client';

import { useCallback, useEffect, useState } from 'react';
import { Globe, KeyRound, Server, ShieldCheck } from 'lucide-react';
import { formatDate } from '../../../lib/format';

/**
 * « Mes domaines » : le client gère lui-même ce qu'il a acheté.
 *
 * Un domaine acheté ici appartient au client. Il doit donc pouvoir, sans nous écrire, changer
 * les serveurs de noms (mettre son site chez un hébergeur, brancher une boîte mail) et récupérer
 * son code de transfert s'il veut déménager ailleurs. Aucun de ces écrans ne nomme le registraire.
 */

interface AccountDomain {
  name: string;
  tld: string | null;
  state: 'pending' | 'registered' | 'failed';
  status: string | null;
  statusReason: string | null;
  expiresAt: string | null;
  nameservers: string[];
  orderNumber: string | null;
  registeredAt: string;
}

const LABELS = {
  fr: {
    title: 'Mes domaines',
    empty: "Aucun domaine acheté pour l'instant.",
    active: 'Actif',
    pending: 'En cours d’activation',
    failed: 'Enregistrement à reprendre',
    expires: 'Expire le',
    servers: 'Serveurs de noms',
    serversHint: 'Les adresses qui indiquent où sont votre site et vos e-mails. Enregistrez-les chez votre hébergeur avant de les saisir ici.',
    save: 'Enregistrer',
    saved: 'Serveurs de noms mis à jour. La propagation peut prendre quelques heures.',
    auth: 'Code de transfert',
    authHint: 'Nécessaire pour déplacer le domaine vers un autre prestataire. Gardez-le privé.',
    authBtn: 'Obtenir mon code',
    authNote: 'Ce code est affiché une seule fois ici. Il reste valable jusqu’à sa régénération.',
    copy: 'Copier',
    copied: 'Copié',
    loading: 'Chargement…',
    error: 'Action impossible pour le moment.',
  },
  en: {
    title: 'My domains',
    empty: 'No domain purchased yet.',
    active: 'Active',
    pending: 'Being activated',
    failed: 'Registration to retry',
    expires: 'Expires on',
    servers: 'Name servers',
    serversHint: 'The addresses that tell the internet where your site and email live. Set them up with your host before entering them here.',
    save: 'Save',
    saved: 'Name servers updated. Propagation can take a few hours.',
    auth: 'Transfer code',
    authHint: 'Required to move the domain to another provider. Keep it private.',
    authBtn: 'Get my code',
    authNote: 'This code is shown once here. It stays valid until regenerated.',
    copy: 'Copy',
    copied: 'Copied',
    loading: 'Loading…',
    error: 'Action not possible right now.',
  },
} as const;

export default function DomainsPanel({ locale }: { locale: 'fr' | 'en' }) {
  const t = LABELS[locale] ?? LABELS.fr;
  const [domains, setDomains] = useState<AccountDomain[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/domains', { cache: 'no-store' });
      if (!res.ok) {
        setDomains([]);
        return;
      }
      const body = await res.json();
      const list: AccountDomain[] = Array.isArray(body.domains) ? body.domains : [];
      setDomains(list);
      setDrafts(Object.fromEntries(list.map((d) => [d.name, (d.nameservers || []).join('\n')])));
    } catch {
      setDomains([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveServers = async (domain: AccountDomain) => {
    setBusy(domain.name);
    setMessage((m) => ({ ...m, [domain.name]: '' }));
    try {
      const nameServers = (drafts[domain.name] || '')
        .split(/[\s,;]+/)
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean);
      const res = await fetch('/api/account/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: domain.name, action: 'nameservers', nameServers }),
      });
      const body = await res.json().catch(() => ({}));
      setMessage((m) => ({ ...m, [domain.name]: res.ok ? t.saved : body.error || t.error }));
      if (res.ok) {
        setDomains((list) =>
          (list || []).map((d) => (d.name === domain.name ? { ...d, nameservers: body.nameservers || nameServers } : d)),
        );
      }
    } catch {
      setMessage((m) => ({ ...m, [domain.name]: t.error }));
    } finally {
      setBusy(null);
    }
  };

  const getCode = async (domain: AccountDomain) => {
    setBusy(domain.name);
    setMessage((m) => ({ ...m, [domain.name]: '' }));
    try {
      const res = await fetch('/api/account/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: domain.name, action: 'auth-code' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage((m) => ({ ...m, [domain.name]: body.error || t.error }));
        return;
      }
      setCodes((c) => ({ ...c, [domain.name]: body.authCode }));
    } catch {
      setMessage((m) => ({ ...m, [domain.name]: t.error }));
    } finally {
      setBusy(null);
    }
  };

  const copy = async (domain: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(domain);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // clipboard refusé : le code reste sélectionnable à l'écran
    }
  };

  return (
    <section className="panel" style={{ marginBottom: 18 }}>
      <h2>
        <Globe size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {t.title}
      </h2>
      {domains === null ? (
        <div className="skeleton skeleton-line" />
      ) : domains.length === 0 ? (
        <p className="muted">{t.empty}</p>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {domains.map((d) => {
            const active = d.state === 'registered';
            const code = codes[d.name];
            return (
              <article key={d.name} style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '14px 16px', display: 'grid', gap: 12 }}>
                <header style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <strong style={{ fontSize: '1.02rem' }}>{d.name}</strong>
                    {d.expiresAt && (
                      <div className="muted" style={{ fontSize: '0.82rem' }}>
                        {t.expires} {formatDate(d.expiresAt, locale)}
                      </div>
                    )}
                  </div>
                  <span className={`badge ${active ? 'badge-success' : d.state === 'failed' ? 'badge-danger' : 'badge-warning'}`}>
                    {active ? t.active : d.state === 'failed' ? t.failed : t.pending}
                  </span>
                </header>

                {active && (
                  <div className="field" style={{ margin: 0 }}>
                    <label htmlFor={`ns-${d.name}`}>
                      <Server size={14} style={{ verticalAlign: '-2px' }} /> {t.servers}
                    </label>
                    <textarea
                      id={`ns-${d.name}`}
                      className="input"
                      rows={2}
                      spellCheck={false}
                      value={drafts[d.name] ?? ''}
                      onChange={(e) => setDrafts((v) => ({ ...v, [d.name]: e.target.value }))}
                      placeholder={'ns1.exemple.com\nns2.exemple.com'}
                    />
                    <p className="field-hint">{t.serversHint}</p>
                    <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy === d.name} onClick={() => saveServers(d)}>
                      {busy === d.name ? '…' : t.save}
                    </button>
                  </div>
                )}

                {active && (
                  <div className="field" style={{ margin: 0 }}>
                    <label>
                      <KeyRound size={14} style={{ verticalAlign: '-2px' }} /> {t.auth}
                    </label>
                    <p className="field-hint" style={{ marginTop: 0 }}>{t.authHint}</p>
                    {code ? (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <code style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--line)', letterSpacing: '0.06em' }}>{code}</code>
                        <button className="btn btn-outline btn-sm" onClick={() => copy(d.name, code)}>{copied === d.name ? t.copied : t.copy}</button>
                      </div>
                    ) : (
                      <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy === d.name} onClick={() => getCode(d)}>
                        <ShieldCheck size={14} /> {busy === d.name ? '…' : t.authBtn}
                      </button>
                    )}
                    {code && <p className="field-hint">{t.authNote}</p>}
                  </div>
                )}

                {message[d.name] && <div className="alert alert-info" role="status">{message[d.name]}</div>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
