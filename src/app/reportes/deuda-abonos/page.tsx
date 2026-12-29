import { prisma } from '@/lib/prisma';
import DeudaAbonosClient from './DeudaAbonosClient';

export const dynamic = 'force-dynamic';

export default async function DeudaAbonosPage() {
  const { headers } = await import('next/headers');
  const isJuanma = (await headers()).get('x-is-juanma') === 'true';

  const whereClient = isJuanma ? { professionalLabel: { in: ['FJ', 'JF'] as any } } : {};

  // Buscar todos los cargos impagos y pagos sin aplicar en paralelo
  const [todosLosCargos, todosLosPagos] = await Promise.all([
    prisma.accountTransaction.findMany({
      where: {
        type: 'CHARGE',
        client: whereClient
      },
      include: {
        client: { select: { id: true, code: true, name: true, professionalLabel: true } },
        paymentsApplied: { select: { amount: true } }
      },
      orderBy: { date: 'desc' }
    }),
    prisma.accountTransaction.findMany({
      where: {
        type: 'PAYMENT',
        client: whereClient
      },
      select: {
        clientId: true,
        amount: true,
        chargesCovered: { select: { amount: true } }
      }
    })
  ]);

  const unappliedByClient: Record<string, number> = {};
  todosLosPagos.forEach(p => {
    const used = p.chargesCovered.reduce((sum, app) => sum + app.amount, 0);
    const rem = p.amount - used;
    if (rem > 0.01) {
      unappliedByClient[p.clientId] = (unappliedByClient[p.clientId] || 0) + rem;
    }
  });

  type RawDebt = {
    clientId: string;
    code: string;
    name: string;
    label: string;
    totalDebt: number;
    unappliedPayments: number;
    monthsCount: number;
    monthsDebt: Record<string, number>;
  };

  const buildDataset = (charges: typeof todosLosCargos) => {
    const rawData: Record<string, RawDebt> = {};
    const allMonthsSet = new Set<string>();

    charges.forEach(charge => {
      const pagado = charge.paymentsApplied.reduce((sum, app) => sum + app.amount, 0);
      const deuda = charge.amount - pagado;

      if (deuda > 0.01) {
        if (!rawData[charge.clientId]) {
          rawData[charge.clientId] = {
            clientId: charge.clientId,
            code: charge.client.code,
            name: charge.client.name,
            label: charge.client.professionalLabel,
            totalDebt: 0,
            unappliedPayments: unappliedByClient[charge.clientId] || 0,
            monthsCount: 0,
            monthsDebt: {}
          };
        }

        const d = new Date(charge.date);
        const monthKey = d.toISOString().substring(0, 7);
        allMonthsSet.add(monthKey);

        rawData[charge.clientId].totalDebt += deuda;

        if (!rawData[charge.clientId].monthsDebt[monthKey]) {
          rawData[charge.clientId].monthsDebt[monthKey] = 0;
          rawData[charge.clientId].monthsCount = (rawData[charge.clientId].monthsCount || 0) + 1;
        }
        rawData[charge.clientId].monthsDebt[monthKey] += deuda;
      }
    });

    const months = Array.from(allMonthsSet).sort((a, b) => b.localeCompare(a));
    const monthLabels = months.map(m => {
      const [year, month] = m.split('-');
      const date = new Date(parseInt(year), parseInt(month) - 1, 15);
      const label = new Intl.DateTimeFormat('es-AR', { month: 'short', year: '2-digit' }).format(date);
      return { key: m, label: label.charAt(0).toUpperCase() + label.slice(1) };
    });

    return { data: Object.values(rawData), months: monthLabels };
  };

  const cargosAbono = todosLosCargos.filter(c => c.description?.includes('Abono Mensual'));
  const allDataset = buildDataset(todosLosCargos);
  const abonosDataset = buildDataset(cargosAbono);

  return (
    <DeudaAbonosClient 
      allData={allDataset.data}
      allMonths={allDataset.months}
      abonosData={abonosDataset.data}
      abonosMonths={abonosDataset.months}
      isJuanma={isJuanma}
    />
  );
}
