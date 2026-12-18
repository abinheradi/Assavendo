'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { StatusScreen } from '../../components/shop/status-screen';

/**
 * Customer-facing error boundary. The technical detail is logged for the operator only;
 * the visitor gets an explanation and a way back into the store.
 */
export default function LocaleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const pathname = usePathname();
  const locale: 'fr' | 'en' = pathname?.startsWith('/en') ? 'en' : 'fr';
  const fr = locale === 'fr';

  useEffect(() => {
    console.error('Storefront error', error.digest ?? '', error.message);
  }, [error]);

  return (
    <StatusScreen
      locale={locale}
      eyebrow={fr ? 'INCIDENT TECHNIQUE' : 'TECHNICAL INCIDENT'}
      title={fr ? 'Cette page n’a pas pu s’afficher.' : 'This page could not be displayed.'}
      text={fr
        ? 'Une erreur est survenue pendant le chargement. Vos paniers et vos commandes en cours ne sont pas affectés. Réessayez, puis écrivez-nous si le problème persiste : nous répondons sous un jour ouvré.'
        : 'Something failed while loading this page. Your carts and any order already placed are unaffected. Try again, then write to us if it persists: we answer within one business day.'}
      primaryHref={`/${locale}`}
      primaryLabel={fr ? 'Revenir à l’accueil' : 'Back to the homepage'}
      secondaryHref={`/${locale}/contact`}
      secondaryLabel={fr ? 'Nous écrire' : 'Contact us'}
      code={error.digest}
    />
  );
}
