import './globals.css';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || 'https://assavendo-pearl.vercel.app'),
  title: {
    default: 'Assavendo — Produits numériques, services web et articles expédiés',
    template: '%s · Assavendo',
  },
  description:
    'Assavendo réunit dans une même boutique des produits numériques, des prestations web et des articles expédiés par des fournisseurs vérifiés.',
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbf9f5' },
    { media: '(prefers-color-scheme: dark)', color: '#12110f' },
  ],
};

const themeBootstrap = `(function(){try{var t=localStorage.getItem('av_theme');if(!t){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const localeCookie = store.get('av_locale')?.value;
  const themeCookie = store.get('av_theme')?.value;
  const lang = localeCookie === 'en' ? 'en' : 'fr';
  const theme = themeCookie === 'dark' ? 'dark' : 'light';
  return (
    <html lang={lang} data-theme={theme} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600;700&display=swap"
        />
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
