"use client";

import { useState, useEffect, useMemo } from 'react';
import { Pencil, Trash2 } from 'lucide-react';

type Client = {
  id: string;
  code: string;
  name: string;
  email: string;
  professionalLabel: string;
  currentFee: number;
  cuit: string | null;
  fiscalCondition: string | null;
  cellphone: string | null;
  address: string | null;
  contact: string | null;
  isActive: boolean;
  hasAbono: boolean;
  wantsPdfAttachment: boolean;
  defaultBillingProfile: string;
  defaultBankAccountId: string | null;
  assignedCollaborator: string | null;
};

const initialForm = {
  id: '',
  code: '',
  name: '',
  email: '',
  address: '',
  cuit: '',
  cellphone: '',
  contact: '',
  fiscalCondition: '',
  professionalLabel: 'F',
  defaultBillingProfile: 'NO_FISCAL',
  defaultBankAccountId: '',
  currentFee: 0,
  isActive: true,
  hasAbono: true,
  wantsPdfAttachment: false,
  assignedCollaborator: '',
};

const getCollabColor = (name: string) => {
  const explicitColors: Record<string, string> = {
    'Sin asignar': 'bg-gray-100 text-gray-500 border-gray-200',
    'Fede': 'bg-cyan-100 text-cyan-800 border-cyan-200',
    'Juanma': 'bg-amber-100 text-amber-800 border-amber-200', // yellow-orange
    'Luichi': 'bg-emerald-100 text-emerald-800 border-emerald-200', // distinct green from Juanma
    'Alma': 'bg-rose-100 text-rose-800 border-rose-200',
    'Lucho': 'bg-lime-100 text-lime-800 border-lime-200',
    'Juli': 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200', // pink-purple
    'Noe': 'bg-blue-100 text-blue-800 border-blue-200', // distinct blue from Juli's fuchsia
    'Melisa': 'bg-pink-100 text-pink-800 border-pink-200',
    'Belen': 'bg-teal-100 text-teal-800 border-teal-200',
    'Pauli': 'bg-orange-100 text-orange-800 border-orange-200',
  };
  
  if (!name) return explicitColors['Sin asignar'];
  if (explicitColors[name]) return explicitColors[name];

  const colors = [
    'bg-emerald-100 text-emerald-800 border-emerald-200',
    'bg-sky-100 text-sky-800 border-sky-200',
    'bg-violet-100 text-violet-800 border-violet-200',
    'bg-red-100 text-red-800 border-red-200',
    'bg-yellow-100 text-yellow-800 border-yellow-200',
    'bg-blue-100 text-blue-800 border-blue-200'
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
};

const IS_SINGLE_USER = process.env.NEXT_PUBLIC_SINGLE_USER_MODE === 'true';

const IS_CORI = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI';

export default function ClientesPage() {
  const [isJuanma, setIsJuanma] = useState(false);
  
  useEffect(() => {
    const info = document.getElementById('user-info');
    if (info) {
      try { 
        const isJ = JSON.parse(info.innerText).isJuanma;
        setIsJuanma(isJ); 
        if (isJ) {
          setFormData(prev => ({...prev, professionalLabel: 'FJ'}));
          }
      } catch(e){}
    }
  }, []);

  const [clientes, setClientes] = useState<Client[]>([]);
  const [bancos, setBancos] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<'clientes' | 'asignaciones'>('clientes');
  const [sortConfig, setSortConfig] = useState<{ key: keyof Client, direction: 'asc' | 'desc' } | null>({ key: 'code', direction: 'asc' });
  const [filterLabel, setFilterLabel] = useState<string>('ALL');
  const [filterBillingProfile, setFilterBillingProfile] = useState<string>('ALL');
  const [filterCollaborator, setFilterCollaborator] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [formData, setFormData] = useState(initialForm);

  const collaboratorOptions = useMemo(() => {
    const list = ["Fede", "Juanma"];
    const empNames = employees
      .filter(e => e.name.toLowerCase() !== 'gessi')
      .map(e => e.name);
    return [...list, ...empNames];
  }, [employees]);

  const fetchClientes = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/clientes');
      const data = await res.json();
      setClientes(data);
      const resB = await fetch('/api/bancos');
      if (resB.ok) setBancos(await resB.json());
      const resE = await fetch('/api/empleados');
      if (resE.ok) setEmployees(await resE.json());
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchClientes();
  }, []);

  useEffect(() => {
    if (!isEditing && clientes.length > 0) {
      const nums = clientes
        .map(c => parseInt(c.code, 10))
        .filter(n => !isNaN(n))
        .sort((a,b) => a - b);
      
      let maxNormal = 0;
      if (nums.length > 0) {
        maxNormal = nums[0];
        for (let i = 1; i < nums.length; i++) {
          if (nums[i] - nums[i-1] > 100) {
            break; // Stop if there is a massive gap (e.g., jump to 999 or 2912)
          }
          maxNormal = nums[i];
        }
      }
      setFormData(prev => ({ ...prev, code: (maxNormal + 1).toString() }));
    }
  }, [clientes, isEditing]);

  const filteredAndSortedClientes = useMemo(() => {
    let result = [...clientes];
    
    if (filterLabel !== 'ALL') {
      if (filterLabel === 'FJ_JF') {
        result = result.filter(c => c.professionalLabel === 'FJ' || c.professionalLabel === 'JF');
      } else {
        result = result.filter(c => c.professionalLabel === filterLabel);
      }
    }

    if (filterBillingProfile !== 'ALL') {
      result = result.filter(c => c.defaultBillingProfile === filterBillingProfile);
    }

    if (filterCollaborator !== 'ALL') {
      if (filterCollaborator === 'Sin asignar') {
        result = result.filter(c => c.hasAbono && (!c.assignedCollaborator || c.assignedCollaborator.trim() === ''));
      } else {
        result = result.filter(c => c.hasAbono && c.assignedCollaborator === filterCollaborator);
      }
    }

    if (searchTerm && searchTerm.length >= 3) {
      const lowerSearch = searchTerm.toLowerCase();
      result = result.filter(c => 
        (c.name?.toLowerCase().includes(lowerSearch) || false) || 
        (c.code?.toLowerCase().includes(lowerSearch) || false) ||
        (c.email?.toLowerCase().includes(lowerSearch) || false) ||
        (c.cuit?.toLowerCase().includes(lowerSearch) || false)
      );
    }

    if (sortConfig !== null) {
      result.sort((a, b) => {
        let aValue: any = a[sortConfig.key];
        let bValue: any = b[sortConfig.key];
        
        if (sortConfig.key === 'code' || sortConfig.key === 'currentFee') {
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
  }, [clientes, sortConfig, filterLabel, filterBillingProfile, filterCollaborator, searchTerm]);

  const summaryData = useMemo(() => {
    let result = [...clientes];
    if (filterLabel !== 'ALL') {
      if (filterLabel === 'FJ_JF') {
        result = result.filter(c => c.professionalLabel === 'FJ' || c.professionalLabel === 'JF');
      } else {
        result = result.filter(c => c.professionalLabel === filterLabel);
      }
    }
    if (filterBillingProfile !== 'ALL') {
      result = result.filter(c => c.defaultBillingProfile === filterBillingProfile);
    }
    if (searchTerm && searchTerm.length >= 3) {
      const lowerSearch = searchTerm.toLowerCase();
      result = result.filter(c => 
        (c.name?.toLowerCase().includes(lowerSearch) || false) || 
        (c.code?.toLowerCase().includes(lowerSearch) || false)
      );
    }
    return result.filter(c => c.hasAbono);
  }, [clientes, filterLabel, filterBillingProfile, searchTerm]);

  const requestSort = (key: keyof Client) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!IS_SINGLE_USER && formData.hasAbono && !formData.assignedCollaborator) {
      alert("Al estar activada la opción 'Abono Mensual', debe asignarse un Colaborador Responsable.");
      return;
    }

    const method = isEditing ? 'PUT' : 'POST';
    const url = isEditing ? `/api/clientes/${formData.id}` : '/api/clientes';

    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (res.ok) {
        setFormData(initialForm);
        setIsEditing(false);
        fetchClientes();
      } else {
        const errorData = await res.json();
        alert(errorData.error || 'Error al guardar el cliente');
      }
    } catch (error) {
      console.error(error);
    }
  };

  const handleEdit = (c: Client) => {
    setFormData({
      id: c.id,
      code: c.code || '',
      name: c.name || '',
      email: c.email || '',
      address: c.address || '',
      cuit: c.cuit || '',
      cellphone: c.cellphone || '',
      contact: c.contact || '',
      fiscalCondition: c.fiscalCondition || '',
      professionalLabel: c.professionalLabel,
      defaultBillingProfile: c.defaultBillingProfile || 'NO_FISCAL',
      defaultBankAccountId: c.defaultBankAccountId || '',
      currentFee: c.currentFee,
      isActive: c.isActive,
      hasAbono: c.hasAbono,
      wantsPdfAttachment: c.wantsPdfAttachment ?? false,
      assignedCollaborator: c.assignedCollaborator || '',
    });
    setIsEditing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Seguro que deseas eliminar este cliente? Solo es posible si no tiene movimientos.')) return;
    
    try {
      const res = await fetch(`/api/clientes/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchClientes();
      } else {
        const err = await res.json();
        alert(err.error);
      }
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Gestión de Clientes</h1>
      </div>

      <div className="grid grid-cols-1 gap-5 md:gap-8 md:grid-cols-3">
        {/* Formulario */}
        <div className="col-span-1 rounded-xl border bg-white p-4 sm:p-6 shadow-sm h-fit md:sticky md:top-6 md:max-h-[calc(100vh-40px)] md:overflow-y-auto">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-semibold">{isEditing ? 'Editar Cliente' : 'Nuevo Cliente'}</h2>
            {isEditing && (
              <button type="button" onClick={() => { setIsEditing(false); setFormData(initialForm); }} className="text-sm text-gray-500 hover:text-gray-700">
                Cancelar Edición
              </button>
            )}
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-2">
              <div className="flex items-center gap-2">
                <input type="checkbox" id="isActive" checked={formData.isActive} onChange={e => setFormData({...formData, isActive: e.target.checked})} className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                <label htmlFor="isActive" className="text-sm font-medium text-gray-700">Cliente Activo</label>
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="hasAbono" checked={formData.hasAbono} onChange={e => setFormData({...formData, hasAbono: e.target.checked})} className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                <label htmlFor="hasAbono" className="text-sm font-medium text-gray-700">Incluir en Abono Mensual</label>
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" id="wantsPdfAttachment" checked={formData.wantsPdfAttachment} onChange={e => setFormData({...formData, wantsPdfAttachment: e.target.checked})} className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                <label htmlFor="wantsPdfAttachment" className="text-sm font-medium text-gray-700">Adjuntar PDF de Abono</label>
              </div>
            </div>

            {!IS_SINGLE_USER && formData.hasAbono && (
              <div>
                <label className="block text-sm font-medium text-indigo-700">Colaborador Responsable *</label>
                <select 
                  required
                  value={formData.assignedCollaborator || ''}
                  onChange={e => setFormData({...formData, assignedCollaborator: e.target.value})}
                  className="mt-1 block w-full rounded-md border border-indigo-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 bg-indigo-50"
                >
                  <option value="">-- Seleccionar Colaborador --</option>
                  {collaboratorOptions.map((name, idx) => (
                    <option key={idx} value={name}>{name}</option>
                  ))}
                </select>
              </div>
            )}
            
            <div>
              <label className="block text-sm font-medium text-gray-700">Código *</label>
              <input type="text" required value={formData.code} onChange={e => setFormData({...formData, code: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Nombre *</label>
              <input type="text" required value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Email(s) * <span className="text-xs text-gray-400 font-normal">(separa varios con coma)</span></label>
              <input 
                type="email" 
                multiple 
                required 
                placeholder="ejemplo@correo.com, otro@correo.com"
                value={formData.email} 
                onChange={e => setFormData({...formData, email: e.target.value})} 
                className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" 
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {!IS_SINGLE_USER && (
                <div>
                  <label className="block text-sm font-medium text-gray-700">Etiqueta</label>
                  <select value={formData.professionalLabel} onChange={e => setFormData({...formData, professionalLabel: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500">
                    <option value="F">F</option>
                    <option value="FJ">FJ</option>
                    <option value="JF">JF</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700">Perfil Fac.</label>
                <select value={formData.defaultBillingProfile} onChange={e => setFormData({...formData, defaultBillingProfile: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500">
                  <option value="NO_FISCAL">No Fiscal</option>
                  {!IS_CORI && <option value="FEDE_RI">Fede RI (+21%)</option>}
                    <option value="JUANMA_MONO">{IS_CORI ? 'Monotributo' : 'JuanMa Mono'}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Abono Neto($)</label>
                <input type="number" min="0" step="0.01" value={formData.currentFee} onChange={e => setFormData({...formData, currentFee: parseFloat(e.target.value)})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500" />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Cuenta de Cobro Predeterminada <span className="text-xs text-gray-400 font-normal">(solo para Perfil No Fiscal)</span></label>
              <select 
                value={formData.defaultBankAccountId || ''} 
                onChange={e => setFormData({...formData, defaultBankAccountId: e.target.value})} 
                className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              >
                <option value="">-- Sin cuenta predeterminada --</option>
                {bancos.map(b => (
                  <option key={b.id} value={b.id}>{b.name} ({b.owner})</option>
                ))}
              </select>
            </div>
            {/* Opcionales */}
            <details className="text-sm text-gray-800" open={isEditing}>
              <summary className="cursor-pointer font-medium text-indigo-600">Más opciones (Opcional)</summary>
              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700">Dirección</label>
                  <input type="text" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700">CUIT</label>
                  <input type="text" value={formData.cuit} onChange={e => setFormData({...formData, cuit: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700">Condición Fiscal</label>
                  <input type="text" value={formData.fiscalCondition} onChange={e => setFormData({...formData, fiscalCondition: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700">Celular</label>
                  <input type="text" value={formData.cellphone} onChange={e => setFormData({...formData, cellphone: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700">Persona de Contacto</label>
                  <input type="text" value={formData.contact} onChange={e => setFormData({...formData, contact: e.target.value})} className="mt-1 block w-full rounded-md border border-gray-300 p-2 shadow-sm" />
                </div>
              </div>
            </details>
            <button type="submit" className="w-full rounded-md bg-indigo-600 py-2 px-4 text-white hover:bg-indigo-700 focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2">
              {isEditing ? 'Guardar Cambios' : 'Crear Cliente'}
            </button>
          </form>
        </div>

        {/* Tabla */}
        <div className="col-span-1 md:col-span-2 rounded-xl border bg-white shadow-sm overflow-hidden flex flex-col md:h-[calc(100vh-100px)]">
          
          <div className="p-3 border-b bg-gray-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 md:sticky md:top-0 md:z-20">
            <div className="relative w-full sm:w-64">
              <input 
                type="text" 
                placeholder="Buscar (min 3 letras)..." 
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full text-sm border-gray-300 rounded-md p-2 pl-8 focus:ring-indigo-500 focus:border-indigo-500 shadow-sm"
              />
              <svg className="w-4 h-4 text-gray-400 absolute left-2.5 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <div className="text-xs text-gray-500 font-medium self-end sm:self-auto">
              {filteredAndSortedClientes.length} cliente(s)
            </div>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-gray-100 bg-white">
            {isLoading ? (
              <div className="p-6 text-center text-sm text-gray-500">Cargando...</div>
            ) : filteredAndSortedClientes.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-500">No hay clientes.</div>
            ) : (
              filteredAndSortedClientes.map((c: Client) => (
                <div key={c.id} className={`p-3 flex items-start justify-between gap-2 ${!c.isActive ? 'opacity-60 bg-gray-50' : ''}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-mono text-gray-500">#{c.code}</span>
                      {!IS_SINGLE_USER && (
                        <span className={`inline-flex rounded-full px-1.5 text-[10px] font-bold leading-4 border ${
                          c.professionalLabel === 'F' ? 'bg-blue-100 text-blue-800 border-blue-200' :
                          c.professionalLabel === 'FJ' ? 'bg-purple-100 text-purple-800 border-purple-200' :
                          'bg-orange-100 text-orange-800 border-orange-200'
                        }`}>
                          {c.professionalLabel}
                        </span>
                      )}
                      {!IS_SINGLE_USER && c.hasAbono && c.assignedCollaborator && (
                        <span className={`font-medium px-1.5 py-0.5 rounded border text-[10px] leading-none ${getCollabColor(c.assignedCollaborator)}`}>
                          {c.assignedCollaborator}
                        </span>
                      )}
                      <span className={`inline-flex items-center gap-1 text-[10px] font-medium ${c.isActive ? 'text-green-700' : 'text-red-600'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${c.isActive ? 'bg-green-500' : 'bg-red-500'}`}></span>
                        {c.isActive ? 'Activo' : 'Inactivo'}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-gray-900 mt-1 break-words">{c.name}</div>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-600 tabular-nums">
                      <span>{c.defaultBillingProfile === 'FEDE_RI' ? 'Fede RI' : c.defaultBillingProfile === 'JUANMA_MONO' ? (IS_CORI ? 'Mono' : 'JuanMa Mono') : 'No Fiscal'}</span>
                      <span>·</span>
                      <span className="font-bold text-gray-800">${c.currentFee.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        handleEdit(c);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="p-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600"
                      title="Editar cliente"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      onClick={() => handleDelete(c.id)}
                      className="p-2 rounded-lg border border-red-200 bg-red-50 text-red-600"
                      title="Eliminar cliente"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto flex-1 p-0">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-100 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('code')}>Cód</th>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('name')}>Nombre</th>
                  {!IS_SINGLE_USER && (
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider">
                      <div className="flex items-center gap-1">
                        <span className="cursor-pointer hover:bg-gray-200 px-1 rounded" onClick={() => requestSort('professionalLabel')}>Etiqueta</span>
                        <select value={filterLabel} onChange={e => setFilterLabel(e.target.value)} className="text-[10px] border-gray-300 rounded p-0 h-5 bg-white font-normal shadow-sm">
                          <option value="ALL">Todas</option>
                          <option value="F">F</option>
                          <option value="FJ">FJ</option>
                          <option value="JF">JF</option>
                        </select>
                      </div>
                    </th>
                  )}
                  {!IS_SINGLE_USER && (
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider">
                      <div className="flex items-center gap-1">
                        <span className="cursor-pointer hover:bg-gray-200 px-1 rounded" onClick={() => requestSort('assignedCollaborator')}>Colab.</span>
                        <select value={filterCollaborator} onChange={e => setFilterCollaborator(e.target.value)} className="text-[10px] border-gray-300 rounded p-0 h-5 bg-white font-normal shadow-sm">
                          <option value="ALL">Todos</option>
                          <option value="Sin asignar">Sin asig.</option>
                          {collaboratorOptions.map((name, idx) => (
                            <option key={idx} value={name}>{name}</option>
                          ))}
                        </select>
                      </div>
                    </th>
                  )}
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider">
                    <div className="flex items-center gap-1">
                      <span className="cursor-pointer hover:bg-gray-200 px-1 rounded" onClick={() => requestSort('defaultBillingProfile')}>Perfil</span>
                      <select value={filterBillingProfile} onChange={e => setFilterBillingProfile(e.target.value)} className="text-[10px] border-gray-300 rounded p-0 h-5 w-16 bg-white font-normal shadow-sm">
                        <option value="ALL">Todos</option>
                        {!IS_CORI && <option value="FEDE_RI">RI</option>}
                          <option value="JUANMA_MONO">{IS_CORI ? 'Mono' : 'Mono'}</option>
                        <option value="NO_FISCAL">No F.</option>
                      </select>
                    </div>
                  </th>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('currentFee')}>Abono</th>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 uppercase tracking-wider cursor-pointer hover:bg-gray-200" onClick={() => requestSort('isActive')}>Est.</th>
                  <th className="px-3 py-2 text-right tabular-nums text-xs font-medium text-gray-700 uppercase tracking-wider sticky right-0 bg-gray-100 z-10 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">Acciones</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {isLoading ? (
                  <tr><td colSpan={8} className="px-6 py-4 text-center text-gray-700">Cargando...</td></tr>
                ) : filteredAndSortedClientes.length === 0 ? (
                  <tr><td colSpan={8} className="p-4 text-center text-gray-500">No hay clientes.</td></tr>
                ) : (
                  filteredAndSortedClientes.map((c: Client) => (
                    <tr key={c.id} className={!c.isActive ? 'opacity-50 bg-gray-50' : ''}>
                      <td className="px-3 py-2 whitespace-nowrap text-xs font-medium text-gray-900">{c.code}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-700 max-w-[200px] truncate" title={c.name}>{c.name}</td>
                      {!IS_SINGLE_USER && (
                        <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-700">
                          <span className={`inline-flex rounded-full px-2 text-[10px] font-bold leading-5 border ${
                            c.professionalLabel === 'F' ? 'bg-blue-100 text-blue-800 border-blue-200' : 
                            c.professionalLabel === 'FJ' ? 'bg-purple-100 text-purple-800 border-purple-200' : 
                            'bg-orange-100 text-orange-800 border-orange-200'
                          }`}>
                            {c.professionalLabel}
                          </span>
                        </td>
                      )}
                      {!IS_SINGLE_USER && (
                        <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-700">
                          {c.hasAbono && c.assignedCollaborator ? (
                            <span className={`font-medium px-2 py-0.5 rounded border text-[10px] ${getCollabColor(c.assignedCollaborator)}`}>
                              {c.assignedCollaborator}
                            </span>
                          ) : c.hasAbono ? (
                            <span className="text-gray-400 italic px-2 py-0.5 text-[10px]">Sin asignar</span>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                      )}
                      <td className="px-3 py-2 whitespace-nowrap text-[11px] text-gray-700">
                        {c.defaultBillingProfile === 'FEDE_RI' ? 'Fede RI' : c.defaultBillingProfile === 'JUANMA_MONO' ? (IS_CORI ? 'Monotributo' : 'JuanMa Mono') : 'No Fiscal'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-700 font-medium">
                        ${c.currentFee.toLocaleString('es-AR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-700">
                        {c.isActive ? (
                          <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-green-500"></span> Activo</span>
                        ) : (
                          <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-red-500"></span> Inactivo</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums text-xs font-medium sticky right-0 bg-white shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">
                        <div className="flex justify-end gap-1">
                          <button onClick={() => handleEdit(c)} className="text-indigo-600 hover:text-indigo-900 p-1" title="Editar cliente"><Pencil size={14} /></button>
                          <button onClick={() => handleDelete(c.id)} className="text-red-600 hover:text-red-900 p-1" title="Eliminar cliente"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          
          {!IS_SINGLE_USER && (
            <div className="p-4 bg-gray-50 border-t border-gray-200 shrink-0">
              <h3 className="font-bold text-gray-800 mb-3 text-sm uppercase tracking-wide">Resumen de Asignaciones (Abonos)</h3>
              <div className="flex flex-nowrap overflow-x-auto gap-3 pb-2 [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-gray-300">
                <div 
                  onClick={() => setFilterCollaborator('ALL')}
                  className={`border rounded-lg px-3 py-1.5 flex flex-col shadow-sm min-w-max flex-shrink-0 cursor-pointer hover:shadow-md transition-shadow ${filterCollaborator === 'ALL' ? 'ring-2 ring-indigo-500 bg-indigo-50 text-indigo-900 border-indigo-200' : 'bg-white border-gray-200 text-gray-700'}`}
                >
                  <span className="text-xs font-medium opacity-80">Todos</span>
                  <span className="text-lg font-bold">{summaryData.length} <span className="text-[10px] font-normal opacity-80">clientes</span></span>
                  <span className="text-xs font-semibold text-gray-600">${summaryData.reduce((sum, c) => sum + (c.currentFee || 0), 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span>
                </div>
                
                {Object.entries(
                  summaryData.reduce((acc: Record<string, {count: number, total: number}>, c: Client) => {
                    const col = c.assignedCollaborator || 'Sin asignar';
                    if (!acc[col]) acc[col] = { count: 0, total: 0 };
                    acc[col].count += 1;
                    acc[col].total += c.currentFee || 0;
                    return acc;
                  }, {})
                )
                .sort((a, b) => b[1].count - a[1].count)
                .map(([colaborador, data]) => {
                  const isActive = filterCollaborator === colaborador;
                  return (
                  <div 
                    key={colaborador} 
                    onClick={() => setFilterCollaborator(colaborador)}
                    className={`border rounded-lg px-3 py-1.5 flex flex-col shadow-sm min-w-max flex-shrink-0 cursor-pointer hover:shadow-md transition-shadow ${getCollabColor(colaborador)} ${isActive ? 'ring-2 ring-indigo-500 shadow-md' : 'opacity-90'}`}
                  >
                    <span className="text-xs font-medium">{colaborador}</span>
                    <span className="text-lg font-bold">{data.count} <span className="text-[10px] font-normal opacity-80">clientes</span></span>
                    <span className="text-xs font-semibold opacity-90">${data.total.toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span>
                  </div>
                )})}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
