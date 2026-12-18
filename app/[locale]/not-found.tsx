import Link from 'next/link';
import { cookies } from 'next/headers';

/** 404 inside a locale: the address exists but holds nothing we can show. */
export default async function LocaleNotFound() {
  const store = await cookies();
  const locale: 'fr' | 'en' = store.get('av_locale')?.value === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  return (
    <div className="container page-head" style={{ minHeight: '58vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <p className="eyebrow">{fr ? 'PAGE INTROUVABLE' : 'PAGE NOT FOUND'}</p>
      <h1 className="display" style={{ fontSize: 'clamp(2rem, 5vw, 3.1rem)', maxWidth: 760 }}>
        {fr ? 'Cette page n’existe plus à cette adresse.' : 'This page no longer lives at that address.'}
      </h1>
      <p className="lede" style={{ maxWidth: 620 }}>
        {fr
          ? 'Le lien est peut-être ancien, ou le produit a été retiré du catalogue. La boutique reste ouverte : reprenez depuis le catalogue complet.'
          : 'The link may be an old one, or the product has left the catalogue. The shop is still open: start again from the full catalogue.'}
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10 }}>
        <Link href={`/${locale}/shop`} className="btn btn-primary">{fr ? 'Voir le catalogue' : 'Browse the catalogue'}</Link>
        <Link href={`/${locale}`} className="btn btn-outline">{fr ? 'Retour à l’accueil' : 'Back to the homepage'}</Link>
      </div>
    </div>
  );
}
