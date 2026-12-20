import { ImageResponse } from 'next/og';

/**
 * Share card for every page (Open Graph / Twitter). Rendered once and cached: a stable URL is
 * required, because Next's `opengraph-image` convention serves a hashed path that a hard-coded
 * meta tag cannot know.
 */
export const dynamic = 'force-static';
export const revalidate = false;
const size = { width: 1200, height: 630 };

export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(140deg, #12110f 0%, #1d1a17 55%, #2a2119 100%)',
          padding: '72px',
          color: '#fbf9f5',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: 16,
              background: '#d9744a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 34,
              fontWeight: 700,
            }}
          >
            A
          </div>
          <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: -0.5 }}>assavendo</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1.5 }}>
            Produits numériques, services web et articles expédiés
          </div>
          <div style={{ fontSize: 28, color: '#cbbfb2' }}>
            Paiement sécurisé · Livraison suivie · Support sous 1 jour ouvré
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 24, color: '#d9744a' }}>www.assavendo.store</div>
      </div>
    ),
    { ...size },
  );
}
