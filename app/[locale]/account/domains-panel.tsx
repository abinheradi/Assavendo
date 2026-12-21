'use client';

import { useCallback, useEffect, useState } from 'react';
import { Globe, KeyRound, Server, ShieldCheck } from 'lucide-react';
import { formatDate } from '../../../lib/format';
import DnsPanel from './dns-panel';

/**
 * « Mes domaines » : le client gère lui-même ce qu'il a acheté.
 *
 * Serveurs de noms, verrou de transfert, confidentialité des données personnelles, mode de
 * renouvellement, code de transfert. Aucun écran ne nomme le registraire : pour le client, la
 * boutique est le registraire. Les interrupteurs n'affichent que l'état relu après coup — jamais
 * un état « demandé » qui ne serait pas passé.
 */

interface AccountDomain {
  name: string;
  tld: string;
  /* `test` = commande payée en mode test Stripe : aucun domaine réel n'a été créé. */
  state: 'pending' | 'registered' | 'failed' | 'test';
  status: string | null;
  statusReason: string | null;
  expiresAt: string | null;
  remainingDays: number | null;
  nameservers: string[];
  lockStatus: boolean | null;
  privacyProtection: boolean | null;
  renewalMode: string | null;
  privacyAvailable: boolean;
  live: boolean;
  orderNumber: string | null;
  registeredAt: string;
  lastRenewal: {
    amountMinor: number | null;
    currency: string | null;
    paidAt: string | null;
    invoiceUrl: string | null;
    invoiceNumber: string | null;
    termEnd: string | null;
  } | null;
}

