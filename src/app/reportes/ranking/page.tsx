import { prisma } from '@/lib/prisma';
import RankingClient from './RankingClient';
import { getArgentinaDateParts } from '@/lib/dateUtils';

export const dynamic = 'force-dynamic';

export default async function RankingPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const params = await searchParams;
  const isFacturado = params.tipo === 'facturado';
  const typeFilter = isFacturado ? 'CHARGE' : 'PAYMENT';

  // Obtener los últimos 6 meses (incluyendo el actual en horario Argentina)
  const argNow = getArgentinaDateParts();
  const months: { key: string, label: string }[] = [];
  
  for (let i = 5; i >= 0; i--) {
    const d = new Date(argNow.year, argNow.month - 1 - i, 1);
    const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    
    // Capitalize first letter of month
    let label = new Intl.DateTimeFormat('es-AR', { month: 'short', year: 'numeric' }).format(d);
    label = label.charAt(0).toUpperCase() + label.slice(1);
    
    months.push({ key: monthStr, label });
  }

  const startDate = new Date(argNow.year, argNow.month - 1 - 5, 1);
  
  const { headers } = await import('next/headers');
  const isJuanma = (await headers()).get('x-is-juanma') === 'true';

  const whereClause: any = {};
  if (isJuanma) {
    whereClause.professionalLabel = { in: ['FJ', 'JF'] };
  }

  // Buscar clientes y sus transacciones en este período
  const clientes = await prisma.client.findMany({
    where: whereClause,
    select: {
      id: true,
      name: true,
      professionalLabel: true,
      accountTransactions: {
        where: {
          date: { gte: startDate },
          OR: isFacturado ? [
            { type: 'CHARGE', NOT: [{ description: { contains: 'Migración' } }] },
            { type: 'PAYMENT', description: { startsWith: 'NC' } }
          ] : [
            { type: 'PAYMENT' }
          ],
          NOT: isFacturado ? [] : [
            { description: { startsWith: 'NC' } },
            { description: { contains: 'aldo a favor' } }
          ]
        },
        select: {
          date: true,
          amount: true,
          netAmount: true,
          description: true
        }
      }
    }
  });

  // Agrupar por mes
  const data = clientes.map(c => {
    const row: any = {
      id: c.id,
      name: c.name,
      label: c.professionalLabel,
      total: 0
    };

    months.forEach(m => {
      row[m.key] = 0;
    });

    c.accountTransactions.forEach(tx => {
      const txMonth = tx.date.toISOString().substring(0, 7);
      if (row[txMonth] !== undefined) {
        let amt = tx.netAmount || tx.amount;
        if (isFacturado && tx.description && tx.description.startsWith('NC')) {
          amt = -Math.abs(amt);
        }
        row[txMonth] += amt;
        row.total += amt;
      }
    });

    return row;
  });

  return <RankingClient data={data} months={months} isFacturado={isFacturado} isJuanma={isJuanma} />;
}
