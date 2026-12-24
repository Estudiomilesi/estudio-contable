"use client";

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { LayoutDashboard, Users, FileText, Wallet, BarChart3, UserCheck, Settings, Menu, X, LogOut } from 'lucide-react';

export default function Sidebar({ userRole, userEmail }: { userRole?: string, userEmail?: string }) {
  const pathname = usePathname();
  const [isHovered, setIsHovered] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  if (pathname?.startsWith('/publico') || pathname?.startsWith('/login')) {
    return null;
  }

  let menuItems = [
    { name: 'Dashboard', path: '/', icon: LayoutDashboard },
    { name: 'Clientes', path: '/clientes', icon: Users },
    { name: 'Abonos', path: '/facturacion', icon: FileText },
    { name: 'Comprobantes', path: '/comprobantes', icon: FileText },
    { name: 'Cuentas Corrientes', path: '/cuentas-corrientes', icon: UserCheck },
    { name: 'Tesorería', path: '/tesoreria', icon: Wallet },
    ...(userRole === 'ADMIN' ? [
      ...(process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI' ? [] : [{ name: 'Sueldos', path: '/sueldos', icon: Users }]),
      { name: 'Configuración', path: '/configuracion', icon: Settings }
    ] : []),
    { name: 'Reportes', path: '/reportes', icon: BarChart3 },
  ];

  if (userEmail === 'luisina@estudiomilesi.com') {
    const allowedForLuisina = new Set(['Clientes', 'Comprobantes', 'Cuentas Corrientes', 'Tesorería']);
    menuItems = menuItems.filter(item => allowedForLuisina.has(item.name));
  }

  const quickNavLabels = new Map<string, string>([
    ['Dashboard', 'Inicio'],
    ['Clientes', 'Clientes'],
    ['Cuentas Corrientes', 'Cta. Cte.'],
    ['Tesorería', 'Tesorería'],
    ['Comprobantes', 'Cbtes.'],
    ['Abonos', 'Abonos'],
    ['Reportes', 'Reportes'],
  ]);
  const mobileQuickItems = menuItems.slice(0, 4);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  };

  return (
    <>
      {/* Mobile Top Header */}
      <div className="md:hidden sticky top-0 z-40 flex items-center justify-between bg-black text-white px-4 py-2.5 shrink-0 shadow-sm">
        <Link href={menuItems[0]?.path || '/'} className="flex items-center gap-2.5">
          <img src="/logo-dark.png" alt="EC" className="h-7 object-contain" />
          <span className="font-bold text-xs tracking-wider uppercase text-gray-100">Estudio</span>
        </Link>
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          aria-label="Abrir menú"
          className="p-2 -mr-2 text-gray-200 hover:text-white active:bg-gray-800 rounded-lg transition-colors"
        >
          <Menu size={22} />
        </button>
      </div>

      {/* Mobile Bottom Quick Nav */}
      <nav
        aria-label="Navegación rápida"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-t border-gray-200 flex items-stretch justify-around px-1 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-2px_10px_rgba(0,0,0,0.06)]"
      >
        {mobileQuickItems.map((item) => {
          const isActive = pathname === item.path || (item.path !== '/' && pathname.startsWith(item.path));
          return (
            <Link
              key={item.path}
              href={item.path}
              className={`flex flex-col items-center justify-center flex-1 py-1 rounded-lg transition-colors ${
                isActive ? 'text-indigo-600' : 'text-gray-500 active:text-gray-900'
              }`}
            >
              <item.icon className={`h-5 w-5 ${isActive ? 'stroke-[2.5]' : ''}`} />
              <span className={`text-[10px] mt-0.5 leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                {quickNavLabels.get(item.name) || item.name}
              </span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className={`flex flex-col items-center justify-center flex-1 py-1 rounded-lg transition-colors ${
            isMobileMenuOpen ? 'text-indigo-600' : 'text-gray-500 active:text-gray-900'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span className="text-[10px] mt-0.5 leading-none font-medium">Más</span>
        </button>
      </nav>

      {/* Mobile Menu Overlay */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black text-white flex flex-col">
          <div className="flex items-center justify-between p-4 border-b border-gray-800">
            <img src="/logo-dark.png" alt="EC" className="h-10 object-contain" />
            <button onClick={() => setIsMobileMenuOpen(false)} className="p-2 text-gray-300 hover:text-white">
              <X size={24} />
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto p-4 space-y-2">
            {menuItems.map((item) => {
              const isActive = pathname === item.path || (item.path !== '/' && pathname.startsWith(item.path));
              return (
                <Link 
                  key={item.path} 
                  href={item.path} 
                  onClick={() => setIsMobileMenuOpen(false)}
                  className={`flex items-center rounded-lg px-4 py-4 transition-colors ${isActive ? 'bg-indigo-600' : 'hover:bg-gray-800'}`}
                >
                  <item.icon className="h-6 w-6" />
                  <span className="ml-4 font-medium text-lg">{item.name}</span>
                </Link>
              );
            })}
          </nav>
          <div className="p-4 border-t border-gray-800 pb-8">
            <button
              onClick={handleLogout}
              className="flex w-full items-center rounded-lg px-4 py-4 text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
            >
              <LogOut className="h-6 w-6" />
              <span className="ml-4 font-medium text-lg">Cerrar Sesión</span>
            </button>
          </div>
        </div>
      )}

      {/* Desktop Sidebar */}
      <div 
        className={`hidden md:flex h-full flex-col bg-black text-white transition-all duration-300 shrink-0 ${isHovered ? 'w-64' : 'w-20'}`}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <div className="flex h-20 items-center justify-center border-b border-gray-800 px-4">
          {isHovered ? (
            <img src="/logo-dark.png" alt="Estudio Jurídico Contable" className="h-14 object-contain" />
          ) : (
            <div className="w-10 h-10 overflow-hidden relative">
              <img src="/logo-dark.png" alt="EC" className="h-14 absolute top-1/2 left-0 -translate-y-1/2" style={{ maxWidth: 'max-content' }} />
            </div>
          )}
        </div>
        <nav className="flex-1 space-y-2 p-4">
          {menuItems.map((item) => {
            const isActive = pathname === item.path || (item.path !== '/' && pathname.startsWith(item.path));
            return (
              <Link 
                key={item.path} 
                href={item.path} 
                className={`flex items-center rounded-lg px-4 py-3 transition-colors ${isActive ? 'bg-indigo-600' : 'hover:bg-gray-800'}`}
                title={!isHovered ? item.name : undefined}
              >
                <item.icon className="h-5 w-5 min-w-[20px]" />
                {isHovered && <span className="ml-3 whitespace-nowrap overflow-hidden">{item.name}</span>}
              </Link>
            );
          })}
        </nav>
        <div className="p-4 border-t border-gray-800">
          <button
            onClick={handleLogout}
            className="flex w-full items-center rounded-lg px-4 py-3 text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
            title={!isHovered ? 'Cerrar Sesión' : undefined}
          >
            <LogOut className="h-5 w-5 min-w-[20px]" />
            {isHovered && <span className="ml-3 whitespace-nowrap overflow-hidden">Cerrar Sesión</span>}
          </button>
        </div>
      </div>
    </>
  );
}
