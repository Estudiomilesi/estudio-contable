import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { getJwtSecret } from '@/lib/auth';

export async function middleware(request: NextRequest) {
  const token = request.cookies.get('auth_token')?.value;
  const path = request.nextUrl.pathname;
  const method = request.method;
  const isLoginPage = path.startsWith('/login');
  const isPublicPage = path.startsWith('/publico');

  // Exclude static files, API auth/cron routes, and Next internals
  if (
    path.startsWith('/_next') ||
    path.startsWith('/api/auth') ||
    path.startsWith('/api/cron') ||
    path.includes('.') ||
    isPublicPage
  ) {
    return NextResponse.next();
  }

  if (!token) {
    if (isLoginPage) return NextResponse.next();
    if (path.startsWith('/api/')) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const email = (payload.email as string) || '';
    const role = (payload.role as string) || 'COLLABORATOR';
    const isLuisina = email === 'luisina@estudiomilesi.com';
    const isAdmin = role === 'ADMIN';

    // Redirect away from login if already authenticated
    if (isLoginPage) {
      return NextResponse.redirect(new URL(isLuisina ? '/cuentas-corrientes' : '/', request.url));
    }

    // Restricciones para Luisina (páginas y APIs)
    if (isLuisina) {
      if (
        path === '/' ||
        path.startsWith('/facturacion') ||
        path.startsWith('/reportes') ||
        path.startsWith('/configuracion') ||
        path.startsWith('/sueldos')
      ) {
        return NextResponse.redirect(new URL('/cuentas-corrientes', request.url));
      }
      if (
        path.startsWith('/api/facturacion') ||
        path.startsWith('/api/reportes') ||
        path.startsWith('/api/sueldos')
      ) {
        return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
      }
    }

    // Restricciones solo ADMIN
    if (!isAdmin) {
      if (path.startsWith('/sueldos') || path.startsWith('/configuracion')) {
        return NextResponse.redirect(new URL('/', request.url));
      }
      if (path.startsWith('/api/sueldos')) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
      }
      // Bloquear modificaciones (POST/PUT/DELETE) de configuración maestra para no-ADMIN
      if (
        method !== 'GET' &&
        (path.startsWith('/api/configuracion') ||
          path.startsWith('/api/bancos') ||
          path.startsWith('/api/conceptos') ||
          path.startsWith('/api/empleados'))
      ) {
        return NextResponse.json({ error: 'Solo administradores pueden modificar la configuración' }, { status: 403 });
      }
    }

    const requestHeaders = new Headers(request.headers);
    if (email) {
      requestHeaders.set('x-user-email', email);
    }
    requestHeaders.set('x-user-role', role);
    if (email === 'juanmartin@estudiomilesi.com') {
      requestHeaders.set('x-is-juanma', 'true');
    }

    return NextResponse.next({
      request: {
        headers: requestHeaders,
      }
    });
  } catch (error) {
    if (path.startsWith('/api/')) {
      return NextResponse.json({ error: 'Sesión expirada' }, { status: 401 });
    }
    const response = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.delete('auth_token');
    return response;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
