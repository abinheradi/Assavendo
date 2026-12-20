import Link from 'next/link';

/**
 * 404 inside a locale. A server component with no request data (no cookie, no header): reading
 * them here made the whole `[locale]` segment dynamic. Both languages are printed, like the root
 * fallback, so the page never depends on the visitor.
 */
export default function LocaleNotFound() {
  return (
    <div className="container page-head" style={{ minHeight: '58vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <p className="eyebrow">PAGE INTROUVABLE · PAGE NOT FOUND</p>
      <h1 className="display" style={{ fontSize: 'clamp(2rem, 5vw, 3.1rem)', maxWidth: 760 }}>
        Cette page n’existe plus à cette adresse.
      </h1>
      <p className="lede" style={{ maxWidth: 620 }}>
        Le lien est peut-être ancien, ou le produit a été retiré du catalogue. La boutique reste ouverte : reprenez depuis le catalogue complet.
        <span lang="en" style={{ display: 'block', marginTop: 8 }}>
          This page no longer lives at that address. The link may be an old one, or the product has left the catalogue.
        </span>
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10 }}>
        <Link href="/fr/shop" className="btn btn-primary">Voir le catalogue</Link>
        <Link href="/fr" className="btn btn-outline">Retour à l’accueil</Link>
        <Link href="/en/shop" className="btn btn-ghost" lang="en">Browse in English</Link>
      </div>
    </div>
  );
}
