import './globals.css';
import type { Metadata, Viewport } from 'next';
import { JsonLd } from '../components/seo/json-ld';
import { HOME_TITLE, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '../lib/seo';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: HOME_TITLE.fr,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION.fr,
  alternates: { canonical: '/', languages: { fr: '/fr', en: '/en', 'x-default': '/fr' } },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    title: HOME_TITLE.fr,
    description: SITE_DESCRIPTION.fr,
    locale: 'fr_FR',
    alternateLocale: ['en_US'],
    url: SITE_URL,
  },
  twitter: { card: 'summary_large_image', title: HOME_TITLE.fr, description: SITE_DESCRIPTION.fr },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 },
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbf9f5' },
    { media: '(prefers-color-scheme: dark)', color: '#12110f' },
  ],
};

/**
 * Applies the saved theme before anything paints. It runs at the top of <body> (not in <head>,
 * where it would block the parser) and is inline because it must not wait for hydration.
 */
const themeBootstrap = `(function(){try{var t=localStorage.getItem('av_theme');if(!t){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.dataset.theme=t;}catch(e){}})();`;

/**
 * The document shell is the same for every visitor: no cookie, no header. That is what lets the
 * CDN cache the HTML (see `revalidate` on the public pages). Locale, theme, currency and country
 * are resolved on the client by the store provider, which is also where prices are converted.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" data-theme="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'Organization',
                '@id': `${SITE_URL}/#organization`,
                name: SITE_NAME,
                url: SITE_URL,
                description: SITE_DESCRIPTION.fr,
                logo: `${SITE_URL}/brand/logo.png`,
                /* The shop ships outside France and bills in USD: say it in structured data too. */
                areaServed: { '@type': 'Place', name: 'Worldwide' },
                slogan: HOME_TITLE.fr,
              },
              {
                '@type': 'WebSite',
                '@id': `${SITE_URL}/#website`,
                url: SITE_URL,
                name: SITE_NAME,
                inLanguage: ['fr', 'en'],
                publisher: { '@id': `${SITE_URL}/#organization` },
                potentialAction: {
                  '@type': 'SearchAction',
                  target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/fr/shop?q={search_term_string}` },
                  'query-input': 'required name=search_term_string',
                },
              },
            ],
          }}
        />
        {children}
      </body>
    </html>
  );
}
