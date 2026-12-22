'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, RefreshCw, TriangleAlert } from 'lucide-react';
import type { AdminLang } from '../i18n';
import { Alert, Btn, Chip, Empty, fmtDate } from '../ui';

interface CheckoutEvent {
  id: string;
  created_at: string;
  stage: string;
  ok: boolean;
  quote_id: string | null;
  order_id: string | null;
  locale: string | null;
  status_code: number | null;
  message: string | null;
}

interface Diagnostics {
  config: { stripe: boolean; stripeWebhook: boolean; serviceRole: boolean; appUrl: string | null };
  events: CheckoutEvent[];
  error?: string;
}

const STAGE_FR: Record<string, string> = {
  session_created: 'Session Stripe créée',
  session_create: 'Échec Stripe',
  order_create: 'Échec création commande',
  quote_missing: 'Devis introuvable',
  quote_expired: 'Devis expiré',
  quote_untrusted: 'Devis non signé refusé',
  stripe_config: 'Configuration Stripe',
  unhandled: 'Erreur inattendue',
};

/**
 * Shows what the server actually answered during the last payment attempts, so a
 * failure is diagnosed from facts instead of a generic "connection failed".
 */
export function PaymentDiagnostics({ lang }: { lang: AdminLang }) {
  const fr = lang === 'fr';
  const [data, setData] = useState<Diagnostics | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/checkout-events', { cache: 'no-store' });
      const json = (await res.json()) as Diagnostics & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Request failed.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load diagnostics.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const config = data?.config;
  const failures = (data?.events ?? []).filter((e) => !e.ok);

  return (
    <div className="adm-card" style={{ marginBottom: 20 }}>
      <div className="adm-card-head">
        <div>
          <h2><CreditCard size={16} aria-hidden="true" /> {fr ? 'Diagnostic des paiements' : 'Payment diagnostics'}</h2>
          <p className="hint">
            {fr
              ? 'Chaque tentative de paiement est enregistrée côté serveur. Si un client signale une erreur, la cause exacte apparaît ici.'
              : 'Every payment attempt is recorded server-side. When a buyer reports an error, the exact cause appears here.'}
          </p>
        </div>
        <Btn variant="secondary" size="sm" icon={<RefreshCw size={14} aria-hidden="true" />} loading={busy} onClick={() => void load()}>
          {fr ? 'Rafraîchir' : 'Refresh'}
        </Btn>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {config && (
        <div className="rule-chips" style={{ margin: '10px 0 4px' }}>
          <Chip tone={config.stripe ? 'ok' : 'danger'}>
            {config.stripe ? (fr ? 'Clé Stripe présente' : 'Stripe key set') : (fr ? 'Clé Stripe manquante' : 'Stripe key missing')}
          </Chip>
          <Chip tone={config.serviceRole ? 'ok' : 'danger'}>
            {config.serviceRole ? (fr ? 'Clé serveur présente' : 'Service key set') : (fr ? 'Clé serveur manquante' : 'Service key missing')}
          </Chip>
          <Chip tone={config.stripeWebhook ? 'ok' : 'muted'}>
            {config.stripeWebhook ? (fr ? 'Webhook Stripe présent' : 'Stripe webhook set') : (fr ? 'Webhook Stripe absent' : 'Stripe webhook missing')}
          </Chip>
          <Chip tone={config.appUrl ? 'ok' : 'danger'}>{config.appUrl ?? (fr ? 'APP_URL absent' : 'APP_URL missing')}</Chip>
        </div>
      )}

      {config && !config.stripeWebhook && (
        <Alert kind="warn">
          {fr
            ? 'Ajoutez le webhook Stripe pour que les paiements soient confirmés instantanément : tableau de bord Stripe → Développeurs → Webhooks → '
            : 'Add the Stripe webhook so payments are confirmed instantly: Stripe dashboard → Developers → Webhooks → '}
          <code>{config.appUrl ? `${config.appUrl}/api/stripe/webhook` : '/api/stripe/webhook'}</code>
          {fr
            ? ' (événement checkout.session.completed), puis copiez la clé de signature dans STRIPE_WEBHOOK_SECRET.'
            : ' (event checkout.session.completed), then copy the signing secret into STRIPE_WEBHOOK_SECRET.'}
        </Alert>
      )}

      {failures.length > 0 && (
        <Alert kind="warn">
          {fr
            ? `${failures.length} échec(s) récent(s). La colonne « Message » contient la réponse brute du serveur.`
            : `${failures.length} recent failure(s). The “Message” column holds the raw server answer.`}
        </Alert>
      )}

      {data && data.events.length === 0 ? (
        <Empty
          icon={<CheckCircle2 size={20} />}
          title={fr ? 'Aucune tentative enregistrée' : 'No attempt recorded yet'}
          text={fr
            ? 'Les tentatives apparaîtront ici dès qu’un client cliquera sur « Payer maintenant ».'
            : 'Attempts will appear here as soon as a buyer clicks “Pay now”.'}
        />
      ) : (
        <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 620 }}>
            <thead>
              <tr>
                <th>{fr ? 'Date' : 'Date'}</th>
                <th>{fr ? 'Étape' : 'Stage'}</th>
                <th>{fr ? 'Résultat' : 'Result'}</th>
                <th>{fr ? 'Message' : 'Message'}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.events ?? []).map((event) => (
                <tr key={event.id}>
                  <td>{fmtDate(event.created_at, lang, true)}</td>
                  <td>
                    <span className="cell-main">{fr ? (STAGE_FR[event.stage] ?? event.stage) : event.stage}</span>
                    {event.quote_id && <span className="cell-sub">devis {event.quote_id.slice(0, 8)}</span>}
                  </td>
                  <td>
                    <Chip tone={event.ok ? 'ok' : 'danger'}>
                      {event.ok ? (fr ? 'Succès' : 'Success') : (fr ? 'Échec' : 'Failed')}
                    </Chip>
                  </td>
                  <td style={{ maxWidth: 380, overflowWrap: 'anywhere' }}>
                    {event.message
                      ? <span className="cell-sub" style={{ color: 'var(--adm-danger, #c0553f)' }}>{event.message}</span>
                      : <span className="cell-sub">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data?.error && (
        <Alert kind="warn">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <TriangleAlert size={14} aria-hidden="true" /> {data.error}
          </span>
        </Alert>
      )}
    </div>
  );
}
