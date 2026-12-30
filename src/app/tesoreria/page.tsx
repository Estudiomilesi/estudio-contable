"use client";

import { useState, useEffect } from 'react';
import { ArrowDown, ArrowUp, Search, Calendar, FileText, CheckCircle2, AlertCircle, Edit2, Trash2 } from 'lucide-react';
import Link from 'next/link';

type TreasuryTransaction = {
  id: string;
  date: string;
  amount: number;
  type: string;
  account: string;
  category: string;
  description: string | null;
  client?: { name: string };
  employeeId?: string | null;
  parentTransactionId?: string | null;
  employeeName?: string | null;
  runningBalance?: number;
  createdAt: string;
};

type Check = {
  id: string;
  number: string;
  bank: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  status: string;
  isEcheq: boolean;
  clientId: string | null;
  client?: { name: string };
};

const IS_CORI = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI';
const TREASURY_ACCOUNTS = IS_CORI ? ['CAJA', 'BANCO CORI', 'CHEQUES'] : ['CAJA', 'BANCOS FEDE', 'BANCOS JUANMA', 'CHEQUES'];

const ACCOUNT_COLORS: Record<string, { bg: string, text: string, border: string, ring: string, badgeBg: string }> = {
  'BANCO CORI': { bg: 'bg-indigo-100', text: 'text-indigo-900', border: 'border-indigo-600', ring: 'ring-indigo-600', badgeBg: 'bg-indigo-100 text-indigo-800' },
  'BANCOS FEDE': { bg: 'bg-green-100', text: 'text-green-900', border: 'border-green-600', ring: 'ring-green-600', badgeBg: 'bg-green-100 text-green-800' },
  'BANCOS JUANMA': { bg: 'bg-blue-100', text: 'text-blue-900', border: 'border-blue-600', ring: 'ring-blue-600', badgeBg: 'bg-blue-100 text-blue-800' },
  'CAJA': { bg: 'bg-stone-100', text: 'text-stone-900', border: 'border-stone-600', ring: 'ring-stone-600', badgeBg: 'bg-stone-100 text-stone-800' },
  'CAJA IVA': { bg: 'bg-orange-100', text: 'text-orange-900', border: 'border-orange-600', ring: 'ring-orange-600', badgeBg: 'bg-orange-100 text-orange-800' },
  'CHEQUES': { bg: 'bg-purple-100', text: 'text-purple-900', border: 'border-purple-600', ring: 'ring-purple-600', badgeBg: 'bg-purple-100 text-purple-800' },
  'DEFAULT': { bg: 'bg-gray-100', text: 'text-gray-900', border: 'border-gray-600', ring: 'ring-gray-600', badgeBg: 'bg-gray-100 text-gray-800' }
};