const LABELS = {
  fr: {
    title: 'Mes domaines',
    empty: "Aucun domaine acheté pour l'instant.",
    active: 'Actif',
    pending: 'En cours d’activation',
    failed: 'Enregistrement à reprendre',
    testOrder: 'Commande de test, aucun domaine créé',
    expires: 'Expire le',
    days: (n: number) => (n === 1 ? 'expire demain' : `expire dans ${n} jours`),
    expired: 'expiré',
    offline: 'état non vérifié à l’instant',
    settings: 'Réglages',
    lock: 'Verrou de transfert',
    lockOn: 'Le domaine ne peut pas partir chez un autre prestataire sans votre accord.',
    lockOff: 'Domaine déverrouillé : un transfert peut être demandé par un tiers.',
    privacy: 'Confidentialité des données personnelles',
    privacyOn: 'Votre nom, votre adresse et votre téléphone sont masqués dans l’annuaire public.',
    privacyOff: 'Vos coordonnées figurent dans l’annuaire public du domaine.',
    privacyUnsupported: 'Cette extension ne propose pas la confidentialité.',
    renewal: 'Renouvellement automatique',
    renewalOn: 'Le domaine est renouvelé automatiquement avant expiration. Le renouvellement vous est facturé au tarif en vigueur à ce moment-là.',
    renewalOff: 'Le domaine expirera à la fin de sa période si vous ne le renouvelez pas.',
    renewalUnset: 'Non confirmé',
    servers: 'Serveurs de noms',
    serversHint: 'Les adresses qui indiquent où sont votre site et vos e-mails. Configurez-les chez votre hébergeur avant de les saisir ici.',
    save: 'Enregistrer',
    saved: 'Réglages enregistrés.',
    auth: 'Code de transfert',
    authHint: 'Nécessaire pour déplacer le domaine vers un autre prestataire. Gardez-le privé.',
    authBtn: 'Obtenir mon code',
    authNote: 'Ce code est affiché une seule fois ici. Le régénérer invalide le précédent immédiatement.',
    copy: 'Copier',
    copied: 'Copié',
    error: 'Action impossible pour le moment.',
    pendingHint: 'Les réglages apparaîtront dès que le domaine sera actif.',
    cardTitle: 'Carte de renouvellement',
    cardNone: 'Aucune carte enregistrée. Ajoutez-en une pour activer le renouvellement automatique.',
    cardEnds: 'se termine par',
    cardExpires: 'expire',
    manageCard: 'Gérer ma carte',
    cardNeedsConsent: 'Le renouvellement automatique demande une autorisation enregistrée avec votre carte.',
    lastRenewal: 'Dernier renouvellement',
    invoice: 'Facture',
    paidOn: 'le',
    useTitle: 'Utiliser ce domaine ailleurs (site, e-mail, boutique)',
    useIntro: 'Le domaine ne contient rien par lui-même : il pointe vers un hébergeur. Vous choisissez où, quand vous voulez, sans nous demander.',
    useStep1: '1. Chez votre hébergeur (ou votre créateur de site), cherchez « ajouter un domaine existant ». Il vous donne deux ou trois adresses de serveurs de noms.',
    useStep2: '2. Collez-les ci-dessus dans « Serveurs de noms », puis enregistrez. C’est tout : votre site et vos e-mails sont chez lui, le domaine reste à vous.',
    useStep3: '3. Si votre hébergeur ne donne que des enregistrements (A : CNAME : MX) et pas de serveurs de noms, créez un compte DNS gratuit chez un fournisseur (Cloudflare par exemple), recopiez-y ces enregistrements, puis mettez ici les serveurs de noms qu’il vous indique.',
    useWait: 'La bascule se propage en quelques minutes à 48 h. Le domaine reste joignable et votre adresse e-mail ne change pas.',
    useKeep: 'Sans changement de serveurs de noms, le domaine affiche une page d’attente : il est enregistré, mais il ne mène encore nulle part.',
    recordsTitle: 'Ce que votre hébergeur peut vous demander',
    recordA: 'A : l’adresse de votre site (un numéro du type 76.76.21.21)',
    recordCname: 'CNAME : un sous-domaine (www) qui suit l’adresse principale',
    recordMx: 'MX : la boîte e-mail professionnelle (Google Workspace, Microsoft 365…)',
    recordTxt: 'TXT : la preuve de propriété et les protections anti-usurpation',
    recordsNote: 'Nous n’hébergeons pas la zone DNS : ces enregistrements se créent chez celui qui détient vos serveurs de noms, c’est précisément pour cela que l’étape 1 compte.',
    copyServers: 'Copier les serveurs de noms',
  },
  en: {
    title: 'My domains',
    empty: 'No domain purchased yet.',
    active: 'Active',
    pending: 'Being activated',
    failed: 'Registration to retry',
    testOrder: 'Test order, no domain created',
    expires: 'Expires on',
    days: (n: number) => (n === 1 ? 'expires tomorrow' : `expires in ${n} days`),
    expired: 'expired',
    offline: 'state not verified right now',
    settings: 'Settings',
    lock: 'Transfer lock',
    lockOn: 'The domain cannot move to another provider without your consent.',
    lockOff: 'Domain unlocked: a third party can request a transfer.',
    privacy: 'Personal data privacy',
    privacyOn: 'Your name, address and phone are hidden from the public directory.',
    privacyOff: 'Your contact details appear in the public domain directory.',
    privacyUnsupported: 'This extension does not offer privacy.',
    renewal: 'Automatic renewal',
    renewalOn: 'The domain renews automatically before expiry. The renewal is billed at the price in force at that time.',
    renewalOff: 'The domain will expire at the end of its term unless you renew it.',
    renewalUnset: 'Not confirmed',
    servers: 'Name servers',
    serversHint: 'The addresses that tell the internet where your site and email live. Set them up with your host before entering them here.',
    save: 'Save',
    saved: 'Settings saved.',
    auth: 'Transfer code',
    authHint: 'Required to move the domain to another provider. Keep it private.',
    authBtn: 'Get my code',
    authNote: 'This code is shown once here. Regenerating it invalidates the previous one immediately.',
    copy: 'Copy',
    copied: 'Copied',
    error: 'Action not possible right now.',
    pendingHint: 'Settings will appear as soon as the domain is active.',
    cardTitle: 'Renewal card',
    cardNone: 'No card on file. Add one to enable automatic renewal.',
    cardEnds: 'ending in',
    cardExpires: 'expires',
    manageCard: 'Manage my card',
    cardNeedsConsent: 'Automatic renewal requires an authorisation stored with your card.',
    lastRenewal: 'Last renewal',
    invoice: 'Invoice',
    paidOn: 'on',
    useTitle: 'Use this domain elsewhere (site, email, store)',
    useIntro: 'A domain holds nothing by itself: it points to a host. You choose where, whenever you want, without asking us.',
    useStep1: '1. At your host (or website builder), look for “add an existing domain”. It gives you two or three name server addresses.',
    useStep2: '2. Paste them above under “Name servers”, then save. That is all: your site and email live there, the domain stays yours.',
    useStep3: '3. If your host only gives records (A : CNAME : MX) and no name servers, open a free DNS account (Cloudflare, for instance), copy those records there, then enter the name servers it gives you here.',
    useWait: 'The switch propagates in minutes to 48 hours. The domain stays reachable and your email address does not change.',
    useKeep: 'Without changing name servers, the domain shows a holding page: it is registered, but it leads nowhere yet.',
    recordsTitle: 'What your host may ask for',
    recordA: 'A : your site address (a number such as 76.76.21.21)',
    recordCname: 'CNAME : a subdomain (www) following the main address',
    recordMx: 'MX : the professional mailbox (Google Workspace, Microsoft 365…)',
    recordTxt: 'TXT : proof of ownership and anti-spoofing protection',
    recordsNote: 'We do not host the DNS zone: those records are created with whoever holds your name servers, which is exactly why step 1 matters.',
    copyServers: 'Copy name servers',
  },
} as const;

