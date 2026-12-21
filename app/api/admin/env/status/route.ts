import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Inventaire des réglages qui vivent dans l'environnement, pas en base.
 *
 * Ils existaient déjà — ils étaient simplement invisibles. Un exploitant ne doit pas découvrir
 * dans une documentation qu'il manque `STRIPE_WEBHOOK_SECRET` ou `ADMIN_ALERT_EMAIL`.
 *
 * Aucune valeur secrète ne sort : uniquement présence, préfixe public quand il est déjà public
 * (clé publiable Stripe), et un état lisible.
 */
interface Row {
  key: string;
  label: string;
  group: 'paiement' | 'domaines' | 'e-mail' | 'application' | 'intégrations';
  present: boolean;
  required: boolean;
  detail: string;
}

function mask(value: string | undefined): string {
  if (!value) return '';
  return value.length <= 8 ? '••••' : `${value.slice(0, 4)}…${value.slice(-2)}`;
}

export async function GET() {
  const ctx = await getAdminContext();
  if (!ctx.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  /* Cette route énumère où sont les secrets (Stripe, registraire, e-mail, service role) : elle
     exige donc le même second facteur que toutes les autres routes d'administration. Elle y
     échappait, un mot de passe suffisait pour lire l'inventaire. */
  if (!ctx.aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  const env = process.env;
  const rows: Row[] = [
    {
      key: 'STRIPE_SECRET_KEY', label: 'Clé secrète Stripe', group: 'paiement', required: true,
      present: Boolean(env.STRIPE_SECRET_KEY),
      detail: env.STRIPE_SECRET_KEY
        ? (env.STRIPE_SECRET_KEY.startsWith('sk_live_') ? 'mode live' : env.STRIPE_SECRET_KEY.startsWith('sk_test_') ? 'mode test, aucun débit réel' : 'format inattendu')
        : 'absente : aucun paiement ne peut être encaissé',
    },
    {
      key: 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', label: 'Clé publiable Stripe', group: 'paiement', required: true,
      present: Boolean(env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY),
      detail: env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
        ? `publique ${mask(env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)} · mode ${env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY.startsWith('pk_live_') ? 'live' : 'test'}`
        : 'absente : le formulaire de paiement ne s’affiche pas',
    },
    {
      key: 'STRIPE_WEBHOOK_SECRET', label: 'Secret du webhook Stripe', group: 'paiement', required: true,
      present: Boolean(env.STRIPE_WEBHOOK_SECRET),
      detail: env.STRIPE_WEBHOOK_SECRET ? 'présent : les événements sont vérifiés' : 'absent : les paiements ne sont pas confirmés automatiquement',
    },
    {
      key: 'STRIPE_TAX_ENABLED', label: 'Taxe Stripe', group: 'paiement', required: false,
      present: Boolean(env.STRIPE_TAX_ENABLED),
      detail: env.STRIPE_TAX_ENABLED === '1' || env.STRIPE_TAX_ENABLED === 'true' ? 'activée' : 'désactivée (taxe gérée manuellement)',
    },
    {
      key: 'DNA_GATEWAY_URL', label: 'Registraire : adresse', group: 'domaines', required: true,
      present: Boolean(env.DNA_GATEWAY_URL),
      detail: env.DNA_GATEWAY_URL ? env.DNA_GATEWAY_URL.replace(/^https?:\/\//, '') : 'absente : recherche et enregistrement impossibles',
    },
    {
      key: 'DNA_GATEWAY_TOKEN', label: 'Registraire : clé', group: 'domaines', required: true,
      present: Boolean(env.DNA_GATEWAY_TOKEN),
      detail: env.DNA_GATEWAY_TOKEN ? `présente ${mask(env.DNA_GATEWAY_TOKEN)}` : 'absente',
    },
    {
      key: 'DNA_NAMESERVERS', label: 'Serveurs de noms (repli)', group: 'domaines', required: false,
      present: Boolean(env.DNA_NAMESERVERS),
      detail: env.DNA_NAMESERVERS || 'non défini : la valeur des réglages s’applique',
    },
    {
      key: 'DNA_MARGIN_PERCENT', label: 'Marge sur les extensions', group: 'domaines', required: false,
      present: Boolean(env.DNA_MARGIN_PERCENT),
      detail: env.DNA_MARGIN_PERCENT ? `${env.DNA_MARGIN_PERCENT} %` : 'non défini (marge générale de la boutique)',
    },
    {
      key: 'RENEWALS_AUTOPILOT', label: 'Débits de renouvellement', group: 'domaines', required: false,
      present: env.RENEWALS_AUTOPILOT === '1' || env.RENEWALS_AUTOPILOT === 'true',
      detail: env.RENEWALS_AUTOPILOT === '1' || env.RENEWALS_AUTOPILOT === 'true'
        ? 'automatiques : les cartes enregistrées sont débitées'
        : 'désactivés : le cron constate seulement (« would_charge »)',
    },
    {
      key: 'RESEND_API_KEY', label: 'Service e-mail, clé', group: 'e-mail', required: true,
      present: Boolean(env.RESEND_API_KEY),
      detail: env.RESEND_API_KEY ? `présente ${mask(env.RESEND_API_KEY)}` : 'absente : aucun e-mail ne part (confirmation, facture, alertes)',
    },
    {
      key: 'EMAIL_FROM', label: 'Expéditeur des e-mails', group: 'e-mail', required: true,
      present: Boolean(env.EMAIL_FROM),
      detail: env.EMAIL_FROM || 'absent : les envois sont refusés',
    },
    {
      key: 'EMAIL_REPLY_TO', label: 'Réponse à', group: 'e-mail', required: false,
      present: Boolean(env.EMAIL_REPLY_TO),
      detail: env.EMAIL_REPLY_TO || 'non défini',
    },
    {
      key: 'ADMIN_ALERT_EMAIL', label: 'Alertes techniques', group: 'e-mail', required: true,
      present: Boolean(env.ADMIN_ALERT_EMAIL),
      detail: env.ADMIN_ALERT_EMAIL
        ? env.ADMIN_ALERT_EMAIL
        : 'non défini : les incidents partent vers EMAIL_FROM (risque de passer inaperçus)',
    },
    {
      key: 'APP_URL', label: 'Adresse publique', group: 'application', required: true,
      present: Boolean(env.APP_URL),
      detail: env.APP_URL || 'absente : liens de retour et factures approximatifs',
    },
    {
      key: 'CRON_SECRET', label: 'Secret du cron', group: 'application', required: true,
      present: Boolean(env.CRON_SECRET),
      detail: env.CRON_SECRET ? 'présent : les tâches planifiées sont autorisées' : 'absent : les renouvellements ne tournent pas',
    },
    {
      key: 'ALLOWED_ORIGINS', label: 'Origines autorisées', group: 'application', required: false,
      present: Boolean(env.ALLOWED_ORIGINS),
      detail: env.ALLOWED_ORIGINS || 'non défini : même origine uniquement',
    },
    {
      key: 'PAGESPEED_API_KEY', label: 'Diagnostic vitesse', group: 'intégrations', required: false,
      present: Boolean(env.PAGESPEED_API_KEY || env.GOOGLE_PAGESPEED_API_KEY),
      detail: env.PAGESPEED_API_KEY || env.GOOGLE_PAGESPEED_API_KEY ? 'configuré' : 'non configuré : le test de vitesse est limité',
    },
    {
      key: 'CJ_API_KEY', label: 'Fournisseur CJ', group: 'intégrations', required: false,
      present: Boolean(env.CJ_API_KEY && env.CJ_API_EMAIL),
      detail: env.CJ_API_KEY ? 'configuré' : 'non configuré',
    },
    {
      key: 'ALIEXPRESS_APP_KEY', label: 'Fournisseur AliExpress', group: 'intégrations', required: false,
      present: Boolean(env.ALIEXPRESS_APP_KEY && env.ALIEXPRESS_ACCESS_TOKEN),
      detail: env.ALIEXPRESS_APP_KEY ? 'configuré' : 'non configuré',
    },
    {
      key: 'DNS_PROVIDER_TOKEN', label: 'Jeton du fournisseur DNS', group: 'domaines', required: false,
      present: Boolean(env.DNS_PROVIDER_TOKEN),
      detail: env.DNS_PROVIDER_TOKEN ? 'présent' : 'absent : le client ne peut pas gérer ses DNS automatiquement',
    },
    {
      key: 'DNS_ACCOUNT_ID', label: 'Identifiant de compte DNS', group: 'domaines', required: false,
      present: Boolean(env.DNS_ACCOUNT_ID),
      detail: env.DNS_ACCOUNT_ID ? 'présent' : 'absent : création de zone impossible',
    },
    {
      key: 'AI_KEYS_SECRET', label: 'Chiffrement des clés IA', group: 'intégrations', required: false,
      present: Boolean(env.AI_KEYS_SECRET),
      detail: env.AI_KEYS_SECRET ? 'présent' : 'absent : les clés IA ne peuvent pas être enregistrées',
    },
    {
      key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'Base, clé serveur', group: 'application', required: true,
      present: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
      detail: env.SUPABASE_SERVICE_ROLE_KEY ? 'présente' : 'absente : écritures serveur impossibles',
    },
  ];

  const missingRequired = rows.filter((r) => r.required && !r.present).map((r) => r.key);
  return NextResponse.json({ rows, missingRequired }, { headers: { 'Cache-Control': 'no-store' } });
}
