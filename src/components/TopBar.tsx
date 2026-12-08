import { useState, useRef } from 'react';
import { RefreshCw, LogOut, X, LayoutGrid, MessageSquare } from 'lucide-react';
import type { HomeView } from '../lib/homeView';
import NotificationBell from './NotificationBell';
import { supabase } from '../lib/supabase';

const STREAM_TYPES: { tipo: string; label: string }[] = [
  { tipo: 'correo',      label: 'Correo' },
  { tipo: 'rfq',         label: 'RFQ' },
  { tipo: 'whatsapp',    label: 'WhatsApp' },
  { tipo: 'busquedas',   label: 'Búsquedas' },
  { tipo: 'publicacion', label: 'Publicación' },
  { tipo: 'cotizacion',  label: 'Cotización' },
  { tipo: 'ordenes',     label: 'Sales Order' },
  { tipo: 'compras',     label: 'Compras' },
  { tipo: 'pagos',       label: 'Pagos' },
];

interface TopBarProps {
  streams: { id: string; nombre: string }[];
  activeStreamId: string | null;
  onSelectStream: (id: string) => void;
  onCreateStream: (tipo: string) => void;
  onDeleteStream: (id: string) => void;
  onRenameStream: (id: string, nombre: string) => void;
  onReorderStreams: (from: number, to: number) => void;
  equipo?: boolean;
  /** Panel de Accesos rápidos o conversación; la que elijas puede ser tu inicio */
  vista?: HomeView;
  vistaInicio?: HomeView;
  onCambiarVista?: (v: HomeView) => void;
  onFijarVistaInicio?: () => void;
  /** En el panel los streams ya son botones: la barra no repite pestañas */
  enPanel?: boolean;
}

