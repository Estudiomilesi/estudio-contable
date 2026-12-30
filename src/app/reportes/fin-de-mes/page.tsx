import { prisma } from '@/lib/prisma';
import FinDeMesClient from './FinDeMesClient';
import { cookies } from 'next/headers';
import { jwtVerify } from 'jose';
import { getJwtSecret } from '@/lib/auth';
import { getArgentinaDateParts } from '@/lib/dateUtils';

export const dynamic = 'force-dynamic';

export default async function FinDeMesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams;
  
  // Auth check for Juanma
  const cookieStore = await cookies();
  const token = cookieStore.get('auth_token')?.value;
  let isJuanma = false;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, getJwtSecret());
      if (payload.email === 'juanmartin@estudiomilesi.com') {
        isJuanma = true;
      }
    } catch (e) {}
  }

  // Determinar el mes a consultar en horario Argentina
  const { monthStr: currentMonthStr } = getArgentinaDateParts();
  const targetMonthStr = params.month || currentMonthStr; // 'YYYY-MM'
  
  const [year, month] = targetMonthStr.split('-').map(Number);
  
  const firstDay = new Date(year, month - 1, 1);
  const lastDay = new Date(year, month, 0, 23, 59, 59);

  // Determinar mes anterior (para proporciones de abonos y arrastre de cierre)
  const prevMonthDate = new Date(year, month - 2, 1);
  const prevMonthStr = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const firstDayPrev = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth(), 1);
  const lastDayPrev = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth() + 1, 0, 23, 59, 59);

  // 0. Consultar cierres de mes guardados (MonthClosing)
  let allClosings: any[] = [];
  let currentClosing: any = null;
  let prevClosing: any = null;
  try {
    allClosings = await prisma.monthClosing.findMany({
      orderBy: { month: 'desc' }
    });
    currentClosing = allClosings.find(c => c.month === targetMonthStr) || null;
    // Buscar el cierre del mes anterior (o el último mes cerrado anterior a targetMonthStr)
    prevClosing = allClosings.find(c => c.month < targetMonthStr && c.isClosed) || null;
  } catch (e) {
    // Si la tabla aún no fue migrada
  }

  // 1. Proporción de Abonos
  let abonosPeriod = await prisma.accountTransaction.findMany({
    where: {
      type: 'CHARGE',
      date: { gte: firstDayPrev, lte: lastDayPrev },
      description: { contains: 'Abono Mensual' }
    },
    include: { client: { select: { professionalLabel: true } } }
  });

  // Si no hay abonos en el mes anterior, buscar el último mes conocido con abonos
  if (abonosPeriod.length === 0) {
    const lastAbono = await prisma.accountTransaction.findFirst({
      where: {
        type: 'CHARGE',
        date: { lt: firstDayPrev },
        description: { contains: 'Abono Mensual' }
      },
      orderBy: { date: 'desc' }
    });

    if (lastAbono) {
      const knownYear = lastAbono.date.getFullYear();
      const knownMonth = lastAbono.date.getMonth(); // 0-indexed
      const knownFirstDay = new Date(knownYear, knownMonth, 1);
      const knownLastDay = new Date(knownYear, knownMonth + 1, 0, 23, 59, 59);

      abonosPeriod = await prisma.accountTransaction.findMany({
        where: {
          type: 'CHARGE',
          date: { gte: knownFirstDay, lte: knownLastDay },
          description: { contains: 'Abono Mensual' }
        },
        include: { client: { select: { professionalLabel: true } } }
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

  // Fallback definitivo a los porcentajes indicados solo si nunca hubo abonos históricos
  if (totalAbonos === 0) {
    propF = 0.365; // F 36.5%
    propFJ = 0.312 + 0.323; // FJ 31.2% + JF 32.3% = 63.5%
  }

  // 2. Cobranzas del mes actual (Ingresos Netos)
  const cobranzas = await prisma.accountTransaction.findMany({
    where: {
      type: 'PAYMENT',
      date: { gte: firstDay, lte: lastDay },
      NOT: [
        { description: { startsWith: 'NC' } },
        { description: { contains: 'aldo a favor' } }
      ]
    },
    include: { client: { select: { professionalLabel: true, name: true } } }
  });

  let ingresosF = 0;
  let ingresosFJ = 0;
  
  cobranzas.forEach(c => {
    const amt = c.netAmount || c.amount;
    if (c.client?.professionalLabel === 'F') ingresosF += amt;
    else if (c.client?.professionalLabel === 'FJ' || c.client?.professionalLabel === 'JF') ingresosFJ += amt;
  });

  // 3. Egresos y Reintegros de Tesorería del mes actual
  const egresos = await prisma.treasuryTransaction.findMany({
    where: {
      date: { gte: firstDay, lte: lastDay },
      OR: [
        { type: 'EXPENSE' }, // Todos los gastos
        { category: 'Retiro Fede' }, // Reintegros de Fede (INCOME)
        { category: 'Retiro Juanma' } // Reintegros de Juanma (INCOME)
      ]
    },
    include: {
      client: { select: { professionalLabel: true, name: true } },
      employee: { select: { name: true } },
      salaries: {
        select: {
          employee: { select: { name: true } }
        }
      }
    },
    orderBy: { date: 'asc' }
  });

  const gastos = { F: 0, FJ: 0, Consolidado: 0 };
  const gastosDetalle: any[] = [];
  const retirosFedeDetalle: any[] = [];
  const retirosJuanmaDetalle: any[] = [];
  let retirosFede = 0;
  let retirosJuanma = 0;

  egresos.forEach(e => {
    const amt = Math.abs(e.amount);
    if (e.category === 'Retiro Fede') {
      if (e.description?.toLowerCase().includes('retiro automático iva')) {
        // Ignorar retiros automáticos de IVA para el resultado neto
      } else if (isJuanma && e.client?.professionalLabel === 'F') {
        // Ocultar retiros automáticos de clientes F para Juanma
      } else {
        const finalAmt = e.type === 'EXPENSE' ? amt : -amt;
        retirosFede += finalAmt;
        retirosFedeDetalle.push({...e, finalAmt});
      }
    } else if (e.category === 'Retiro Juanma') {
      if (e.description?.toLowerCase().includes('retiro automático iva')) {
        // Ignorar retiros automáticos de IVA para el resultado neto
      } else {
        const finalAmt = e.type === 'EXPENSE' ? amt : -amt;
        retirosJuanma += finalAmt;
        retirosJuanmaDetalle.push({...e, finalAmt});
      }
    } else if (e.category === 'Participacion') {
      // Gastos directos al ER correspondiente
      if (e.client?.professionalLabel === 'F') {
        gastos.F += e.type === 'EXPENSE' ? amt : -amt;
      } else if (e.client?.professionalLabel === 'FJ' || e.client?.professionalLabel === 'JF') {
        gastos.FJ += e.type === 'EXPENSE' ? amt : -amt;
      }
      gastos.Consolidado += e.type === 'EXPENSE' ? amt : -amt;
      gastosDetalle.push({ ...e, assignedTo: e.client?.professionalLabel === 'F' ? 'F' : 'FJ' });
    } else {
      // Gastos comunes prorrateables (Sueldos, Alquiler, Sistemas, etc)
      const expenseAmt = e.type === 'EXPENSE' ? amt : -amt;
      gastos.F += expenseAmt * propF;
      gastos.FJ += expenseAmt * propFJ;
      gastos.Consolidado += expenseAmt;
      gastosDetalle.push({ ...e, assignedTo: 'PRORRATEO', amtF: expenseAmt * propF, amtFJ: expenseAmt * propFJ });
    }
  });

  // 4. Participaciones Pendientes (Alerta)
  const paymentsConParticipacion = await prisma.accountTransaction.findMany({
    where: {
      type: 'PAYMENT',
      date: { gte: firstDay, lte: lastDay },
      ...(isJuanma && { client: { professionalLabel: { in: ['FJ', 'JF'] } } }),
      paymentsApplied: {
        some: {
          charge: { collaboratorAmount: { gt: 0 } }
        }
      }
    },
    include: {
      client: { select: { name: true } },
      paymentsApplied: {
        include: {
          charge: { select: { collaboratorName: true, collaboratorAmount: true, description: true } }
        }
      }
    }
  });

  const alertasParticipacion: any[] = [];
  paymentsConParticipacion.forEach(p => {
    p.paymentsApplied.forEach(app => {
      if (app.charge.collaboratorAmount && app.charge.collaboratorAmount > 0) {
        alertasParticipacion.push({
          paymentId: p.id,
          date: p.date,
          clientName: p.client.name,
          collaboratorName: app.charge.collaboratorName,
          amount: app.charge.collaboratorAmount,
          chargeDesc: app.charge.description
        });
      }
    });
  });

  // Saldos iniciales arrastrados del último cierre anterior (o del cierre guardado si este mes ya fue cerrado)
  const saldoInicialFedeF = currentClosing ? currentClosing.saldoInicialFedeF : (prevClosing ? prevClosing.saldoFinalFedeF : 0);
  const saldoInicialFedeFJ = currentClosing ? currentClosing.saldoInicialFedeFJ : (prevClosing ? prevClosing.saldoFinalFedeFJ : 0);
  const saldoInicialJuanmaFJ = currentClosing ? currentClosing.saldoInicialJuanmaFJ : (prevClosing ? prevClosing.saldoFinalJuanmaFJ : 0);
  const prevClosedMonthLabel = prevClosing ? prevClosing.month : prevMonthStr;

  return (
    <FinDeMesClient 
      targetMonthStr={targetMonthStr}
      propF={propF}
      propFJ={propFJ}
      ingresosF={ingresosF}
      ingresosFJ={ingresosFJ}
      gastosF={gastos.F}
      gastosFJ={gastos.FJ}
      gastosConsolidado={gastos.Consolidado}
      retirosFede={retirosFede}
      retirosJuanma={retirosJuanma}
      gastosDetalle={gastosDetalle}
      ingresosDetalle={cobranzas}
      retirosFedeDetalle={retirosFedeDetalle}
      retirosJuanmaDetalle={retirosJuanmaDetalle}
      alertasParticipacion={alertasParticipacion}
      isJuanma={isJuanma}
      currentClosing={currentClosing}
      allClosings={allClosings}
      saldoInicialFedeF={saldoInicialFedeF}
      saldoInicialFedeFJ={saldoInicialFedeFJ}
      saldoInicialJuanmaFJ={saldoInicialJuanmaFJ}
      prevClosedMonthLabel={prevClosedMonthLabel}
    />
  );
}
