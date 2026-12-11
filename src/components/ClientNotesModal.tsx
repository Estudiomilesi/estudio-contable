"use client";
import { useState, useEffect, useRef } from 'react';
import { X, MessageSquare, Send, Paperclip, Download, FileSpreadsheet, FileText, Trash2 } from 'lucide-react';

export default function ClientNotesModal({ client, onClose }: { client: any, onClose: () => void }) {
  const [notes, setNotes] = useState<any[]>([]);
  const [newNote, setNewNote] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchNotes();
  }, [client.id]);

  const fetchNotes = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/clientes/${client.id}/notes`);
      if (res.ok) {
        setNotes(await res.json());
      }
    } catch (e) {
      console.error(e);
    }
    setIsLoading(false);
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (err) => reject(err);
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      alert('El archivo supera el tamaño máximo permitido (3 MB).');
      e.target.value = '';
      return;
    }
    setSelectedFile(file);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim() && !selectedFile) return;
    if (isSaving) return;

    setIsSaving(true);
    try {
      let attachmentName: string | null = null;
      let attachmentMime: string | null = null;
      let attachmentBase64: string | null = null;

      if (selectedFile) {
        attachmentName = selectedFile.name;
        attachmentMime = selectedFile.type || 'application/octet-stream';
        attachmentBase64 = await fileToBase64(selectedFile);
      }

      const res = await fetch(`/api/clientes/${client.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: newNote.trim(),
          attachmentName,
          attachmentMime,
          attachmentBase64
        })
      });
      if (res.ok) {
        setNewNote('');
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        fetchNotes();
      } else {
        const err = await res.json();
        alert(err.error || 'Error al guardar la nota');
      }
    } catch (e) {
      console.error(e);
      alert('Error al guardar la nota');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadAttachment = async (note: any) => {
    try {
      let base64 = note.attachmentBase64;
      let fileName = note.attachmentName || 'archivo_adjunto';
      if (!base64) {
        const res = await fetch(`/api/clientes/${client.id}/notes?downloadNoteId=${encodeURIComponent(note.id)}`);
        if (!res.ok) {
          alert('No se pudo descargar el archivo adjunto.');
          return;
        }
        const data = await res.json();
        base64 = data.attachmentBase64;
        fileName = data.attachmentName || fileName;
      }
      if (!base64) return;
      const a = document.createElement('a');
      a.href = base64;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e) {
      console.error(e);
      alert('Error al descargar el archivo adjunto.');
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!confirm('¿Querés eliminar esta nota?')) return;
    try {
      const res = await fetch(`/api/clientes/${client.id}/notes?noteId=${encodeURIComponent(noteId)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        fetchNotes();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const isExcelFile = (name?: string) => {
    if (!name) return false;
    const lower = name.toLowerCase();
    return lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv');
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden">
        <div className="p-4 border-b flex justify-between items-center bg-gray-50">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-indigo-600" />
            <h2 className="text-lg font-bold text-gray-900">Seguimiento: {client.name}</h2>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700">
            <X className="w-6 h-6" />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 bg-gray-50 space-y-4">
          {isLoading ? (
            <p className="text-center text-gray-500">Cargando notas...</p>
          ) : notes.length === 0 ? (
            <p className="text-center text-gray-500 italic">No hay notas de seguimiento registradas.</p>
          ) : (
            notes.map(note => (
              <div key={note.id} className="bg-white p-3 rounded-lg border border-gray-200 shadow-sm group">
                <div className="flex justify-between items-start gap-2">
                  <p className="text-gray-800 text-sm whitespace-pre-wrap flex-1">{note.content}</p>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(note.id)}
                    className="text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity p-0.5"
                    title="Eliminar nota"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {note.attachmentName && (
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={() => handleDownloadAttachment(note)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-semibold transition-colors ${
                        isExcelFile(note.attachmentName)
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                      }`}
                      title="Descargar archivo adjunto"
                    >
                      {isExcelFile(note.attachmentName) ? (
                        <FileSpreadsheet className="w-4 h-4 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 shrink-0" />
                      )}
                      <span className="truncate max-w-[260px]">{note.attachmentName}</span>
                      <Download className="w-3.5 h-3.5 shrink-0 ml-1" />
                    </button>
                  </div>
                )}

                <div className="mt-2 flex justify-between items-center text-xs text-gray-500">
                  <span className="font-medium text-indigo-700">{note.createdBy.split('@')[0]}</span>
                  <span>{new Date(note.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-4 border-t bg-white space-y-2">
          {selectedFile && (
            <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 rounded-md px-3 py-1.5 text-xs text-indigo-800">
              <div className="flex items-center gap-2 truncate">
                {isExcelFile(selectedFile.name) ? (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Paperclip className="w-4 h-4 shrink-0" />
                )}
                <span className="font-medium truncate">{selectedFile.name}</span>
                <span className="text-indigo-500 shrink-0">({(selectedFile.size / 1024).toFixed(0)} KB)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="text-indigo-500 hover:text-red-600 font-bold ml-2"
                title="Quitar archivo"
              >
                ✕
              </button>
            </div>
          )}

          <form onSubmit={handleAddNote} className="flex gap-2 items-end">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.pdf,.doc,.docx,.png,.jpg,.jpeg"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-2.5 rounded-md border border-gray-300 text-gray-600 hover:text-indigo-600 hover:border-indigo-400 hover:bg-indigo-50 transition-colors"
              title="Adjuntar archivo (Excel, PDF, imagen...)"
            >
              <Paperclip className="w-5 h-5" />
            </button>
            <textarea
              className="flex-1 rounded-md border border-gray-300 p-2 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 resize-none h-12"
              placeholder="Ej: Adjunto planilla con actualización de valores enviada al cliente..."
              value={newNote}
              onChange={e => setNewNote(e.target.value)}
            />
            <button
              type="submit"
              disabled={isSaving || (!newNote.trim() && !selectedFile)}
              className="bg-indigo-600 text-white p-2.5 rounded-md hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center transition-colors"
              title="Guardar nota"
            >
              <Send className="w-5 h-5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