export default function TopBar({ streams, activeStreamId, onSelectStream, onCreateStream, onDeleteStream, onRenameStream, onReorderStreams, equipo = true, vista, vistaInicio, onCambiarVista, onFijarVistaInicio, enPanel = false }: TopBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const dragIndex = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function startEdit(s: { id: string; nombre: string }, e: React.MouseEvent) {
    e.stopPropagation();
    setEditingId(s.id);
    setEditValue(s.nombre);
    setTimeout(() => { inputRef.current?.select(); }, 0);
  }

  function commitEdit(id: string) {
    const trimmed = editValue.trim();
    if (trimmed) onRenameStream(id, trimmed);
    setEditingId(null);
  }

  return (
    <header className="h-topbar bg-brain-dark flex items-center gap-2 px-4 border-b border-brain-border-dark flex-shrink-0">
      <span className="text-white text-[13px] font-semibold tracking-wide mr-3 opacity-90 flex items-center gap-1.5">
        <img src="/genie.png" alt="" className="w-[22px] h-[22px] object-contain" />
        <span className="hidden sm:inline">MyGenie</span>
      </span>

      {vista && onCambiarVista && (
        <div className="flex items-center gap-2 mr-1 shrink-0">
          <div role="tablist" aria-label="Vista" className="h-8 p-0.5 rounded-full flex items-center border border-brain-border-dark bg-brain-card/60">
            {(['panel', 'chat'] as HomeView[]).map((v) => (
              <button key={v} role="tab" aria-selected={vista === v} onClick={() => onCambiarVista(v)}
                aria-label={v === 'panel' ? 'Panel' : 'Conversación'}
                className={`h-7 px-2.5 sm:px-3 rounded-full flex items-center gap-1.5 text-[11px] whitespace-nowrap transition-colors ${vista === v ? 'bg-brain-accent text-white font-medium' : 'text-[#999] hover:text-white'}`}>
                {v === 'panel' ? <LayoutGrid className="w-3.5 h-3.5 sm:hidden" /> : <MessageSquare className="w-3.5 h-3.5 sm:hidden" />}
                <span className="hidden sm:inline">{v === 'panel' ? 'Panel' : 'Conversación'}</span>
              </button>
            ))}
          </div>
          {vista !== vistaInicio ? (
            <button onClick={onFijarVistaInicio} className="text-[11px] text-brain-accent hover:text-white transition-colors whitespace-nowrap">
              Abrir siempre así
            </button>
          ) : null}
        </div>
      )}

      {!enPanel && streams.map((s, i) => (
        <div
          key={s.id}
          draggable={editingId !== s.id}
          onDragStart={() => { dragIndex.current = i; }}
          onDragOver={(e) => { e.preventDefault(); if (dragOver !== i) setDragOver(i); }}
          onDragLeave={() => setDragOver((d) => (d === i ? null : d))}
          onDrop={(e) => {
            e.preventDefault();
            if (dragIndex.current !== null && dragIndex.current !== i) onReorderStreams(dragIndex.current, i);
            dragIndex.current = null;
            setDragOver(null);
          }}
          onDragEnd={() => { dragIndex.current = null; setDragOver(null); }}
          className={`group relative flex items-center gap-1 px-3 py-1.5 text-[11px] rounded-md border whitespace-nowrap transition-all ${
            editingId === s.id ? 'cursor-text' : 'cursor-grab active:cursor-grabbing'
          } ${
            dragOver === i ? 'ring-1 ring-brain-accent' : ''
          } ${
            s.id === activeStreamId
              ? 'bg-brain-border-dark text-white border-[#555]'
              : 'bg-brain-card text-[#aaa] border-brain-border-dark hover:text-white'
          }`}
          onClick={() => editingId !== s.id && onSelectStream(s.id)}
          onDoubleClick={(e) => startEdit(s, e)}
        >
          {editingId === s.id ? (
            <input
              ref={inputRef}
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={() => commitEdit(s.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitEdit(s.id);
                if (e.key === 'Escape') setEditingId(null);
              }}
              onClick={(e) => e.stopPropagation()}
              className="bg-transparent outline-none border-none text-white w-24 text-[11px]"
              autoFocus
            />
          ) : (
            <span>{s.nombre}</span>
          )}
          {streams.length > 1 && editingId !== s.id && (
            <button
              onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(s.id); }}
              className="opacity-0 group-hover:opacity-100 transition-opacity ml-0.5 rounded hover:text-red-400 text-[#888]"
              title="Cerrar stream"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      ))}

      {equipo && !enPanel && (
        <div className="relative">
          <button
            onClick={() => setShowTypeMenu((v) => !v)}
            title="Nuevo stream" aria-label="Nuevo stream"
            className="px-3 py-1.5 text-[11px] rounded-md border border-dashed border-[#444] text-[#666] hover:text-[#999] hover:border-[#666] transition-colors whitespace-nowrap"
          >
            +
          </button>
          {showTypeMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowTypeMenu(false)} />
              <div className="absolute left-0 top-full mt-1 z-50 bg-brain-card border border-brain-border-dark rounded-md py-1 min-w-[150px]">
                <div className="px-3 py-1 text-[10px] text-[#666] uppercase tracking-wider">Nuevo stream</div>
                {STREAM_TYPES.map((t) => (
                  <button
                    key={t.tipo}
                    onClick={() => { onCreateStream(t.tipo); setShowTypeMenu(false); }}
                    className="block w-full text-left px-3 py-1.5 text-[11px] text-[#aaa] hover:text-white hover:bg-brain-border-dark transition-colors"
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className="ml-auto flex items-center gap-2">
        <NotificationBell />
        {!enPanel && <button className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-md bg-brain-card text-brain-accent border border-brain-accent/30 hover:border-brain-accent/60 transition-colors whitespace-nowrap">
          <RefreshCw className="w-3 h-3" />
          Connect streams
        </button>}
        <button
          onClick={() => supabase.auth.signOut()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-md bg-brain-card text-[#666] border border-brain-border-dark hover:text-[#aaa] transition-colors"
          title="Cerrar sesión"
        >
          <LogOut className="w-3 h-3" />
        </button>
      </div>

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-white rounded-xl border border-brain-border w-full max-w-sm overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-brain-warning-bg px-4 py-2.5 border-b border-[#F0D88A]">
              <div className="flex items-center gap-2">
                <span className="text-[14px]">⚡</span>
                <span className="text-[13px] font-semibold text-[#7A5000]">
                  ¿Cerrar «{streams.find((s) => s.id === confirmDeleteId)?.nombre}»?
                </span>
              </div>
            </div>
            <div className="px-4 py-4">
              <p className="text-[12px] text-gray-700 leading-relaxed">
                Esta acción no se puede deshacer desde la interfaz — el stream desaparece de tus
                tabs y perderías el acceso a esta conversación a menos que alguien lo recupere
                manualmente desde la base de datos.
              </p>
            </div>
            <div className="px-4 pb-4 flex items-center gap-2">
              <button
                onClick={() => { onDeleteStream(confirmDeleteId); setConfirmDeleteId(null); }}
                className="px-4 py-1.5 text-[11px] font-semibold text-brain-error border border-brain-error/40 bg-brain-error-bg rounded-lg hover:opacity-80 transition-opacity whitespace-nowrap"
              >
                ✗ Sí, cerrar
              </button>
              <button
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-1.5 text-[11px] font-semibold text-gray-600 border border-brain-border rounded-lg hover:bg-brain-surface transition-colors whitespace-nowrap"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