export default function TesoreriaPage() {
  const [transacciones, setTransacciones] = useState<TreasuryTransaction[]>([]);
  const [saldos, setSaldos] = useState<Record<string, number>>({ 
    'CAJA': 0, 'CAJA IVA': 0, 'BANCOS FEDE': 0, 'BANCOS JUANMA': 0, 'CHEQUES': 0, 'BANCO CORI': 0 
  });
  const [clientes, setClientes] = useState<{id: string, name: string}[]>([]);
  const [cartera, setCartera] = useState<Check[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [incomingChecks, setIncomingChecks] = useState([{
    bank: '',
    number: '',
    amount: '',
    issueDate: new Date().toISOString().split('T')[0],
    dueDate: new Date().toISOString().split('T')[0],
    isEcheq: false
  }]);
  const [selectedCheckIds, setSelectedCheckIds] = useState<string[]>([]);

  // Estados para Cuentas Corrientes (Aplicar pagos)
  const [pendingCharges, setPendingCharges] = useState<any[]>([]);
  const [selectedChargeIds, setSelectedChargeIds] = useState<Set<string>>(new Set());
  const [isFetchingCharges, setIsFetchingCharges] = useState(false);

  // Estados para dividir un mismo cobro/cheque entre 2 o más clientes
  const [primaryClientAmount, setPrimaryClientAmount] = useState<string>('');
  const [extraAllocations, setExtraAllocations] = useState<{
    clientId: string;
    amount: string;
    pendingCharges: any[];
    selectedChargeIds: string[];
    isFetchingCharges?: boolean;
  }[]>([]);

  const handleAddExtraClient = () => {
    setExtraAllocations(prev => [
      ...prev,
      { clientId: '', amount: '', pendingCharges: [], selectedChargeIds: [], isFetchingCharges: false }
    ]);
  };

  const handleRemoveExtraClient = (idx: number) => {
    setExtraAllocations(prev => prev.filter((_, i) => i !== idx));
  };

  const handleExtraClientSelect = async (idx: number, clientId: string) => {
    setExtraAllocations(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], clientId, pendingCharges: [], selectedChargeIds: [], isFetchingCharges: !!clientId };
      return next;
    });
    if (clientId) {
      try {
        const res = await fetch(`/api/cuentas-corrientes/pendientes/${clientId}`);
        if (res.ok) {
          const data = await res.json();
          setExtraAllocations(prev => {
            const next = [...prev];
            if (next[idx] && next[idx].clientId === clientId) {
              next[idx] = { ...next[idx], pendingCharges: data, isFetchingCharges: false };
            }
            return next;
          });
        }
      } catch (e) {
        console.error(e);
      }
    }
  };

  const toggleExtraChargeSelection = (idx: number, chargeId: string) => {
    setExtraAllocations(prev => {
      const next = [...prev];
      const item = { ...next[idx] };
      const set = new Set(item.selectedChargeIds);
      if (set.has(chargeId)) set.delete(chargeId);
      else set.add(chargeId);
      item.selectedChargeIds = Array.from(set);
      let total = 0;
      item.selectedChargeIds.forEach(cid => {
        const ch = item.pendingCharges.find((c: any) => c.id === cid);
        if (ch) total += ch.debt;
      });
      if (total > 0 && (!item.amount || parseFloat(item.amount) === 0)) {
        item.amount = total.toString();
      }
      next[idx] = item;
      return next;
    });
  };

  const [selectedFilterAccount, setSelectedFilterAccount] = useState<string | null>(null);

  const [alertDays, setAlertDays] = useState(15);
  const [editingTx, setEditingTx] = useState<TreasuryTransaction | null>(null);

  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    type: 'INCOME',
    account: 'CAJA',
    toAccount: IS_CORI ? 'BANCO CORI' : 'BANCOS FEDE',
    category: 'Honorarios',
    amount: '',
    description: '',
    clientId: '',
    employeeId: '',
    salaryMonth: ''
  });

  const [treasuryConcepts, setTreasuryConcepts] = useState<{id: string, name: string, type: string}[]>([]);
  const [empleados, setEmpleados] = useState<{id: string, name: string}[]>([]);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const resT = await fetch('/api/tesoreria');
      const dataT = await resT.json();
      setTransacciones(dataT.transacciones || []);
      setSaldos(dataT.saldos || {});
      setCartera(dataT.cartera || []);

      const resC = await fetch('/api/clientes');
      const dataC = await resC.json();
      setClientes(dataC);

      const resConcepts = await fetch('/api/conceptos');
      const dataConcepts = await resConcepts.json();
      setTreasuryConcepts(dataConcepts.filter((c: any) => (c.type === 'TREASURY_INCOME' || c.type === 'TREASURY_EXPENSE') && c.isActive));

      const resEmp = await fetch('/api/empleados');
      const dataEmp = await resEmp.json();
      setEmpleados(dataEmp.filter((e: any) => e.name !== 'Juanma' && e.name !== 'Fede'));
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (formData.clientId && formData.type === 'INCOME' && formData.category === 'Honorarios') {
      const fetchCharges = async () => {
        setIsFetchingCharges(true);
        try {
          const res = await fetch(`/api/cuentas-corrientes/pendientes/${formData.clientId}`);
          if (res.ok) {
            const data = await res.json();
            setPendingCharges(data);
          }
        } catch (error) {
          console.error(error);
        } finally {
          setIsFetchingCharges(false);
        }
      };
      fetchCharges();
    } else {
      setPendingCharges([]);
    }
    setSelectedChargeIds(new Set());
  }, [formData.clientId, formData.type, formData.category]);

  const toggleChargeSelection = (id: string) => {
    const newSet = new Set(selectedChargeIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedChargeIds(newSet);
    // Auto-sumar el importe SOLO si el campo está vacío o es 0
    let total = 0;
    newSet.forEach(chargeId => {
      const charge = pendingCharges.find(c => c.id === chargeId);
      if (charge) total += charge.debt;
    });
    if (total > 0 && (!primaryClientAmount || parseFloat(primaryClientAmount) === 0)) {
      setPrimaryClientAmount(total.toString());
    }
    if (total > 0 && formData.account !== 'CHEQUES' && extraAllocations.length === 0) {
      setFormData(prev => {
        const currentAmount = parseFloat(prev.amount || '0');
        if (currentAmount === 0 || isNaN(currentAmount)) {
          return { ...prev, amount: total.toString() };
        }
        return prev;
      });
    }
  };

  const handleSalidaCheque = (checkId: string) => {
    setFormData(prev => ({
      ...prev,
      type: 'EXPENSE',
      account: 'CHEQUES',
      category: 'Otros Egresos' // Default category, user can change it
    }));
    setSelectedCheckIds([checkId]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsedAmount = parseFloat(formData.amount || '0');
      const amount = formData.type === 'EXPENSE' ? -Math.abs(parsedAmount) : Math.abs(parsedAmount);

      let clientAllocations: any = undefined;
      if (formData.type === 'INCOME' && formData.category === 'Honorarios' && extraAllocations.length > 0) {
        if (!formData.clientId) {
          alert('Seleccioná el primer cliente.');
          return;
        }
        const firstAmt = parseFloat(primaryClientAmount || '0');
        if (isNaN(firstAmt) || firstAmt <= 0) {
          alert('Ingresá un importe válido para el primer cliente.');
          return;
        }
        for (const extra of extraAllocations) {
          if (!extra.clientId) {
            alert('Seleccioná el cliente en todas las filas agregadas.');
            return;
          }
          const eAmt = parseFloat(extra.amount || '0');
          if (isNaN(eAmt) || eAmt <= 0) {
            alert('Ingresá un importe válido para cada cliente.');
            return;
          }
        }
        clientAllocations = [
          {
            clientId: formData.clientId,
            amount: firstAmt,
            selectedChargeIds: Array.from(selectedChargeIds)
          },
          ...extraAllocations.map(e => ({
            clientId: e.clientId,
            amount: parseFloat(e.amount),
            selectedChargeIds: e.selectedChargeIds
          }))
        ];
      }
      
      const payload = { 
        ...formData, 
        amount,
        incomingChecks: (formData.account === 'CHEQUES' && formData.type === 'INCOME') || (formData.type === 'TRANSFER' && formData.toAccount === 'CHEQUES') ? incomingChecks : undefined,
        selectedCheckIds: formData.account === 'CHEQUES' && formData.type !== 'INCOME' ? selectedCheckIds : undefined,
        selectedChargeIds: Array.from(selectedChargeIds),
        clientAllocations
      };

      const res = await fetch('/api/tesoreria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const createdData = await res.json();
        setFormData({ ...formData, amount: '', description: '', clientId: '' });
        setPrimaryClientAmount('');
        setExtraAllocations([]);
        setIncomingChecks([{ number: '', bank: '', amount: '', issueDate: new Date().toISOString().split('T')[0], dueDate: new Date().toISOString().split('T')[0], isEcheq: false }]);
        setSelectedCheckIds([]);
        fetchData();

        const txIds: string[] = Array.isArray(createdData?.createdAccountTxIds) ? createdData.createdAccountTxIds : [];
        if (txIds.length > 0) {
          const promptMsg = txIds.length === 1
            ? 'Cobro registrado exitosamente. ¿Deseás enviar el recibo al cliente por email ahora?'
            : `Cobro compartido registrado para ${txIds.length} clientes. ¿Deseás enviar los recibos por email a los clientes ahora?`;

          if (confirm(promptMsg)) {
            let sentCount = 0;
            const errors: string[] = [];
            for (const accTxId of txIds) {
              try {
                const mailRes = await fetch('/api/cuentas-corrientes/enviar-recibo', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ accountTxIds: [accTxId] })
                });
                const mailData = await mailRes.json();
                if (mailRes.ok && mailData.success) {
                  sentCount++;
                } else {
                  errors.push(mailData.error || 'Error desconocido');
                }
              } catch (mailErr) {
                errors.push('Error de red al enviar el recibo');
              }
            }

            if (errors.length === 0) {
              alert(sentCount === 1 ? 'Recibo enviado correctamente por email.' : `Se enviaron ${sentCount} recibos correctamente por email.`);
            } else {
              alert(`Se enviaron ${sentCount} de ${txIds.length} recibo(s).\nAvisos:\n- ${errors.join('\n- ')}`);
            }
          }
        }
      } else {
        const errorData = await res.json();
        alert('Error: ' + (errorData.error || 'Error al guardar el movimiento'));
      }
    } catch (error) {
      console.error(error);
    }
  };

  const saldoTotal = Object.entries(saldos)
    .filter(([acc]) => acc !== 'CAJA IVA')
    .reduce((acc, [_, val]) => acc + val, 0);

  // Calcular alertas de cheques (vencen en <= 15 días)
  const handleDeleteTx = async (tx: TreasuryTransaction) => {
    if (!confirm('¿Estás seguro de que querés eliminar este movimiento? Esto no se puede deshacer y devolverá los cheques a cartera o anulará pagos de sueldos si correspondiese.')) return;
    try {
      const res = await fetch(`/api/tesoreria/${tx.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        fetchData();
      } else {
        const errorData = await res.json();
        alert('Error al eliminar: ' + (errorData.error || 'Desconocido'));
      }
    } catch (error) {
      alert('Error de red al intentar eliminar.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    try {
      const res = await fetch(`/api/tesoreria/${editingTx.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: editingTx.category, description: editingTx.description })
      });
      if (res.ok) {
        setEditingTx(null);
        fetchData();
      } else {
        alert('Error al actualizar el movimiento');
      }
    } catch(err) {
      alert('Error de conexión');
    }
  };

  const today = new Date();
  
  // Un cheque vence 30 días después de su dueDate.
  const getDaysUntilInvalid = (dueDate: string) => {
    const validityDate = new Date(dueDate);
    validityDate.setDate(validityDate.getDate() + 30);
    const diffTime = validityDate.getTime() - today.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  const expiringRedChecks = cartera.filter(c => {
    const days = getDaysUntilInvalid(c.dueDate);
    return days >= 0 && days <= 15;
  });

  const expiringYellowChecks = cartera.filter(c => {
    const days = getDaysUntilInvalid(c.dueDate);
    return days > 15 && days <= 30;
  });

  return (
    <div className="space-y-5 sm:space-y-8">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Tesorería</h1>
      </div>

      {(expiringYellowChecks.length > 0 || expiringRedChecks.length > 0) && (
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
                      {expiringRedChecks.map(c => (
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
                      {expiringYellowChecks.map(c => (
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
      )}

      {/* Saldos Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-6">
        <div 
          onClick={() => setSelectedFilterAccount(null)}
          className={`rounded-xl border bg-white p-3 sm:p-4 lg:p-5 shadow-sm cursor-pointer transition-all hover:shadow-md min-w-0 ${selectedFilterAccount === null ? 'border-gray-800 border-2 bg-gray-50' : 'border-gray-200'}`}
        >
          <h3 className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-gray-600">Total Disp.</h3>
          <p className="mt-1 sm:mt-2 text-base sm:text-xl font-black tabular-nums text-gray-900 leading-tight break-words">${saldoTotal.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
        </div>
        
        {TREASURY_ACCOUNTS.map((acc) => {
          const colors = ACCOUNT_COLORS[acc] || ACCOUNT_COLORS['DEFAULT'];
          const isSelected = selectedFilterAccount === acc;
          return (
            <div 
              key={acc}
              onClick={() => setSelectedFilterAccount(isSelected ? null : acc)}
              className={`rounded-xl border p-3 sm:p-4 shadow-sm cursor-pointer transition-all hover:shadow-md min-w-0 ${colors.bg} ${isSelected ? `${colors.border} border-2 ring-1 ring-inset ${colors.ring}` : 'border-transparent opacity-80 hover:opacity-100'}`}
            >
              <h3 className={`text-[11px] sm:text-xs font-semibold uppercase tracking-wider truncate ${colors.text}`}>{acc}</h3>
              <p className={`mt-1 text-sm sm:text-lg font-bold tabular-nums leading-tight break-words ${colors.text}`}>${(saldos[acc] || 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
            </div>
          );
        })}
        
        {/* Separated CAJA IVA */}
        {!IS_CORI && (
          <div 
            onClick={() => setSelectedFilterAccount(selectedFilterAccount === 'CAJA IVA' ? null : 'CAJA IVA')}
            className={`rounded-xl border border-orange-200 bg-orange-50 p-3 sm:p-4 shadow-sm cursor-pointer transition-all hover:shadow-md opacity-70 hover:opacity-100 min-w-0 ${selectedFilterAccount === 'CAJA IVA' ? 'border-orange-600 border-2 ring-1 ring-inset ring-orange-600' : ''}`}
          >
            <h3 className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-orange-900 truncate">CAJA IVA</h3>
            <p className="mt-1 text-sm sm:text-lg font-bold tabular-nums leading-tight break-words text-orange-900">${(saldos['CAJA IVA'] || 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 sm:gap-8 lg:grid-cols-3">
        {/* Formulario */}
        <div className={`col-span-1 rounded-xl border p-4 sm:p-6 shadow-sm h-fit lg:max-h-[800px] lg:overflow-y-auto transition-colors duration-300 ${formData.type === 'INCOME' ? 'bg-green-50 border-green-200' : (formData.type === 'TRANSFER' ? 'bg-blue-50 border-blue-200' : 'bg-red-50 border-red-200')}`}>
          <h2 className="mb-4 text-xl font-semibold">Registrar Movimiento</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Tipo</label>
                <select 
                value={formData.type} 
                onChange={e => {
                  setFormData({
                    ...formData, 
                    type: e.target.value,
                    category: e.target.value === 'INCOME' ? 'Honorarios' : (e.target.value === 'TRANSFER' ? 'Pase de Caja' : 'Gastos Generales'),
                    employeeId: '',
                    salaryMonth: ''
                  });
                  setSelectedCheckIds([]);
                }} 
                className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 font-medium"
              >
                  <option value="INCOME">Ingreso</option>
                  <option value="EXPENSE">Egreso</option>
                  <option value="TRANSFER">Pase entre cajas</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Fecha</label>
                <input type="date" required value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">{formData.type === 'TRANSFER' ? 'Origen' : 'Cuenta'}</label>
                <select value={formData.account} onChange={e => {
                  setFormData({...formData, account: e.target.value});
                  setSelectedCheckIds([]);
                }} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500">
                    <option value="CAJA">Caja</option>
                    {!IS_CORI && <option value="CAJA IVA">Caja IVA</option>}
                    {IS_CORI ? (
                      <option value="BANCO CORI">Banco Cori</option>
                    ) : (
                      <>
                        <option value="BANCOS FEDE">Bancos Fede</option>
                        <option value="BANCOS JUANMA">Bancos Juanma</option>
                      </>
                    )}
                    <option value="CHEQUES">Cheques</option>
                </select>
              </div>
              
              {formData.type === 'TRANSFER' ? (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Destino</label>
                  <select value={formData.toAccount} onChange={e => {
                    setFormData({...formData, toAccount: e.target.value});
                  }} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500">
                    <option value="CAJA">Caja</option>
                    {!IS_CORI && <option value="CAJA IVA">Caja IVA</option>}
                    {IS_CORI ? (
                      <option value="BANCO CORI">Banco Cori</option>
                    ) : (
                      <>
                        <option value="BANCOS FEDE">Bancos Fede</option>
                        <option value="BANCOS JUANMA">Bancos Juanma</option>
                      </>
                    )}
                    <option value="CHEQUES">Cheques</option>
                  </select>
                </div>
              ) : (
                formData.account !== 'CHEQUES' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Importe ($)</label>
                    <input type="number" required min="0" step="0.01" value={formData.amount} onChange={e => setFormData({...formData, amount: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 font-bold" />
                  </div>
                )
              )}
            </div>

            {formData.type === 'TRANSFER' && formData.account !== 'CHEQUES' && formData.toAccount !== 'CHEQUES' && (
              <div>
                <label className="block text-sm font-medium text-gray-700">Importe a transferir ($)</label>
                <input type="number" required min="0.01" step="0.01" value={formData.amount} onChange={e => setFormData({...formData, amount: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 font-bold" />
              </div>
            )}

            {/* CHECK INCOME FIELDS */}
            {((formData.account === 'CHEQUES' && formData.type === 'INCOME') || (formData.type === 'TRANSFER' && formData.toAccount === 'CHEQUES')) && (
              <div className="bg-yellow-50 p-4 rounded-md border border-yellow-200 space-y-4">
                <div className="flex justify-between items-center">
                  <h4 className="text-sm font-bold text-yellow-800">Detalles de Cheques Recibidos</h4>
                  <button 
                    type="button" 
                    onClick={() => setIncomingChecks([...incomingChecks, { bank: '', number: '', amount: '', issueDate: new Date().toISOString().split('T')[0], dueDate: new Date().toISOString().split('T')[0], isEcheq: false }])}
                    className="text-xs bg-yellow-200 text-yellow-900 px-2 py-1 rounded font-semibold hover:bg-yellow-300"
                  >
                    + Agregar otro cheque
                  </button>
                </div>
                
                {incomingChecks.map((check, index) => (
                  <div key={index} className="space-y-3 p-3 bg-white rounded border border-yellow-300 relative">
                    {incomingChecks.length > 1 && (
                      <button 
                        type="button" 
                        onClick={() => setIncomingChecks(incomingChecks.filter((_, i) => i !== index))}
                        className="absolute top-2 right-2 text-red-500 hover:text-red-700 text-xs font-bold"
                      >
                        X Eliminar
                      </button>
                    )}
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div>
                        <label className="block text-xs font-medium text-gray-700">Banco</label>
                        <input type="text" required value={check.bank} onChange={e => {
                          const newChecks = [...incomingChecks];
                          newChecks[index].bank = e.target.value;
                          setIncomingChecks(newChecks);
                        }} className="mt-1 block w-full rounded border-gray-300 p-1.5 text-sm" placeholder="Ej: Galicia" />
                      </div>
                      <div>
                        <div className="flex justify-between items-center"><label className="block text-xs font-medium text-gray-700">Número</label><label className="flex items-center space-x-1 cursor-pointer"><input type="checkbox" checked={check.isEcheq} onChange={e => { const newChecks = [...incomingChecks]; newChecks[index].isEcheq = e.target.checked; setIncomingChecks(newChecks); }} className="rounded border-gray-300 text-indigo-600" /><span className="text-[10px] font-bold text-blue-800">Echeq</span></label></div>
                        <input type="text" required value={check.number} onChange={e => {
                          const newChecks = [...incomingChecks];
                          newChecks[index].number = e.target.value;
                          setIncomingChecks(newChecks);
                        }} className="mt-1 block w-full rounded border-gray-300 p-1.5 text-sm" placeholder="Ej: 12345678" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-gray-700">Importe ($)</label>
                        <input type="number" required min="0.01" step="0.01" value={check.amount} onChange={e => {
                          const newChecks = [...incomingChecks];
                          newChecks[index].amount = e.target.value;
                          setIncomingChecks(newChecks);
                        }} className="mt-1 block w-full rounded border-gray-300 p-1.5 text-sm font-bold text-green-700" placeholder="0.00" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700">Emisión</label>
                        <input type="date" required value={check.issueDate} onChange={e => {
                          const newChecks = [...incomingChecks];
                          newChecks[index].issueDate = e.target.value;
                          setIncomingChecks(newChecks);
                        }} className="mt-1 block w-full rounded border-gray-300 p-1.5 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700">Vencimiento</label>
                        <input type="date" required value={check.dueDate} onChange={e => {
                          const newChecks = [...incomingChecks];
                          newChecks[index].dueDate = e.target.value;
                          setIncomingChecks(newChecks);
                        }} className="mt-1 block w-full rounded border-gray-300 p-1.5 text-sm" />
                      </div>
                    </div>
                  </div>
                ))}
                
                <div className="pt-2 border-t border-yellow-300 flex justify-between items-center">
                  <span className="text-sm font-medium">Total Cobrado:</span>
                  <span className="text-lg font-bold text-green-700">
                    ${incomingChecks.reduce((sum, c) => sum + (parseFloat(c.amount) || 0), 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </span>
                </div>
              </div>
            )}

            {/* CHECK EXPENSE FIELDS */}
            {formData.account === 'CHEQUES' && (formData.type === 'EXPENSE' || formData.type === 'TRANSFER') && (
              <div className="bg-blue-50 p-4 rounded-md border border-blue-200 space-y-3">
                <h4 className="text-sm font-bold text-blue-800">Seleccionar Cheques para el pago</h4>
                {cartera.length === 0 ? (
                  <p className="text-sm text-red-600">No hay cheques en cartera.</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-2">
                    {cartera.map(c => {
                      const isSelected = selectedCheckIds.includes(c.id);
                      return (
                        <label key={c.id} className={`flex items-center p-2 rounded cursor-pointer border ${isSelected ? 'bg-blue-100 border-blue-400' : 'bg-white border-gray-200'}`}>
                          <input 
                            type="checkbox" 
                            className="mr-2"
                            checked={isSelected}
                            onChange={(e) => {
                              if (e.target.checked) setSelectedCheckIds([...selectedCheckIds, c.id]);
                              else setSelectedCheckIds(selectedCheckIds.filter(id => id !== c.id));
                            }}
                          />
                          <div className="flex-1 text-xs">
                            <div className="font-bold">{c.bank} N° {c.number} {c.isEcheq && <span className="text-[10px] bg-blue-100 text-blue-800 px-1 py-0.5 rounded ml-1">Echeq</span>}</div>
                            <div className="text-gray-600">Vence: {new Date(c.dueDate).toLocaleDateString('es-AR')}</div>
                          </div>
                          <div className="text-sm font-bold text-gray-900">${c.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
                        </label>
                      )
                    })}
                  </div>
                )}
                <div className="pt-2 border-t border-blue-200 flex justify-between items-center">
                  <span className="text-sm font-medium">Total Seleccionado:</span>
                  <span className="text-lg font-bold text-blue-900">
                    ${cartera.filter(c => selectedCheckIds.includes(c.id)).reduce((acc, c) => acc + c.amount, 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700">Categoría</label>
              <select
                value={formData.category}
                onChange={e => {
                  const newCat = e.target.value;
                  const allowsEmployee = newCat === 'Sueldos' || newCat.includes('Participacion') || newCat.includes('Participación');
                  setFormData({
                    ...formData,
                    category: newCat,
                    employeeId: allowsEmployee ? formData.employeeId : '',
                    salaryMonth: newCat === 'Sueldos' ? formData.salaryMonth : ''
                  });
                }}
                className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              >
                {formData.type === 'TRANSFER' ? (
                  <option value="Pase de Caja">Pase de Caja (Automático)</option>
                ) : formData.type === 'INCOME' ? (
                  <>
                    <option value="Honorarios">Honorarios (Fijo)</option>
                    {!IS_CORI && <option value="Retiro Fede">Aporte / Reintegro Fede (Fijo)</option>}
                    {!IS_CORI && <option value="Retiro Juanma">Aporte / Reintegro Juanma (Fijo)</option>}
                    {treasuryConcepts.filter(c => c.type === 'TREASURY_INCOME').map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </>
                ) : (
                  <>
                    <option value="Gastos Generales">Gastos Generales (Fijo)</option>
                    <option value="Retiro Fede">Retiro Fede (Fijo)</option>
                    <option value="Retiro Juanma">Retiro Juanma (Fijo)</option>
                    {treasuryConcepts.filter(c => c.type === 'TREASURY_EXPENSE').map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </>
                )}
              </select>
            </div>

            {(formData.category === 'Sueldos' || formData.category?.includes('Participacion') || formData.category?.includes('Participación')) && (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700">Colaborador (Oculto p/ rest. usuarios)</label>
                  <select value={formData.employeeId || ''} onChange={e => setFormData({...formData, employeeId: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500">
                    <option value="">-- Seleccionar Colaborador --</option>
                    {empleados.map(e => (
                      <option key={e.id} value={e.id}>{e.name}</option>
                    ))}
                  </select>
                </div>
                {formData.category === 'Sueldos' && formData.type === 'EXPENSE' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Mes a imputar el Sueldo</label>
                    <input type="month" value={formData.salaryMonth || ''} onChange={e => setFormData({...formData, salaryMonth: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" />
                    <p className="text-xs text-gray-500 mt-1">Seleccioná el mes exacto de la planilla que estás pagando.</p>
                  </div>
                )}
              </div>
            )}

            {(formData.category === 'Honorarios' || formData.category === 'Participacion') && (
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between items-center">
                    <label className="block text-sm font-medium text-gray-700">
                      {extraAllocations.length > 0 ? 'Cliente 1' : 'Cliente (Para Cta. Corriente / Etiqueta P&L)'}
                    </label>
                    {formData.type === 'INCOME' && formData.category === 'Honorarios' && (
                      <button
                        type="button"
                        onClick={handleAddExtraClient}
                        className="text-xs bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded font-semibold hover:bg-indigo-200"
                      >
                        + Dividir con otro cliente
                      </button>
                    )}
                  </div>
                  <select value={formData.clientId} onChange={e => setFormData({...formData, clientId: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500">
                    <option value="">-- Seleccionar Cliente --</option>
                    {clientes.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                {extraAllocations.length > 0 && formData.type === 'INCOME' && (
                  <div>
                    <label className="block text-xs font-semibold text-indigo-900">Importe a imputar a Cliente 1 ($)</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={primaryClientAmount}
                      onChange={e => setPrimaryClientAmount(e.target.value)}
                      placeholder="0.00"
                      className="mt-1 block w-full rounded-md border border-indigo-300 p-1.5 text-sm font-bold text-indigo-900 bg-white"
                    />
                  </div>
                )}

                {formData.clientId && formData.type === 'INCOME' && (
                  <div className="bg-indigo-50 p-4 rounded-md border border-indigo-200 space-y-2">
                    <h4 className="text-sm font-bold text-indigo-800">Aplicar Cobranza a Comprobantes (Opcional)</h4>
                    {isFetchingCharges ? (
                      <p className="text-xs text-indigo-600">Buscando deuda...</p>
                    ) : pendingCharges.length === 0 ? (
                      <p className="text-xs text-green-700 font-bold">¡El cliente no tiene cargos pendientes de pago!</p>
                    ) : (
                      <>
                        <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
                          {pendingCharges.map(c => {
                            const isSelected = selectedChargeIds.has(c.id);
                            return (
                              <label key={c.id} className={`flex flex-col p-2 rounded cursor-pointer border ${isSelected ? 'bg-indigo-100 border-indigo-400' : 'bg-white border-gray-200'}`}>
                                <div className="flex items-center">
                                  <input 
                                    type="checkbox" 
                                    className="mr-2"
                                    checked={isSelected}
                                    onChange={() => toggleChargeSelection(c.id)}
                                  />
                                  <div className="flex-1 text-xs">
                                    <div className="font-bold text-gray-900">{new Date(c.date).toLocaleDateString('es-AR')} - {c.description}</div>
                                  </div>
                                  <div className="text-sm font-bold text-red-700">Debe ${c.debt.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
                                </div>
                              </label>
                            )
                          })}
                        </div>
                        <div className="pt-2 border-t border-indigo-200 flex flex-col">
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-medium text-indigo-800">Deuda Total Seleccionada:</span>
                            <span className="text-sm font-bold text-indigo-900">
                              ${Array.from(selectedChargeIds).reduce((acc, id) => {
                                const ch = pendingCharges.find(p => p.id === id);
                                return acc + (ch ? ch.debt : 0);
                              }, 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </span>
                          </div>
                          {(() => {
                            const totalDebt = Array.from(selectedChargeIds).reduce((acc, id) => acc + (pendingCharges.find(p => p.id === id)?.debt || 0), 0);
                            const currentInputAmount = extraAllocations.length > 0 ? parseFloat(primaryClientAmount || '0') : parseFloat(formData.amount || '0');
                            if (totalDebt > currentInputAmount && currentInputAmount > 0) {
                              return <p className="text-[10px] text-blue-700 mt-1 italic text-right">Se aplicará un pago parcial por ${currentInputAmount.toLocaleString('es-AR', {minimumFractionDigits: 2})}. El resto quedará impago.</p>
                            }
                            return null;
                          })()}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {extraAllocations.map((extra, idx) => (
                  <div key={idx} className="p-3 rounded-md border-2 border-indigo-200 bg-white space-y-3 relative">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-bold text-indigo-900 uppercase">Cliente {idx + 2} (Cobro compartido)</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExtraClient(idx)}
                        className="text-xs text-red-600 hover:text-red-800 font-bold"
                      >
                        ✕ Quitar
                      </button>
                    </div>
                    <div>
                      <select
                        value={extra.clientId}
                        onChange={e => handleExtraClientSelect(idx, e.target.value)}
                        required
                        className="block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                      >
                        <option value="">-- Seleccionar Cliente {idx + 2} --</option>
                        {clientes.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-indigo-900">Importe a imputar a Cliente {idx + 2} ($)</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={extra.amount}
                        onChange={e => {
                          const val = e.target.value;
                          setExtraAllocations(prev => {
                            const next = [...prev];
                            next[idx] = { ...next[idx], amount: val };
                            return next;
                          });
                        }}
                        placeholder="0.00"
                        className="mt-1 block w-full rounded-md border border-indigo-300 p-1.5 text-sm font-bold text-indigo-900"
                      />
                    </div>
                    {extra.clientId && (
                      <div className="bg-indigo-50 p-3 rounded-md border border-indigo-200 space-y-2">
                        <h5 className="text-xs font-bold text-indigo-800">Comprobantes Pendientes (Cliente {idx + 2})</h5>
                        {extra.isFetchingCharges ? (
                          <p className="text-xs text-indigo-600">Buscando deuda...</p>
                        ) : extra.pendingCharges.length === 0 ? (
                          <p className="text-xs text-green-700 font-bold">Sin cargos pendientes</p>
                        ) : (
                          <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                            {extra.pendingCharges.map((c: any) => {
                              const isSel = extra.selectedChargeIds.includes(c.id);
                              return (
                                <label key={c.id} className={`flex items-center p-1.5 rounded cursor-pointer border ${isSel ? 'bg-indigo-100 border-indigo-400' : 'bg-white border-gray-200'}`}>
                                  <input
                                    type="checkbox"
                                    className="mr-2"
                                    checked={isSel}
                                    onChange={() => toggleExtraChargeSelection(idx, c.id)}
                                  />
                                  <div className="flex-1 text-xs font-medium text-gray-900">
                                    {new Date(c.date).toLocaleDateString('es-AR')} - {c.description}
                                  </div>
                                  <div className="text-xs font-bold text-red-700">
                                    Debe ${c.debt.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {extraAllocations.length > 0 && formData.type === 'INCOME' && (
                  <div className="bg-indigo-100 p-2.5 rounded-md border border-indigo-300 flex justify-between items-center text-xs font-bold text-indigo-950">
                    <span>Total distribuido entre clientes:</span>
                    <span>
                      ${(
                        (parseFloat(primaryClientAmount) || 0) +
                        extraAllocations.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
                      ).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700">Descripción / Concepto</label>
              <input type="text" required value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" placeholder="Ej: Pago internet, Factura N°123..." />
            </div>
            
            <button type="submit" disabled={formData.account === 'CHEQUES' && (formData.type === 'EXPENSE' || formData.type === 'TRANSFER') && selectedCheckIds.length === 0} className={`w-full rounded-md py-2 px-4 text-white font-medium focus:ring-2 focus:ring-offset-2 ${formData.type === 'INCOME' ? 'bg-green-600 hover:bg-green-700 focus:ring-green-500' : (formData.type === 'TRANSFER' ? 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500' : 'bg-red-600 hover:bg-red-700 focus:ring-red-500 disabled:opacity-50 disabled:cursor-not-allowed')}`}>
              Registrar {formData.type === 'INCOME' ? 'Ingreso' : (formData.type === 'TRANSFER' ? 'Pase' : 'Egreso')}
            </button>
          </form>
        </div>

        {/* Historial */}
        <div className="col-span-1 lg:col-span-2 rounded-xl border bg-white shadow-sm overflow-hidden flex flex-col lg:h-[600px]">
          <div className="p-3.5 sm:p-4 border-b bg-gray-50 flex items-center justify-between gap-2">
            <span className="font-semibold text-gray-700 text-sm sm:text-base">
              Últimos Movimientos {selectedFilterAccount ? `· ${selectedFilterAccount}` : ''}
            </span>
            {selectedFilterAccount && (
              <button
                type="button"
                onClick={() => setSelectedFilterAccount(null)}
                className="text-xs font-semibold text-indigo-600 hover:underline whitespace-nowrap"
              >
                Ver todas
              </button>
            )}
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-gray-100 bg-white">
            {(() => {
              if (isLoading) return <div className="p-6 text-center text-sm text-gray-500">Cargando...</div>;
              const displayedTransacciones = selectedFilterAccount
                ? transacciones.filter(t => t.account === selectedFilterAccount)
                : transacciones;
              if (displayedTransacciones.length === 0) {
                return <div className="p-6 text-center text-sm text-gray-500">No hay movimientos.</div>;
              }
              return displayedTransacciones.map((t) => {
                const canModify = t.createdAt && !t.parentTransactionId && (new Date().getTime() - new Date(t.createdAt).getTime()) / (1000 * 3600 * 24) <= 5;
                return (
                  <div key={t.id} className="p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                          <span className="font-semibold text-gray-700">{new Date(t.date).toLocaleDateString('es-AR')}</span>
                          {!selectedFilterAccount && (
                            <span className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${ACCOUNT_COLORS[t.account]?.badgeBg || ACCOUNT_COLORS['DEFAULT'].badgeBg}`}>
                              {t.account}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-gray-900 mt-0.5 break-words">
                          {t.category} {t.client ? `- ${t.client.name}` : ''}
                        </div>
                        {t.description && (
                          <div className="text-[11px] text-gray-600 break-words">{t.description}</div>
                        )}
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className={`text-sm font-bold ${t.amount >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {t.amount >= 0 ? '+' : '-'}${Math.abs(t.amount).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                        </div>
                        {selectedFilterAccount && (
                          <div className="text-[11px] font-semibold text-gray-600">
                            Saldo: ${(t.runningBalance || 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </div>
                        )}
                      </div>
                    </div>
                    {canModify && (
                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          onClick={() => setEditingTx(t)}
                          className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-700"
                        >
                          <Edit2 size={12} /> Editar
                        </button>
                        <button
                          onClick={() => handleDeleteTx(t)}
                          className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700"
                        >
                          <Trash2 size={12} /> Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>

          <div className="hidden md:block overflow-auto flex-1 p-0">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">Fecha</th>
                  {!selectedFilterAccount && <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">Cuenta</th>}
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">Categoría / Detalle</th>
                  {selectedFilterAccount ? (
                    <>
                      <th className="px-4 py-2 text-right tabular-nums text-xs font-medium text-gray-700 uppercase">Debe</th>
                      <th className="px-4 py-2 text-right tabular-nums text-xs font-medium text-gray-700 uppercase">Haber</th>
                      <th className="px-4 py-2 text-right tabular-nums text-xs font-medium text-gray-700 uppercase">Saldo</th>
                    </>
                  ) : (
                    <th className="px-4 py-2 text-right tabular-nums text-xs font-medium text-gray-700 uppercase">Importe</th>
                  )}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {(() => {
                  if (isLoading) return <tr><td colSpan={selectedFilterAccount ? 5 : 4} className="px-4 py-4 text-center text-gray-700">Cargando...</td></tr>;
                  
                  const displayedTransacciones = selectedFilterAccount 
                    ? transacciones.filter(t => t.account === selectedFilterAccount)
                    : transacciones;

                  if (displayedTransacciones.length === 0) {
                    return <tr><td colSpan={selectedFilterAccount ? 5 : 4} className="px-4 py-4 text-center text-gray-700">No hay movimientos.</td></tr>;
                  }

                  return displayedTransacciones.map((t) => (
                    <tr key={t.id} className="hover:bg-gray-50">
                      <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-700">
                        {new Date(t.date).toLocaleDateString('es-AR')}
                      </td>
                      {!selectedFilterAccount && (
                        <td className="px-4 py-2 whitespace-nowrap text-sm">
                          <span className={`inline-flex rounded-full px-2 text-xs font-semibold ${ACCOUNT_COLORS[t.account]?.badgeBg || ACCOUNT_COLORS['DEFAULT'].badgeBg}`}>
                            {t.account}
                          </span>
                        </td>
                      )}
                      <td className="px-4 py-2 text-sm text-gray-900">
                        <div className="font-medium flex items-center justify-between group">
                          <div>{t.category} {t.client ? `- ${t.client.name}` : ''}</div>
                          {t.createdAt && !t.parentTransactionId && (new Date().getTime() - new Date(t.createdAt).getTime()) / (1000 * 3600 * 24) <= 5 && (
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button 
                                onClick={() => setEditingTx(t)}
                                className="text-gray-400 hover:text-indigo-600 p-1"
                                title="Editar (permitido por 5 días)"
                              >
                                <Edit2 size={14} />
                              </button>
                              <button 
                                onClick={() => handleDeleteTx(t)}
                                className="text-gray-400 hover:text-red-600 p-1"
                                title="Eliminar (permitido por 5 días)"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="text-gray-700 text-xs truncate max-w-xs" title={t.description || ''}>{t.description}</div>
                      </td>
                      {selectedFilterAccount ? (
                        <>
                          <td className="px-4 py-2 whitespace-nowrap text-right tabular-nums text-sm text-green-600">
                            {t.amount >= 0 ? t.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : ''}
                          </td>
                          <td className="px-4 py-2 whitespace-nowrap text-right tabular-nums text-sm text-red-600">
                            {t.amount < 0 ? Math.abs(t.amount).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : ''}
                          </td>
                          <td className="px-4 py-2 whitespace-nowrap text-right tabular-nums text-sm font-bold text-gray-900">
                            ${(t.runningBalance || 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </td>
                        </>
                      ) : (
                        <td className={`px-4 py-2 whitespace-nowrap text-right tabular-nums text-sm font-bold ${t.amount >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {t.amount >= 0 ? '+' : ''}{t.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                        </td>
                      )}
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Cartera de Cheques Completa */}
      <div className="rounded-xl border bg-white shadow-sm overflow-hidden flex flex-col h-[500px]">
        <div className="p-4 border-b bg-gray-50 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <h2 className="font-semibold text-gray-700">Cartera de Cheques</h2>
            <span className="bg-blue-100 text-blue-800 text-xs font-bold px-2 py-1 rounded-full">{cartera.length} en cartera</span>
          </div>
          <Link href="/tesoreria/cheques" className="text-sm text-indigo-600 hover:text-indigo-800 font-medium hover:underline flex items-center gap-1">
            Ver Historial
          </Link>
        </div>
        <div className="overflow-auto flex-1 p-0">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0">
              <tr>
                <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">F. Emisión</th>
                <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">F. Cobro</th>
                <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">Cliente</th>
                <th className="px-4 py-2 text-left text-xs font-medium text-gray-700 uppercase">Banco y N°</th>
                <th className="px-4 py-2 text-right tabular-nums text-xs font-medium text-gray-700 uppercase">Importe</th>
                <th className="px-4 py-2 text-center text-xs font-medium text-gray-700 uppercase">Acción</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {isLoading ? (
                <tr><td colSpan={6} className="px-4 py-4 text-center text-gray-700">Cargando...</td></tr>
              ) : cartera.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-4 text-center text-gray-700">La cartera de cheques está vacía.</td></tr>
              ) : (
                cartera.map((c) => {
                  const diffDays = getDaysUntilInvalid(c.dueDate);
                  const isRed = diffDays >= 0 && diffDays <= 15;
                  const isYellow = diffDays > 15 && diffDays <= 30;
                  const isExpired = diffDays < 0;

                  return (
                    <tr key={c.id} className={`hover:bg-gray-50 ${isExpired ? 'bg-red-100' : isRed ? 'bg-red-50' : isYellow ? 'bg-yellow-50' : ''}`}>
                      <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-700">
                        {new Date(c.issueDate).toLocaleDateString('es-AR')}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-sm font-semibold flex items-center gap-2">
                        {new Date(c.dueDate).toLocaleDateString('es-AR')}
                        {isYellow && <span className="bg-yellow-400 text-yellow-900 text-[10px] px-1.5 py-0.5 rounded-full">Vence en {diffDays} días</span>}
                        {isRed && <span className="bg-red-400 text-red-900 text-[10px] px-1.5 py-0.5 rounded-full">Vence en {diffDays} días</span>}
                        {isExpired && <span className="bg-red-600 text-white text-[10px] px-1.5 py-0.5 rounded-full">Vencido</span>}
                      </td>
                      <td className="px-4 py-2 text-sm text-gray-900">
                        {c.client ? c.client.name : 'Sin cliente'}
                      </td>
                      <td className="px-4 py-2 text-sm text-gray-900 font-medium">
{c.bank} - N° {c.number} {c.isEcheq && <span className="text-xs bg-blue-100 text-blue-800 px-2 py-0.5 rounded ml-2">Echeq</span>}
</td>
                      <td className="px-4 py-2 whitespace-nowrap text-right tabular-nums text-sm font-bold text-gray-900">
                        ${c.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                      </td>
                      <td className="px-4 py-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSalidaCheque(c.id)}
                          className="text-xs bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-3 py-1.5 rounded font-semibold transition-colors border border-indigo-200"
                        >
                          Dar salida
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {/* Modal de Edición */}
      {editingTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="mb-4 text-xl font-bold text-gray-900">Editar Movimiento</h3>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Categoría</label>
                <select 
                  value={editingTx.category} 
                  onChange={e => {
                    const newCat = e.target.value;
                    const allowsEmployee = newCat === 'Sueldos' || newCat.includes('Participacion') || newCat.includes('Participación');
                    setEditingTx({
                      ...editingTx,
                      category: newCat,
                      employeeId: allowsEmployee ? editingTx.employeeId : ''
                    });
                  }}
                  className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                >
                  {(() => {
                    const isIncome = editingTx.type === 'INCOME';
                    const fixedOptions = isIncome 
                      ? ['Honorarios', 'Retiro Fede', 'Retiro Juanma'] 
                      : ['Gastos Generales', 'Retiro Fede', 'Retiro Juanma'];
                    const dynamicOptions = treasuryConcepts
                      .filter(c => isIncome ? c.type === 'TREASURY_INCOME' : c.type === 'TREASURY_EXPENSE')
                      .map(c => c.name);
                    
                    const allOptions = [...fixedOptions, ...dynamicOptions];
                    if (!allOptions.includes(editingTx.category)) {
                      allOptions.unshift(editingTx.category);
                    }

                    return allOptions.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ));
                  })()}
                </select>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700">Descripción / Concepto</label>
                <input 
                  type="text" 
                  value={editingTx.description || ''} 
                  onChange={e => setEditingTx({...editingTx, description: e.target.value})}
                  className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                />
              </div>

              {(editingTx.category === 'Sueldos' || editingTx.category?.includes('Participacion') || editingTx.category?.includes('Participación')) && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Colaborador (Oculto p/ rest. usuarios)</label>
                  <select 
                    value={editingTx.employeeId || ''} 
                    onChange={e => setEditingTx({...editingTx, employeeId: e.target.value})}
                    className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                  >
                    <option value="">-- Seleccionar Colaborador --</option>
                    {empleados.map(e => (
                      <option key={e.id} value={e.id}>{e.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