type Labels = typeof LABELS.fr | typeof LABELS.en;

export default function DomainsPanel({ locale }: { locale: 'fr' | 'en' }) {
  const t: Labels = LABELS[locale] ?? LABELS.fr;
  const [domains, setDomains] = useState<AccountDomain[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [billing, setBilling] = useState<{ card: { brand: string | null; last4: string | null; expMonth: number | null; expYear: number | null } | null; consentAt: string | null } | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  const [billingError, setBillingError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/account/domains?locale=${locale}`, { cache: 'no-store' });
      if (!res.ok) {
        setDomains([]);
        return;
      }
      const body = await res.json();
      const list: AccountDomain[] = Array.isArray(body.domains) ? body.domains : [];
      setBilling(body.billing ?? null);
      setDomains(list);
      setDrafts(Object.fromEntries(list.map((d) => [d.name, (d.nameservers || []).join('\n')])));
    } catch {
      setDomains([]);
    }
  }, [locale]);

  useEffect(() => {
    void load();
  }, [load]);

  const call = async (domain: string, payload: Record<string, unknown>) => {
    const res = await fetch('/api/account/domains', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, locale, ...payload }),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, body } as { ok: boolean; body: Record<string, unknown> };
  };

  const flip = async (domain: AccountDomain, action: 'lock' | 'privacy' | 'renewal') => {
    const previous = domains;
    const patch = (value: boolean) =>
      setDomains((list) =>
        (list || []).map((d) =>
          d.name !== domain.name
            ? d
            : action === 'lock'
              ? { ...d, lockStatus: value }
              : action === 'privacy'
                ? { ...d, privacyProtection: value }
                : { ...d, renewalMode: value ? 'AutoRenew' : 'AutoExpire' },
        ),
      );

    const target =
      action === 'lock' ? domain.lockStatus !== true
        : action === 'privacy' ? domain.privacyProtection !== true
          : domain.renewalMode !== 'AutoRenew';
    patch(target);
    setBusy(domain.name);
    setMessage((m) => ({ ...m, [domain.name]: '' }));
    try {
      const payload =
        action === 'lock' ? { action: 'lock', locked: target }
          : action === 'privacy' ? { action: 'privacy', enabled: target }
            : { action: 'renewal-mode', renewalMode: target ? 'AutoRenew' : 'AutoExpire' };
      const { ok, body } = await call(domain.name, payload);
      if (!ok) {
        setDomains(previous);
        setMessage((m) => ({ ...m, [domain.name]: String(body.error || t.error) }));
      }
    } catch {
      setDomains(previous);
      setMessage((m) => ({ ...m, [domain.name]: t.error }));
    } finally {
      setBusy(null);
    }
  };

  const openPortal = async () => {
    setPortalBusy(true);
    setBillingError('');
    try {
      const res = await fetch('/api/account/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'billing-portal' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.url !== 'string') {
        setBillingError(String(body.error || t.error));
        return;
      }
      window.location.assign(body.url);
    } catch {
      setBillingError(t.error);
    } finally {
      setPortalBusy(false);
    }
  };

  const saveServers = async (domain: AccountDomain) => {
    setBusy(domain.name);
    setMessage((m) => ({ ...m, [domain.name]: '' }));
    try {
      const nameServers = (drafts[domain.name] || '')
        .split(/[\s,;]+/)
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean);
      const { ok, body } = await call(domain.name, { action: 'nameservers', nameServers });
      if (!ok) {
        setMessage((m) => ({ ...m, [domain.name]: String(body.error || t.error) }));
        return;
      }
      setDomains((list) =>
        (list || []).map((d) => (d.name === domain.name ? { ...d, nameservers: (body.nameservers as string[]) || nameServers } : d)),
      );
      setMessage((m) => ({ ...m, [domain.name]: 'ok' }));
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
      const { ok, body } = await call(domain.name, { action: 'auth-code' });
      if (!ok) {
        setMessage((m) => ({ ...m, [domain.name]: String(body.error || t.error) }));
        return;
      }
      setCodes((c) => ({ ...c, [domain.name]: String(body.authCode) }));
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
      /* presse-papiers refusé : le code reste sélectionnable à l'écran */
    }
  };

  const switchRow = (
    domain: AccountDomain,
    key: 'lock' | 'privacy' | 'renewal',
    title: string,
    description: string,
    checked: boolean,
    disabled = false,
  ) => (
    <label
      key={key}
      style={{
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
        padding: '10px 12px',
        border: '1px solid var(--line)',
        borderRadius: 12,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        background: 'var(--bg-subtle)',
      }}
    >
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled || busy === domain.name}
        onChange={() => void flip(domain, key)}
        style={{ marginTop: 3, width: 18, height: 18, accentColor: 'var(--accent)' }}
      />
      <span style={{ display: 'grid', gap: 2 }}>
        <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{title}</span>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{description}</span>
      </span>
    </label>
  );

  return (
    <section className="panel" style={{ marginBottom: 18 }}>
      <h2>
        <Globe size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {t.title}
      </h2>
      {domains && domains.length > 0 && (
        <div
          style={{
            display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between',
            padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 12, marginBottom: 14,
            background: 'var(--bg-subtle)',
          }}
        >
          <div style={{ display: 'grid', gap: 2 }}>
            <strong style={{ fontSize: '0.86rem' }}>{t.cardTitle}</strong>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {billing?.card
                ? `${(billing.card.brand || '').toUpperCase()} ${t.cardEnds} ${billing.card.last4 ?? '••••'}${billing.card.expMonth ? ` · ${t.cardExpires} ${String(billing.card.expMonth).padStart(2, '0')}/${String(billing.card.expYear ?? '').slice(-2)}` : ''}`
                : t.cardNone}
              {billing?.card && !billing.consentAt ? `, ${t.cardNeedsConsent}` : ''}
            </span>
          </div>
          <button className="btn btn-outline btn-sm" disabled={portalBusy} onClick={() => void openPortal()}>
            <KeyRound size={14} /> {portalBusy ? '…' : t.manageCard}
          </button>
        </div>
      )}
      {billingError && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{billingError}</div>}
      {domains === null ? (
        <div className="skeleton skeleton-line" />
      ) : domains.length === 0 ? (
        <p className="muted">{t.empty}</p>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {domains.map((d) => {
            const active = d.state === 'registered';
            const code = codes[d.name];
            const days = d.remainingDays;
            const soon = typeof days === 'number' && days <= 30;
            return (
              <article
                key={d.name}
                style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '14px 16px', display: 'grid', gap: 14 }}
              >
                <header style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <strong style={{ fontSize: '1.02rem' }}>{d.name}</strong>
                    <div className="muted" style={{ fontSize: '0.82rem', display: 'grid', gap: 2 }}>
                      {d.expiresAt && (
                        <span>
                          {t.expires} {formatDate(d.expiresAt, locale)}
                          {typeof days === 'number' && days >= 0 ? ` · ${t.days(days)}` : ''}
                          {typeof days === 'number' && days < 0 ? ` · ${t.expired}` : ''}
                        </span>
                      )}
                      {!d.live && active && <span style={{ fontSize: '0.76rem' }}>{t.offline}</span>}
                      {d.lastRenewal?.paidAt && (
                        <span>
                          {t.lastRenewal} {t.paidOn} {formatDate(d.lastRenewal.paidAt, locale)}
                          {d.lastRenewal.invoiceUrl && (
                            <>
                              {' · '}
                              <a href={d.lastRenewal.invoiceUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                                {t.invoice}
                              </a>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className={`badge ${active ? 'badge-success' : d.state === 'failed' ? 'badge-danger' : d.state === 'test' ? 'badge-info' : 'badge-warning'}`}>
                    {active ? t.active : d.state === 'failed' ? t.failed : d.state === 'test' ? t.testOrder : t.pending}
                  </span>
                </header>

                {!active && <p className="muted" style={{ fontSize: '0.84rem', margin: 0 }}>{t.pendingHint}</p>}

                {active && (
                  <>
                    <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
                      {switchRow(
                        d,
                        'lock',
                        t.lock,
                        d.lockStatus === true ? t.lockOn : t.lockOff,
                        d.lockStatus === true,
                      )}
                      {d.privacyAvailable
                        ? switchRow(d, 'privacy', t.privacy, d.privacyProtection === true ? t.privacyOn : t.privacyOff, d.privacyProtection === true)
                        : switchRow(d, 'privacy', t.privacy, t.privacyUnsupported, false, true)}
                      {switchRow(
                        d,
                        'renewal',
                        t.renewal,
                        d.renewalMode === 'AutoRenew' ? t.renewalOn : d.renewalMode === 'AutoExpire' ? t.renewalOff : t.renewalUnset,
                        d.renewalMode === 'AutoRenew',
                        /* Sans carte ni mandat, l'interrupteur ne peut pas être honoré : on le
                           dit, plutôt que d'accepter un réglage qui échouera au renouvellement. */
                        !billing?.card || !billing?.consentAt,
                      )}
                    </div>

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
                      <button
                        className="btn btn-primary btn-sm"
                        style={{ alignSelf: 'flex-start' }}
                        disabled={busy === d.name}
                        onClick={() => saveServers(d)}
                      >
                        {busy === d.name ? '…' : t.save}
                      </button>
                    </div>

                    <details className="domain-help">
                      <summary>{t.useTitle}</summary>
                      <p className="field-hint" style={{ marginTop: 8 }}>{t.useIntro}</p>
                      <p className="field-hint">{t.useStep1}</p>
                      <p className="field-hint">{t.useStep2}</p>
                      <p className="field-hint">{t.useStep3}</p>
                      <p className="field-hint" style={{ marginTop: 8 }}>{t.useWait}</p>
                      <p className="field-hint">{t.useKeep}</p>
                      <div style={{ marginTop: 10 }}>
                        <strong style={{ fontSize: '0.82rem' }}>{t.recordsTitle}</strong>
                        <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.8rem', color: 'var(--text-muted)', display: 'grid', gap: 4 }}>
                          <li>{t.recordA}</li>
                          <li>{t.recordCname}</li>
                          <li>{t.recordMx}</li>
                          <li>{t.recordTxt}</li>
                        </ul>
                      </div>
                      <p className="field-hint" style={{ marginTop: 8 }}>{t.recordsNote}</p>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ marginTop: 8 }}
                        onClick={() => {
                          void navigator.clipboard?.writeText((d.nameservers || []).join('\n'));
                        }}
                      >
                        {t.copyServers}
                      </button>
                    </details>

                    <div className="field" style={{ margin: 0 }}>
                      <label>
                        <KeyRound size={14} style={{ verticalAlign: '-2px' }} /> {t.auth}
                      </label>
                      <p className="field-hint" style={{ marginTop: 0 }}>{t.authHint}</p>
                      {code ? (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <code style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--line)', letterSpacing: '0.06em' }}>
                            {code}
                          </code>
                          <button className="btn btn-outline btn-sm" onClick={() => copy(d.name, code)}>
                            {copied === d.name ? t.copied : t.copy}
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn btn-outline btn-sm"
                          style={{ alignSelf: 'flex-start' }}
                          disabled={busy === d.name}
                          onClick={() => getCode(d)}
                        >
                          <ShieldCheck size={14} /> {busy === d.name ? '…' : t.authBtn}
                        </button>
                      )}
                      {code && <p className="field-hint">{t.authNote}</p>}
                    </div>

                    {/* Gestion DNS : le client crée lui-même ses enregistrements (A, CNAME, MX, TXT…). */}
                    <DnsPanel locale={locale} domain={d.name} />
                  </>
                )}

                {message[d.name] === 'ok' && <div className="alert alert-success" role="status">{t.saved}</div>}
                {message[d.name] && message[d.name] !== 'ok' && (
                  <div className="alert alert-error" role="alert">{message[d.name]}</div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
