"use client";
import ClientNotesModal from '@/components/ClientNotesModal';

import { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FileSpreadsheet, FileText, Send, MessageSquare, Printer } from 'lucide-react';
import { LOGO_BASE64 } from '@/lib/logo';
type PaymentApplication = {
  id: string;
  amount: number;
  payment?: {
    description: string | null;
  };
  charge?: {
    id: string;
    description: string | null;
    receiptNumber?: string | null;
    date: string;
    amount?: number;
  };
};

type Transaction = {
  id: string;
  date: string;
  type: 'CHARGE' | 'PAYMENT';
  amount: number;
  description: string;
  receiptNumber?: string | null;
  dueDate?: string | null;
  runningBalance: number;
  paymentsApplied?: PaymentApplication[];
  chargesCovered?: PaymentApplication[];
  isFullyApplied: boolean;
};

type ClientWithBalance = {
  id: string;
  code: string;
  name: string;
  professionalLabel: string;
  balance: number;
  unappliedPayments: number;
  unpaidCharges: number;
  transactions: Transaction[];
  defaultBankAccount?: any;
};

const IS_SINGLE_USER = process.env.NEXT_PUBLIC_SINGLE_USER_MODE === 'true';

export default function CuentasCorrientesPage() {
  const [isJuanma, setIsJuanma] = useState(false);
  
  useEffect(() => {
    const info = document.getElementById('user-info');
    if (info) {
      try { 
        const isJ = JSON.parse(info.innerText).isJuanma;
        setIsJuanma(isJ); 
        } catch(e){}
    }
  }, []);

  const [clientes, setClientes] = useState<ClientWithBalance[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'ALL' | 'PENDING'>('ALL');

  // Application Modal state
  const [applyingPayment, setApplyingPayment] = useState<Transaction | null>(null);
  const [applyAmount, setApplyAmount] = useState<string>('');

  // Quick Collect state
  const [selectedChargeIds, setSelectedChargeIds] = useState<Set<string>>(new Set());
  const [isQuickCollectOpen, setIsQuickCollectOpen] = useState(false);
  const [isNotesModalOpen, setIsNotesModalOpen] = useState(false);
  const [qcPayments, setQcPayments] = useState([{ id: Date.now(), account: 'CAJA', amount: '', description: '', checkDetails: { bank: '', number: '', issueDate: '', dueDate: '', isEcheq: false } }]);
  const [isSubmittingQC, setIsSubmittingQC] = useState(false);
  const [isSubmittingApply, setIsSubmittingApply] = useState(false);

  const [sortConfig, setSortConfig] = useState<{ key: keyof ClientWithBalance, direction: 'asc' | 'desc' } | null>({ key: 'code', direction: 'asc' });
  const [filterLabel, setFilterLabel] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const fetchClientes = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/cuentas-corrientes');
      const data = await res.json();
      setClientes(data);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchClientes();
  }, []);

  const filteredAndSortedClientes = useMemo(() => {
    let result = [...clientes];
    
    if (filterLabel !== 'ALL') {
      if (filterLabel === 'FJ_JF') {
        result = result.filter(c => c.professionalLabel === 'FJ' || c.professionalLabel === 'JF');
      } else {
        result = result.filter(c => c.professionalLabel === filterLabel);
      }
    }

    if (searchTerm && searchTerm.length >= 3) {
      const lowerSearch = searchTerm.toLowerCase();
      result = result.filter(c => 
        (c.name?.toLowerCase().includes(lowerSearch) || false) || 
        (c.code?.toLowerCase().includes(lowerSearch) || false)
      );
    }

    if (sortConfig !== null) {
      result.sort((a, b) => {
        let aValue: any = a[sortConfig.key];
        let bValue: any = b[sortConfig.key];
        
        if (sortConfig.key === 'code' || sortConfig.key === 'balance') {
          const aNum = parseFloat(aValue as string);
          const bNum = parseFloat(bValue as string);
          if (!isNaN(aNum) && !isNaN(bNum)) {
            aValue = aNum;
            bValue = bNum;
          }
        } else if (typeof aValue === 'string') {
          aValue = aValue.toLowerCase();
          bValue = (bValue as string).toLowerCase();
        }

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return result;
  }, [clientes, sortConfig, filterLabel, searchTerm]);

  const requestSort = (key: keyof ClientWithBalance) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const listTotals = useMemo(() => {
    let debt = 0; // Lo que nos deben
    let credit = 0; // Lo que debemos
    filteredAndSortedClientes.forEach(c => {
      if (c.balance > 0) debt += c.balance;
      else if (c.balance < 0) credit += Math.abs(c.balance);
    });
    return { debt, credit, total: debt - credit };
  }, [filteredAndSortedClientes]);

  const selectedClient = useMemo(() => {
    return clientes.find(c => c.id === selectedClientId) || null;
  }, [clientes, selectedClientId]);

  useEffect(() => {
    setSelectedChargeIds(new Set());
  }, [selectedClientId]);

  // Helpers to calculate applied amounts on the fly
  const getAppliedAmount = (tx: Transaction) => {
    if (tx.type === 'CHARGE' && tx.paymentsApplied) {
      return tx.paymentsApplied.reduce((sum, app) => sum + app.amount, 0);
    }
    if (tx.type === 'PAYMENT' && tx.chargesCovered) {
      return tx.chargesCovered.reduce((sum, app) => sum + app.amount, 0);
    }
    return 0;
  };

  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingPayment) return;
    if (isSubmittingApply) return;

    setIsSubmittingApply(true);

    let chargeIdsToApply: string[] = [];
    if (selectedChargeIds.size > 0) {
      chargeIdsToApply = Array.from(selectedChargeIds);
    }

    if (chargeIdsToApply.length === 0) {
      alert("Seleccioná al menos un cargo para aplicar.");
      return;
    }

    try {
      const res = await fetch('/api/cuentas-corrientes/aplicar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: applyingPayment.id,
          chargeIds: chargeIdsToApply
        })
      });

      if (res.ok) {
        setApplyingPayment(null);
        setApplyAmount('');
        setSelectedChargeIds(new Set());
        fetchClientes(); // refresh data
      } else {
        const err = await res.json();
        alert('Error al aplicar el pago: ' + (err.error || ''));
      }
    } catch (error) {
      console.error(error);
    } finally {
      setIsSubmittingApply(false);
    }
  };

  const openApplyModal = (payment: Transaction) => {
    setApplyingPayment(payment);
    const unapplied = payment.amount - getAppliedAmount(payment);
    setApplyAmount(unapplied.toString());
  };

  const toggleChargeSelection = (chargeId: string) => {
    const newSet = new Set(selectedChargeIds);
    if (newSet.has(chargeId)) {
      newSet.delete(chargeId);
    } else {
      newSet.add(chargeId);
    }
    setSelectedChargeIds(newSet);
  };

  const handleOpenQuickCollect = (preselectId?: string) => {
    if (!selectedClient) return;

    let targetIds = new Set(selectedChargeIds);
    if (preselectId) {
      targetIds = new Set([preselectId]);
      setSelectedChargeIds(targetIds);
    }

    if (targetIds.size === 0) {
      alert("Seleccioná al menos un comprobante para cobrar.");
      return;
    }

    // Calcular el monto sugerido
    let totalToCollect = 0;
    targetIds.forEach(id => {
      const charge = selectedClient.transactions.find(tx => tx.id === id);
      if (charge) {
        totalToCollect += (charge.amount - getAppliedAmount(charge));
      }
    });

    setQcPayments([{
      id: Date.now(),
      amount: totalToCollect.toString(),
      account: 'CAJA',
      description: '',
      checkDetails: { bank: '', number: '', issueDate: new Date().toISOString().split('T')[0], dueDate: new Date().toISOString().split('T')[0], isEcheq: false }
    }]);
    setIsQuickCollectOpen(true);
  };

  const handleQuickCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedChargeIds.size === 0 || !selectedClientId) return;
    if (isSubmittingQC) return;

    setIsSubmittingQC(true);
    try {
      const res = await fetch('/api/cuentas-corrientes/cobro-rapido', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedClientId,
          payments: qcPayments.map(p => ({
            amount: parseFloat(p.amount),
            account: p.account,
            description: p.description,
            checkDetails: p.account === 'CHEQUES' ? p.checkDetails : undefined
          })),
          selectedChargeIds: Array.from(selectedChargeIds)
        })
      });

      const resData = await res.json();
      if (res.ok) {
        setIsQuickCollectOpen(false);
        setSelectedChargeIds(new Set());
        fetchClientes();
        
        if (resData.alerts && resData.alerts.length > 0) {
          let alertMsg = '⚠️ ATENCIÓN: El cobro realizado incluía honorarios con participación de colaboradores.\n\n';
          resData.alerts.forEach((a: any) => {
            alertMsg += `- A ${a.collaborator} le corresponden ${a.amount.toLocaleString('es-AR', {minimumFractionDigits: 2})} por el cliente ${a.client}\n`;
          });
          alertMsg += '\nPor favor, recordá registrar el pago al colaborador en Tesorería.';
          alert(alertMsg);
        }
        
        if (resData.results && resData.results.length > 0) {
          if (confirm('Cobro registrado exitosamente. ¿Deseás enviarle el recibo al cliente por email ahora?')) {
            try {
              const mailRes = await fetch('/api/cuentas-corrientes/enviar-recibo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountTxIds: resData.results.map((r: any) => r.accountTxId) })
              });
              const mailData = await mailRes.json();
              if (mailRes.ok && mailData.success) alert('Recibo enviado correctamente por email.');
              else alert('Error al enviar el recibo: ' + (mailData.error || 'Desconocido'));
            } catch (e) {
              alert('Error al enviar el recibo');
            }
          }
        }
      } else {
        alert('Error: ' + (resData.error || 'No se pudo cobrar'));
      }
    } catch (error) {
      alert('Error de red');
    } finally {
      setIsSubmittingQC(false);
    }
  };

  const exportClientExcel = () => {
    if (!selectedClient) return;
    
    const displayedTransactions = selectedClient.transactions.filter(tx => {
      if (viewMode === 'ALL') return true;
      const applied = getAppliedAmount(tx);
      return applied < tx.amount;
    });

    const data = displayedTransactions.map(tx => {
      const applied = getAppliedAmount(tx);
      const isCharge = tx.type === 'CHARGE';
      const isPayment = tx.type === 'PAYMENT';
      const debe = isCharge ? (viewMode === 'PENDING' ? tx.amount - applied : tx.amount) : 0;
      const haber = isPayment ? (viewMode === 'PENDING' ? tx.amount - applied : tx.amount) : 0;
      
      return {
        Fecha: new Date(tx.date).toLocaleDateString('es-AR'),
        Vencimiento: tx.dueDate ? new Date(tx.dueDate).toLocaleDateString('es-AR') : '',
        Comprobante: tx.receiptNumber || '',
        Concepto: tx.description || (isCharge ? 'Cargo' : 'Pago'),
        Debe: debe,
        Haber: haber,
        Saldo: viewMode === 'PENDING' ? '-' : tx.runningBalance
      };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    const sheetName = viewMode === 'PENDING' ? "Composicion Saldos" : "Cuenta Corriente";
    XLSX.utils.book_append_sheet(wb, ws, sheetName.substring(0, 31));
    XLSX.writeFile(wb, `${sheetName.replace(/\s+/g, '_')}_${selectedClient.name.replace(/\s+/g, '_')}.xlsx`);
  };

  const handleSendEmail = async () => {
    if (!selectedClient) return;
    if (!confirm(`¿Estás seguro de que deseas enviar este reporte de cuenta corriente a ${selectedClient.name}?`)) return;

    try {
      // Usamos toast o un alert simple
      const res = await fetch('/api/cuentas-corrientes/enviar-reporte', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedClient.id,
          viewMode: viewMode // 'ALL' o 'PENDING'
        })
      });
      
      const data = await res.json();
      if (data.success) {
        alert('Reporte enviado correctamente por email.');
      } else {
        alert('Error al enviar el reporte: ' + data.error);
      }
    } catch (error) {
      alert('Error de conexión al enviar el reporte.');
    }
  };

  const printReceiptPDF = (tx: Transaction) => {
    if (!selectedClient) return;
    const IS_CORI = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI';
    const isMilesi = selectedClient.professionalLabel === 'F';
    const firma = IS_CORI
      ? 'Estudio Jurídico Cicconi'
      : (isMilesi ? 'Estudio Milesi' : 'Estudio Contable F&J');
    const primaryColor: [number, number, number] = [124, 71, 81]; // #7C4751

    const doc = new jsPDF({ compress: true });

    // Logo y encabezado
    try {
      doc.addImage(LOGO_BASE64, 'PNG', 14, 14, 28, 19.8, undefined, 'FAST');
    } catch (e) {}

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(firma, 14, 40);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(IS_CORI ? 'Servicios Jurídicos' : 'Servicios Contables e Impositivos', 14, 46);

    // Recuadro Recibo
    doc.setDrawColor(200);
    doc.setFillColor(245, 247, 250);
    doc.roundedRect(116, 14, 80, 24, 3, 3, 'FD');

    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('RECIBO DE PAGO', 156, 24, { align: 'center' });

    const dateStr = new Date(tx.date).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`Fecha: ${dateStr}`, 156, 32, { align: 'center' });

    // Línea divisoria
    doc.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setLineWidth(1.2);
    doc.line(14, 52, 196, 52);

    // Datos del cliente
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('DATOS DEL CLIENTE', 14, 62);

    doc.setFontSize(11);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(`Recibimos de: ${selectedClient.name}`, 14, 70);

    // Cuadro Total Recibido
    doc.setFillColor(240, 253, 244); // bg-green-50
    doc.roundedRect(14, 78, 182, 24, 2, 2, 'F');
    doc.setFillColor(34, 197, 94); // green-500
    doc.rect(14, 78, 3, 24, 'F');

    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(`Fecha del pago: ${dateStr}`, 22, 87);
    doc.text('Total Recibido:', 190, 86, { align: 'right' });

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(21, 128, 61);
    doc.text(`$${tx.amount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 190, 96, { align: 'right' });

    // Tabla Detalle del Pago
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text('Detalle del Pago', 14, 114);

    autoTable(doc, {
      head: [['Medio / Concepto', 'Importe']],
      body: [[
        tx.description || 'Pago ingresado',
        `$${tx.amount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      ]],
      startY: 118,
      theme: 'plain',
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [51, 65, 85],
        fontStyle: 'bold',
        fontSize: 9
      },
      bodyStyles: {
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.5 },
        fontSize: 10,
        textColor: [15, 23, 42]
      },
      columnStyles: {
        0: { cellWidth: 'auto' },
        1: { halign: 'right', fontStyle: 'bold', cellWidth: 45 }
      }
    });

    let currentY = (doc as any).lastAutoTable.finalY + 14;

    // Comprobantes Cancelados
    if (tx.chargesCovered && tx.chargesCovered.length > 0) {
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(51, 65, 85);
      doc.text('Comprobantes Cancelados / Imputados', 14, currentY);

      const coveredRows = tx.chargesCovered.map(app => {
        const ch = app.charge;
        let label = ch?.description || 'Comprobante';
        if (ch?.receiptNumber) label += ` - N° ${ch.receiptNumber}`;
        if (ch?.date) {
          const d = new Date(ch.date).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
          label += ` (${d})`;
        }
        const fullChargeTx = ch?.id ? selectedClient.transactions.find(t => t.id === ch.id) : undefined;
        const totalChargeAmount = ch?.amount ?? fullChargeTx?.amount ?? 0;
        const remainingDebt = fullChargeTx
          ? Math.max(0, fullChargeTx.amount - getAppliedAmount(fullChargeTx))
          : Math.max(0, totalChargeAmount - app.amount);

        if (totalChargeAmount > 0 && app.amount < totalChargeAmount - 0.01) {
          if (remainingDebt > 0.01) {
            label += `\n[APLICACIÓN PARCIAL - Total comp.: $${totalChargeAmount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Saldo pendiente: $${remainingDebt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}]`;
          } else {
            label += `\n[Cancelación de saldo parcial sobre total de $${totalChargeAmount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}]`;
          }
        }
        return [
          label,
          `$${app.amount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        ];
      });

      autoTable(doc, {
        head: [['Comprobante', 'Importe Imputado']],
        body: coveredRows,
        startY: currentY + 4,
        theme: 'plain',
        headStyles: {
          fillColor: [241, 245, 249],
          textColor: [51, 65, 85],
          fontStyle: 'bold',
          fontSize: 9
        },
        bodyStyles: {
          lineColor: [226, 232, 240],
          lineWidth: { bottom: 0.5 },
          fontSize: 9,
          textColor: [71, 85, 105]
        },
        columnStyles: {
          0: { cellWidth: 'auto' },
          1: { halign: 'right', fontStyle: 'bold', cellWidth: 45 }
        }
      });

      currentY = (doc as any).lastAutoTable.finalY + 20;
    }

    // Pie de página
    const footerY = Math.max(currentY + 10, 265);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(14, footerY - 8, 196, footerY - 8);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(100, 116, 139);
    doc.text('¡Muchas gracias por confiar en nuestro equipo!', 105, footerY, { align: 'center' });

    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    const profText = IS_CORI ? 'Estudio Jurídico Cicconi' : (isMilesi ? 'CP. Federico Milesi' : 'CP. Federico Milesi - CP. Juan M. Brigi');
    doc.text(profText, 105, footerY + 6, { align: 'center' });

    const cleanName = selectedClient.name.replace(/[^a-zA-Z0-9]/g, '_');
    const cleanDate = dateStr.replace(/\//g, '-');
    doc.save(`Recibo_${cleanName}_${cleanDate}.pdf`);
  };

  const exportClientPDF = () => {
    if (!selectedClient) return;
    const doc = new jsPDF();
    
    const isMilesi = selectedClient.professionalLabel === 'F';
    const primaryColor: [number, number, number] = [124, 71, 81]; // #7C4751
    const firma = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI' 
      ? 'Estudio Jurídico Cicconi' 
      : (isMilesi ? 'Estudio Milesi' : 'Estudio Contable F&J');
    
    const title = viewMode === 'PENDING' ? 'Composición de Saldos' : 'Estado de Cuenta Corriente';
    
    // Título principal
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42); // slate-900
    doc.text(title, 14, 18);
    
    // Firma a la derecha
    doc.setFontSize(11);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139); // slate-500
    doc.text(firma, 196, 18, { align: 'right' });
    
    // Línea separadora fina
    doc.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setLineWidth(0.9);
    doc.line(14, 21.5, 196, 21.5);
    
    // Saludo
    doc.setFontSize(10.5);
    doc.setTextColor(51, 65, 85); // slate-700
    doc.text('Hola ', 14, 29);
    const holaW = doc.getTextWidth('Hola ');
    doc.setFont('helvetica', 'bold');
    doc.text(selectedClient.name, 14 + holaW, 29);
    const nameW = doc.getTextWidth(selectedClient.name);
    doc.setFont('helvetica', 'normal');
    doc.text(',', 14 + holaW + nameW, 29);
    
    doc.setFontSize(9.5);
    doc.text('Te enviamos el reporte de estado de tu cuenta corriente actualizado a la fecha.', 14, 35);
    
    // Cuadro de saldo
    const isDebt = selectedClient.balance > 0;
    
    // Fondo del cuadro
    doc.setFillColor(isDebt ? 254 : 240, isDebt ? 242 : 253, isDebt ? 242 : 244); // bg-red-50 : bg-green-50
    doc.roundedRect(14, 40, 182, 20, 2, 2, 'F');
    // Borde izquierdo
    doc.setFillColor(isDebt ? 239 : 34, isDebt ? 68 : 197, isDebt ? 68 : 94); // text-red-500 : text-green-500
    doc.rect(14, 40, 2.5, 20, 'F');
    
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105); // slate-600
    doc.text('Estado actual:', 20, 46.5);
    
    doc.setFontSize(15.5);
    doc.setFont('helvetica', 'bold');
    if (isDebt) {
      doc.setTextColor(185, 28, 28); // red-700
      doc.text(`Saldo a pagar: $${selectedClient.balance.toLocaleString('es-AR', {minimumFractionDigits: 2})}`, 20, 55.5);
    } else {
      doc.setTextColor(21, 128, 61); // green-700
      doc.text(`Saldo a favor: $${Math.abs(selectedClient.balance).toLocaleString('es-AR', {minimumFractionDigits: 2})}`, 20, 55.5);
    }
    
    doc.setFont('helvetica', 'normal');
    
    const displayedTransactions = selectedClient.transactions.filter(tx => {
      if (viewMode === 'ALL') return true;
      const applied = getAppliedAmount(tx);
      return applied < tx.amount;
    });

    const tableColumn = ["Fecha", "Concepto", "Debe", "Haber", "Saldo"];
    const tableRows = displayedTransactions.map(tx => {
      const applied = getAppliedAmount(tx);
      const isCharge = tx.type === 'CHARGE';
      const isPayment = tx.type === 'PAYMENT';
      const debeStr = isCharge ? `$${(viewMode === 'PENDING' ? tx.amount - applied : tx.amount).toLocaleString('es-AR', {minimumFractionDigits: 2})}` : '-';
      const haberStr = isPayment ? `$${(viewMode === 'PENDING' ? tx.amount - applied : tx.amount).toLocaleString('es-AR', {minimumFractionDigits: 2})}` : '-';
      const saldoStr = viewMode === 'PENDING' ? '-' : `$${tx.runningBalance.toLocaleString('es-AR', {minimumFractionDigits: 2})}`;
      
      return [
        new Date(tx.date).toLocaleDateString('es-AR', {day: '2-digit', month: '2-digit', year: 'numeric'}),
        tx.description || (isCharge ? 'Cargo' : 'Pago'),
        debeStr,
        haberStr,
        saldoStr
      ];
    });
    
    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 66,
      margin: { left: 14, right: 14 },
      theme: 'plain',
      headStyles: { 
        fillColor: [248, 250, 252],
        textColor: [100, 116, 139],
        fontStyle: 'bold',
        fontSize: 8,
        cellPadding: { top: 2.5, bottom: 2.5, left: 2, right: 2 },
        lineColor: [203, 213, 225],
        lineWidth: { bottom: 0.3 }
      },
      bodyStyles: {
        lineColor: [226, 232, 240],
        lineWidth: { bottom: 0.15 },
        valign: 'middle'
      },
      alternateRowStyles: {
        fillColor: [252, 252, 253]
      },
      styles: { 
        fontSize: 8.5, 
        cellPadding: { top: 2, bottom: 2, left: 2, right: 2 },
        textColor: [51, 65, 85]
      },
      columnStyles: { 
        0: { halign: 'center', cellWidth: 'wrap', minCellWidth: 20 },
        1: { halign: 'left', cellWidth: 'auto' },
        2: { halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold', cellWidth: 'wrap', minCellWidth: 24 },
        3: { halign: 'right', textColor: [22, 163, 74], fontStyle: 'bold', cellWidth: 'wrap', minCellWidth: 23 },
        4: { halign: 'right', textColor: [15, 23, 42], fontStyle: 'bold', cellWidth: 'wrap', minCellWidth: 26 }
      },
      didParseCell: (data) => {
        if (data.section === 'head') {
          if (data.column.index === 0) data.cell.styles.halign = 'center';
          else if (data.column.index === 1) data.cell.styles.halign = 'left';
          else data.cell.styles.halign = 'right';
        }
      }
    });
    
    let finalY = (doc as any).lastAutoTable.finalY + 8;
    
    // Check if we need new page for bank details
    if (isDebt && selectedClient.defaultBankAccount) {
      if (finalY > 245) {
        doc.addPage();
        finalY = 20;
      }
      
      // Draw bank details box
      doc.setDrawColor(226, 232, 240); // slate-200
      doc.setLineWidth(0.25);
      doc.setFillColor(248, 250, 252); // slate-50
      doc.roundedRect(14, finalY, 182, 29, 2.5, 2.5, 'FD');
      
      doc.setFontSize(10);
      doc.setTextColor(51, 65, 85); // slate-700
      doc.setFont('helvetica', 'bold');
      doc.text('Datos para transferencia', 20, finalY + 8);
      
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.text('Banco: ', 20, finalY + 14.5);
      doc.setFont('helvetica', 'bold');
      doc.text(`${selectedClient.defaultBankAccount.name}`, 20 + doc.getTextWidth('Banco: '), finalY + 14.5);
      
      if (selectedClient.defaultBankAccount.cbu) {
        doc.setFont('helvetica', 'normal');
        doc.text('CBU/CVU: ', 20, finalY + 19.5);
        doc.setFont('helvetica', 'bold');
        doc.text(`${selectedClient.defaultBankAccount.cbu}`, 20 + doc.getTextWidth('CBU/CVU: '), finalY + 19.5);
      }
      
      if (selectedClient.defaultBankAccount.alias) {
        doc.setFont('helvetica', 'normal');
        doc.text('Alias: ', 20, finalY + 24.5);
        doc.setFont('helvetica', 'bold');
        doc.text(`${selectedClient.defaultBankAccount.alias}`, 20 + doc.getTextWidth('Alias: '), finalY + 24.5);
      }
      
      finalY += 38;
    }
    
    if (isDebt) {
      if (finalY > 270) {
        doc.addPage();
        finalY = 20;
      }
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text('Por favor, recordá enviarnos el comprobante de transferencia una vez realizado el pago para poder imputarlo', 14, finalY);
      doc.text('correctamente en tu cuenta.', 14, finalY + 4.5);
      finalY += 12;
    }
    
    if (finalY > 270) {
      doc.addPage();
      finalY = 20;
    }
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text('¡Gracias por elegirnos y confiar en nuestro equipo!', 14, finalY);
    
    finalY += 11;
    if (finalY > 275) {
      doc.addPage();
      finalY = 20;
    }
    
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Atentamente,', 14, finalY);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(firma, 14, finalY + 5.5);
    
    doc.save(`${title.replace(/\s+/g, '_')}_${selectedClient.name.replace(/\s+/g, '_')}.pdf`);
  };

  const exportGlobalExcel = () => {
    const data = filteredAndSortedClientes.map(c => ({
      Codigo: c.code,
      Cliente: c.name,
      Etiqueta: c.professionalLabel,
      Saldo_AFavor: c.balance < 0 ? Math.abs(c.balance) : 0,
      Saldo_Deudor: c.balance > 0 ? c.balance : 0,
      Saldo_Neto: c.balance
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Saldos");
    XLSX.writeFile(wb, `Saldos_Clientes.xlsx`);
  };

  const exportGlobalPDF = () => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(`Saldos de Cuentas Corrientes`, 14, 20);
    doc.setFontSize(11);
    doc.text(`Total A Cobrar: $${listTotals.debt.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`, 14, 28);
    doc.text(`Total A Favor: $${listTotals.credit.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`, 14, 34);
    
    const tableColumn = ["Cód", "Cliente", "Etiqueta", "Saldo a Favor", "Saldo Deudor"];
    const tableRows = filteredAndSortedClientes.map(c => [
      c.code,
      c.name,
      c.professionalLabel,
      c.balance < 0 ? `$${Math.abs(c.balance).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : '-',
      c.balance > 0 ? `$${c.balance.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : '-'
    ]);
    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 40,
    });
    doc.save(`Saldos_Clientes.pdf`);
  };

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100dvh-7.5rem)] md:h-[calc(100dvh-100px)] gap-4 lg:gap-6">
      {/* Columna Izquierda: Lista de clientes */}
      <div className={`w-full lg:w-1/3 flex-col border rounded-xl bg-white shadow-sm overflow-hidden flex-1 lg:flex-none min-h-0 ${mobileShowDetail ? 'hidden lg:flex' : 'flex'}`}>
        <div className="overflow-auto flex-1 p-0">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-100 sticky top-0 z-10 shadow-sm">
              <tr>
                <th colSpan={4} className="px-3 py-3 border-b border-gray-200 bg-gray-50 text-left text-lg font-bold text-gray-800">
                  <div className="flex justify-between items-center mb-3">
                    <span>Cuentas Corrientes</span>
                    <div className="flex gap-2 text-gray-500">
                      <button onClick={exportGlobalExcel} title="Exportar a Excel" className="hover:text-green-600 transition-colors"><FileSpreadsheet size={18} /></button>
                      <button onClick={exportGlobalPDF} title="Exportar a PDF" className="hover:text-red-600 transition-colors"><FileText size={18} /></button>
                    </div>
                  </div>
                  <div className="relative w-full">
                    <input 
                      type="text" 
                      placeholder="Buscar (min 3 letras)..." 
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="w-full text-sm font-normal border-gray-300 rounded-md p-1.5 pl-8 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm"
                    />
                    <svg className="w-4 h-4 text-gray-400 absolute left-2.5 top-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>
                </th>
              </tr>
              <tr>
                <th className="px-3 py-2 text-left text-xs font-bold text-gray-700 uppercase cursor-pointer hover:bg-gray-200" onClick={() => requestSort('code')}>
                  Cód
                </th>
                <th className="px-3 py-2 text-left text-xs font-bold text-gray-700 uppercase cursor-pointer hover:bg-gray-200" onClick={() => requestSort('name')}>
                  Cliente
                </th>
                {!IS_SINGLE_USER && (
                  <th className="px-3 py-2 text-center text-xs font-bold text-gray-700 uppercase">
                    <div className="flex items-center justify-center gap-1">
                      <span className="cursor-pointer hover:bg-gray-200 px-1 rounded" onClick={() => requestSort('professionalLabel')}>Etiq</span>
                      <select 
                        value={filterLabel} 
                        onChange={e => setFilterLabel(e.target.value)}
                        className="text-[10px] border-gray-300 rounded focus:ring-indigo-500 font-normal p-0 h-4"
                      >
                        <option value="ALL">Todas</option>
                        <option value="F">F</option>
                        <option value="FJ">FJ</option>
                        <option value="JF">JF</option>
                      </select>
                    </div>
                  </th>
                )}
                <th className="px-3 py-2 text-right tabular-nums text-xs font-bold text-gray-700 uppercase cursor-pointer hover:bg-gray-200" onClick={() => requestSort('balance')}>
                  Saldo
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {isLoading ? (
                <tr><td colSpan={4} className="p-4 text-center text-gray-500">Cargando...</td></tr>
              ) : filteredAndSortedClientes.length === 0 ? (
                <tr><td colSpan={4} className="p-4 text-center text-gray-500">No hay clientes.</td></tr>
              ) : (
                filteredAndSortedClientes.map(c => (
                  <tr 
                    key={c.id} 
                    onClick={() => { setSelectedClientId(c.id); setMobileShowDetail(true); }}
                    className={`cursor-pointer hover:bg-indigo-50 active:bg-indigo-100 transition-colors ${selectedClientId === c.id ? 'bg-indigo-50 border-l-4 border-indigo-600' : 'border-l-4 border-transparent'}`}
                  >
                    <td className="px-2 sm:px-3 py-2.5 sm:py-2 text-xs sm:text-sm text-gray-500">
                      {c.code}
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 sm:py-2 text-xs sm:text-sm text-gray-900 font-medium truncate max-w-[140px] sm:max-w-[150px]" title={c.name}>
                      {c.name}
                    </td>
                    {!IS_SINGLE_USER && (
                      <td className="px-1.5 sm:px-3 py-2 text-center">
                        <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          c.professionalLabel === 'F' ? 'bg-green-200 text-green-900' : 
                          c.professionalLabel === 'FJ' ? 'bg-orange-200 text-orange-900' : 
                          'bg-blue-200 text-blue-900'
                        }`}>
                          {c.professionalLabel}
                        </span>
                      </td>
                    )}
                    <td className="px-2 sm:px-3 py-2.5 sm:py-2 text-right tabular-nums whitespace-nowrap">
                      <div className={`text-xs sm:text-sm font-bold ${c.balance > 0 ? 'text-red-700' : c.balance < 0 ? 'text-green-700' : 'text-gray-700'}`}>
                        ${Math.abs(c.balance).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="bg-gray-100 font-bold sticky bottom-0 z-10 border-t-2 border-gray-300 text-xs">
              <tr>
                <td colSpan={3} className="px-3 py-1 text-right tabular-nums text-red-800">A Cobrar</td>
                <td className="px-3 py-1 text-right tabular-nums text-red-900">${listTotals.debt.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
              </tr>
              <tr>
                <td colSpan={3} className="px-3 py-1 text-right tabular-nums text-green-800">Saldos a Favor</td>
                <td className="px-3 py-1 text-right tabular-nums text-green-900">${listTotals.credit.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
              </tr>
              <tr>
                <td colSpan={3} className="px-3 py-1.5 text-right tabular-nums text-gray-800 border-t border-gray-300">Total Neto</td>
                <td className={`px-3 py-1.5 text-right tabular-nums border-t border-gray-300 ${listTotals.total > 0 ? 'text-red-900' : listTotals.total < 0 ? 'text-green-900' : 'text-gray-900'}`}>
                  ${Math.abs(listTotals.total).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Columna Derecha: Detalle de la cuenta corriente */}
      <div className={`w-full lg:w-2/3 flex-col border rounded-xl bg-white shadow-sm overflow-hidden relative flex-1 lg:flex-none min-h-0 ${mobileShowDetail ? 'flex' : 'hidden lg:flex'}`}>
        {selectedClient ? (
          <>
            <div className="p-3.5 sm:p-6 border-b bg-gray-50 flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3 shrink-0">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  className="lg:hidden inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 mb-2 -ml-1 px-1 py-0.5"
                >
                  ← Volver a la lista
                </button>
                <h2 className="text-lg sm:text-2xl font-bold text-gray-900 truncate">{selectedClient.name}</h2>
                <p className="text-xs sm:text-sm text-gray-700 mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                  <span>Sin aplicar: <span className="font-semibold text-green-700 tabular-nums">${selectedClient.unappliedPayments.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span></span>
                  <span className="hidden sm:inline">|</span>
                  <span>Impagos: <span className="font-semibold text-red-700 tabular-nums">${selectedClient.unpaidCharges.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span></span>
                </p>
              </div>
              <div className="sm:text-right tabular-nums flex flex-col sm:items-end gap-2">
                <div className={`text-xl sm:text-3xl font-black ${selectedClient.balance > 0 ? 'text-red-700' : selectedClient.balance < 0 ? 'text-green-700' : 'text-gray-900'}`}>
                  Saldo: ${selectedClient.balance.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                </div>
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
                  <div className="flex items-center gap-3 text-gray-500">
                    <button onClick={() => setIsNotesModalOpen(true)} title="Seguimiento (Notas)" className="p-1.5 hover:text-blue-600 transition-colors bg-white rounded-md border border-gray-200"><MessageSquare size={17} /></button>
                    <button onClick={exportClientExcel} title="Descargar en Excel" className="p-1.5 hover:text-green-600 transition-colors bg-white rounded-md border border-gray-200"><FileSpreadsheet size={17} /></button>
                    <button onClick={exportClientPDF} title="Descargar en PDF" className="p-1.5 hover:text-red-600 transition-colors bg-white rounded-md border border-gray-200"><FileText size={17} /></button>
                    <button onClick={handleSendEmail} title="Enviar por Email" className="p-1.5 hover:text-indigo-600 transition-colors text-indigo-500 bg-white rounded-md border border-gray-200"><Send size={17} /></button>
                  </div>
                  <div className="inline-flex bg-gray-200 p-1 rounded-md">
                    <button 
                      onClick={() => setViewMode('ALL')}
                      className={`px-2.5 sm:px-3 py-1 text-xs font-bold rounded ${viewMode === 'ALL' ? 'bg-white shadow text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}
                    >
                      Todos
                    </button>
                    <button 
                      onClick={() => setViewMode('PENDING')}
                      className={`px-2.5 sm:px-3 py-1 text-xs font-bold rounded whitespace-nowrap ${viewMode === 'PENDING' ? 'bg-white shadow text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}
                    >
                      Composición
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden overflow-y-auto flex-1 divide-y divide-gray-100 bg-gray-50/40 p-2 space-y-2">
              {(() => {
                const displayedTransactions = selectedClient.transactions.filter(tx => {
                  if (viewMode === 'ALL') return true;
                  const applied = getAppliedAmount(tx);
                  return applied < tx.amount;
                });

                if (displayedTransactions.length === 0) {
                  return <div className="p-8 text-center text-sm text-gray-500">No hay movimientos pendientes.</div>;
                }

                return displayedTransactions.map(tx => {
                  const applied = getAppliedAmount(tx);
                  const isFullyApplied = applied >= tx.amount;
                  const isCharge = tx.type === 'CHARGE';
                  const isOverdue = isCharge && !isFullyApplied && ((tx.dueDate && new Date(tx.dueDate) < new Date()) || (!tx.dueDate && new Date(tx.date) < new Date()));
                  const displayAmt = viewMode === 'PENDING' ? tx.amount - applied : tx.amount;
                  const isAppliedByNC = isCharge && isFullyApplied && tx.paymentsApplied?.some(app => app.payment?.description?.includes('NC -') || app.payment?.description?.includes('Anula Comprobantes'));

                  return (
                    <div
                      key={tx.id}
                      className={`rounded-lg border p-3 shadow-xs transition-colors ${selectedChargeIds.has(tx.id) ? 'bg-indigo-50 border-indigo-300' : 'bg-white border-gray-200'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          {isCharge && !isFullyApplied && (
                            <input
                              type="checkbox"
                              checked={selectedChargeIds.has(tx.id)}
                              onChange={() => toggleChargeSelection(tx.id)}
                              className="mt-0.5 w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                              <span className="font-semibold text-gray-700">{new Date(tx.date).toLocaleDateString('es-AR')}</span>
                              {tx.receiptNumber && (
                                <span className="font-mono bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded text-[10px]">
                                  {tx.receiptNumber}
                                </span>
                              )}
                              {isCharge && (
                                <span className={isOverdue ? 'text-red-600 font-semibold' : 'text-gray-500'}>
                                  Vto: {new Date(tx.dueDate || tx.date).toLocaleDateString('es-AR')}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-medium text-gray-900 mt-1 break-words">{tx.description}</p>
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className={`text-sm font-bold ${isCharge ? 'text-red-700' : 'text-green-700'}`}>
                            {isCharge ? '' : '-'}${displayAmt.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </div>
                          {viewMode === 'ALL' && (
                            <div className={`text-[11px] font-semibold ${tx.runningBalance > 0 ? 'text-red-600' : tx.runningBalance < 0 ? 'text-green-600' : 'text-gray-500'}`}>
                              Saldo: ${tx.runningBalance.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-gray-100">
                        <div>
                          {isCharge ? (
                            isFullyApplied ? (
                              <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${isAppliedByNC ? 'bg-blue-100 text-blue-800' : 'bg-green-100 text-green-800'}`}>
                                {isAppliedByNC ? 'Aplicado' : 'Pagado'}
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800 tabular-nums">
                                Debe ${(tx.amount - applied).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                              </span>
                            )
                          ) : (
                            isFullyApplied ? (
                              <span className="inline-flex rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-800">Aplicado</span>
                            ) : (
                              <span className="inline-flex rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">Sin aplicar</span>
                            )
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {isCharge && !isFullyApplied && (
                            <button
                              onClick={() => handleOpenQuickCollect(tx.id)}
                              className="inline-flex items-center justify-center bg-indigo-600 active:bg-indigo-700 text-white rounded-md px-3 py-1.5 text-xs font-bold shadow-sm"
                            >
                              $ Cobrar
                            </button>
                          )}
                          {!isCharge && !isFullyApplied && (
                            <button
                              onClick={() => openApplyModal(tx)}
                              className="inline-flex rounded-md bg-indigo-100 active:bg-indigo-200 px-2.5 py-1.5 text-xs font-bold text-indigo-800"
                            >
                              Aplicar
                            </button>
                          )}
                          {!isCharge && !tx.description?.startsWith('NC -') && (
                            <button
                              onClick={() => printReceiptPDF(tx)}
                              className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white text-gray-700 px-2.5 py-1.5 text-xs font-semibold shadow-sm"
                            >
                              <Printer size={13} /> Recibo
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="hidden md:block overflow-auto flex-1 p-0">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-100 sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-3 w-8"></th>
                    <th className="px-3 py-3 text-left text-xs font-bold text-gray-700 uppercase">Fecha</th>
                    <th className="px-3 py-3 text-left text-xs font-bold text-gray-700 uppercase">Vto.</th>
                    <th className="px-3 py-3 text-left text-xs font-bold text-gray-700 uppercase whitespace-nowrap">Cbte.</th>
                    <th className="px-3 py-3 text-left text-xs font-bold text-gray-700 uppercase">Detalle</th>
                    <th className="px-3 py-3 text-right tabular-nums text-xs font-bold text-gray-700 uppercase">Debe</th>
                    <th className="px-3 py-3 text-right tabular-nums text-xs font-bold text-gray-700 uppercase">Haber</th>
                    <th className="px-3 py-3 text-right tabular-nums text-xs font-bold text-gray-700 uppercase">Saldo</th>
                    <th className="px-3 py-3 text-center text-xs font-bold text-gray-700 uppercase">Estado</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-100">
                  {(() => {
                    const displayedTransactions = selectedClient.transactions.filter(tx => {
                      if (viewMode === 'ALL') return true;
                      const applied = getAppliedAmount(tx);
                      return applied < tx.amount; // Only keep pending ones
                    });

                    if (displayedTransactions.length === 0) {
                      return <tr><td colSpan={9} className="p-8 text-center text-gray-500">No hay movimientos pendientes.</td></tr>;
                    }

                    return displayedTransactions.map(tx => {
                      const applied = getAppliedAmount(tx);
                      const isFullyApplied = applied >= tx.amount;
                      const isCharge = tx.type === 'CHARGE';
                      
                      return (
                        <tr key={tx.id} className={`hover:bg-gray-50 ${selectedChargeIds.has(tx.id) ? 'bg-indigo-50' : ''}`}>
                          <td className="px-3 py-3 whitespace-nowrap text-center">
                            {isCharge && !isFullyApplied && (
                              <input 
                                type="checkbox"
                                checked={selectedChargeIds.has(tx.id)}
                                onChange={() => toggleChargeSelection(tx.id)}
                                className="w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500 cursor-pointer"
                              />
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-700">
                            {new Date(tx.date).toLocaleDateString('es-AR')}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm font-semibold">
                            {isCharge ? (
                              <span className={((tx.dueDate && new Date(tx.dueDate) < new Date()) || (!tx.dueDate && new Date(tx.date) < new Date())) && !isFullyApplied ? 'text-red-600' : 'text-gray-700'}>
                                {new Date(tx.dueDate || tx.date).toLocaleDateString('es-AR')}
                              </span>
                            ) : '-'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-xs font-mono text-gray-600">
                            {tx.receiptNumber || '-'}
                          </td>
                          <td className="px-3 py-3 text-sm text-gray-900">
                            {tx.description}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-sm font-semibold text-red-700 whitespace-nowrap">
                            {isCharge ? `$${(viewMode === 'PENDING' ? tx.amount - applied : tx.amount).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : ''}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-sm font-semibold text-green-700 whitespace-nowrap">
                            {tx.type === 'PAYMENT' ? `$${(viewMode === 'PENDING' ? tx.amount - applied : tx.amount).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : ''}
                          </td>
                          <td className={`px-3 py-3 text-right tabular-nums text-sm font-bold whitespace-nowrap ${tx.runningBalance > 0 ? 'text-red-700' : tx.runningBalance < 0 ? 'text-green-700' : 'text-gray-700'}`}>
                            {viewMode === 'PENDING' ? '-' : `$${tx.runningBalance.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`}
                          </td>
                          <td className="px-3 py-3 text-center text-sm whitespace-nowrap space-y-1">
                            {isCharge ? (
                              isFullyApplied ? (
                                (() => {
                                  // Revisar si algún pago aplicado es NC
                                  const isAppliedByNC = tx.paymentsApplied?.some(app => app.payment?.description?.includes('NC -') || app.payment?.description?.includes('Anula Comprobantes'));
                                  if (isAppliedByNC) {
                                    return <span className="inline-flex rounded-full bg-blue-100 px-2 py-1 text-xs font-bold text-blue-800">Aplicado</span>;
                                  }
                                  return <span className="inline-flex rounded-full bg-green-100 px-2 py-1 text-xs font-bold text-green-800">Pagado</span>;
                                })()
                              ) : (
                                <div className="flex flex-col items-center gap-1">
                                  {viewMode === 'ALL' && (
                                    <span className="inline-flex rounded-full bg-red-100 px-2 py-1 text-[10px] font-bold text-red-800">
                                      Debe ${ (tx.amount - applied).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) }
                                    </span>
                                  )}
                                  <button 
                                    onClick={() => handleOpenQuickCollect(tx.id)}
                                    title="Cobrar Ahora"
                                    className="inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-700 text-white rounded px-2 py-0.5 text-[10px] font-bold shadow-sm transition-colors"
                                  >
                                    $ Cobrar
                                  </button>
                                </div>
                              )
                            ) : (
                              <div className="flex items-center justify-center gap-1.5">
                                {isFullyApplied ? (
                                  <span className="inline-flex rounded-full bg-gray-200 px-2 py-1 text-xs font-bold text-gray-800">Aplicado</span>
                                ) : (
                                  <button 
                                    onClick={() => openApplyModal(tx)}
                                    className="inline-flex rounded bg-indigo-100 hover:bg-indigo-200 px-2 py-1 text-[10px] font-bold text-indigo-800 transition-colors"
                                  >
                                    Aplicar Pago
                                  </button>
                                )}
                                {!tx.description?.startsWith('NC -') && (
                                  <button
                                    onClick={() => printReceiptPDF(tx)}
                                    title="Descargar / Imprimir Recibo PDF"
                                    className="inline-flex items-center gap-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-gray-700 hover:text-indigo-600 px-2 py-1 text-[10px] font-semibold shadow-sm transition-colors"
                                  >
                                    <Printer size={12} /> Recibo
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-gray-500 flex-col">
            <svg className="w-16 h-16 mb-4 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
            Seleccioná un cliente de la lista para ver su estado de cuenta
          </div>
        )}

        {/* Modal Aplicar Pago */}
        {applyingPayment && (
          <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50 p-3">
            <div className="bg-white rounded-xl shadow-lg p-5 sm:p-6 w-full max-w-[450px] max-h-[90dvh] overflow-y-auto">
              <h3 className="text-xl font-bold mb-4 text-gray-900">Aplicar Saldo a Favor</h3>
              <p className="text-sm text-gray-700 mb-4">
                Saldo Disponible: <strong>${(applyingPayment.amount - getAppliedAmount(applyingPayment)).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</strong>
              </p>
              
              <form onSubmit={handleApplySubmit} className="space-y-4">
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-gray-700 mb-1">Seleccionar Comprobantes a Cancelar</label>
                  <div className="max-h-56 overflow-y-auto border border-gray-300 rounded-md p-2 space-y-1 bg-gray-50">
                    {selectedClient?.transactions
                      .filter(t => t.type === 'CHARGE' && getAppliedAmount(t) < t.amount)
                      .map(t => (
                        <label key={t.id} className={`flex items-start gap-3 p-2 rounded cursor-pointer border transition-colors ${selectedChargeIds.has(t.id) ? 'bg-indigo-50 border-indigo-200' : 'bg-white border-transparent hover:border-gray-200'}`}>
                          <input 
                            type="checkbox" 
                            checked={selectedChargeIds.has(t.id)}
                            onChange={() => toggleChargeSelection(t.id)}
                            className="mt-1 w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500"
                          />
                          <div className="text-sm flex-1">
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-gray-900">{new Date(t.date).toLocaleDateString('es-AR')}</span>
                              <span className="text-red-600 font-bold">Debe: ${(t.amount - getAppliedAmount(t)).toLocaleString('es-AR', {minimumFractionDigits: 2})}</span>
                            </div>
                            <div className="text-gray-500 text-xs mt-0.5">{t.description || 'Cargo'}</div>
                          </div>
                        </label>
                      ))
                    }
                    {selectedClient?.transactions.filter(t => t.type === 'CHARGE' && getAppliedAmount(t) < t.amount).length === 0 && (
                      <p className="text-sm text-gray-500 text-center py-4">No hay comprobantes adeudados.</p>
                    )}
                  </div>
                  {selectedChargeIds.size > 0 && (
                    <p className="text-sm text-indigo-700 bg-indigo-50 p-2 rounded border border-indigo-100 font-medium mt-2">
                      Se aplicará el saldo secuencialmente a los {selectedChargeIds.size} comprobantes seleccionados (hasta cubrir el saldo disponible).
                    </p>
                  )}
                </div>
                
                <div className="flex justify-end gap-3 mt-6">
                  <button 
                    type="button" 
                    onClick={() => setApplyingPayment(null)}
                    className="px-4 py-2 text-sm font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-md"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit"
                    className="px-4 py-2 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md"
                  >
                    {isSubmittingApply ? 'Procesando...' : (selectedChargeIds.size > 0 ? 'Aplicar a Seleccionados' : 'Confirmar Aplicación')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {/* Floating Bulk Collect Button */}
        {selectedChargeIds.size > 0 && selectedClient && (
          <div className="fixed md:absolute bottom-20 md:bottom-auto md:top-4 left-1/2 -translate-x-1/2 bg-indigo-600 text-white px-4 sm:px-6 py-2.5 sm:py-3 rounded-2xl sm:rounded-full shadow-xl flex flex-wrap items-center justify-center gap-2 sm:gap-4 z-30 w-[calc(100vw-1.5rem)] max-w-lg md:w-auto">
            <span className="font-bold text-xs sm:text-sm flex items-center gap-1.5">
              {selectedChargeIds.size} sel.
              <span className="bg-indigo-800 text-indigo-100 px-2 py-0.5 rounded text-xs whitespace-nowrap tabular-nums">
                ${Array.from(selectedChargeIds).reduce((sum, id) => {
                  const charge = selectedClient.transactions.find(tx => tx.id === id);
                  return sum + (charge ? charge.amount - getAppliedAmount(charge) : 0);
                }, 0).toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
              </span>
            </span>
            <button 
              onClick={() => handleOpenQuickCollect()}
              className="bg-white text-indigo-700 hover:bg-indigo-50 px-3 sm:px-4 py-1.5 rounded-full font-black text-xs sm:text-sm transition-colors whitespace-nowrap"
            >
              $ Cobrar
            </button>
            <button 
              onClick={() => setSelectedChargeIds(new Set())}
              className="text-indigo-200 hover:text-white font-bold px-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* Modal Quick Collect */}
        {isNotesModalOpen && selectedClient && (
          <ClientNotesModal 
            client={selectedClient} 
            onClose={() => setIsNotesModalOpen(false)} 
          />
        )}

        {isQuickCollectOpen && selectedClient && (
          <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50 p-3">
            <div className="bg-white rounded-xl shadow-lg p-5 sm:p-6 w-full max-w-[500px] max-h-[90dvh] overflow-y-auto">
              <h3 className="text-xl font-bold mb-4 text-gray-900">Cobro Múltiple</h3>
              <p className="text-sm text-gray-700 mb-4">
                Estás por registrar un cobro por <strong>{selectedChargeIds.size} comprobante(s)</strong>.
              </p>
              <form onSubmit={handleQuickCollectSubmit} className="space-y-4">
                
                <div className="max-h-[50vh] overflow-y-auto pr-2 space-y-4">
                  {qcPayments.map((payment, index) => (
                    <div key={payment.id} className="p-4 border border-gray-200 rounded-lg bg-gray-50 relative shadow-sm">
                      {qcPayments.length > 1 && (
                        <button type="button" onClick={() => setQcPayments(qcPayments.filter(p => p.id !== payment.id))} className="absolute top-2 right-2 text-red-500 font-bold hover:text-red-700 text-sm">✕</button>
                      )}
                      
                      <div className="grid grid-cols-2 gap-4 mb-3 mt-2">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">Monto a Cobrar ($)</label>
                          <input 
                            type="number" min="0.01" step="0.01" required
                            value={payment.amount}
                            onChange={e => {
                               const newP = [...qcPayments];
                               newP[index].amount = e.target.value;
                               setQcPayments(newP);
                            }}
                            className="w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm font-semibold focus:border-indigo-500 focus:ring-indigo-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">Medio de Pago</label>
                          <select 
                            required 
                            value={payment.account}
                            onChange={e => {
                               const newP = [...qcPayments];
                               newP[index].account = e.target.value;
                               setQcPayments(newP);
                            }}
                            className="w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                          >
                            <option value="CAJA">Caja Efectivo</option>
                            {process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI' ? (
                              <option value="BANCO CORI">Banco Cori</option>
                            ) : (
                              <>
                                <option value="CAJA IVA">Caja IVA</option>
                                <option value="BANCOS FEDE">Banco Fede</option>
                                <option value="BANCOS JUANMA">Banco JuanMa</option>
                              </>
                            )}
                            <option value="CHEQUES">Cheques de Terceros</option>
                          </select>
                        </div>
                      </div>

                      {payment.account === 'CHEQUES' && (
                        <div className="p-3 bg-yellow-50 rounded-md border border-yellow-200 space-y-3 mb-3">
                          <h4 className="text-xs font-bold text-yellow-800">Detalles del Cheque</h4>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[10px] font-bold text-gray-700 uppercase tracking-wide">Banco</label>
                              <input type="text" required value={payment.checkDetails.bank} onChange={e => { const newP = [...qcPayments]; newP[index].checkDetails.bank = e.target.value; setQcPayments(newP); }} className="w-full text-sm border rounded p-1" />
                            </div>
                            <div>
                              <div className="flex justify-between items-center"><label className="block text-[10px] font-bold text-gray-700 uppercase tracking-wide">Número</label><label className="flex items-center space-x-1 cursor-pointer"><input type="checkbox" checked={payment.checkDetails.isEcheq} onChange={e => { const newP = [...qcPayments]; newP[index].checkDetails.isEcheq = e.target.checked; setQcPayments(newP); }} className="rounded border-gray-300 text-indigo-600 w-3 h-3" /><span className="text-[10px] font-bold text-blue-800">Echeq</span></label></div>
                              <input type="text" required value={payment.checkDetails.number} onChange={e => { const newP = [...qcPayments]; newP[index].checkDetails.number = e.target.value; setQcPayments(newP); }} className="w-full text-sm border rounded p-1" />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-700 uppercase tracking-wide">F. Emisión</label>
                              <input type="date" required value={payment.checkDetails.issueDate} onChange={e => { const newP = [...qcPayments]; newP[index].checkDetails.issueDate = e.target.value; setQcPayments(newP); }} className="w-full text-sm border rounded p-1" />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-700 uppercase tracking-wide">F. Cobro</label>
                              <input type="date" required value={payment.checkDetails.dueDate} onChange={e => { const newP = [...qcPayments]; newP[index].checkDetails.dueDate = e.target.value; setQcPayments(newP); }} className="w-full text-sm border rounded p-1" />
                            </div>
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">Descripción / Detalle (Opcional)</label>
                        <input 
                          type="text" 
                          value={payment.description}
                          onChange={e => {
                             const newP = [...qcPayments];
                             newP[index].description = e.target.value;
                             setQcPayments(newP);
                          }}
                          placeholder="Ej: Cobro parcial..."
                          className="w-full rounded-md border border-gray-300 p-2 shadow-sm text-sm focus:border-indigo-500 focus:ring-indigo-500"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between items-center mt-2 px-2">
                  <button type="button" className="text-sm font-bold text-indigo-600 hover:text-indigo-800 flex items-center" onClick={() => setQcPayments([...qcPayments, { id: Date.now(), amount: '', account: 'CAJA', description: '', checkDetails: { bank: '', number: '', issueDate: new Date().toISOString().split('T')[0], dueDate: new Date().toISOString().split('T')[0], isEcheq: false } }])}>
                    <span className="text-lg mr-1 leading-none">+</span> Agregar pago
                  </button>
                  <div className="text-right">
                    <span className="text-xs text-gray-500 uppercase tracking-wide">Total a cobrar: </span>
                    <span className="font-bold text-lg text-gray-900 ml-2">${qcPayments.reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0).toLocaleString('es-AR', {minimumFractionDigits: 2})}</span>
                  </div>
                </div>

                <div className="flex justify-end gap-3 mt-6 pt-4 border-t">
                  <button 
                    type="button" 
                    onClick={() => setIsQuickCollectOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit" 
                    disabled={isSubmittingQC}
                    className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isSubmittingQC ? 'Procesando...' : 'Confirmar Cobro y Aplicar'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
