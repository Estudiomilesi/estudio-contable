"use client";

import React, { useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { TrendingUp, TrendingDown, Minus, Calendar } from 'lucide-react';

export type MonthPaceData = {
  monthKey: string;
  label: string;
  shortLabel: string;
  daysInMonth: number;
  isCurrentMonth: boolean;
  cumulative: (number | null)[]; // índice 0..30 corresponde a día 1..31
  total: number;
};

const PALETTE = [
  '#4f46e5', // indigo (mes actual)
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#06b6d4', // cyan
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#64748b', // slate
  '#14b8a6', // teal
  '#f97316', // orange
  '#84cc16', // lime
  '#6366f1', // indigo light
];

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);

const formatAxis = (val: number) => {
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}k`;
  return `$${val}`;
};

function getValueAtDay(m: MonthPaceData, day: number): { value: number | null; effectiveDay: number } {
  const clampedDay = Math.min(Math.max(1, day), 31);
  // Si es mes cerrado y se consulta un día mayor a su último día (ej. 31 en noviembre),
  // mostramos su total de cierre al último día del mes.
  if (!m.isCurrentMonth && clampedDay > m.daysInMonth) {
    return { value: m.cumulative[m.daysInMonth - 1] ?? m.total, effectiveDay: m.daysInMonth };
  }
  return { value: m.cumulative[clampedDay - 1], effectiveDay: clampedDay };
}

export default function RitmoCobranzaClient({
  months,
  todayDay,
}: {
  months: MonthPaceData[];
  todayDay: number;
}) {
  // Por defecto mostramos los últimos 4 meses (ej. Dic, Nov, Oct, Sep)
  const [selectedMonthKeys, setSelectedMonthKeys] = useState<string[]>(() =>
    months.slice(0, 4).map((m) => m.monthKey)
  );
  const [selectedDay, setSelectedDay] = useState<number>(Math.min(Math.max(1, todayDay), 31));

  const colorMap = useMemo(() => {
    const map = new Map<string, string>();
    months.forEach((m, idx) => {
      map.set(m.monthKey, PALETTE[idx % PALETTE.length]);
    });
    return map;
  }, [months]);

  const toggleMonth = (key: string) => {
    setSelectedMonthKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev; // mantener al menos 1 visible
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const activeMonths = useMemo(
    () => months.filter((m) => selectedMonthKeys.includes(m.monthKey)),
    [months, selectedMonthKeys]
  );

  // Datos para Recharts (días 1..31)
  const chartData = useMemo(() => {
    const rows: Record<string, any>[] = [];
    for (let day = 1; day <= 31; day++) {
      const row: Record<string, any> = { day };
      for (const m of activeMonths) {
        row[m.monthKey] = m.cumulative[day - 1];
      }
      rows.push(row);
    }
    return rows;
  }, [activeMonths]);

  const currentMonth = months[0];
  const prevMonth = months[1];

  const currentAtDay = currentMonth ? getValueAtDay(currentMonth, selectedDay) : { value: null, effectiveDay: selectedDay };
  const prevAtDay = prevMonth ? getValueAtDay(prevMonth, selectedDay) : { value: null, effectiveDay: selectedDay };

  const prevAvgAtDay = useMemo(() => {
    const visiblePrev = activeMonths.filter((m) => !m.isCurrentMonth);
    const pool = visiblePrev.length > 0 ? visiblePrev : months.slice(1, 4);
    const vals = pool
      .map((m) => getValueAtDay(m, selectedDay).value)
      .filter((v): v is number => v !== null && v > 0);
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }, [activeMonths, months, selectedDay]);

  const diffVsPrev =
    currentAtDay.value !== null && prevAtDay.value !== null
      ? currentAtDay.value - prevAtDay.value
      : null;
  const pctVsPrev =
    diffVsPrev !== null && prevAtDay.value && prevAtDay.value > 0
      ? (diffVsPrev / prevAtDay.value) * 100
      : null;

  const diffVsAvg =
    currentAtDay.value !== null && prevAvgAtDay !== null
      ? currentAtDay.value - prevAvgAtDay
      : null;
  const pctVsAvg =
    diffVsAvg !== null && prevAvgAtDay && prevAvgAtDay > 0
      ? (diffVsAvg / prevAvgAtDay) * 100
      : null;

  const comparisonRows = useMemo(() => {
    return activeMonths.map((m) => {
      const { value, effectiveDay } = getValueAtDay(m, selectedDay);
      const diff =
        value !== null && currentAtDay.value !== null && !m.isCurrentMonth
          ? currentAtDay.value - value
          : null;
      const pct =
        diff !== null && value !== null && value > 0
          ? (diff / value) * 100
          : null;
      const pctOfMonth =
        !m.isCurrentMonth && value !== null && m.total > 0
          ? (value / m.total) * 100
          : null;
      return {
        month: m,
        value,
        effectiveDay,
        diff,
        pct,
        pctOfMonth,
      };
    });
  }, [activeMonths, selectedDay, currentAtDay.value]);

  const renderDeltaBadge = (pct: number | null, diff: number | null) => {
    if (pct === null || diff === null) {
      return <span className="text-xs text-gray-400">Sin base</span>;
    }
    const isUp = diff > 0;
    const isFlat = Math.abs(diff) < 1;
    if (isFlat) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-700">
          <Minus size={12} /> 0%
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
          isUp ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
        }`}
      >
        {isUp ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
        {isUp ? '+' : ''}
        {pct.toFixed(1)}%
      </span>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Selector de Día */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Calendar size={18} className="text-indigo-600 shrink-0" />
            <span className="text-sm sm:text-base font-bold text-gray-900">
              Comparar al día{' '}
              <span className="inline-flex items-center justify-center rounded-md bg-indigo-600 text-white px-2 py-0.5 text-sm font-black tabular-nums">
                {selectedDay}
              </span>
              {selectedDay === todayDay && (
                <span className="ml-2 text-xs font-semibold text-indigo-600">(Hoy)</span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { label: 'Hoy', day: todayDay },
              { label: '5', day: 5 },
              { label: '10', day: 10 },
              { label: '15', day: 15 },
              { label: '20', day: 20 },
              { label: '25', day: 25 },
              { label: 'Fin', day: 31 },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setSelectedDay(q.day)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors border ${
                  selectedDay === q.day
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-semibold text-gray-400 tabular-nums">1</span>
          <input
            type="range"
            min={1}
            max={31}
            value={selectedDay}
            onChange={(e) => setSelectedDay(Number(e.target.value))}
            className="w-full accent-indigo-600 cursor-pointer h-2 bg-gray-200 rounded-lg no-ios-zoom"
            aria-label="Seleccionar día del mes"
          />
          <span className="text-[11px] font-semibold text-gray-400 tabular-nums">31</span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5 sm:p-5">
          <div className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-indigo-700">
            {currentMonth?.shortLabel} · al día {Math.min(selectedDay, todayDay)}
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-black text-indigo-950 tabular-nums">
            {currentAtDay.value !== null ? formatCurrency(currentAtDay.value) : '—'}
          </div>
          <div className="mt-1 text-xs text-indigo-700/80">
            {selectedDay > todayDay
              ? `Aún no llegó el día ${selectedDay} (último dato: día ${todayDay})`
              : 'Mes en curso (cobranza neta acumulada)'}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-3.5 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-gray-500">
              vs. {prevMonth?.shortLabel || 'Mes anterior'}
            </span>
            {renderDeltaBadge(pctVsPrev, diffVsPrev)}
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-black text-gray-900 tabular-nums">
            {prevAtDay.value !== null ? formatCurrency(prevAtDay.value) : '—'}
          </div>
          <div className="mt-1 text-xs text-gray-500 tabular-nums">
            {diffVsPrev !== null
              ? `Diferencia: ${diffVsPrev >= 0 ? '+' : ''}${formatCurrency(diffVsPrev)}`
              : `Cobrado al día ${prevAtDay.effectiveDay}`}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-3.5 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-gray-500">
              vs. Promedio visible
            </span>
            {renderDeltaBadge(pctVsAvg, diffVsAvg)}
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-black text-gray-900 tabular-nums">
            {prevAvgAtDay !== null ? formatCurrency(prevAvgAtDay) : '—'}
          </div>
          <div className="mt-1 text-xs text-gray-500 tabular-nums">
            {diffVsAvg !== null
              ? `Diferencia: ${diffVsAvg >= 0 ? '+' : ''}${formatCurrency(diffVsAvg)}`
              : 'Según los meses seleccionados abajo'}
          </div>
        </div>
      </div>

      {/* Gráfico + Chips de Meses */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-3.5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-lg font-bold text-gray-800">
              Evolución Acumulada por Día (1 al 31)
            </h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSelectedMonthKeys(months.slice(0, 4).map((m) => m.monthKey))}
                className="text-indigo-600 hover:underline font-semibold"
              >
                Últimos 4
              </button>
              <span className="text-gray-300">|</span>
              <button
                type="button"
                onClick={() => setSelectedMonthKeys(months.slice(0, 6).map((m) => m.monthKey))}
                className="text-indigo-600 hover:underline font-semibold"
              >
                Últimos 6
              </button>
              <span className="text-gray-300">|</span>
              <button
                type="button"
                onClick={() => setSelectedMonthKeys(months.map((m) => m.monthKey))}
                className="text-indigo-600 hover:underline font-semibold"
              >
                Todos (12)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {months.map((m) => {
              const isSelected = selectedMonthKeys.includes(m.monthKey);
              const color = colorMap.get(m.monthKey) || '#6b7280';
              return (
                <button
                  key={m.monthKey}
                  type="button"
                  onClick={() => toggleMonth(m.monthKey)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all ${
                    isSelected
                      ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                      : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color, opacity: isSelected ? 1 : 0.4 }}
                  />
                  {m.shortLabel}
                  {m.isCurrentMonth && <span className="text-[10px] opacity-80">(Actual)</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="h-[300px] sm:h-[420px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              margin={{ top: 10, right: 12, left: 0, bottom: 5 }}
              onClick={(state: any) => {
                if (state && state.activeLabel) {
                  const clickedDay = Number(state.activeLabel);
                  if (!Number.isNaN(clickedDay) && clickedDay >= 1 && clickedDay <= 31) {
                    setSelectedDay(clickedDay);
                  }
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
              <XAxis
                dataKey="day"
                tick={{ fill: '#6b7280', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                interval={1}
              />
              <YAxis
                tickFormatter={formatAxis}
                tick={{ fill: '#6b7280', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={52}
              />
              <ReferenceLine
                x={selectedDay}
                stroke="#4f46e5"
                strokeDasharray="4 4"
                strokeWidth={2}
                label={{
                  value: `Día ${selectedDay}`,
                  position: 'insideTopRight',
                  fill: '#4f46e5',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const sorted = [...payload]
                    .filter((p) => p.value !== null && p.value !== undefined)
                    .sort((a, b) => Number(b.value) - Number(a.value));
                  return (
                    <div className="bg-white/95 backdrop-blur border border-gray-200 rounded-lg shadow-lg p-3 text-xs space-y-1.5 min-w-[180px]">
                      <div className="font-bold text-gray-900 border-b pb-1">
                        Día {label} (acumulado)
                      </div>
                      {sorted.map((entry) => {
                        const m = months.find((item) => item.monthKey === entry.dataKey);
                        return (
                          <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
                            <span className="flex items-center gap-1.5 text-gray-700 font-medium">
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: entry.color }}
                              />
                              {m?.shortLabel || entry.name}
                            </span>
                            <span className="font-bold tabular-nums text-gray-900">
                              {formatCurrency(Number(entry.value))}
                            </span>
                          </div>
                        );
                      })}
                      <div className="text-[10px] text-gray-400 pt-1 border-t">
                        Tocá para fijar este día
                      </div>
                    </div>
                  );
                }}
              />
              {activeMonths.map((m) => (
                <Line
                  key={m.monthKey}
                  type="monotone"
                  dataKey={m.monthKey}
                  name={m.shortLabel}
                  stroke={colorMap.get(m.monthKey)}
                  strokeWidth={m.isCurrentMonth ? 3.5 : 2}
                  strokeOpacity={m.isCurrentMonth ? 1 : 0.8}
                  dot={false}
                  activeDot={{ r: m.isCurrentMonth ? 6 : 4 }}
                  connectNulls={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[11px] text-gray-500">
          Tip: tocá o hacé clic sobre cualquier día del gráfico para fijar la comparación en ese día.
        </p>
      </div>

      {/* Tabla Comparativa al Día Seleccionado */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b bg-gray-50">
          <h2 className="text-sm sm:text-base font-bold text-gray-800">
            Comparativa al Día {selectedDay}
          </h2>
        </div>

        {/* Vista móvil en tarjetas */}
        <div className="md:hidden divide-y divide-gray-100">
          {comparisonRows.map(({ month, value, effectiveDay, diff, pct, pctOfMonth }) => (
            <div key={month.monthKey} className={`p-3 space-y-1.5 ${month.isCurrentMonth ? 'bg-indigo-50/40' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: colorMap.get(month.monthKey) }}
                  />
                  <span className="text-sm font-bold text-gray-900">
                    {month.label}
                  </span>
                  {month.isCurrentMonth && (
                    <span className="text-[10px] font-bold bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded">
                      Actual
                    </span>
                  )}
                </div>
                <div className="text-sm font-black tabular-nums text-gray-900">
                  {value !== null ? formatCurrency(value) : '—'}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                <div>
                  {effectiveDay !== selectedDay && !month.isCurrentMonth && (
                    <span className="text-[11px] text-gray-400 mr-2">(al día {effectiveDay})</span>
                  )}
                  {!month.isCurrentMonth && (
                    <span className="tabular-nums">
                      Total mes: <strong className="text-gray-800">{formatCurrency(month.total)}</strong>
                      {pctOfMonth !== null && (
                        <span className="text-gray-500"> ({pctOfMonth.toFixed(0)}%)</span>
                      )}
                    </span>
                  )}
                </div>
                {!month.isCurrentMonth && diff !== null && (
                  <div className="flex items-center gap-1.5">
                    {renderDeltaBadge(pct, diff)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Vista escritorio en tabla */}
        <div className="hidden md:block overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-100">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase">Mes</th>
                <th className="px-4 py-3 text-right text-xs font-bold text-gray-600 uppercase">
                  Cobrado al día {selectedDay}
                </th>
                <th className="px-4 py-3 text-right text-xs font-bold text-gray-600 uppercase">
                  Dif. mes actual vs. este mes
                </th>
                <th className="px-4 py-3 text-right text-xs font-bold text-gray-600 uppercase">
                  Total cierre mes
                </th>
                <th className="px-4 py-3 text-right text-xs font-bold text-gray-600 uppercase">
                  % del mes cobrado
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {comparisonRows.map(({ month, value, effectiveDay, diff, pct, pctOfMonth }) => (
                <tr key={month.monthKey} className={month.isCurrentMonth ? 'bg-indigo-50/50 font-semibold' : 'hover:bg-gray-50'}>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: colorMap.get(month.monthKey) }}
                      />
                      <span className="text-gray-900 font-semibold">{month.label}</span>
                      {month.isCurrentMonth && (
                        <span className="text-[10px] font-bold bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded">
                          En curso
                        </span>
                      )}
                      {effectiveDay !== selectedDay && !month.isCurrentMonth && (
                        <span className="text-[10px] text-gray-400">(al día {effectiveDay})</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-bold text-gray-900">
                    {value !== null ? formatCurrency(value) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {month.isCurrentMonth ? (
                      <span className="text-xs text-gray-400">Base actual</span>
                    ) : diff !== null ? (
                      <div className="inline-flex items-center gap-2">
                        <span className={diff >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                          {diff >= 0 ? '+' : ''}
                          {formatCurrency(diff)}
                        </span>
                        {renderDeltaBadge(pct, diff)}
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-700">
                    {month.isCurrentMonth ? (
                      <span className="text-xs text-gray-400">En curso</span>
                    ) : (
                      formatCurrency(month.total)
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-700">
                    {month.isCurrentMonth || pctOfMonth === null ? (
                      <span className="text-xs text-gray-400">—</span>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(0, pctOfMonth))}%`,
                              backgroundColor: colorMap.get(month.monthKey),
                            }}
                          />
                        </div>
                        <span className="w-10 text-right font-medium">{pctOfMonth.toFixed(0)}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
