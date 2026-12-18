import Link from 'next/link';

/** Root fallback: an address outside the locale tree. Static on purpose — no request data. */
export default function RootNotFound() {
  return (
    <main style={{ maxWidth: 780, margin: '0 auto', padding: '96px 24px' }}>
      <p style={{ fontSize: 12, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8a857c', margin: 0 }}>
        Page introuvable · Page not found
      </p>
      <h1 style={{ fontSize: 'clamp(2rem, 5vw, 3rem)', lineHeight: 1.1, margin: '10px 0 14px' }}>
        Nous n’avons rien à cette adresse.
      </h1>
      <p style={{ fontSize: '1.05rem', color: '#555', maxWidth: 620, margin: '0 0 8px' }}>
        Vérifiez le lien, ou repartez de la boutique : le catalogue, le suivi de commande et le contact
        sont accessibles depuis chaque page.
      </p>
      <p style={{ fontSize: '0.95rem', color: '#777', maxWidth: 620, margin: '0 0 22px' }}>
        Check the link, or start again from the shop: the catalogue, order tracking and contact are
        reachable from every page.
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Link href="/fr/shop" style={{ background: '#b4442a', color: '#fff', padding: '11px 18px', borderRadius: 6, textDecoration: 'none' }}>
          Voir le catalogue
        </Link>
        <Link href="/en/shop" style={{ border: '1px solid #d8d2c8', color: '#1d1b18', padding: '11px 18px', borderRadius: 6, textDecoration: 'none' }}>
          Browse the catalogue
        </Link>
      </div>
    </main>
  );
}
