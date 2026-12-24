import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Sidebar from '@/components/Sidebar';
import { cookies } from 'next/headers';
import { jwtVerify } from 'jose';
import { getJwtSecret } from '@/lib/auth';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Estudio Jurídico Contable - Gestión',
  description: 'Sistema de gestión de abonos, tesorería y reportes',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let userRole = 'COLLABORATOR';
  let userEmail = '';
  let isJuanma = false;
  const cookieStore = await cookies();
  const token = cookieStore.get('auth_token')?.value;

  if (token) {
    try {
      const { payload } = await jwtVerify(token, getJwtSecret());
      if (payload.role) {
        userRole = payload.role as string;
      }
      if (payload.email) {
        userEmail = payload.email as string;
      }
      if (payload.email === 'juanmartin@estudiomilesi.com') {
        isJuanma = true;
      }
    } catch (e) {
      // invalid token, ignore
    }
  }

  return (
    <html lang="es">
      <head>
        <script
          id="user-info"
          type="application/json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify({ isJuanma, userRole, userEmail }) }}
        />
      </head>
      <body className={`${inter.className} flex flex-col md:flex-row h-dvh bg-gray-50 text-gray-900 overflow-hidden`}>
        <Sidebar userRole={userRole} userEmail={userEmail} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-8 pb-20 md:pb-8">
          {children}
        </main>
      </body>
    </html>
  );
}
