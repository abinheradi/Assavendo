import Link from 'next/link';
import { cookies } from 'next/headers';

/** Fallback for an address that never entered the localised tree (bad link, typo, old alias). */
export default async function RootNotFound() {
  const store = await cookies();
  const locale: 'fr' | 'en' = store.get('av_locale')?.value === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  return (
    <div className="container page-head" style={{ minHeight: '58vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <p className="eyebrow">{fr ? 'PAGE INTROUVABLE' : 'PAGE NOT FOUND'}</p>
      <h1 className="display" style={{ fontSize: 'clamp(2rem, 5vw, 3.1rem)', maxWidth: 760 }}>
        {fr ? 'Nous n’avons rien à cette adresse.' : 'There is nothing at that address.'}
      </h1>
      <p className="lede" style={{ maxWidth: 620 }}>
        {fr
          ? 'Vérifiez le lien, ou repartez de la boutique : le catalogue, le suivi de commande et le contact sont accessibles depuis chaque page.'
          : 'Check the link, or start again from the shop: the catalogue, order tracking and contact are reachable from every page.'}
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10 }}>
        <Link href={`/${locale}/shop`} className="btn btn-primary">{fr ? 'Voir le catalogue' : 'Browse the catalogue'}</Link>
        <Link href={`/${locale}/track`} className="btn btn-outline">{fr ? 'Suivre ma commande' : 'Track my order'}</Link>
      </div>
    </div>
  );
}
