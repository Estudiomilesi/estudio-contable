import { prisma } from '@/lib/prisma';
import { getArgentinaDateParts } from '@/lib/dateUtils';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import RitmoCobranzaClient, { MonthPaceData } from './RitmoCobranzaClient';

export const dynamic = 'force-dynamic';

const IS_SINGLE_USER = process.env.NEXT_PUBLIC_SINGLE_USER_MODE === 'true';

export default async function RitmoCobranzaPage({
  searchParams,
}: {
  searchParams: Promise<{ label?: string }>;
}) {
  const { label } = await searchParams;
  const { headers } = await import('next/headers');
  const isJuanma = (await headers()).get('x-is-juanma') === 'true';

  const currentLabel = isJuanma ? 'FJ_JF' : (label || 'ALL');

  let clientLabelFilter: any = undefined;
  if (currentLabel === 'F') clientLabelFilter = 'F';
  else if (currentLabel === 'FJ') clientLabelFilter = 'FJ';
  else if (currentLabel === 'JF') clientLabelFilter = 'JF';
  else if (currentLabel === 'FJ_JF') clientLabelFilter = { in: ['FJ', 'JF'] };

  const argNow = getArgentinaDateParts();
  const monthsToLoad = 12;

  const startDate = new Date(Date.UTC(argNow.year, argNow.month - 1 - (monthsToLoad - 1), 1, 0, 0, 0));
  const endDate = new Date(Date.UTC(argNow.year, argNow.month, 0, 23, 59, 59, 999));

  const payments = await prisma.accountTransaction.findMany({
    where: {
      type: 'PAYMENT',
      date: { gte: startDate, lte: endDate },
      NOT: [
        { description: { startsWith: 'NC' } },
        { description: { contains: 'aldo a favor' } },
      ],
      ...(clientLabelFilter && {
        client: { professionalLabel: clientLabelFilter },
      }),
    },
    select: {
      date: true,
      netAmount: true,
      amount: true,
    },
  });

  // Inicializar meses (del más reciente al más antiguo)
  const monthMap = new Map<
    string,
    {
      monthKey: string;
      label: string;
      shortLabel: string;
      year: number;
      month: number;
      daysInMonth: number;
      isCurrentMonth: boolean;
      dailyTotals: number[]; // índice 1..31
    }
  >();

  const monthKeys: string[] = [];
  for (let i = 0; i < monthsToLoad; i++) {
    const d = new Date(argNow.year, argNow.month - 1 - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const monthKey = `${y}-${String(m).padStart(2, '0')}`;
    const daysInMonth = new Date(y, m, 0).getDate();

    const rawLabel = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(d);
    const labelFormatted = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);

    const rawShort = new Intl.DateTimeFormat('es-AR', { month: 'short', year: '2-digit' }).format(d);
    const shortFormatted = rawShort.replace('.', '');
    const shortLabel = shortFormatted.charAt(0).toUpperCase() + shortFormatted.slice(1);

    monthKeys.push(monthKey);
    monthMap.set(monthKey, {
      monthKey,
      label: labelFormatted,
      shortLabel,
      year: y,
      month: m,
      daysInMonth,
      isCurrentMonth: y === argNow.year && m === argNow.month,
      dailyTotals: new Array(32).fill(0),
    });
  }

  // Sumar cobranzas diarias usando la fecha ISO (YYYY-MM-DD) sin corrimiento de huso horario
  for (const p of payments) {
    const iso = p.date.toISOString();
    const monthKey = iso.slice(0, 7);
    const day = parseInt(iso.slice(8, 10), 10);
    const bucket = monthMap.get(monthKey);
    if (bucket && day >= 1 && day <= 31) {
      bucket.dailyTotals[day] += p.netAmount || p.amount;
    }
  }

  const monthsData: MonthPaceData[] = monthKeys.map((key) => {
    const bucket = monthMap.get(key)!;
    const cumulative: (number | null)[] = [];
    let running = 0;

    for (let day = 1; day <= 31; day++) {
      running += bucket.dailyTotals[day] || 0;
      if (bucket.isCurrentMonth && day > argNow.day) {
        cumulative.push(null);
      } else if (day > bucket.daysInMonth) {
        cumulative.push(null);
      } else {
        cumulative.push(running);
      }
    }

    const total = bucket.dailyTotals.reduce((acc, v) => acc + v, 0);

    return {
      monthKey: bucket.monthKey,
      label: bucket.label,
      shortLabel: bucket.shortLabel,
      daysInMonth: bucket.daysInMonth,
      isCurrentMonth: bucket.isCurrentMonth,
      cumulative,
      total,
    };
  });

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/reportes"
              className="text-gray-500 hover:text-indigo-600 transition-colors p-1 -ml-1 rounded-lg hover:bg-gray-100"
              aria-label="Volver a Reportes"
            >
              <ArrowLeft size={20} />
            </Link>
            <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-gray-900">
              Ritmo Diario de Cobranza
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-gray-600 mt-1">
            Evolución acumulada día por día para comparar el mes en curso con meses anteriores.
          </p>
        </div>

        {!IS_SINGLE_USER && !isJuanma && (
          <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-lg self-start sm:self-auto">
            {[
              { value: 'ALL', text: 'Todas' },
              { value: 'F', text: 'F' },
              { value: 'FJ_JF', text: 'FJ+JF' },
              { value: 'FJ', text: 'FJ' },
              { value: 'JF', text: 'JF' },
            ].map((opt) => (
              <Link
                key={opt.value}
                href={opt.value === 'ALL' ? '/reportes/ritmo-cobranza' : `/reportes/ritmo-cobranza?label=${opt.value}`}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  currentLabel === opt.value
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {opt.text}
              </Link>
            ))}
          </div>
        )}
      </div>

      <RitmoCobranzaClient
        months={monthsData}
        todayDay={argNow.day}
      />
    </div>
  );
}
