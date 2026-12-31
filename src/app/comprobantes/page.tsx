"use client";

import { useState, useEffect, useRef } from 'react';
import { Trash2, FileText, Download, Plus, X, Mail } from 'lucide-react';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { generatePdfDoc } from '@/lib/pdfGenerator';
import { LOGO_BASE64 } from '@/lib/logo';


import ImportAFIPModal from '@/components/ImportAFIPModal';

type Client = {
  id: string;
  name: string;
  code: string;
  defaultBillingProfile: string;
  professionalLabel: string;
  defaultBankAccountId: string | null;
  cuit: string | null;
  assignedCollaborator: string | null; email?: string | null; wantsPdfAttachment?: boolean;
};

type Comprobante = {
  id: string;
  clientId: string;
  date: string;
  type: 'CHARGE' | 'PAYMENT';
  amount: number;
  netAmount: number;
  ivaAmount: number;
  description: string;
  receiptNumber: string;
  receiptFileBase64?: string;
  hasReceiptFile?: boolean;
  billingProfile: string;
  isEmailed: boolean;
  createdAt: string;
  collaboratorName?: string;
  collaboratorAmount?: number;
  cae?: string;
  caeDueDate?: string;
  afipTipoCmp?: number;
  client: Client;
  items: any[];
};

type Concept = {
  id: string;
  name: string;
  type: string;
};

const IS_SINGLE_USER = process.env.NEXT_PUBLIC_SINGLE_USER_MODE === 'true';

