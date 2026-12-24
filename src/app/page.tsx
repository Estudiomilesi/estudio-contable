import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { AlertCircle } from 'lucide-react';
import DashboardFilter from '@/components/DashboardFilter';
import { getArgentinaDateParts } from '@/lib/dateUtils';

export const dynamic = 'force-dynamic';

const IS_SINGLE_USER = process.env.NEXT_PUBLIC_SINGLE_USER_MODE === 'true';

export default async function Home({ searchParams }: { searchParams: Promise<{ label?: string }> }) {
  const { label } = await searchParams;
  const { headers } = await import('next/headers');
  const isJuanma = (await headers()).get('x-is-juanma') === 'true';

  const currentLabel = isJuanma ? 'FJ_JF' : (label || 'ALL');

  let clientLabelFilter: any = undefined;
  if (currentLabel === 'F') clientLabelFilter = 'F';
  else if (currentLabel === 'FJ') clientLabelFilter = 'FJ';
  else if (currentLabel === 'JF') clientLabelFilter = 'JF';
  else if (currentLabel === 'FJ_JF') clientLabelFilter = { in: ['FJ', 'JF'] };

  const clientWhere: any = {
    isActive: true,
    hasAbono: true,
    currentFee: { gt: 0 },
    ...(clientLabelFilter && { professionalLabel: clientLabelFilter })
  };

  const txWhere = {
    ...(clientLabelFilter && {
      client: { professionalLabel: clientLabelFilter }
    })
  };

  const argNow = getArgentinaDateParts();
  const firstDayOfMonth = new Date(argNow.year, argNow.month - 1, 1);
  const lastDayOfMonth = new Date(argNow.year, argNow.month, 0, 23, 59, 59);
  
  const prevMonthDate = new Date(argNow.year, argNow.month - 2, 1);
  const firstDayPrev = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth(), 1);
  const lastDayPrev = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth() + 1, 0, 23, 59, 59);

  // Run all independent queries in parallel to drastically reduce TTFB (Time To First Byte)
  const [
    totalAbonosActivos,
    facturacionEstimadaAggr,
    facturacionMesData,
    cobradoMesData,
    tesoreriaTxsAggr,
    groupedTxs,
    abonosPeriodData,
    egresosData,
    checksEnCartera,
    recentDebtNotices
  ] = await Promise.all([
    // 1. Abonos Activos
    prisma.client.count({ where: clientWhere }),
    
    // 2. Facturación Estimada
    prisma.client.aggregate({
      where: clientWhere,
      _sum: { currentFee: true }
    }),
    
    // 3. Facturación Mes en Curso
    prisma.accountTransaction.findMany({
      where: {
        date: { gte: firstDayOfMonth, lte: lastDayOfMonth },
        OR: [
          { type: 'CHARGE', NOT: [{ description: { contains: 'Migración' } }] },
          { type: 'PAYMENT', description: { startsWith: 'NC' } }
        ],
        ...txWhere
      },
      select: { netAmount: true, amount: true, description: true }
    }),
    
    // 4. Cobrado Mes en Curso
    prisma.accountTransaction.findMany({
      where: {
        type: 'PAYMENT',
        date: { gte: firstDayOfMonth, lte: lastDayOfMonth },
        NOT: [
          { description: { startsWith: 'NC' } },
          { description: { contains: 'aldo a favor' } }
        ],
        ...txWhere
      },
      select: { netAmount: true, amount: true }
    }),
    
    // 6. Tesorería General
    prisma.treasuryTransaction.aggregate({
      where: { account: { not: 'CAJA IVA' } },
      _sum: { amount: true }
    }),

    // 5. Deuda Total Pendiente (Agrupado en BD)
    prisma.accountTransaction.groupBy({
      by: ['clientId', 'type'],
      where: txWhere,
      _sum: { amount: true }
    }),

    // 7. Abonos Periodo (Proporción gastos)
    prisma.accountTransaction.findMany({
      where: {
        type: 'CHARGE',
        date: { gte: firstDayPrev, lte: lastDayPrev },
        description: { contains: 'Abono Mensual' }
      },
      select: { amount: true, netAmount: true, client: { select: { professionalLabel: true } } }
    }),

    // 8. Egresos
    prisma.treasuryTransaction.findMany({
      where: {
        date: { gte: firstDayOfMonth, lte: lastDayOfMonth },
        OR: [
          { type: 'EXPENSE' },
          { category: 'Retiro Fede' },
          { category: 'Retiro Juanma' }
        ]
      },
      select: { amount: true, type: true, category: true, client: { select: { professionalLabel: true } } }
    }),
    // 9. Cheques en cartera
    prisma.check.findMany({ where: { status: 'IN_PORTFOLIO' }, orderBy: { dueDate: 'asc' } }),
    (async () => {
      const latestNoticeClient = await prisma.client.findFirst({
        where: {
          lastDebtNoticeSent: { not: null },
          ...(clientLabelFilter && { professionalLabel: clientLabelFilter })
        },
        orderBy: { lastDebtNoticeSent: 'desc' },
        select: { lastDebtNoticeSent: true }
      });
      if (!latestNoticeClient?.lastDebtNoticeSent) return [];
      const latestDateStr = latestNoticeClient.lastDebtNoticeSent.toISOString().split('T')[0];
      const dayStart = new Date(`${latestDateStr}T00:00:00.000Z`);
      const dayEnd = new Date(`${latestDateStr}T23:59:59.999Z`);
      return prisma.client.findMany({
        where: {
          lastDebtNoticeSent: { gte: dayStart, lte: dayEnd },
          ...(clientLabelFilter && { professionalLabel: clientLabelFilter })
        },
        select: { name: true, lastDebtNoticeSent: true },
        orderBy: { name: 'asc' }
      });
    })()
  ]);

  
  const getDaysUntilInvalid = (dueDate: Date) => {
    const validityDate = new Date(dueDate);
    validityDate.setDate(validityDate.getDate() + 30);
    const diffTime = validityDate.getTime() - today.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };
  const today = new Date();
  today.setHours(0,0,0,0);
  
  const expiringRedChecks = (checksEnCartera || []).filter((c: any) => {
    const days = getDaysUntilInvalid(c.dueDate);
    return days >= 0 && days <= 15;
  });

  const expiringYellowChecks = (checksEnCartera || []).filter((c: any) => {
    const days = getDaysUntilInvalid(c.dueDate);
    return days > 15 && days <= 30;
  });

  const facturacionEstimada = facturacionEstimadaAggr._sum.currentFee || 0;
  const facturacionMesTotal = facturacionMesData.reduce((sum, t) => {
    let amt = t.netAmount || t.amount;
    if (t.description && t.description.startsWith('NC')) {
      amt = -Math.abs(amt);
    }
    return sum + amt;
  }, 0);
  const cobradoMesTotal = cobradoMesData.reduce((sum, t) => sum + (t.netAmount || t.amount), 0);
  const tesoreriaTotal = tesoreriaTxsAggr._sum.amount || 0;

  // Compute pending debt using the DB grouped results
  const clientBalances: Record<string, number> = {};
  groupedTxs.forEach(g => {
    if (!clientBalances[g.clientId]) clientBalances[g.clientId] = 0;
    if (g.type === 'CHARGE') clientBalances[g.clientId] += (g._sum.amount || 0);
    else clientBalances[g.clientId] -= (g._sum.amount || 0);
  });
  
  let deudaPendienteTotal = 0;
  Object.values(clientBalances).forEach(bal => {
    if (bal > 0) deudaPendienteTotal += bal; // Solo sumamos clientes que nos deben
  });

  // Fallback for abonosPeriod
  let abonosPeriod = abonosPeriodData;
  if (abonosPeriod.length === 0) {
    const lastAbono = await prisma.accountTransaction.findFirst({
      where: { type: 'CHARGE', date: { lt: firstDayPrev }, description: { contains: 'Abono Mensual' } },
      orderBy: { date: 'desc' }
    });
    if (lastAbono) {
      const knownFirstDay = new Date(lastAbono.date.getFullYear(), lastAbono.date.getMonth(), 1);
      const knownLastDay = new Date(lastAbono.date.getFullYear(), lastAbono.date.getMonth() + 1, 0, 23, 59, 59);
      abonosPeriod = await prisma.accountTransaction.findMany({
        where: { type: 'CHARGE', date: { gte: knownFirstDay, lte: knownLastDay }, description: { contains: 'Abono Mensual' } },
        select: { amount: true, netAmount: true, client: { select: { professionalLabel: true } } }
      });
    }
  }

  let totalAbonosF = 0;
  let totalAbonosFJ = 0;
  let totalAbonos = 0;
  abonosPeriod.forEach(a => {
    const amt = a.netAmount || a.amount;
    totalAbonos += amt;
    if (a.client?.professionalLabel === 'F') totalAbonosF += amt;
    else if (a.client?.professionalLabel === 'FJ' || a.client?.professionalLabel === 'JF') totalAbonosFJ += amt;
  });

  let propF = totalAbonos > 0 ? totalAbonosF / totalAbonos : 0;
  let propFJ = totalAbonos > 0 ? totalAbonosFJ / totalAbonos : 0;
  if (totalAbonos === 0) {
    propF = 0.365;
    propFJ = 0.312 + 0.323; // 63.5%
  }

  let gastosPagados = 0;
  egresosData.forEach(e => {
    const amt = Math.abs(e.amount);
    if (e.category === 'Retiro Fede' || e.category === 'Retiro Juanma') return;
    
    if (e.category === 'Participacion') {
      const isExpense = e.type === 'EXPENSE';
      const expenseAmt = isExpense ? amt : -amt;
      
      if (currentLabel === 'ALL') {
        gastosPagados += expenseAmt;
      } else if (currentLabel === 'F' && e.client?.professionalLabel === 'F') {
        gastosPagados += expenseAmt;
      } else if ((currentLabel === 'FJ' || currentLabel === 'JF' || currentLabel === 'FJ_JF') && (e.client?.professionalLabel === 'FJ' || e.client?.professionalLabel === 'JF')) {
        gastosPagados += expenseAmt;
      }
    } else {
      const isExpense = e.type === 'EXPENSE';
      const expenseAmt = isExpense ? amt : -amt;
      
      if (currentLabel === 'ALL') {
        gastosPagados += expenseAmt;
      } else if (currentLabel === 'F') {
        gastosPagados += expenseAmt * propF;
      } else if (currentLabel === 'FJ' || currentLabel === 'JF' || currentLabel === 'FJ_JF') {
        gastosPagados += expenseAmt * propFJ;
      }
    }
  });

  const resultadoProvisorio = cobradoMesTotal - gastosPagados;

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Dashboard General</h1>
          <p className="text-sm sm:text-base text-gray-600 mt-1">
            Bienvenido al sistema de gestión del {process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI' ? 'Estudio Jurídico Cicconi' : 'Estudio Contable'}.
          </p>
        </div>
        {!IS_SINGLE_USER && !isJuanma && <DashboardFilter currentLabel={currentLabel} />}
      </div>
      
      <div className="space-y-3 sm:space-y-4">
        <h2 className="text-base sm:text-xl font-bold text-gray-800 border-b pb-2">Resumen General</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          <Link href="/facturacion" className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-indigo-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-indigo-600 transition-colors">Abonos Activos</h3>
            <p className="mt-2 sm:mt-4 text-xl sm:text-2xl xl:text-3xl font-black tabular-nums text-gray-900 leading-tight">{totalAbonosActivos}</p>
          </Link>
          
          <Link href="/facturacion" className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-indigo-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-indigo-600 transition-colors">Abonos Estimado</h3>
            <p className="mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums text-gray-900 leading-tight break-words">
              ${facturacionEstimada.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>

          <Link href="/cuentas-corrientes" className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-red-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-red-600 transition-colors">Deuda a Cobrar</h3>
            <p className="mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums text-red-600 leading-tight break-words">
              ${deudaPendienteTotal.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>

          <Link href="/tesoreria" className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-green-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-green-600 transition-colors">Tesorería Disp.</h3>
            <p className="mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums text-green-600 leading-tight break-words">
              ${tesoreriaTotal.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>
        </div>
      </div>

      <div className="space-y-3 sm:space-y-4">
        <h2 className="text-base sm:text-xl font-bold text-gray-800 border-b pb-2">Avance del Mes en Curso</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          <Link href={`/reportes/mes?tipo=facturado&label=${currentLabel}`} className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-indigo-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-indigo-600 transition-colors">Facturado del mes</h3>
            <p className="mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums text-indigo-700 leading-tight break-words">
              ${facturacionMesTotal.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>

          <Link href={`/reportes/mes?tipo=cobrado&label=${currentLabel}`} className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-green-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-green-600 transition-colors">Cobrado del mes</h3>
            <p className="mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums text-green-700 leading-tight break-words">
              ${cobradoMesTotal.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>

          <Link href="/reportes/fin-de-mes#gastos" className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-red-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-red-600 transition-colors">Gastos del mes</h3>
            <p className="mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums text-red-600 leading-tight break-words">
              -${gastosPagados.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>

          <Link href="/reportes/fin-de-mes" className="rounded-xl sm:rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-5 lg:p-6 shadow-sm flex flex-col justify-between hover:shadow-md hover:border-indigo-400 active:scale-[0.99] transition-all cursor-pointer group min-w-0">
            <h3 className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider group-hover:text-indigo-600 transition-colors">Resultado Prov.</h3>
            <p className={`mt-2 sm:mt-4 text-base sm:text-2xl xl:text-3xl font-black tabular-nums leading-tight break-words ${resultadoProvisorio >= 0 ? 'text-green-700' : 'text-red-700'}`}>
              ${resultadoProvisorio.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </Link>
        </div>
      </div>

      {(recentDebtNotices && recentDebtNotices.length > 0) && (
        <div className="space-y-4 mb-8">
          <h2 className="text-xl font-bold text-gray-800 border-b pb-2">Avisos de Deuda Enviados</h2>
          <div className="bg-blue-50 border-l-4 border-blue-500 p-4 rounded-r-md">
            <div className="flex">
              <div className="ml-3 w-full">
                <h3 className="text-sm font-medium text-blue-800">
                  El sistema envió {recentDebtNotices.length} avisos de deuda el {new Date(recentDebtNotices[0].lastDebtNoticeSent!).toLocaleDateString('es-AR')}.
                </h3>
                <div className="mt-2 text-sm text-blue-700 max-h-40 overflow-y-auto">
                  <ul className="list-disc pl-5 space-y-1">
                    {recentDebtNotices.map((c, i) => (
                      <li key={i}>{c.name}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {(expiringYellowChecks.length > 0 || expiringRedChecks.length > 0) && (
        <div className="space-y-4">
          <h2 className="text-xl font-bold text-gray-800 border-b pb-2">Atención Tesorería</h2>
          <div className="space-y-3">
            {expiringRedChecks.length > 0 && (
              <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-r-md">
                <div className="flex">
                  <div className="flex-shrink-0">
                    <AlertCircle className="h-5 w-5 text-red-500" />
                  </div>
                  <div className="ml-3">
                    <h3 className="text-sm font-medium text-red-800">
                      Atención: Hay {expiringRedChecks.length} {expiringRedChecks.length === 1 ? 'cheque' : 'cheques'} que pierden validez en los próximos 15 días.
                    </h3>
                    <div className="mt-2 text-sm text-red-700">
                      <ul className="list-disc pl-5 space-y-1">
                        {expiringRedChecks.map((c: any) => (
                          <li key={c.id}>
                            {c.bank} N° {c.number} por ${c.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})} - Vence el {new Date(c.dueDate).toLocaleDateString('es-AR')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {expiringYellowChecks.length > 0 && (
              <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 rounded-r-md">
                <div className="flex">
                  <div className="flex-shrink-0">
                    <AlertCircle className="h-5 w-5 text-yellow-400" />
                  </div>
                  <div className="ml-3">
                    <h3 className="text-sm font-medium text-yellow-800">
                      Atención: Hay {expiringYellowChecks.length} {expiringYellowChecks.length === 1 ? 'cheque' : 'cheques'} que pierden validez en los próximos 30 días.
                    </h3>
                    <div className="mt-2 text-sm text-yellow-700">
                      <ul className="list-disc pl-5 space-y-1">
                        {expiringYellowChecks.map((c: any) => (
                          <li key={c.id}>
                            {c.bank} N° {c.number} por ${c.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})} - Vence el {new Date(c.dueDate).toLocaleDateString('es-AR')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
