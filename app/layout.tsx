import './globals.css';
import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Assavendo — The good stuff, digitally.', description: 'Your one destination for digital goods, creative services, and considered finds.' };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="fr"><body>{children}</body></html>; }