export default function ComprobantesPage() {
  const [isJuanma, setIsJuanma] = useState(false);
  
  useEffect(() => {
    const info = document.getElementById('user-info');
    if (info) {
      try { 
        const isJ = JSON.parse(info.innerText).isJuanma;
        setIsJuanma(isJ); 
        if (isJ) setFilterLabel('FJ_JF');
      } catch(e){}
    }
  }, []);

  const [clientes, setClientes] = useState<Client[]>([]);
  const [billingConcepts, setBillingConcepts] = useState<Concept[]>([]);
  const [comprobantes, setComprobantes] = useState<Comprobante[]>([]);
  const [bancos, setBancos] = useState<any[]>([]);
  const [paymentConditions, setPaymentConditions] = useState<any[]>([]);
  const [empleados, setEmpleados] = useState<any[]>([]);
  const [colaboradores, setColaboradores] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Autocomplete state
  const [clientSearch, setClientSearch] = useState('');
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Table state
  const [filterLabel, setFilterLabel] = useState('ALL');
  const [tableClientFilter, setTableClientFilter] = useState('');
  const [onlyPendingAfip, setOnlyPendingAfip] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>({ key: 'date', direction: 'desc' });

  const [form, setForm] = useState({
    comprobanteType: 'FACTURA',
    clientId: '',
    date: new Date().toISOString().split('T')[0],
    dueDate: new Date().toISOString().split('T')[0],
    billingProfile: 'NO_FISCAL',
    manualReceiptNumber: '',
    manualDescription: '',
    hasCollaborator: false,
    collaboratorName: '',
    collabCalcType: 'MONTO' as 'MONTO' | 'PORCENTAJE',
    collaboratorValue: '', // Can be amount or percentage
    paymentConditionId: ''
  });
  
  const [items, setItems] = useState<{concept: string, amount: string}[]>([{ concept: '', amount: '' }]);
  
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [sendEmail, setSendEmail] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetchData();
    
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowClientDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchData = async () => {
    try {
      const [resCli, resComp, resConcepts, resBancos, resPC] = await Promise.all([
        fetch('/api/clientes'),
        fetch('/api/comprobantes'),
        fetch('/api/conceptos'),
        fetch('/api/bancos'),
        fetch('/api/configuracion/payment-conditions')
      ]);
      const dataCli = await resCli.json();
      const dataComp = await resComp.json();
      const dataConcepts = await resConcepts.json();
      const dataBancos = await resBancos.json();
      const dataPC = await resPC.json();
      setClientes(dataCli);
      setComprobantes(dataComp);
      setBillingConcepts(dataConcepts.filter((c: any) => c.type === 'BILLING' && c.isActive));
      setBancos(dataBancos);
      setPaymentConditions(dataPC.filter((p: any) => p.isActive));
      const defaultPC = dataPC.find((p: any) => p.isDefault && p.isActive);
      if (defaultPC) {
        setForm(prev => ({ ...prev, paymentConditionId: defaultPC.id }));
      }
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClientSelect = (c: Client) => {
    setClientSearch(c.name);
    setShowClientDropdown(false);
    setForm(prev => ({
      ...prev,
      clientId: c.id,
      billingProfile: c.defaultBillingProfile || 'NO_FISCAL'
    }));
    if (c.wantsPdfAttachment) {
      setSendEmail(true);
    }
  };

  const filteredClientes = clientes.filter(c => c.name.toLowerCase().includes(clientSearch.toLowerCase()));

  // Math
  const netAmountNum = items.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
  const ivaAmountNum = form.billingProfile === 'FEDE_RI' ? netAmountNum * 0.21 : 0;
  const totalAmountNum = netAmountNum + ivaAmountNum;
  
  let collaboratorAmount = 0;
  if (form.hasCollaborator && form.collaboratorValue) {
    if (form.collabCalcType === 'PORCENTAJE') {
      collaboratorAmount = totalAmountNum * (parseFloat(form.collaboratorValue) / 100);
    } else {
      collaboratorAmount = parseFloat(form.collaboratorValue);
    }
  }

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = error => reject(error);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientId) return alert("Seleccione un cliente");
    if (items.some(i => !i.concept || !i.amount)) return alert("Complete todos los ítems");

    setIsSubmitting(true);
    try {
      let fileBase64 = null;
      if (pdfFile) {
        fileBase64 = await fileToBase64(pdfFile);
      }

      const baseDescription = items.map(i => i.concept).join(' + ');
      const finalDescription = form.manualDescription 
        ? `${baseDescription} (${form.manualDescription})`
        : baseDescription;

      const payload = {
        ...form,
        amount: totalAmountNum,
        netAmount: netAmountNum,
        ivaAmount: ivaAmountNum,
        description: finalDescription,
        items,
        collaboratorAmount,
        receiptFileBase64: fileBase64
      };

      const res = await fetch('/api/comprobantes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const createdComp = await res.json();
        
        if ((sendEmail || createdComp.client?.wantsPdfAttachment) && createdComp.billingProfile === 'NO_FISCAL' && createdComp.client?.email) {
          try {
            const doc = await generatePdfDoc(createdComp, bancos);
            const pdfBase64 = doc.output('datauristring');
            await fetch('/api/comprobantes/enviar', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: createdComp.id, pdfBase64 })
            });
            alert('Comprobante generado y enviado por email con éxito.');
          } catch (e) {
            console.error(e);
            alert('Comprobante generado, pero hubo un error al enviarlo por email.');
          }
        } else {
          alert('Comprobante generado con éxito.');
        }

        setForm({
          comprobanteType: 'FACTURA',
          clientId: '',
          date: new Date().toISOString().split('T')[0],
          dueDate: new Date().toISOString().split('T')[0],
          billingProfile: 'NO_FISCAL',
          manualReceiptNumber: '',
          manualDescription: '',
          hasCollaborator: false,
          collaboratorName: '',
          collabCalcType: 'MONTO',
          collaboratorValue: '',
          paymentConditionId: paymentConditions.find((p: any) => p.isDefault)?.id || ''
        });
        setClientSearch('');
        setItems([{ concept: '', amount: '' }]);
        setPdfFile(null);
        setSendEmail(false);
        fetchData();
      } else {
        const err = await res.json();
        alert('Error: ' + err.error);
      }
    } catch (error) {
      alert('Error de conexión');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Estás seguro de que deseas eliminar este comprobante? Se revertirán los saldos de cuenta corriente si aplica.')) return;
    try {
      const res = await fetch(`/api/comprobantes/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchData();
      } else {
        const err = await res.json();
        alert('Error: ' + err.error);
      }
    } catch (error) {
      alert('Error de conexión');
    }
  };

  const IS_CORI = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI';

  const handleAdjuntarAFIP = async (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!confirm('¿Adjuntar PDF de AFIP y enviar por email al cliente automáticamente?')) {
      e.target.value = '';
      return;
    }

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`/api/comprobantes/${id}/adjuntar-afip`, {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (res.ok) {
        alert('Factura adjuntada y correo enviado.');
        fetchData();
      } else {
        alert('Error: ' + data.error);
      }
    } catch (err: any) {
      alert('Ocurrió un error al subir el PDF');
    }
    e.target.value = '';
  };

  const handleSendHtmlEmail = async (c: Comprobante) => {
    if (!c.client?.email) {
      alert(`El cliente ${c.client?.name} no tiene una dirección de email configurada.`);
      return;
    }
    const isNC = c.type === 'PAYMENT';
    const msg = isNC ? 'Nota de Crédito' : 'aviso de honorarios';
    if (confirm(`¿Enviar ${msg} por email a ${c.client?.name} (${c.client?.email})?`)) {
      try {
        const res = await fetch('/api/comprobantes/enviar-html', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: c.id })
        });
        const data = await res.json();
        if (data.success) {
          alert('Email enviado con éxito');
          fetchData(); // Refresh para que se vaya el badge
        } else {
          alert('Error al enviar el email: ' + (data.error || ''));
        }
      } catch (error) {
        console.error(error);
        alert('Error de red al enviar el email.');
      }
    }
  };

  const handleDownload = async (c: Comprobante) => {
    if (c.billingProfile !== 'NO_FISCAL' && (c.hasReceiptFile || c.receiptFileBase64)) {
      let base64 = c.receiptFileBase64;
      if (!base64) {
        try {
          const res = await fetch(`/api/comprobantes/${c.id}/pdf`);
          if (res.ok) {
            const data = await res.json();
            base64 = data.receiptFileBase64;
          }
        } catch (e) {
          console.error(e);
        }
      }
      if (base64) {
        const a = document.createElement("a");
        a.href = base64;
        a.download = `Comprobante_${c.receiptNumber || 'AFIP'}.pdf`;
        a.click();
        return;
      }
    }
    const doc = await generatePdfDoc(c, bancos);
    doc.save(`Comprobante_${c.receiptNumber || 'Interno'}.pdf`);
  };

  const handleAddItem = () => setItems([...items, { concept: '', amount: '' }]);
  const handleRemoveItem = (idx: number) => {
    if (items.length > 1) {
      const newItems = [...items];
      newItems.splice(idx, 1);
      setItems(newItems);
    }
  };
  const handleItemChange = (idx: number, field: 'concept'|'amount', value: string) => {
    const newItems = [...items];
    newItems[idx][field] = value;
    setItems(newItems);
  };

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const processedComprobantes = () => {
    let result = [...comprobantes];
    if (filterLabel !== 'ALL') {
      if (filterLabel === 'FJ_JF') {
        result = result.filter(c => c.client?.professionalLabel === 'FJ' || c.client?.professionalLabel === 'JF');
      } else {
        result = result.filter(c => c.client?.professionalLabel === filterLabel);
      }
    }
    if (onlyPendingAfip) {
      result = result.filter(c => c.billingProfile !== 'NO_FISCAL' && !c.isEmailed);
    }
    if (tableClientFilter.trim() !== '') {
      const q = tableClientFilter.trim().toLowerCase();
      result = result.filter(c =>
        (c.client?.name?.toLowerCase().includes(q) || false) ||
        (c.receiptNumber?.toLowerCase().includes(q) || false) ||
        (c.description?.toLowerCase().includes(q) || false)
      );
    }
    if (sortConfig) {
      result.sort((a: any, b: any) => {
        let valA = a[sortConfig.key];
        let valB = b[sortConfig.key];
        
        if (sortConfig.key === 'clientName') {
          valA = a.client?.name || '';
          valB = b.client?.name || '';
        } else if (sortConfig.key === 'professionalLabel') {
          valA = a.client?.professionalLabel || '';
          valB = b.client?.professionalLabel || '';
        }

        if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return result;
  };

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  if (isLoading) {
    return <div className="p-8 text-center text-gray-500">Cargando...</div>;
  }

  const isFiscal = form.billingProfile === 'FEDE_RI' || form.billingProfile === 'JUANMA_MONO';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">Comprobantes Individuales</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">Emití facturas, notas de crédito y adjuntá comprobantes de AFIP.</p>
        </div>
        <button 
          onClick={() => setIsImportModalOpen(true)}
          className="bg-green-600 hover:bg-green-700 text-white font-medium py-2 px-4 rounded-md shadow-sm transition-colors text-sm flex items-center justify-center gap-2 w-full sm:w-auto"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
          Importar AFIP (PDF/Excel)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* FORMULARIO */}
        <div className="lg:col-span-1 bg-white p-4 sm:p-6 rounded-xl shadow-sm border border-gray-200 h-fit">
          <h2 className="text-lg font-bold mb-4 text-gray-800">Nuevo Comprobante</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            
            <div className="bg-blue-50 p-3 rounded-md border border-blue-100">
              <label className="block text-sm font-semibold text-blue-900 mb-1">Perfil de Facturación</label>
              <select 
                value={form.billingProfile}
                onChange={e => setForm({...form, billingProfile: e.target.value})}
                className="w-full rounded-md border border-blue-200 p-2 shadow-sm focus:border-blue-500 focus:ring-blue-500 bg-white"
              >
                <option value="NO_FISCAL">No Fiscal (Gestión Interna)</option>
                {!IS_CORI && <option value="FEDE_RI">Federico - Responsable Inscripto</option>}
                <option value="JUANMA_MONO">{IS_CORI ? 'Monotributo' : 'Juan Manuel - Monotributo'}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tipo</label>
              <select 
                required
                value={form.comprobanteType}
                onChange={e => setForm({...form, comprobanteType: e.target.value})}
                className="w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              >
                <option value="FACTURA">Factura (Cargo)</option>
                <option value="NOTA_CREDITO">Nota de Crédito (A Favor)</option>
              </select>
            </div>

            {form.comprobanteType === 'FACTURA' && paymentConditions.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Forma de Pago</label>
                <select 
                  value={form.paymentConditionId}
                  onChange={e => setForm({...form, paymentConditionId: e.target.value})}
                  className="w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                >
                  <option value="">Ninguna</option>
                  {paymentConditions.map(pc => (
                    <option key={pc.id} value={pc.id}>{pc.name}</option>
                  ))}
                </select>
              </div>
            )}
            
            <div className="relative" ref={dropdownRef}>
              <label className="block text-sm font-medium text-gray-700 mb-1">Cliente</label>
              <input 
                type="text"
                placeholder="Buscar cliente..."
                value={clientSearch}
                onChange={e => {
                  setClientSearch(e.target.value);
                  setShowClientDropdown(true);
                }}
                onFocus={() => setShowClientDropdown(true)}
                className="w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              />
              {showClientDropdown && filteredClientes.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-md shadow-lg max-h-60 overflow-y-auto">
                  {filteredClientes.map(c => (
                    <div 
                      key={c.id} 
                      className="px-4 py-2 hover:bg-gray-100 cursor-pointer text-sm"
                      onClick={() => handleClientSelect(c)}
                    >
                      {c.name}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Emisión</label>
                <input 
                  type="date" 
                  required
                  value={form.date}
                  onChange={e => setForm({...form, date: e.target.value, dueDate: form.comprobanteType === 'FACTURA' ? e.target.value : form.dueDate})} 
                  className="w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 text-sm"
                />
              </div>
              {form.comprobanteType === 'FACTURA' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Vto.</label>
                  <input 
                    type="date" 
                    required
                    value={form.dueDate}
                    onChange={e => setForm({...form, dueDate: e.target.value})}
                    className="w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="border-t border-gray-200 pt-4">
              <div className="flex justify-between items-center mb-2">
                <label className="block text-sm font-medium text-gray-700">Conceptos a Facturar</label>
                <button type="button" onClick={handleAddItem} className="text-xs text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-medium">
                  <Plus size={14} /> Agregar
                </button>
              </div>
              
              <div className="space-y-3">
                {items.map((item, idx) => (
                  <div key={idx} className="flex gap-2 items-start">
                    <div className="flex-1">
                      <select 
                        required
                        value={item.concept}
                        onChange={e => handleItemChange(idx, 'concept', e.target.value)}
                        className="w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                      >
                        <option value="">-- Concepto --</option>
                        {billingConcepts.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                    </div>
                    <div className="w-1/3">
                      <input 
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        placeholder="Monto"
                        value={item.amount}
                        onChange={e => handleItemChange(idx, 'amount', e.target.value)}
                        className="w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                      />
                    </div>
                    {items.length > 1 && (
                      <button type="button" onClick={() => handleRemoveItem(idx)} className="mt-2 text-red-500 hover:text-red-700">
                        <X size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Descripción / Aclaración (Opcional)</label>
                <input 
                  type="text" 
                  placeholder="Ej: Honorarios mes en curso..."
                  value={form.manualDescription}
                  onChange={e => setForm({...form, manualDescription: e.target.value})}
                  className="w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="bg-gray-50 p-3 rounded-md">
              <div className="flex justify-between text-sm text-gray-600 mb-1">
                <span>Subtotal (Neto):</span>
                <span>${netAmountNum.toLocaleString('es-AR', {minimumFractionDigits: 2})}</span>
              </div>
              {form.billingProfile === 'FEDE_RI' && (
                <div className="flex justify-between text-sm text-gray-600 mb-1">
                  <span>IVA (21%):</span>
                  <span>${ivaAmountNum.toLocaleString('es-AR', {minimumFractionDigits: 2})}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-gray-900 border-t pt-1 mt-1">
                <span>Total a cobrar:</span>
                <span>${totalAmountNum.toLocaleString('es-AR', {minimumFractionDigits: 2})}</span>
              </div>
            </div>

            {/* Participación Colaborador */}
            {!IS_SINGLE_USER && form.comprobanteType === 'FACTURA' && (
              <div className="border border-gray-200 p-4 rounded-md space-y-3 bg-gray-50">
                <label className="flex items-center">
                  <input 
                    type="checkbox" 
                    checked={form.hasCollaborator}
                    onChange={e => setForm({...form, hasCollaborator: e.target.checked})}
                    className="rounded border-gray-300 text-indigo-600 shadow-sm focus:border-indigo-300 focus:ring focus:ring-indigo-200 focus:ring-opacity-50"
                  />
                  <span className="ml-2 text-sm text-gray-700 font-medium">Asignar participación a Colaborador</span>
                </label>

                {form.hasCollaborator && (
                  <div className="pl-6 space-y-3">
                    <input 
                      type="text" 
                      placeholder="Nombre del colaborador" 
                      required
                      value={form.collaboratorName}
                      onChange={e => setForm({...form, collaboratorName: e.target.value})}
                      className="block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                    />
                    
                    <div className="flex gap-2">
                      <select 
                        value={form.collabCalcType}
                        onChange={e => setForm({...form, collabCalcType: e.target.value as any})}
                        className="w-1/3 rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                      >
                        <option value="MONTO">Monto ($)</option>
                        <option value="PORCENTAJE">Porcentaje (%)</option>
                      </select>
                      <input 
                        type="number" 
                        placeholder={form.collabCalcType === 'MONTO' ? "Ej: 15000" : "Ej: 20"} 
                        required
                        min="0"
                        step={form.collabCalcType === 'PORCENTAJE' ? "1" : "0.01"}
                        value={form.collaboratorValue}
                        onChange={e => setForm({...form, collaboratorValue: e.target.value})}
                        className="flex-1 rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                      />
                    </div>
                    {form.collaboratorValue && (
                      <p className="text-xs font-semibold text-indigo-600">
                        Se asignarán ${collaboratorAmount.toLocaleString('es-AR', {minimumFractionDigits:2})} al colaborador.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {isFiscal && (
              <div className="border border-indigo-100 p-4 rounded-md space-y-3 bg-indigo-50">
                <div>
                  <label className="block text-sm font-medium text-indigo-900 mb-1">N° Comprobante AFIP (Opcional)</label>
                  <input 
                    type="text" 
                    placeholder="Ej: 00004-00000123"
                    value={form.manualReceiptNumber}
                    onChange={e => setForm({...form, manualReceiptNumber: e.target.value})}
                    className="w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-indigo-900 mb-1">Adjuntar PDF de AFIP</label>
                  <input 
                    type="file" 
                    accept="application/pdf"
                    onChange={e => setPdfFile(e.target.files ? e.target.files[0] : null)}
                    className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-indigo-100 file:text-indigo-700 hover:file:bg-indigo-200"
                  />
                </div>
              </div>
            )}
            
            {!isFiscal && (
              <label className="flex items-center mt-2 pb-2">
                <input 
                  type="checkbox" 
                  checked={sendEmail}
                  onChange={e => setSendEmail(e.target.checked)}
                  className="rounded border-gray-300 text-indigo-600 shadow-sm focus:border-indigo-300 focus:ring focus:ring-indigo-200 focus:ring-opacity-50"
                />
                <span className="ml-2 text-sm text-gray-700 font-medium">Enviar comprobante automáticamente al cliente por email</span>
              </label>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
            >
              {isSubmitting ? 'Guardando...' : `Registrar ${form.comprobanteType === 'FACTURA' ? 'Factura' : 'Nota de Crédito'}`}
            </button>
          </form>
        </div>

        {/* LISTADO LATERAL (TABLA) */}
        <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col lg:max-h-[800px]">
          <div className="p-3.5 sm:p-4 border-b bg-gray-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-gray-800">Últimos Comprobantes</h2>
              <span className="text-xs text-gray-500 bg-gray-200/70 px-2 py-0.5 rounded-full font-medium">
                {processedComprobantes().length}
              </span>
              {(() => {
                const pendingAfipCount = comprobantes.filter(c => {
                  if (filterLabel !== 'ALL') {
                    if (filterLabel === 'FJ_JF') {
                      if (c.client?.professionalLabel !== 'FJ' && c.client?.professionalLabel !== 'JF') return false;
                    } else if (c.client?.professionalLabel !== filterLabel) {
                      return false;
                    }
                  }
                  return c.billingProfile !== 'NO_FISCAL' && !c.isEmailed;
                }).length;
                return (
                  <button
                    type="button"
                    onClick={() => setOnlyPendingAfip(prev => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
                      onlyPendingAfip
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                    }`}
                    title="Mostrar solo comprobantes fiscales esperando que se les suba el PDF de AFIP"
                  >
                    Pendientes AFIP
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      onlyPendingAfip ? 'bg-blue-800 text-white' : 'bg-blue-100 text-blue-800'
                    }`}>
                      {pendingAfipCount}
                    </span>
                  </button>
                );
              })()}
            </div>
            <div className="relative w-full sm:w-72">
              <input
                type="text"
                list="comprobantes-clientes-list"
                placeholder="Filtrar por cliente o N° cbte..."
                value={tableClientFilter}
                onChange={e => setTableClientFilter(e.target.value)}
                className="w-full text-xs border border-gray-300 rounded-md py-1.5 pl-8 pr-7 focus:ring-indigo-500 focus:border-indigo-500 bg-white shadow-sm"
              />
              <datalist id="comprobantes-clientes-list">
                {clientes.map(cli => (
                  <option key={cli.id} value={cli.name} />
                ))}
              </datalist>
              <svg className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              {tableClientFilter && (
                <button
                  type="button"
                  onClick={() => setTableClientFilter('')}
                  className="absolute right-2 top-1.5 text-gray-400 hover:text-gray-600 text-xs font-bold"
                  title="Limpiar filtro"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
          
          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-gray-100 bg-white">
            {processedComprobantes().length === 0 ? (
              <div className="p-8 text-center text-gray-500 text-sm">No hay comprobantes registrados</div>
            ) : (
              processedComprobantes().map(c => (
                <div key={c.id} className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-semibold text-gray-600">{new Date(c.date).toLocaleDateString('es-AR', {day: '2-digit', month: '2-digit', year: '2-digit'})}</span>
                        {c.billingProfile === 'NO_FISCAL' && <span className="bg-gray-100 text-gray-800 px-1.5 py-0.5 rounded font-medium text-[10px]">No F.</span>}
                        {c.billingProfile === 'FEDE_RI' && <span className="bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-medium text-[10px]">F RI</span>}
                        {c.billingProfile === 'JUANMA_MONO' && <span className="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-medium text-[10px]">{IS_CORI ? 'Mono' : 'J Mono'}</span>}
                        {c.client?.professionalLabel && (
                          <span className={`inline-flex rounded-full px-1.5 text-[10px] font-bold leading-4 ${
                            c.client.professionalLabel === 'F' ? 'bg-green-200 text-green-900' :
                            c.client.professionalLabel === 'FJ' ? 'bg-orange-200 text-orange-900' :
                            'bg-blue-200 text-blue-900'
                          }`}>
                            {c.client.professionalLabel}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-gray-900 mt-1 break-words">{c.client?.name}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[10px] text-gray-500">{c.receiptNumber || '-'}</span>
                        {!c.isEmailed && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium bg-amber-100 text-amber-800">
                            Pendiente Envío
                          </span>
                        )}
                      </div>
                      {c.description && <p className="text-[11px] text-gray-600 mt-0.5 break-words">{c.description}</p>}
                    </div>
                    <div className={`text-sm font-bold tabular-nums shrink-0 ${c.type === 'CHARGE' ? 'text-gray-900' : 'text-green-600'}`}>
                      {c.type === 'PAYMENT' ? '-' : ''}${c.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-gray-50">
                    {!c.isEmailed && c.billingProfile === 'NO_FISCAL' && (
                      <button onClick={() => handleSendHtmlEmail(c)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold">
                        <Mail size={12} /> Enviar
                      </button>
                    )}
                    {!c.isEmailed && c.billingProfile !== 'NO_FISCAL' && (
                      <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-700 text-[11px] font-bold">
                        <input
                          type="file"
                          accept="application/pdf"
                          className="hidden"
                          onChange={(e) => handleAdjuntarAFIP(c.id, e)}
                        />
                        AFIP <Mail size={12} />
                      </label>
                    )}
                    <button onClick={() => handleDownload(c)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-gray-200 bg-white text-gray-700 text-[11px] font-medium">
                      <Download size={12} /> PDF
                    </button>
                    <button onClick={() => handleDelete(c.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-red-50 text-red-600 text-[11px]" title="Eliminar">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-auto flex-1 p-0">
            <table className="min-w-full divide-y divide-gray-200 relative">
              <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="px-2 py-2 text-left text-[10px] font-bold text-gray-600 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('date')}>Fecha</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold text-gray-600 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('billingProfile')}>Perfil</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold text-gray-600 uppercase tracking-wider">
                    <div className="flex items-center gap-1">
                      <span className="cursor-pointer hover:bg-gray-200 px-1 rounded" onClick={() => requestSort('professionalLabel')}>Etiq.</span>
                      <select 
                      value={filterLabel} 
                      onChange={e => setFilterLabel(e.target.value)}
                      className="text-[10px] border-gray-300 rounded focus:ring-indigo-500 font-normal p-0 h-4"
                    >
                      <option value={isJuanma ? "FJ_JF" : "ALL"}>Todas</option>
                      {!isJuanma && <option value="F">F</option>}
                      <option value="FJ">FJ</option>
                      <option value="JF">JF</option>
                    </select>
                    </div>
                  </th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold text-gray-600 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('clientName')}>Cliente</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold text-gray-600 uppercase tracking-wider">Cbte</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold text-gray-600 uppercase tracking-wider">Concepto</th>
                  <th className="px-2 py-2 text-right text-[10px] font-bold text-gray-600 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('amount')}>Importe</th>
                  <th className="px-2 py-2 text-right text-[10px] font-bold text-gray-600 uppercase tracking-wider">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {processedComprobantes().map(c => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="px-2 py-2 whitespace-nowrap text-xs text-gray-500">
                      {new Date(c.date).toLocaleDateString('es-AR', {day: '2-digit', month: '2-digit', year: '2-digit'})}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-[10px] font-medium">
                      {c.billingProfile === 'NO_FISCAL' && <span className="bg-gray-100 text-gray-800 px-1.5 py-0.5 rounded">No F.</span>}
                      {c.billingProfile === 'FEDE_RI' && <span className="bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded">F RI</span>}
                      {c.billingProfile === 'JUANMA_MONO' && <span className="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded">{IS_CORI ? 'Mono' : 'J Mono'}</span>}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-xs text-center">
                      {c.client?.professionalLabel ? (
                        <span className={`inline-flex rounded-full px-1.5 text-[10px] font-bold leading-4 ${
                          c.client.professionalLabel === 'F' ? 'bg-green-200 text-green-900' : 
                          c.client.professionalLabel === 'FJ' ? 'bg-orange-200 text-orange-900' : 
                          'bg-blue-200 text-blue-900'
                        }`}>
                          {c.client.professionalLabel}
                        </span>
                      ) : '-'}
                    </td>
                    <td className="px-2 py-2 text-xs font-medium text-gray-900 truncate max-w-[100px]" title={c.client?.name}>
                      {c.client?.name}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-[10px] text-gray-500">
                      <span className="font-mono">{c.receiptNumber || '-'}</span>
                      {!c.isEmailed && (
                        <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium bg-amber-100 text-amber-800" title="Pendiente de envío al cliente">
                          Pendiente Envío
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-xs text-gray-600 truncate max-w-[120px]" title={c.description}>
                      {c.description}
                    </td>
                    <td className={`px-2 py-2 whitespace-nowrap text-right text-xs font-bold ${c.type === 'CHARGE' ? 'text-gray-900' : 'text-green-600'}`}>
                      {c.type === 'PAYMENT' ? '-' : ''}${c.amount.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-right text-xs font-medium flex justify-end items-center gap-2">
                      {!c.isEmailed && c.billingProfile === 'NO_FISCAL' && (
                        <button onClick={() => handleSendHtmlEmail(c)} className="text-gray-400 hover:text-amber-600" title="Enviar email interno">
                          <Mail size={14} />
                        </button>
                      )}
                      {!c.isEmailed && c.billingProfile !== 'NO_FISCAL' && (
                        <label className="cursor-pointer text-gray-400 hover:text-blue-600 flex items-center relative" title="Adjuntar Factura AFIP (PDF) y Enviar">
                          <input 
                            type="file" 
                            accept="application/pdf" 
                            className="hidden" 
                            onChange={(e) => handleAdjuntarAFIP(c.id, e)} 
                          />
                          <span className="bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded flex items-center gap-1 font-bold">
                            AFIP <Mail size={12} />
                          </span>
                        </label>
                      )}
                      <button onClick={() => handleDownload(c)} className="text-gray-400 hover:text-indigo-600 mr-2" title="Descargar PDF">
                        <Download size={14} />
                      </button>
                      <button onClick={() => handleDelete(c.id)} className="text-gray-400 hover:text-red-600" title="Eliminar comprobante">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
                {processedComprobantes().length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-2 py-8 text-center text-gray-500 text-sm">No hay comprobantes registrados</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
      <ImportAFIPModal 
        isOpen={isImportModalOpen} 
        onClose={() => setIsImportModalOpen(false)} 
        clientes={clientes}
          conceptos={billingConcepts}
        onImportComplete={() => {
          fetchData(); // Reload data after import
        }}
      />
    </div>
  );
}
