import type { Metadata } from 'next';

/**
 * The cart page itself is a client component, so it cannot export metadata. This layout
 * gives the page its own title instead of the generic site title, and keeps it out of the
 * index: a cart is personal, and an empty one is thin content.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const fr = locale !== 'en';
  return {
    title: fr ? 'Panier' : 'Cart',
    description: fr
      ? 'Vos articles, le pays de livraison et le total avant paiement.'
      : 'Your items, the delivery country and the total before payment.',
    robots: { index: false, follow: true },
  };
}

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
