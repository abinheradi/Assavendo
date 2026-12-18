import type { Metadata } from 'next';

/**
 * Same as the cart: the checkout page is a client component, so the title and the robots
 * directive live here. Nobody should reach this page from a search result.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const fr = locale !== 'en';
  return {
    title: fr ? 'Finaliser la commande' : 'Checkout',
    description: fr
      ? 'Adresse, livraison et paiement par carte. Le montant est confirmé avant tout débit.'
      : 'Address, delivery and card payment. The amount is confirmed before any charge.',
    robots: { index: false, follow: false },
  };
}

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
