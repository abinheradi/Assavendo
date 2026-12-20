import type { MetadataRoute } from 'next';
import { SITE_DESCRIPTION, SITE_NAME } from '../lib/seo';

/** Installable web app: the badge doubles as the launcher icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — boutique numérique et articles expédiés`,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION.fr,
    start_url: '/fr',
    scope: '/',
    display: 'standalone',
    background_color: '#12110f',
    theme_color: '#12110f',
    icons: [
      { src: '/brand/logo-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
