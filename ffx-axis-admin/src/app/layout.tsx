import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './globals.css';
import { AdminAuthProvider } from '@/lib/auth-context';

export const metadata: Metadata = {
  title: 'FFx Axis Admin',
  description: 'Admin dashboard for FFx Axis recommendations and store',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <AdminAuthProvider>{children}</AdminAuthProvider>
      </body>
    </html>
  );
}
