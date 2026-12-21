import { createClient } from './supabase/server';

/**
 * Contexte d'administration, ou contexte vide.
 *
 * Cette fonction ne doit **jamais** lever : toutes les routes d'administration s'appuient dessus
 * pour répondre 401/403. Si la configuration Supabase manque (déploiement incomplet, variable
 * oubliée), une exception produisait un 500 avec une trace serveur — c'est-à-dire un message
 * technique pour un simple défaut de configuration. On renvoie donc un contexte sans utilisateur,
 * que les gardes traduisent en 401.
 */
export async function getAdminContext() {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return { supabase, user: null, isAdmin: false, aal2: false };
    const [{ data: profile }, { data: assurance }] = await Promise.all([
      supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    return { supabase, user, isAdmin: profile?.role === 'admin', aal2: assurance?.currentLevel === 'aal2' };
  } catch (error) {
    console.error('Admin context unavailable', error instanceof Error ? error.message : 'unknown');
    /* Le client nul n'est jamais utilisé : toutes les gardes sortent avant, sur `user === null`. */
    return {
      supabase: null as unknown as Awaited<ReturnType<typeof createClient>>,
      user: null,
      isAdmin: false,
      aal2: false,
    };
  }
}
