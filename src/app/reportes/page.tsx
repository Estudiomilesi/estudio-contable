import React from 'react';
import Link from 'next/link';

export default function ReportesDashboard() {
  const links = [
    {
      title: "Ranking de Facturación",
      description: "Comparativa de los últimos 6 meses de facturación por cliente, con totales acumulados.",
      href: "/reportes/ranking?tipo=facturado",
      icon: "📈",
      color: "bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100"
    },
    {
      title: "Ranking de Cobranzas",
      description: "Comparativa de los últimos 6 meses de cobranzas reales por cliente, con totales acumulados.",
      href: "/reportes/ranking?tipo=cobrado",
      icon: "💰",
      color: "bg-green-50 border-green-200 text-green-900 hover:bg-green-100"
    },
    {
      title: "Cierre de Mes (P&L)",
      description: "Estado de resultados mensual, distribución de gastos, saldos y retiros de socios.",
      href: "/reportes/fin-de-mes",
      icon: "⚖️",
      color: "bg-blue-50 border-blue-200 text-blue-900 hover:bg-blue-100"
    },
    {
      title: "Detalle del Mes (Dashboard)",
      description: "Listado cronológico de facturación o cobranza del mes en curso.",
      href: "/reportes/mes?tipo=cobrado",
      icon: "📅",
      color: "bg-orange-50 border-orange-200 text-orange-900 hover:bg-orange-100"
    },
    {
      title: "Deuda por Cliente",
      description: "Estado de deuda total pendiente de cobro por cliente y mes, con filtro para ver solo abonos.",
      href: "/reportes/deuda-abonos",
      icon: "🚨",
      color: "bg-red-50 border-red-200 text-red-900 hover:bg-red-100"
    },
    {
      title: "Evolución Histórica",
      description: "Gráficos de tendencia de facturación, cobranza y gastos de los últimos 13 meses.",
      href: "/reportes/evolucion",
      icon: "📈",
      color: "bg-teal-50 border-teal-200 text-teal-900 hover:bg-teal-100"
    },
    {
      title: "Ritmo Diario de Cobranza",
      description: "Compará día por día cuánto llevás cobrado este mes contra meses anteriores en un gráfico interactivo.",
      href: "/reportes/ritmo-cobranza",
      icon: "📊",
      color: "bg-violet-50 border-violet-200 text-violet-900 hover:bg-violet-100"
    }
  ];

  return (
    <div className="space-y-5 sm:space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Módulo de Reportes</h1>
        <p className="text-sm sm:text-base text-gray-600 mt-1 sm:mt-2">Centro de análisis y resultados del estudio.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-6">
        {links.map(link => (
          <Link href={link.href} key={link.title}>
            <div className={`p-4 sm:p-6 rounded-xl border ${link.color} transition-all cursor-pointer flex items-start gap-3.5 sm:gap-4 h-full active:scale-[0.99]`}>
              <div className="text-3xl sm:text-4xl shrink-0">{link.icon}</div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold">{link.title}</h3>
                <p className="mt-1 opacity-80 text-xs sm:text-sm font-medium">{link.description}</p>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
