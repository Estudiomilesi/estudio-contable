"use client";

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowUpDown } from 'lucide-react';

type ClientDebt = {
  clientId: string;
  code: string;
  name: string;
  label: string;
  totalDebt: number;
  unappliedPayments: number;
  monthsCount: number;
  monthsDebt: Record<string, number>;
};

type SortField = 'name' | 'code' | 'label' | 'totalDebt' | 'unappliedPayments' | 'monthsCount';
type SortOrder = 'asc' | 'desc';

export default function DeudaAbonosClient({ 
  allData,
  allMonths,
  abonosData,
  abonosMonths,
  isJuanma
}: { 
  allData: ClientDebt[];
  allMonths: { key: string, label: string }[];
  abonosData: ClientDebt[];
  abonosMonths: { key: string, label: string }[];
  isJuanma: boolean;
}) {
  const [scope, setScope] = useState<'ALL' | 'ABONOS'>('ALL');
  const [filterLabel, setFilterLabel] = useState<string>('ALL');
  const [sortField, setSortField] = useState<SortField>('totalDebt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const data = scope === 'ALL' ? allData : abonosData;
  const months = scope === 'ALL' ? allMonths : abonosMonths;

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder(field === 'totalDebt' || field === 'unappliedPayments' || field === 'monthsCount' ? 'desc' : 'asc');
    }
  };

  const filteredData = useMemo(() => {
    let filtered = [...data];
    if (filterLabel !== 'ALL') {
      filtered = filtered.filter(d => d.label === filterLabel);
    }
    return filtered.sort((a, b) => {
      let comparison = 0;
      if (sortField === 'name') {
        comparison = a.name.localeCompare(b.name);
      } else if (sortField === 'code') {
        comparison = a.code.localeCompare(b.code);
      } else if (sortField === 'label') {
        comparison = (a.label || '').localeCompare(b.label || '');
      } else if (sortField === 'totalDebt') {
        comparison = a.totalDebt - b.totalDebt;
      } else if (sortField === 'unappliedPayments') {
        comparison = a.unappliedPayments - b.unappliedPayments;
      } else if (sortField === 'monthsCount') {
        comparison = a.monthsCount - b.monthsCount;
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });
  }, [data, sortField, sortOrder, filterLabel]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 sm:gap-4">
          <Link href="/reportes" className="p-2 hover:bg-gray-100 rounded-full transition-colors -ml-2">
            <ArrowLeft className="h-5 w-5 sm:h-6 sm:w-6 text-gray-600" />
          </Link>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Deuda por Cliente</h1>
            <p className="text-xs sm:text-sm text-gray-600 mt-1">
              {scope === 'ALL'
                ? 'Detalle de todos los comprobantes y cargos impagos por mes.'
                : 'Detalle de meses impagos de abonos mensuales.'}
            </p>
          </div>
        </div>

        <div className="inline-flex bg-gray-200 p-1 rounded-lg self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setScope('ALL')}
            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
              scope === 'ALL' ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Deuda Total
          </button>
          <button
            type="button"
            onClick={() => setScope('ABONOS')}
            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
              scope === 'ABONOS' ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Solo Abonos
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col h-[75vh]">
        <div className="overflow-auto flex-1">
          <table className="min-w-full divide-y divide-gray-200 relative">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm outline outline-1 outline-gray-200">
              <tr>
                <th 
                  scope="col" 
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                  onClick={() => handleSort('code')}
                >
                  <div className="flex items-center gap-1">
                    Código <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th 
                  scope="col" 
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                >
                  <div className="flex items-center gap-2">
                    <span className="cursor-pointer flex items-center hover:text-gray-700" onClick={() => handleSort('label')}>
                      Etiqueta <ArrowUpDown className="h-3 w-3 ml-1" />
                    </span>
                    <select 
                      value={filterLabel}
                      onChange={(e) => setFilterLabel(e.target.value)}
                      className="text-xs border-gray-300 rounded focus:ring-indigo-500 font-normal py-0 pl-2 pr-6 h-6"
                    >
                      <option value="ALL">Todas</option>
                      {!isJuanma && <option value="F">F</option>}
                      <option value="FJ">FJ</option>
                      <option value="JF">JF</option>
                    </select>
                  </div>
                </th>
                <th 
                  scope="col" 
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                  onClick={() => handleSort('name')}
                >
                  <div className="flex items-center gap-1">
                    Cliente <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th 
                  scope="col" 
                  className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                  onClick={() => handleSort('monthsCount')}
                  title="Cantidad de meses de deuda"
                >
                  <div className="flex items-center justify-center gap-1">
                    Meses <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th 
                  scope="col" 
                  className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                  onClick={() => handleSort('totalDebt')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Deuda Total <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th 
                  scope="col" 
                  className="px-5 py-3 text-right text-xs font-medium text-amber-700 uppercase tracking-wider cursor-pointer hover:bg-amber-50 whitespace-nowrap"
                  onClick={() => handleSort('unappliedPayments')}
                  title="Pagos o Notas de Crédito a favor sin aplicar a comprobantes"
                >
                  <div className="flex items-center justify-end gap-1">
                    S/ Aplicar <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                {months.map(m => (
                  <th 
                    key={m.key} 
                    scope="col" 
                    className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider min-w-[120px]"
                  >
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredData.length === 0 ? (
                <tr>
                  <td colSpan={6 + months.length} className="px-6 py-8 text-center text-gray-500">
                    {scope === 'ALL' ? 'No hay clientes con deuda pendiente.' : 'No hay clientes con deuda de abonos mensuales.'}
                  </td>
                </tr>
              ) : (
                filteredData.map((client) => (
                  <tr key={client.clientId} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                      {client.code}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                      {client.label ? (
                        <span className={`inline-flex rounded-full px-2 text-xs font-bold leading-5 ${client.label === 'F' ? 'bg-green-200 text-green-900' : client.label === 'FJ' ? 'bg-orange-200 text-orange-900' : 'bg-blue-200 text-blue-900'}`}>
                          {client.label}
                        </span>
                      ) : '-'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-900">
                      {client.name}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-center font-bold text-orange-600 bg-orange-50/30">
                      {client.monthsCount}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-bold text-red-600 bg-red-50/30 tabular-nums">
                      {formatCurrency(client.totalDebt)}
                    </td>
                    <td className={`px-5 py-4 whitespace-nowrap text-sm text-right tabular-nums ${client.unappliedPayments > 0.01 ? 'font-bold text-amber-700 bg-amber-50/60' : 'text-gray-300'}`}>
                      {client.unappliedPayments > 0.01 ? formatCurrency(client.unappliedPayments) : '-'}
                    </td>
                    {months.map(m => {
                      const amount = client.monthsDebt[m.key];
                      return (
                        <td key={m.key} className="px-6 py-4 whitespace-nowrap text-sm text-right font-medium text-gray-900">
                          {amount ? formatCurrency(amount) : <span className="text-gray-300">-</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
            {filteredData.length > 0 && (
              <tfoot className="bg-gray-100 font-bold sticky bottom-0 z-10 outline outline-1 outline-gray-300">
                <tr>
                  <td colSpan={3} className="px-6 py-4 whitespace-nowrap text-sm text-right text-gray-900">
                    TOTAL GENERAL:
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center text-gray-900">
                    -
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-red-700 bg-red-100/50 tabular-nums">
                    {formatCurrency(filteredData.reduce((acc, curr) => acc + curr.totalDebt, 0))}
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap text-sm text-right text-amber-800 bg-amber-100/60 tabular-nums">
                    {(() => {
                      const totalUnapplied = filteredData.reduce((acc, curr) => acc + (curr.unappliedPayments || 0), 0);
                      return totalUnapplied > 0.01 ? formatCurrency(totalUnapplied) : '-';
                    })()}
                  </td>
                  {months.map(m => {
                    const totalMonth = filteredData.reduce((acc, curr) => acc + (curr.monthsDebt[m.key] || 0), 0);
                    return (
                      <td key={m.key} className="px-6 py-4 whitespace-nowrap text-sm text-right text-gray-900">
                        {totalMonth > 0 ? formatCurrency(totalMonth) : '-'}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
