import { widgetPermitido } from '../lib/streamContracts';
import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Paperclip, Mic, Image as ImageIcon, Search, PackageCheck, Radio, UserCheck, Keyboard, X, RotateCcw, Square, Upload, FileText, Check } from 'lucide-react';
import type { Message, Stream } from '../lib/types';
import FileUploadCard from './FileUploadCard';
import BulkWidget from './BulkWidget';
import { supabase } from '../lib/supabase';
import { subirArchivoStream, esPdf, esDocumentoOffice } from '../lib/streamSend';

// Extrae el JSON que sigue a un marcador (ej. "[OPORTUNIDADES]{...}"), respetando llaves anidadas.
function extractMarkerJson(text: string, marker: string): { json: any; raw: string } | null {
  const i = text.indexOf(marker);
  if (i === -1) return null;
  const start = text.indexOf('{', i);
  if (start === -1) return null;
  let depth = 0;
  for (let j = start; j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}') {
      depth--;
      if (depth === 0) {
        const raw = text.slice(i, j + 1);
        try { return { json: JSON.parse(text.slice(start, j + 1)), raw }; } catch { return null; }
      }
    }
  }
  return null;
}

interface OportunidadItem {
  remitente?: string; correo?: string; empresa?: string; es_cliente?: boolean;
  productos?: string[]; faltan?: string[]; completa?: boolean;
}
interface OportunidadesData {
  total?: number; resumen?: string; omitidas?: number;
  oportunidades?: OportunidadItem[]; correos_no_rfq?: string[];
}

function OportunidadesWidget({ data, onSendMessage }: { data: OportunidadesData; onSendMessage?: (text: string) => void }) {
  const opps = data.oportunidades || [];
  const total = data.total ?? opps.length;
  const verDetalle = (o: OportunidadItem) =>
    onSendMessage?.(`Detalla la oportunidad de "${o.empresa || o.remitente || o.correo}" (correo de ${o.remitente || o.correo}): dame el diagnóstico completo, qué falta y qué hacer.`);
  return (
    <div className="bg-[#1c1c1e] border border-[#2c2c2e] rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#2c2c2e] flex items-center gap-2">
        <span className="text-[13px]">{total > 0 ? '🔔' : '📭'}</span>
        <span className="text-[12px] font-semibold text-white">
          {total > 0 ? `${total} oportunidad${total !== 1 ? 'es' : ''} detectada${total !== 1 ? 's' : ''}` : 'Sin oportunidades nuevas'}
        </span>
      </div>
      {data.resumen && <div className="px-4 pt-2.5"><p className="text-[11px] text-gray-400">{data.resumen}</p></div>}
      <div className="p-3 space-y-2">
        {opps.map((o, i) => (
          <button
            key={i}
            onClick={() => verDetalle(o)}
            className="w-full text-left bg-[#252527] border border-[#333] rounded-lg p-3 hover:border-[#4a4a4a] hover:bg-[#2a2a2c] transition-colors group"
          >
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-white truncate">{o.empresa || o.remitente || o.correo}</p>
                <p className="text-[11px] text-gray-500 truncate">{o.remitente}{o.correo ? ` · ${o.correo}` : ''}</p>
              </div>
              <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full ${o.completa ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                {o.completa ? '✓ Completa' : 'Incompleta'}
              </span>
            </div>
            <p className="text-[11px] text-gray-500 mb-1">
              {o.es_cliente ? <span className="text-emerald-400">✓ Cliente en CRM</span> : <span className="text-gray-400">✗ No es cliente aún</span>}
            </p>
            {o.productos && o.productos.length > 0 && (
              <div className="mb-1">
                {o.productos.map((p, k) => <p key={k} className="text-[11px] text-gray-300 leading-snug">• {p}</p>)}
              </div>
            )}
            {o.faltan && o.faltan.length > 0 && (
              <p className="text-[11px] text-amber-400/90">Faltan: {o.faltan.join(', ')}</p>
            )}
            <p className="text-[10px] text-[#a78bfa] opacity-0 group-hover:opacity-100 transition-opacity mt-1.5">Ver detalle y decidir →</p>
          </button>
        ))}
        {total === 0 && data.correos_no_rfq && data.correos_no_rfq.length > 0 && (
          <div className="px-1">
            <p className="text-[11px] text-gray-500 mb-1">Revisé estos correos (ninguno es RFQ):</p>
            {data.correos_no_rfq.map((c, i) => <p key={i} className="text-[11px] text-gray-400 leading-snug">• {c}</p>)}
          </div>
        )}
        {!!data.omitidas && data.omitidas > 0 && (
          <p className="text-[11px] text-gray-500 px-1">Omití {data.omitidas} que ya están en proceso, esperando respuesta del cliente.</p>
        )}
      </div>
    </div>
  );
}

interface OportunidadCampo { nombre?: string; ok?: boolean; valor?: string }
interface OportunidadData {
  es_oportunidad?: boolean; resumen?: string; remitente?: string; correo?: string; empresa?: string;
  campos?: OportunidadCampo[]; completa?: boolean; faltan?: string[]; es_cliente?: boolean;
  accion?: string; borrador?: { para?: string; asunto?: string; cuerpo?: string };
}
function OportunidadWidget({ data }: { data: OportunidadData }) {
  const [showBorrador, setShowBorrador] = useState(false);
  const b = data.borrador;
  return (
    <div className="bg-[#1c1c1e] border border-[#2c2c2e] rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#2c2c2e] flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 min-w-0">
          <span className="text-[13px]">{data.es_oportunidad ? '🎯' : '📭'}</span>
          <span className="text-[12px] font-semibold text-white truncate">
            {data.es_oportunidad ? 'Oportunidad detectada' : 'No es una oportunidad'}
          </span>
        </span>
        {data.es_oportunidad && (
          <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full ${data.completa ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
            {data.completa ? '✓ Completa' : 'Incompleta'}
          </span>
        )}
      </div>
      <div className="p-3 space-y-2.5">
        {(data.remitente || data.empresa) && (
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-white truncate">{data.empresa || data.remitente}</p>
            <p className="text-[11px] text-gray-500 truncate">
              {data.remitente}{data.correo ? ` · ${data.correo}` : ''}
              {' · '}{data.es_cliente ? <span className="text-emerald-400">Cliente en CRM</span> : <span className="text-gray-400">No es cliente aún</span>}
            </p>
          </div>
        )}
        {data.resumen && <p className="text-[11px] text-gray-400 leading-relaxed">{data.resumen}</p>}
        {data.campos && data.campos.length > 0 && (
          <div className="bg-[#252527] border border-[#333] rounded-lg p-2.5 space-y-1">
            {data.campos.map((c, i) => (
              <div key={i} className="flex items-start gap-2 text-[11px] leading-snug">
                <span className={`shrink-0 ${c.ok ? 'text-emerald-400' : 'text-red-400'}`}>{c.ok ? '✓' : '✗'}</span>
                <span className="text-gray-400 shrink-0">{c.nombre}</span>
                {c.valor && <span className="text-gray-300 min-w-0">— {c.valor}</span>}
              </div>
            ))}
          </div>
        )}
        {data.faltan && data.faltan.length > 0 && (
          <p className="text-[11px] text-amber-400/90">Faltan: {data.faltan.join(', ')}</p>
        )}
        {data.accion && (
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-gray-500 uppercase tracking-wide">Acción</span>
            <span className="text-[11px] text-[#a78bfa] font-medium">{data.accion}</span>
          </div>
        )}
        {b && (b.cuerpo || b.asunto) && (
          <div className="border-t border-[#2c2c2e] pt-2">
            <button onClick={() => setShowBorrador((v) => !v)} className="text-[11px] text-gray-500 hover:text-gray-300 transition-colors">
              {showBorrador ? '▾ ocultar borrador' : '▸ ver borrador de respuesta'}
            </button>
            {showBorrador && (
              <div className="mt-2 bg-[#161618] border border-[#333] rounded-lg p-2.5 space-y-1">
                {b.para && <p className="text-[11px] text-gray-500">Para: <span className="text-gray-300">{b.para}</span></p>}
                {b.asunto && <p className="text-[11px] text-gray-500">Asunto: <span className="text-gray-300">{b.asunto}</span></p>}
                {b.cuerpo && <p className="text-[11px] text-gray-300 leading-relaxed whitespace-pre-wrap mt-1.5">{b.cuerpo}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface OportunidadCreadaData {
  empresa?: string; oportunidad?: string; oportunidad_url?: string;
  cuenta_url?: string; contacto?: string; contacto_url?: string;
  duplicado?: boolean;  // true = ya existía en el CRM, no se creó nada (solo se muestra lo registrado)
}
function OportunidadCreadaWidget({ data }: { data: OportunidadCreadaData }) {
  const Row = ({ label, value, url }: { label: string; value?: string; url?: string }) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-[10px] text-gray-500 uppercase tracking-wide">{label}</p>
        <p className="text-[12px] text-gray-900 truncate">{value || '—'}</p>
      </div>
      {url && (
        <a href={url} target="_blank" rel="noreferrer"
           className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium text-brain-accent border border-brain-border hover:bg-brain-surface transition-colors whitespace-nowrap">
          Ver en CRM ↗
        </a>
      )}
    </div>
  );
  const dup = !!data.duplicado;
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${dup ? 'border-brain-warning/40' : 'border-brain-success/30'}`}>
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">{dup ? '♻️' : '✅'}</span>
        <span className="text-[12px] font-semibold text-gray-900">
          {dup ? 'Ya registrado — no dupliqué' : 'Alta creada'}{data.empresa ? ` — ${data.empresa}` : ''}
        </span>
        {dup && <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-brain-warning-bg text-amber-700">Duplicado</span>}
      </div>
      <div className="px-4 py-1 divide-y divide-brain-border">
        <Row label="Oportunidad" value={data.oportunidad} url={data.oportunidad_url} />
        {data.cuenta_url && <Row label="Cuenta" value={data.empresa} url={data.cuenta_url} />}
        {data.contacto_url && <Row label="Contacto" value={data.contacto} url={data.contacto_url} />}
      </div>
    </div>
  );
}

// Elección de VARIAS opciones (no Sí/No): un botón por opción. Al elegir, manda esa opción como
// mensaje del usuario para que el agente actúe directo, sin re-preguntar.
interface OpcionesData { pregunta?: string; opciones?: string[] }
function OpcionesWidget({ data, onSendMessage }: { data: OpcionesData; onSendMessage?: (text: string) => void }) {
  const opciones = data.opciones || [];
  const [elegido, setElegido] = useState<string | null>(null);
  function elegir(op: string) {
    if (elegido) return;
    setElegido(op);
    onSendMessage?.(op);
  }
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="bg-brain-warning-bg px-4 py-2.5 border-b border-[#F0D88A] flex items-center gap-2">
        <span className="text-[14px]">⚡</span>
        <span className="text-[13px] font-semibold text-[#7A5000]">{data.pregunta || 'Elige una opción'}</span>
      </div>
      <div className="px-4 py-3 flex flex-wrap items-center gap-2">
        {opciones.map((op, i) => (
          <button key={i} onClick={() => elegir(op)} disabled={!!elegido}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition ${
              elegido === op ? 'bg-brain-accent text-white'
              : elegido ? 'opacity-40 border border-brain-border text-gray-500'
              : 'border border-brain-accent/40 text-brain-accent hover:bg-brain-surface'}`}>
            {op}
          </button>
        ))}
        {elegido && <span className="text-[11px] text-gray-500">· elegiste «{elegido}»</span>}
      </div>
    </div>
  );
}

interface StreamAreaProps {
  stream: Stream | null;
  messages: Message[];
  bulkRfqIds: Set<string>;
  onActiveBulkIdChange: (id: string | null) => void;
  onSendMessage: (text: string) => void;
  onFileUploaded: (file: { name: string; type: string; size: number; url: string } | { name: string; type: string; size: number; url: string }[], userText?: string, intent?: 'publish' | 'quote') => void;
  onProcesando?: (text: string) => void;
  onDecision: (messageId: string, approved: boolean) => void;
  onImagenDecision: (rfqId: string, approved: boolean) => Promise<void>;
  onImagenRetry: (rfqId: string) => Promise<void>;
  onManualImageUpload: (rfqId: string, file: File) => Promise<void>;
  onParseConfirm: (messageId: string, confirmed: boolean, data: { marca: string; modelo: string; qty: number; urgente: boolean; imageUrl?: string }) => void;
  onDocsConfirm: (messageId: string, products: { marca: string; modelo: string; qty: number }[]) => void;
  onPublicar: (rfqId: string, proveedorRank: number) => void;
  onClearStream: () => void;
  onShareStream?: () => void;
}

const FILE_ACCEPT = '.txt,.doc,.docx,.xls,.xlsx,.pdf,.png,.jpg,.jpeg,.webp,.mp3,.m4a,.wav,.ogg';
const TIPO_LABEL: Record<string, string> = {
  correo: 'Correo', rfq: 'RFQ', whatsapp: 'WhatsApp', busquedas: 'Búsquedas', publicacion: 'Publicación',
  cotizacion: 'Cotización', mensajeria: 'Mensajería', catalogo: 'Catálogo',
  ordenes: 'Sales Order', compras: 'Compras', pagos: 'Pagos', general: 'General', generico: 'General',
};
const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp';

export default function StreamArea({ stream, messages, bulkRfqIds, onActiveBulkIdChange, onSendMessage, onFileUploaded, onProcesando, onDecision, onImagenDecision, onImagenRetry, onManualImageUpload, onParseConfirm, onDocsConfirm, onPublicar, onClearStream, onShareStream }: StreamAreaProps) {
  const [input, setInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [pendingDropFile, setPendingDropFile] = useState<File | null>(null);
  const [pendingFile, setPendingFile] = useState<{ name: string; type: string; size: number; url: string } | null>(null);
  const [pendingFileUploading, setPendingFileUploading] = useState(false);
  const dragCounter = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const userScrolledUp = useRef(false);

  // Detectar si el usuario scrolleó hacia arriba
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      userScrolledUp.current = distanceFromBottom > 80;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (scrollRef.current && !userScrolledUp.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    const channel = supabase
      .channel('bulk-notif-global')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notificaciones' },
        (payload) => {
          const n = payload.new as { tipo?: string; mensaje?: string; stream_id?: string | null };
          // Solo el stream DUEÑO de la notificación muestra el widget (antes se pintaba en cualquier
          // stream abierto: un producto publicado en Productos aparecía también en Sales Order).
          if (n.stream_id && stream?.id && n.stream_id !== stream.id) return;
          if (n.tipo === 'bulk' && n.mensaje) {
            try {
              const parsed = JSON.parse(n.mensaje);
              if (parsed.bulk_id) onActiveBulkIdChange(parsed.bulk_id);
            } catch { /* ignore parse errors */ }
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [onActiveBulkIdChange, stream?.id]);

  async function handleSend() {
    const text = input.trim();
    if (!text && !pendingFile) return;
    setInput('');

    if (pendingFile) {
      onFileUploaded(pendingFile, text || undefined);
      setPendingFile(null);
    } else {
      onSendMessage(text);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  async function handleAudioUpload(blob: Blob) {
    if (!stream) return;
    const filename = `audio-${Date.now()}.webm`;
    const file = new File([blob], filename, { type: blob.type || 'audio/webm' });
    const path = `${stream.id}/${Date.now()}-${filename}`;
    const { data, error } = await supabase.storage
      .from('rfq-files')
      .upload(path, file);

    let url = '';
    if (!error && data) {
      const { data: urlData } = supabase.storage
        .from('rfq-files')
        .getPublicUrl(data.path);
      url = urlData.publicUrl;
    }

    onFileUploaded({
      name: filename,
      type: file.type,
      size: file.size,
      url: url || URL.createObjectURL(blob),
    });
  }

  // Enruta lo seleccionado (drop/paste/picker): una imagen abre el modal de elección
  // (publicar al catálogo vs buscar RFQ); los documentos van directo a handleFilesSelected.
  // EXCEPCIÓN: en 'compras', 'rfq' y 'pagos' una imagen NUNCA es "publicar catálogo" ni "buscar
  // RFQ" — en compras es comprobante/recepción/factura, en rfq es un RFQ que el usuario captura,
  // y en pagos es SIEMPRE un comprobante de pago. En los tres va directo (el backend/flujo
  // decide), sin el modal de intención.
  const _imgDirecto = stream?.tipo === 'compras' || stream?.tipo === 'rfq' || stream?.tipo === 'pagos' || stream?.tipo === 'ordenes';
  function routeSelected(files: FileList | null) {
    if (!files || files.length === 0) return;
    const arr = Array.from(files);
    // RFQ: imágenes Y documentos (PDF) van TODOS juntos a handleFilesSelected — ahí se agrupan en
    // un solo mensaje con visión, en vez de separarse por tipo como en el resto de streams.
    if (stream?.tipo === 'rfq') {
      const dt = new DataTransfer();
      arr.forEach((f) => dt.items.add(f));
      handleFilesSelected(dt.files);
      return;
    }
    const imgs = arr.filter((f) => f.type.startsWith('image/'));
    const nonImgs = arr.filter((f) => !f.type.startsWith('image/'));
    if (nonImgs.length) {
      const dt = new DataTransfer();
      nonImgs.forEach((f) => dt.items.add(f));
      handleFilesSelected(dt.files);
    }
    if (imgs.length && _imgDirecto) {
      const dt = new DataTransfer();
      imgs.forEach((f) => dt.items.add(f));
      handleFilesSelected(dt.files);
      return;
    }
    if (imgs.length) setPendingDropFile(imgs[0]); // una imagen a la vez → modal de intención
  }

  async function handleFilesSelected(files: FileList | null, imageIntent?: 'publish' | 'quote') {
    if (!files || !stream) return;
    const esRfq = stream.tipo === 'rfq';
    // RFQ: imágenes y PDFs se agrupan aquí y se mandan en UN solo mensaje (mismo contexto de
    // visión) en vez de un mensaje por archivo. Word/Excel siguen el flujo viejo de un archivo a
    // la vez (Claude no los lee como bloque de visión/documento, solo PDF e imágenes).
    const rfqBatch: { name: string; type: string; size: number; url: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isImage = file.type.startsWith('image/');
      const isPdf = esPdf(file);
      const isDocument = esDocumentoOffice(file);

      if (isDocument) setPendingFileUploading(true);

      const fileObj = await subirArchivoStream(stream.id, file);

      if (esRfq && (isImage || isPdf)) {
        rfqBatch.push(fileObj);
      } else if (isDocument) {
        // Queue as pending — user types intent before sending
        setPendingFile(fileObj);
        setPendingFileUploading(false);
      } else {
        onFileUploaded(fileObj, undefined, imageIntent);
      }
    }
    if (rfqBatch.length) {
      onFileUploaded(rfqBatch.length === 1 ? rfqBatch[0] : rfqBatch, undefined, imageIntent);
    }
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      routeSelected(e.dataTransfer.files);
    }
  }

  function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      const dt = new DataTransfer();
      imageFiles.forEach((f) => dt.items.add(f));
      routeSelected(dt.files);
    }
  }

  if (!stream) {
    return (
      <div className="flex-1 bg-brain-surface flex items-center justify-center">
        <p className="text-sm text-[#999]">Selecciona o crea un stream para comenzar</p>
      </div>
    );
  }

  return (
    <div
      className="flex-1 bg-brain-surface flex flex-col min-w-0 min-h-0 relative"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Drop overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-50 bg-white/90 backdrop-blur-sm border-2 border-dashed border-[#3B82F6] rounded-xl flex items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center gap-2">
            <Upload className="w-8 h-8 text-[#3B82F6]" />
            <span className="text-sm font-medium text-[#3B82F6]">Suelta archivos aqui</span>
          </div>
        </div>
      )}
      {/* Drop image confirmation */}
      {pendingDropFile && (
        <div className="absolute inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center">
          <div className="bg-white rounded-xl shadow-lg p-5 max-w-sm w-full mx-4 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center">
                <PackageCheck className="w-5 h-5 text-sky-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900">¿Qué hago con esta imagen?</p>
                <p className="text-xs text-[#999]">{pendingDropFile.name}</p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  const dt = new DataTransfer();
                  dt.items.add(pendingDropFile);
                  handleFilesSelected(dt.files, 'publish');
                  setPendingDropFile(null);
                }}
                className="w-full px-3 py-2 bg-brain-accent text-white text-sm font-medium rounded-lg hover:bg-brain-accent-hover transition-colors text-left"
              >
                📦 Publicar al catálogo <span className="opacity-70 font-normal">— leo los links y publico</span>
              </button>
              <button
                onClick={() => {
                  const dt = new DataTransfer();
                  dt.items.add(pendingDropFile);
                  handleFilesSelected(dt.files, 'quote');
                  setPendingDropFile(null);
                }}
                className="w-full px-3 py-2 border border-brain-border text-sm font-medium rounded-lg text-gray-700 hover:bg-gray-50 transition-colors text-left"
              >
                🔍 Buscar RFQ <span className="opacity-60 font-normal">— busca inventario / proveedores</span>
              </button>
              <button
                onClick={() => setPendingDropFile(null)}
                className="w-full px-3 py-1.5 text-xs rounded-lg text-gray-500 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Header */}
      <div className="border-b border-brain-border bg-white flex-shrink-0 py-3">
        <div className="max-w-3xl mx-auto px-6 flex items-center gap-3">
          <h2 className="text-[14px] font-semibold text-gray-900">{stream.nombre}</h2>
          <span className="text-[10px] font-medium text-brain-accent border border-brain-accent/30 bg-brain-accent-soft px-2.5 py-0.5 rounded-full">
            {TIPO_LABEL[stream.tipo] || stream.tipo}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => {
                if (window.confirm('¿Limpiar este stream? Los mensajes se quitarán de la vista. Los RFQs y la actividad quedan registrados en los logs.')) {
                  onClearStream();
                }
              }}
              className="flex items-center gap-1.5 text-[11px] text-[#999] hover:text-red-500 border border-brain-border hover:border-red-300 rounded-lg px-2.5 py-1 transition-colors"
              title="Limpiar stream (la actividad queda en los logs)"
            >
              <RotateCcw className="w-3 h-3" />
              Limpiar
            </button>
            {onShareStream && (
              <button
                onClick={onShareStream}
                className="flex items-center gap-1.5 text-[11px] text-brain-accent border border-brain-accent/30 hover:border-brain-accent/60 rounded-lg px-2.5 py-1 transition-colors"
                title="Compartir este stream"
              >
                🔗 Compartir
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Messages area */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto scrollbar-light py-6">
        <div className="max-w-3xl mx-auto px-6 space-y-4">
          {messages.map((msg, msgIdx) => {
            if (msg.tipo === 'rfq-form') {
              return null;
            }
            // CONTRATO DEL STREAM: un widget de otro proceso no se dibuja aquí (ver lib/streamContracts.ts).
            if (!widgetPermitido(stream?.tipo, msg.tipo)) {
              console.warn(`[BARRERA] widget '${msg.tipo}' no pertenece a un stream tipo '${stream?.tipo}' — no se dibuja`);
              return null;
            }

            const msgRfqId = (msg.contenido as any)?.rfq_id;
            const isBulkSuppressed = msgRfqId && bulkRfqIds.has(msgRfqId);
            if (isBulkSuppressed && ['widget', 'decision', 'rfq-status', 'imagen_lista', 'imagen_fallida', 'rfq-log'].includes(msg.tipo)) {
              return null;
            }

            if (msg.tipo === 'file-upload') {
              return <FileUploadCard key={msg.id} contenido={msg.contenido as { name?: string; type?: string; size?: number; url?: string }} />;
            }
            if (msg.tipo === 'bulk-widget') {
              const bId = (msg.contenido as { bulk_id?: string })?.bulk_id;
              if (bId) return <BulkWidget key={msg.id} bulkId={bId} />;
              return null;
            }
            if (msg.tipo === 'widget') {
              return <RFQWidget key={msg.id} message={msg} onPublicar={onPublicar} />;
            }
            if (msg.tipo === 'decision') {
              return <DecisionWidget key={msg.id} message={msg} onDecision={onDecision} />;
            }
            if (msg.tipo === 'imagen_lista') {
              return <ImagenListaWidget key={msg.id} message={msg} onDecision={onImagenDecision} />;
            }
            if (msg.tipo === 'imagen_fallida') {
              return <ImagenFallidaWidget key={msg.id} message={msg} onRetry={onImagenRetry} onManualUpload={onManualImageUpload} />;
            }
            if (msg.tipo === 'parse_confirm') {
              return <ParseConfirmWidget key={msg.id} message={msg} onConfirm={onParseConfirm} />;
            }
            if (msg.tipo === 'docs_parsed') {
              return <DocsProductsWidget key={msg.id} message={msg} onConfirm={onDocsConfirm} />;
            }
            if (msg.tipo === 'rfq-status') {
              return <RFQStatusWidget key={msg.id} message={msg} />;
            }
            if (msg.tipo === 'rfq-log') {
              return <RFQLogBubble key={msg.id} message={msg} />;
            }
            // Un widget de "previo" (cotejo) no debe dejar el botón activo tras un refresh si ya
            // hay una confirmación MÁS ADELANTE en el historial — el estado del botón vivía solo
            // en React y se olvidaba al recargar la página, arriesgando doble creación.
            const laterHasMarker = (marker: string) => messages.slice(msgIdx + 1).some((m) => {
              const t = (m.contenido as any)?.text;
              return typeof t === 'string' && t.includes(marker);
            });

            // Suprimir [DECISION] de publicación duplicado: si ya hay un mensaje anterior con el
            // mismo [DECISION] pendiente (sin un mensaje de usuario intermedio que lo resuelva),
            // no renderizar la tarjeta de decisión de nuevo — evita la tarjeta doble cuando el
            // usuario hace una pregunta sin haber respondido Sí/No.
            const msgText = (msg.contenido as any)?.text || '';
            if (msg.rol === 'assistant' && msgText.includes('[DECISION:')) {
              const decisionInMsg = msgText.match(/\[DECISION:\s*(.+?)\]/s)?.[1]?.trim();
              if (decisionInMsg) {
                const prevMsgs = messages.slice(0, msgIdx);
                // Buscar el índice del mensaje anterior más reciente con el mismo [DECISION]
                const prevDecisionIdx = [...prevMsgs].reverse().findIndex((m) => {
                  const t = (m.contenido as any)?.text || '';
                  const d = t.match(/\[DECISION:\s*(.+?)\]/s)?.[1]?.trim();
                  return d === decisionInMsg;
                });
                if (prevDecisionIdx !== -1) {
                  const realIdx = prevMsgs.length - 1 - prevDecisionIdx;
                  // Verificar que no hay mensaje de usuario entre ese [DECISION] previo y este mensaje
                  const hayRespuestaUsuario = messages.slice(realIdx + 1, msgIdx).some((m) => m.rol === 'user');
                  if (!hayRespuestaUsuario) {
                    // Suprimir el [DECISION] de este mensaje clonando sin el marcador
                    const msgSinDecision = {
                      ...msg,
                      contenido: { ...(msg.contenido as any), text: msgText.replace(/\[DECISION:[\s\S]*?\]/g, '').trim() },
                    };
                    return <MessageBubble key={msg.id} message={msgSinDecision} onSendMessage={onSendMessage} onProcesando={onProcesando}
                      yaConfirmadoSO={laterHasMarker('[SO_CREADA]')}
                      yaConfirmadoPO={laterHasMarker('[PO_CREADO]')}
                      yaConfirmadoPago={laterHasMarker('[PAGO_REGISTRADO]')}
                      yaConfirmadoRecepcion={laterHasMarker('[PO_RECIBIDO]')}
                      yaConfirmadoCierre={laterHasMarker('[SO_CERRADA_ETAPA4]')}
                      yaConfirmadoAlegraElegir={laterHasMarker('[ALEGRA_BORRADOR]')}
                      yaConfirmadoAlegraBorrador={laterHasMarker('[ALEGRA_CREADA]')}
                      yaConfirmadoReceivingCotejo={laterHasMarker('[RECEIVING_ESTADO]') || laterHasMarker('[RECEIVING_RECEPCION]')}
                      yaConfirmadoReceivingPendiente={laterHasMarker('[RECEIVING_CONFIRMADO]')}
                      yaConfirmadoReceivingRecepcion={laterHasMarker('[RECEIVING_CONFIRMADO]')}
                      yaConfirmadoShippingCotejo={laterHasMarker('[SHIPPING_FORM]') || laterHasMarker('[SHIPPING_ENVIADO]')}
                      yaConfirmadoShippingForm={laterHasMarker('[SHIPPING_CREADO]')} />;
                  }
                }
              }
            }

            return <MessageBubble key={msg.id} message={msg} onSendMessage={onSendMessage} onProcesando={onProcesando}
              yaConfirmadoSO={laterHasMarker('[SO_CREADA]')}
              yaConfirmadoPO={laterHasMarker('[PO_CREADO]')}
              yaConfirmadoPago={laterHasMarker('[PAGO_REGISTRADO]')}
              yaConfirmadoRecepcion={laterHasMarker('[PO_RECIBIDO]')}
              yaConfirmadoCierre={laterHasMarker('[SO_CERRADA_ETAPA4]')}
              yaConfirmadoAlegraElegir={laterHasMarker('[ALEGRA_BORRADOR]')}
              yaConfirmadoAlegraBorrador={laterHasMarker('[ALEGRA_CREADA]')}
              yaConfirmadoReceivingCotejo={laterHasMarker('[RECEIVING_ESTADO]') || laterHasMarker('[RECEIVING_RECEPCION]')}
              yaConfirmadoReceivingPendiente={laterHasMarker('[RECEIVING_CONFIRMADO]')}
              yaConfirmadoReceivingRecepcion={laterHasMarker('[RECEIVING_CONFIRMADO]')}
              yaConfirmadoShippingCotejo={laterHasMarker('[SHIPPING_FORM]') || laterHasMarker('[SHIPPING_ENVIADO]')}
              yaConfirmadoShippingForm={laterHasMarker('[SHIPPING_CREADO]')} />;
          })}

        </div>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={FILE_ACCEPT}
        className="hidden"
        onChange={(e) => { routeSelected(e.target.files); e.target.value = ''; }}
      />
      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(e) => { routeSelected(e.target.files); e.target.value = ''; }}
      />

      {/* Pending document chip */}
      {(pendingFile || pendingFileUploading) && (
        <div className="border-t border-brain-border bg-white px-4 pt-3 pb-1">
          <div className="max-w-3xl mx-auto">
            {pendingFileUploading ? (
              <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                <span className="text-sm text-blue-700">Subiendo archivo...</span>
              </div>
            ) : pendingFile && (
              <>
                <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                  <FileText className="w-4 h-4 text-blue-600 flex-shrink-0" />
                  <span className="text-sm text-blue-800 truncate flex-1">{pendingFile.name}</span>
                  <button onClick={() => setPendingFile(null)} className="text-blue-400 hover:text-blue-600 transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-gray-400 mt-1 px-1">Escribe tu instrucción y presiona enviar — ej: "crea rfqs" o "verifica en el CRM"</p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Chatbox */}
      <MobileVoiceInput
        input={input}
        setInput={setInput}
        onSend={handleSend}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onFileClick={() => fileInputRef.current?.click()}
        onImageClick={() => imageInputRef.current?.click()}
        onAudioReady={(blob) => handleAudioUpload(blob)}
      />

    </div>
  );
}

interface MobileVoiceInputProps {
  input: string;
  setInput: (v: string) => void;
  onSend: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  onFileClick: () => void;
  onImageClick: () => void;
  onAudioReady: (blob: Blob) => void;
}

function MobileVoiceInput({ input, setInput, onSend, onKeyDown, onPaste, onFileClick, onImageClick, onAudioReady }: MobileVoiceInputProps) {
  const [expanded, setExpanded] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingDone, setRecordingDone] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioBlobRef = useRef<Blob | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const scheduleCollapse = useCallback(() => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    collapseTimer.current = setTimeout(() => {
      if (!input.trim()) setExpanded(false);
    }, 6000);
  }, [input]);

  useEffect(() => {
    return () => {
      if (collapseTimer.current) clearTimeout(collapseTimer.current);
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    };
  }, []);

  async function startRecording() {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = mediaStream;
      chunksRef.current = [];
      audioBlobRef.current = null;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(mediaStream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        audioBlobRef.current = new Blob(chunksRef.current, { type: mimeType });
        streamRef.current?.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      };

      recorder.start();
      setRecording(true);
      setRecordingDone(false);
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((t) => t + 1), 1000);
    } catch {
      // Permission denied or no mic available - silently ignore
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
    setRecordingDone(true);
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }

  function cancelRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    audioBlobRef.current = null;
    setRecording(false);
    setRecordingDone(false);
    setElapsed(0);
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }

  function reRecord() {
    cancelRecording();
    startRecording();
  }

  function postRecording() {
    if (audioBlobRef.current) {
      onAudioReady(audioBlobRef.current);
    }
    audioBlobRef.current = null;
    chunksRef.current = [];
    mediaRecorderRef.current = null;
    setRecording(false);
    setRecordingDone(false);
    setElapsed(0);
  }

  function formatTime(s: number) {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  function handleExpand() {
    setExpanded(true);
    setTimeout(() => inputRef.current?.focus(), 100);
  }

  function handleSendAndCollapse() {
    onSend();
    setExpanded(false);
  }

  return (
    <div className="flex-shrink-0 pb-5 pt-2 px-4 md:px-6">
      <div className="max-w-3xl mx-auto">
        {/* Desktop: always show full chatbox */}
        <div className="hidden md:flex items-center gap-3 bg-white border border-brain-border rounded-2xl px-4 py-3 shadow-sm">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder="Escribe un mensaje o sube un archivo..."
            className="flex-1 bg-transparent text-[13px] text-gray-800 placeholder-[#999] focus:outline-none"
          />
          <div className="flex items-center gap-1.5">
            <button
              onClick={onFileClick}
              title="Adjuntar archivo"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#888] hover:text-gray-600 hover:bg-brain-surface transition-colors"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <button
              onClick={startRecording}
              title="Grabar audio"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#888] hover:text-gray-600 hover:bg-brain-surface transition-colors"
            >
              <Mic className="w-4 h-4" />
            </button>
            <button
              onClick={onImageClick}
              title="Subir imagen"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#888] hover:text-gray-600 hover:bg-brain-surface transition-colors"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <button
              onClick={onSend}
              className="w-8 h-8 flex items-center justify-center rounded-lg bg-brain-accent text-white hover:bg-brain-accent-hover transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile: voice-first with expandable chatbox */}
        <div className="md:hidden">
          {recording ? (
            /* Recording state - seamless transformation from mic button */
            <div className="flex flex-col items-center gap-3">
              {/* Mic button transforms: same position, now blue with pulse rings */}
              <div className="relative flex items-center justify-center">
                <div className="absolute w-20 h-20 rounded-full border border-[#3B82F6]/20 animate-recording-ring" />
                <div className="absolute w-20 h-20 rounded-full border border-[#3B82F6]/10 animate-recording-ring-delayed" />
                <button
                  onClick={stopRecording}
                  className="relative w-16 h-16 flex items-center justify-center rounded-full bg-white border border-[#3B82F6]/30 text-[#3B82F6] shadow-sm active:scale-95 transition-transform"
                >
                  <Square className="w-5 h-5 fill-[#3B82F6]" />
                </button>
              </div>

              {/* Sound wave bars */}
              <div className="flex items-end justify-center gap-[3px] h-7">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div
                    key={i}
                    className="w-[2.5px] rounded-full bg-[#3B82F6] animate-sound-wave"
                    style={{ animationDelay: `${i * 0.07}s`, height: '100%' }}
                  />
                ))}
              </div>

              {/* Timer */}
              <span className="text-[12px] font-mono font-medium text-[#3B82F6]">{formatTime(elapsed)}</span>

              {/* Cancel */}
              <button
                onClick={cancelRecording}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] text-[#999] hover:text-[#666] transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancelar</span>
              </button>
            </div>
          ) : recordingDone ? (
            /* Done state - waveform preview + actions */
            <div className="flex flex-col items-center gap-3">
              {/* Static waveform */}
              <div className="flex items-end justify-center gap-[3px] h-7">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div
                    key={i}
                    className="w-[2.5px] rounded-full bg-[#3B82F6]/50"
                    style={{ height: `${20 + Math.sin(i * 0.8) * 45 + 30}%` }}
                  />
                ))}
              </div>

              {/* Duration */}
              <span className="text-[12px] font-mono font-medium text-[#555]">{formatTime(elapsed)}</span>

              {/* Actions row */}
              <div className="flex items-center gap-2.5">
                <button
                  onClick={cancelRecording}
                  className="w-9 h-9 flex items-center justify-center rounded-full border border-[#E5E3DC] text-[#999] hover:text-[#666] hover:border-[#ccc] transition-colors"
                  title="Cancelar"
                >
                  <X className="w-4 h-4" />
                </button>
                <button
                  onClick={reRecord}
                  className="w-9 h-9 flex items-center justify-center rounded-full border border-[#E5E3DC] text-[#999] hover:text-[#666] hover:border-[#ccc] transition-colors"
                  title="Regrabar"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  onClick={postRecording}
                  className="w-12 h-12 flex items-center justify-center rounded-full bg-[#3B82F6] text-white shadow-sm hover:bg-[#2563EB] active:scale-95 transition-all"
                  title="Enviar"
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
            </div>
          ) : !expanded ? (
            /* Idle state - mic button */
            <div className="flex flex-col items-center gap-2">
              <button
                onClick={startRecording}
                title="Toca para hablar"
                className="w-16 h-16 flex items-center justify-center rounded-full bg-white border border-[#D4D7DC] text-[#3B82F6] shadow-sm active:scale-95 transition-transform"
              >
                <Mic className="w-7 h-7" />
              </button>
              <span className="text-[11px] text-[#999] font-medium">Toca para hablar</span>
              <button
                onClick={handleExpand}
                className="mt-1 flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-brain-border bg-white text-[11px] text-[#777] hover:text-gray-600 hover:border-gray-300 transition-colors"
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>Escribir</span>
              </button>
            </div>
          ) : (
            /* Expanded text input */
            <div className="flex items-center gap-2 bg-white border border-brain-border rounded-2xl px-3 py-2.5 shadow-sm animate-fade-in">
              <button
                onClick={() => { setExpanded(false); startRecording(); }}
                title="Volver a voz"
                className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-full bg-white border border-[#D4D7DC] text-[#3B82F6] active:scale-95 transition-transform"
              >
                <Mic className="w-4 h-4" />
              </button>
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => { setInput(e.target.value); scheduleCollapse(); }}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onBlur={scheduleCollapse}
                placeholder="Escribe aqui..."
                className="flex-1 bg-transparent text-[13px] text-gray-800 placeholder-[#999] focus:outline-none min-w-0"
              />
              <button
                onClick={onFileClick}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[#888] hover:text-gray-600 transition-colors"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                onClick={onImageClick}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-[#888] hover:text-gray-600 transition-colors"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <button
                onClick={handleSendAndCollapse}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#3B82F6] text-white hover:bg-[#2563EB] transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-semibold text-gray-900">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="px-1 py-0.5 rounded bg-brain-surface text-[11px] font-mono text-brain-accent">{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

function SimpleMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Table: header line followed by separator line (---|---)
    if (line.includes('|') && i + 1 < lines.length && /^\|?[\s\-|]+\|?$/.test(lines[i + 1])) {
      const headers = line.split('|').map(c => c.trim()).filter(c => c);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|')) {
        rows.push(lines[i].split('|').map(c => c.trim()).filter(c => c));
        i++;
      }
      elements.push(
        <div key={`table-${i}`} className="my-2 rounded-lg border border-brain-border overflow-hidden">
          <table className="w-full">
            <thead className="bg-brain-surface">
              <tr>
                {headers.map((h, j) => (
                  <th key={j} className="px-3 py-2 text-left text-[10px] font-semibold uppercase text-[#888] border-b border-brain-border">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-brain-border">
              {rows.map((row, j) => (
                <tr key={j} className="hover:bg-brain-surface/50 transition-colors">
                  {row.map((cell, k) => (
                    <td key={k} className="px-3 py-2 text-[11px] text-gray-700">{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*] /.test(lines[i])) {
        items.push(lines[i].slice(2));
        i++;
      }
      elements.push(
        <ul key={`ul-${i}`} className="my-1 ml-4 space-y-0.5 list-disc">
          {items.map((item, j) => <li key={j} className="text-[12px]">{renderInline(item)}</li>)}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\. /, ''));
        i++;
      }
      elements.push(
        <ol key={`ol-${i}`} className="my-1 ml-4 space-y-0.5 list-decimal">
          {items.map((item, j) => <li key={j} className="text-[12px]">{renderInline(item)}</li>)}
        </ol>
      );
      continue;
    }

    // Empty line — skip
    if (!line.trim()) { i++; continue; }

    // Regular paragraph
    elements.push(<p key={`p-${i}`} className="my-1">{renderInline(line)}</p>);
    i++;
  }

  return <>{elements}</>;
}

interface ProdPreviewItem {
  nombre?: string; marca?: string; part_number?: string;
  precio_costo?: string | number; moneda?: string; imagen_url?: string;
  descripcion?: string; caracteristicas?: string[]; url_origen?: string;
}

// ── Widget de COTEJO de ORDEN DE COMPRA (Fase 1: previo, no escribe al CRM) ──
interface CotejoPOData {
  po?: { cliente?: string; po_number?: string; moneda?: string; formato?: string; notas?: string };
  cotejo?: {
    cuenta?: { id: string; nombre: string; url: string } | null;
    ya_existe?: boolean;
    so?: { id: string; numero: string; so_stage?: string; url: string };
    items?: {
      part_number: string; part_number_cotizacion?: string;
      cantidad_po?: number | null; cantidad_cotizacion?: number | null;
      precio_po?: number | null; precio_cotizacion?: number | null; estado: string;
      match_parcial?: boolean; cotizacion?: { id: string; nombre: string } | null; en_varias?: boolean;
    }[];
    cotizaciones_candidatas?: {
      id: string; nombre: string; items_cubiertos: number; total_items_po: number; items_precio_ok?: number; puntaje?: number; coincidencia?: string; cerrada?: boolean;
      valid_until?: string; quote_stage?: string; vigente?: boolean; motivo?: string; url: string;
      referenciada?: boolean;
    }[];
    discrepancias?: string[];
    todo_ok?: boolean;
    ambiguo?: boolean;
    forzada?: boolean;
    ventas_previas?: { tipo: string; numero: string; fecha: string; descripcion: string; precio: number | null; cantidad: number | null; coincide_precio: boolean; coincide_descripcion: boolean; url: string }[];
    resumen?: string;
    avisos?: string[];
    so_draft?: SODraft | null;
  };
}

interface SODraft {
  puede_crear?: boolean;
  cuenta_id: string; cuenta_nombre: string;
  quote_id: string; quote_nombre: string;
  quote_vigente?: boolean; quote_stage?: string; quote_referenciada?: boolean;
  currency_id?: string; moneda?: string; terms?: string;
  po_number?: string; para_nosotros?: boolean | null; aviso_vigencia?: boolean; file_url?: string;
  lineas: { part_number: string; descripcion?: string; unit_price?: number | null;
            quote_qty?: number | null; po_qty?: number | null; pedido?: boolean;
            incluir_default?: boolean; cantidad?: number | null; precio_po?: number | null; precio?: number | null }[];
  origen?: Record<string, string>;
}

interface CotejoProveedorLink {
  ok: boolean; url: string; nombre?: string; marca?: string; part_number?: string;
  precio_costo?: string | number; moneda?: string; imagen_url?: string;
  part_number_so?: string; descripcion_so?: string; tipo_match?: string; match_parcial?: boolean;
}
interface CotejoProveedorGrupo {
  so_id: string; so_nombre?: string; so_numero?: string | number; so_url: string;
  cliente?: string; currency_id?: string; moneda_codigo?: string; moneda_so_id?: string;
  monedas_opciones?: { id: string; codigo: string; nombre: string }[]; terminos_pago?: string; terminos_origen?: string; terminos_documento?: string; terminos_usuario?: string; proveedor_documento?: string; proveedor_leido?: string; sin_terminos_pago?: boolean;
  tax_code_id?: string; sin_moneda?: boolean; proveedor_extranjero?: boolean; iva_texto?: string; iva_incierto?: boolean;
  ya_comprado?: { id: string; nombre: string; url: string } | null;
  proveedor_nombre?: string;
  lineas: { name: string; mfr_part_no?: string; quantity: number; unit_price?: number; piezas_por_paquete?: number; cantidad_so?: number | null }[];
  links: CotejoProveedorLink[];
}
interface CotejoProveedorData {
  links?: CotejoProveedorLink[];
  cotejo?: {
    error?: string;
    grupos?: CotejoProveedorGrupo[];
    sin_match?: CotejoProveedorLink[];
    resumen?: string;
  };
}

function Prov({ label, val, src }: { label: string; val?: string; src?: string }) {
  return (
    <div>
      <span className="text-gray-500">{label}: </span>
      <span className="text-gray-900 font-medium">{val || '—'}</span>
      {src && <span className="block text-[10px] text-gray-500">{src}</span>}
    </div>
  );
}

function CotejoPOWidget({ data, streamId, yaConfirmado, onProcesando }: { data: CotejoPOData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const po = data.po || {};
  const c = data.cotejo || {};
  const draft = c.so_draft || null;
  // El previo de lo que se va a crear se muestra abierto desde el principio siempre que haya borrador: el usuario
  // debe ver y aprobar lo que se guardará (antes solo se abría solo si había elegido la cotización a mano).
  const [showPrev, setShowPrev] = useState(!!data.cotejo?.forzada || !!data.cotejo?.so_draft);
  type LineaEdit = { precio: string; descripcion: string; mfr: string; cantidad: string };
  const [edits, setEdits] = useState<Record<string, LineaEdit>>(() => Object.fromEntries(
    (data.cotejo?.so_draft?.lineas || []).map((l) => [l.part_number, {
      precio: l.precio != null ? String(l.precio) : (l.unit_price != null ? String(l.unit_price) : ''),
      descripcion: l.descripcion || '', mfr: l.part_number || '', cantidad: l.cantidad != null ? String(l.cantidad) : '' }])));
  const setEdit = (k: string, f: keyof LineaEdit, v: string) => setEdits((p) => ({ ...p, [k]: { ...p[k], [f]: v } }));
  const [incluidas, setIncluidas] = useState<Set<string>>(
    () => new Set((draft?.lineas || []).filter((l) => l.incluir_default).map((l) => l.part_number)));
  // yaConfirmado viene del historial (¿ya hay un [SO_CREADA] más adelante en el stream?) — evita
  // que un refresh de página reactive el botón y se dupliquen registros en el CRM.
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo'>(yaConfirmado ? 'listo' : 'idle');
  const [quoteSel, setQuoteSel] = useState<string>('');
  const [eligiendo, setEligiendo] = useState(false);

  async function confirmarEleccion() {
    if (!quoteSel || !streamId) return;
    setEligiendo(true);
    onProcesando?.('🔎 Recotejando con la cotización elegida…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user',
      content: 'Elijo esta cotización',
      procesado: false,
      metadata: { so_action: 'elegir_cotizacion', po, quote_id: quoteSel },
    });
  }

  // Ya existe una Sales Order para este PO — no hay nada que cotejar ni crear, solo confirmarlo.
  if (c.ya_existe) {
    return (
      <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
          <span className="text-[13px]">🧾</span>
          <span className="text-[12px] font-semibold text-gray-900">Orden de compra</span>
          {po.po_number && <span className="text-[11px] font-mono text-gray-600">· {po.po_number}</span>}
        </div>
        <div className="px-4 py-3 bg-brain-success-bg">
          <p className="text-[12px] text-brain-success font-medium">✓ Ya existe esta Sales Order — no hace falta crear otra.</p>
          {c.so && (
            <a href={c.so.url} target="_blank" rel="noreferrer" className="inline-block mt-1.5 text-[12px] text-brain-accent hover:underline">
              Ver {c.so.numero} en 1CRM{c.so.so_stage ? ` · ${c.so.so_stage}` : ''}
            </a>
          )}
        </div>
      </div>
    );
  }

  async function confirmarCrear() {
    if (!draft || !streamId) return;
    setEstado('creando');
    onProcesando?.('🧾 Creando la Sales Order en 1CRM… Te aviso al terminar.');
    const lineas = (draft.lineas || []).map((l) => {
      const e = edits[l.part_number];
      return {
        part_number: l.part_number, incluir: incluidas.has(l.part_number),
        cantidad: e?.cantidad !== '' && e?.cantidad != null ? Number(e.cantidad) : l.cantidad,
        precio: e?.precio !== '' && e?.precio != null ? Number(e.precio) : undefined,
        descripcion: e?.descripcion || undefined, mfr_part_no: e?.mfr ?? undefined,
      };
    });
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user',
      content: `Crear Sales Order (PO ${draft.po_number || ''})`,
      procesado: false,
      metadata: { so_action: 'crear', draft: {
        cuenta_id: draft.cuenta_id, currency_id: draft.currency_id, terms: draft.terms,
        po_number: draft.po_number, quote_id: draft.quote_id, file_url: draft.file_url, lineas,
      } },
    });
    setEstado('listo');
  }

  const items = c.items || [];
  const cands = c.cotizaciones_candidatas || [];
  const disc = c.discrepancias || [];
  const money = (n?: number | null) =>
    (n === null || n === undefined) ? '—' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
  const badge = (e: string) =>
    e === 'ok' ? { t: 'OK', c: 'bg-brain-success-bg text-brain-success' }
      : e === 'precio_distinto' ? { t: 'Precio ≠', c: 'bg-brain-warning-bg text-amber-700' }
        : { t: 'No está', c: 'bg-brain-error-bg text-brain-error' };

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">🧾</span>
        <span className="text-[12px] font-semibold text-gray-900">Orden de compra</span>
        {po.po_number && <span className="text-[11px] font-mono text-gray-600">· {po.po_number}</span>}
        {po.formato && <span className="ml-auto text-[10px] uppercase tracking-wider text-gray-600">{po.formato}</span>}
      </div>

      {/* Cliente / cuenta */}
      <div className="px-4 py-2.5 border-b border-brain-border text-[12px]">
        <span className="text-gray-500">Cliente </span>
        <span className="text-gray-900">{po.cliente || '—'}</span>
        {c.cuenta ? (
          <a href={c.cuenta.url} target="_blank" rel="noreferrer" className="ml-2 text-brain-accent hover:underline">✓ cuenta en CRM</a>
        ) : (
          <span className="ml-2 text-brain-error">⚠ sin cuenta en CRM</span>
        )}
      </div>

      {/* Avisos duros (p.ej. cuenta no encontrada) */}
      {(c.avisos || []).length > 0 && (
        <div className="px-4 py-2.5 border-b border-brain-border bg-brain-error-bg">
          {(c.avisos || []).map((a, i) => <p key={i} className="text-[12px] text-brain-error">{a}</p>)}
        </div>
      )}

      {/* Tabla de productos */}
      {items.length > 0 && (
        <div className="px-2 py-1 overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-gray-600 text-[10px] uppercase tracking-wider">
                <th className="text-left font-medium px-2 py-1.5">Parte</th>
                <th className="text-right font-medium px-2 py-1.5">Cant. PO</th>
                <th className="text-right font-medium px-2 py-1.5">Precio PO</th>
                <th className="text-right font-medium px-2 py-1.5">Precio cotiz.</th>
                <th className="text-left font-medium px-2 py-1.5">Estado</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => {
                const b = it.match_parcial ? { t: '≈ Verificar', c: 'bg-brain-warning-bg text-amber-700' } : badge(it.estado);
                const distinta = it.part_number_cotizacion && it.part_number_cotizacion !== it.part_number;
                return (
                  <tr key={i} className="border-t border-brain-border">
                    <td className="px-2 py-1.5 font-mono text-gray-900">
                      {it.part_number}
                      {distinta && <span className="block text-[10px] text-amber-600">cotiz.: {it.part_number_cotizacion}</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right text-gray-700">{it.cantidad_po ?? '—'}</td>
                    <td className="px-2 py-1.5 text-right text-gray-700">{money(it.precio_po)}</td>
                    <td className={`px-2 py-1.5 text-right ${it.estado === 'precio_distinto' ? 'text-amber-700' : 'text-gray-700'}`}>{money(it.precio_cotizacion)}</td>
                    <td className="px-2 py-1.5"><span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${b.c}`}>{b.t}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Ventas previas al cliente (facturas / SO) que coinciden en descripción y/o precio */}
      {(c.ventas_previas || []).length > 0 && (
        <div className="px-4 py-2.5 border-t border-brain-border bg-brain-success-bg">
          <p className="text-[10px] uppercase tracking-wider text-brain-success mb-1.5">Ya se vendió antes a este cliente</p>
          <div className="space-y-1">
            {(c.ventas_previas || []).map((v, i) => (
              <div key={i} className="flex items-center gap-2 text-[12px] flex-wrap">
                <a href={v.url} target="_blank" rel="noreferrer" className="text-gray-900 hover:text-brain-accent">{v.tipo} {v.numero}{v.fecha ? ` · ${v.fecha}` : ''}</a>
                <span className="text-gray-700 truncate">{v.descripcion}</span>
                <span className="text-gray-700 flex-shrink-0">${(v.precio ?? 0).toLocaleString('es-MX')}</span>
                {v.coincide_precio && <span className="flex-shrink-0 text-[10px] px-1 py-0.5 rounded bg-brain-success-bg text-brain-success border border-brain-success/30">precio idéntico</span>}
                {v.coincide_descripcion && <span className="flex-shrink-0 text-[10px] px-1 py-0.5 rounded bg-brain-success-bg text-brain-success border border-brain-success/30">misma descripción</span>}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-600 mt-1.5">Esa línea no está en ninguna cotización abierta; elige la cotización más cercana abajo y deja el precio del PO en el previo.</p>
        </div>
      )}

      {/* Cotizaciones candidatas — si es AMBIGUO (varias, sin match exacto, ninguna citada en el
          PO), se vuelve un picker: el usuario elige cuál es y se recoteja con esa como referencia.
          Si no es ambiguo, se muestra solo informativo como antes. */}
      {cands.length > 0 && (
        <div className="px-4 py-2.5 border-t border-brain-border">
          <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1.5">
            {c.ambiguo ? '¿Cuál cotización es?' : 'Cotización de referencia (candidatas)'}
          </p>
          {c.ambiguo && <p className="text-[11px] text-amber-700 mb-1.5">Hay más de una cotización posible y ninguna es claramente la única que coincide en parte y precio. Te las muestro de mayor a menor coincidencia — elige una para convertirla en Sales Order.</p>}
          <div className="space-y-1">
            {cands.map((q) => (
              <label key={q.id} className={`flex items-center gap-2 text-[12px] ${c.ambiguo ? 'cursor-pointer' : ''}`}>
                {c.ambiguo ? (
                  <input type="radio" name={`quote-${streamId}`} checked={quoteSel === q.id} onChange={() => setQuoteSel(q.id)} className="accent-brain-accent flex-shrink-0" />
                ) : (
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${q.vigente ? 'bg-brain-success' : 'bg-brain-error'}`} />
                )}
                <a href={q.url} target="_blank" rel="noreferrer" onClick={(e) => c.ambiguo && e.stopPropagation()} className="text-gray-900 hover:text-brain-accent truncate">{q.nombre}</a>
                {q.referenciada && <span className="flex-shrink-0 text-[10px] px-1 py-0.5 rounded bg-brain-accent/15 text-brain-accent">★ citada en el PO</span>}
                {(q.cerrada || q.quote_stage === 'Closed Accepted') && <span className="flex-shrink-0 text-[10px] px-1 py-0.5 rounded bg-gray-100 text-gray-600">cerrada</span>}
                {c.ambiguo && q.coincidencia && <span className="flex-shrink-0 text-[10px] px-1 py-0.5 rounded bg-gray-100 text-gray-600">{(cands.indexOf(q) + 1)}º · {q.coincidencia}</span>}
                <span className="text-gray-500 flex-shrink-0">cubre {q.items_cubiertos}/{q.total_items_po}</span>
                {q.items_precio_ok !== undefined && (
                  <span className={`flex-shrink-0 text-[10px] px-1 py-0.5 rounded ${q.items_precio_ok >= q.total_items_po ? 'bg-brain-success-bg text-brain-success' : 'bg-brain-warning-bg text-amber-700'}`}>
                    precio {q.items_precio_ok >= q.total_items_po ? 'coincide' : `≠ (${q.items_precio_ok}/${q.total_items_po})`}
                  </span>
                )}
                <span className={`ml-auto flex-shrink-0 text-[11px] ${q.vigente ? 'text-gray-500' : 'text-brain-error'}`}>
                  {q.vigente ? (q.valid_until ? `vigente ${q.valid_until}` : 'vigente') : (q.motivo || 'no vigente')}
                </span>
              </label>
            ))}
          </div>
          {c.ambiguo && (
            <button onClick={confirmarEleccion} disabled={!quoteSel || eligiendo}
              className="mt-2 px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
              {eligiendo ? 'Preparando…' : 'Elegir y ver previo'}
            </button>
          )}
        </div>
      )}

      {/* Discrepancias */}
      {disc.length > 0 && (
        <div className="px-4 py-2.5 border-t border-brain-border bg-brain-warning-bg">
          <p className="text-[10px] uppercase tracking-wider text-amber-600 mb-1">Revisar antes de continuar</p>
          {disc.map((d, i) => <p key={i} className="text-[12px] text-amber-700 leading-snug">• {d}</p>)}
        </div>
      )}

      {/* Generar Sales Order (Fase 2) — botón + previo interactivo */}
      {draft ? (
        <div className="border-t border-brain-border">
          {!showPrev ? (
            <div className="px-4 py-2.5 flex items-center gap-2">
              <span className="text-[12px] text-gray-600">{c.resumen}</span>
              <button onClick={() => setShowPrev(true)}
                className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white hover:bg-brain-accent-hover transition-colors">
                Generar Sales Order
              </button>
            </div>
          ) : (
            <div className="px-4 py-3 space-y-3">
              <p className="text-[11px] uppercase tracking-wider text-brain-accent">Previo de la Sales Order</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                <Prov label="Cliente" val={draft.cuenta_nombre} src={draft.origen?.cuenta} />
                <Prov label="Cotización" val={draft.quote_nombre} src={draft.origen?.cotizacion} />
                <Prov label="Nº orden" val={draft.po_number} src={draft.origen?.po_number} />
                <Prov label="Moneda" val={draft.moneda} src={draft.origen?.moneda} />
                <Prov label="Términos" val={draft.terms || '—'} src={draft.origen?.terminos} />
              </div>
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-wider text-gray-600">Productos (elige cuáles van a la orden)</p>
                {(draft.lineas || []).map((l) => {
                  const e = edits[l.part_number] || { precio: '', descripcion: '', mfr: '', cantidad: '' };
                  const dif = l.precio_po != null && l.unit_price != null && Math.abs(l.precio_po - l.unit_price) > 0.01;
                  const inp = 'border border-brain-border rounded px-1.5 py-1 text-[12px] text-gray-900 bg-white focus:outline-none focus:border-brain-accent';
                  return (
                    <div key={l.part_number} className="border border-brain-border rounded-md p-2 space-y-1.5">
                      <label className="flex items-center gap-2 text-[12px] cursor-pointer">
                        <input type="checkbox" checked={incluidas.has(l.part_number)}
                          onChange={(ev) => setIncluidas((prev) => { const n = new Set(prev); if (ev.target.checked) n.add(l.part_number); else n.delete(l.part_number); return n; })}
                          className="accent-brain-accent" />
                        <span className="text-gray-900 truncate">{l.descripcion || l.part_number}</span>
                        <span className={`text-[10px] px-1 rounded ${l.pedido ? 'bg-brain-success-bg text-brain-success' : 'bg-gray-100 text-gray-500'}`}>
                          {l.pedido ? 'pedido' : 'no pedido'}
                        </span>
                      </label>
                      {incluidas.has(l.part_number) && (
                        <div className="grid grid-cols-6 gap-1.5 items-end">
                          <label className="col-span-2 text-[10px] text-gray-500">Nº de parte
                            <input value={e.mfr} onChange={(ev) => setEdit(l.part_number, 'mfr', ev.target.value)} className={`${inp} w-full font-mono`} /></label>
                          <label className="col-span-1 text-[10px] text-gray-500">Cant.
                            <input type="number" value={e.cantidad} onChange={(ev) => setEdit(l.part_number, 'cantidad', ev.target.value)} className={`${inp} w-full`} /></label>
                          <label className="col-span-1 text-[10px] text-gray-500">Precio unit.
                            <input type="number" step="0.01" value={e.precio} onChange={(ev) => setEdit(l.part_number, 'precio', ev.target.value)} className={`${inp} w-full`} /></label>
                          <label className="col-span-2 text-[10px] text-gray-500">Descripción
                            <input value={e.descripcion} onChange={(ev) => setEdit(l.part_number, 'descripcion', ev.target.value)} className={`${inp} w-full`} /></label>
                        </div>
                      )}
                      {dif && (
                        <p className="text-[10px] text-amber-700">Precio del PO ${l.precio_po?.toLocaleString('es-MX')} vs cotizado ${l.unit_price?.toLocaleString('es-MX')} — se usa el que dejes en "Precio unit.".</p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desglose de totales (Subtotal, IVA 16%, Total) sobre los productos seleccionados */}
              {(() => {
                const subtotal = (draft.lineas || [])
                  .filter((l) => incluidas.has(l.part_number))
                  .reduce((a, l) => {
                    const e = edits[l.part_number];
                    const precio = e?.precio !== '' && e?.precio != null ? Number(e.precio)
                      : (l.precio != null ? l.precio : l.unit_price != null ? l.unit_price : 0);
                    const cantidad = e?.cantidad !== '' && e?.cantidad != null ? Number(e.cantidad)
                      : (l.cantidad != null ? l.cantidad : l.po_qty != null ? l.po_qty : l.quote_qty ?? 0);
                    return a + (Number(precio) || 0) * (Number(cantidad) || 0);
                  }, 0);
                const iva = subtotal * 0.16;
                const total = subtotal + iva;
                const cod = draft.moneda || 'MXN';
                const mxn = (n: number) => `${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cod}`;
                if (incluidas.size === 0) return null;
                return (
                  <div className="border-t border-brain-border pt-2 mt-1 space-y-0.5 text-[12px]">
                    <div className="flex justify-between text-gray-700">
                      <span>Subtotal</span><span className="text-gray-900">{mxn(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-gray-700">
                      <span>IVA 16%</span><span className="text-gray-900">{mxn(iva)}</span>
                    </div>
                    <div className="flex justify-between font-semibold pt-0.5 border-t border-brain-border">
                      <span className="text-gray-900">Total</span><span className="text-gray-900">{mxn(total)}</span>
                    </div>
                  </div>
                );
              })()}
              {draft.aviso_vigencia && draft.puede_crear && (
                <p className="text-[11px] text-amber-700">⚠ Esta cotización está vencida o no vigente; se crea de todos modos solo si confirmas aquí.</p>
              )}
              {draft.file_url && (
                <p className="text-[11px] text-gray-600">📎 El PO original se guardará en Documentos de 1CRM, ligado a la SO y en su campo «SalesOrder».</p>
              )}
              {!draft.puede_crear && (
                <p className="text-[11px] text-amber-700">
                  ⚠ No se puede crear aún: {draft.quote_vigente === false ? 'la cotización de referencia está vencida' : draft.para_nosotros === false ? 'confirma que la orden es para nosotros' : 'revisa las discrepancias'}.
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button onClick={() => setShowPrev(false)} className="text-[12px] text-gray-500 hover:text-gray-700">Cancelar</button>
                <button onClick={confirmarCrear} disabled={!draft.puede_crear || estado !== 'idle' || incluidas.size === 0}
                  className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
                  {estado === 'creando' ? 'Creando…' : estado === 'listo' ? 'Enviado ✓' : 'Sí, generar Sales Order'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="px-4 py-2 border-t border-brain-border flex items-center gap-2">
          <span className={`text-[12px] ${c.todo_ok ? 'text-brain-success' : 'text-gray-600'}`}>
            {c.todo_ok ? '✓ Todo coincide' : (c.resumen || 'Cotejo completado')}
          </span>
          <span className="ml-auto text-[10px] text-gray-600">Previo · no se ha creado nada en el CRM</span>
        </div>
      )}
    </div>
  );
}

function SOCreadaWidget({ data }: { data: { so_numero?: string | number; nombre?: string; url: string; lineas_finales?: number } }) {
  return (
    <div className="bg-white border border-brain-success/30 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>✅</span>
        <span className="text-[13px] font-semibold text-gray-900">Sales Order creada</span>
        {data.so_numero !== undefined && <span className="text-[12px] font-mono text-gray-600">#{data.so_numero}</span>}
      </div>
      <div className="px-4 pb-3 text-[12px] text-gray-700 space-y-1">
        {data.nombre && <p className="break-words">{data.nombre}</p>}
        <p className="text-gray-500">{data.lineas_finales} línea(s) · cotización marcada Aceptada</p>
        {data.url && <a href={data.url} target="_blank" rel="noreferrer" className="inline-block text-brain-accent hover:underline">Ver en 1CRM →</a>}
      </div>
    </div>
  );
}

// Compra a proveedor (stream 'compras'): agrupa los links leídos por la Sales Order con la que
// machearon. El usuario incluye/excluye grupos con checkbox (ej. si ya_comprado, arranca sin
// marcar para no duplicar sin querer) y confirma UNA vez — crea un PO+Bill por cada grupo incluido.
function CotejoProveedorWidget({ data, streamId, yaConfirmado, onProcesando }: { data: CotejoProveedorData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const c = data.cotejo || {};
  const grupos = c.grupos || [];
  const sinMatch = c.sin_match || [];
  const [incluidos, setIncluidos] = useState<Set<string>>(
    () => new Set(grupos.filter((g) => !g.ya_comprado && !g.sin_terminos_pago).map((g) => g.so_id)));
  // yaConfirmado = ¿ya hay un [PO_CREADO] más adelante en el historial? Evita reactivar el botón
  // al refrescar la página y crear el PO/Bill dos veces.
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo' | 'cancelado'>(yaConfirmado ? 'listo' : 'idle');
  const money = (n?: number | string | null) =>
    (n === null || n === undefined || n === '') ? '—' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
  // BORRADOR editable del PO por grupo: lo que el usuario ve aquí es exactamente lo que se crea.
  type LineaDraft = { name: string; mfr_part_no?: string; quantity: number; unit_price?: number; piezas_por_paquete?: number; cantidad_so?: number | null };
  type Edit = { proveedor: string; currency_id: string; lineas: LineaDraft[]; iva?: 'auto' | 'con' | 'sin' };
  const [edits, setEdits] = useState<Record<string, Edit>>(() => Object.fromEntries(
    grupos.map((g) => [g.so_id, { proveedor: g.proveedor_nombre || '', currency_id: g.currency_id || '',
      lineas: g.lineas.map((l) => ({ ...l })) }])));
  const ed = (g: CotejoProveedorGrupo): Edit => edits[g.so_id] || { proveedor: g.proveedor_nombre || '', currency_id: g.currency_id || '', lineas: g.lineas };
  const setEd = (soId: string, patch: Partial<Edit>) => setEdits((prev) => ({ ...prev, [soId]: { ...prev[soId], ...patch } }));
  const setLinea = (soId: string, i: number, patch: Partial<LineaDraft>) => setEdits((prev) => ({
    ...prev, [soId]: { ...prev[soId], lineas: prev[soId].lineas.map((l, j) => j === i ? { ...l, ...patch } : l) } }));
  const totalDe = (e: Edit) => e.lineas.reduce((a, l) => a + (Number(l.unit_price) || 0) * (Number(l.quantity) || 0), 0);
  const nombrePO = (g: CotejoProveedorGrupo, e: Edit) => {
    const modelos = Array.from(new Set(e.lineas.map((l) => l.mfr_part_no).filter(Boolean))).join(', ');
    const base = `Compra para ${g.so_nombre || g.so_id}`;
    return modelos ? `${modelos} — ${base}` : base;
  };
  const monedaCodigo = (g: CotejoProveedorGrupo, e: Edit) =>
    (g.monedas_opciones || []).find((m) => m.id === e.currency_id)?.codigo || g.moneda_codigo || '';
  // Lo que impide crear el PO (el servidor lo valida también): moneda elegida y cantidad/precio > 0 en cada línea.
  const problemasDe = (g: CotejoProveedorGrupo): string[] => {
    const e = ed(g);
    const out: string[] = [];
    if (!e.currency_id) out.push('elige la moneda del proveedor');
    if (!e.lineas.length || e.lineas.some((l) => !(Number(l.quantity) > 0) || !(Number(l.unit_price) > 0))) out.push('cantidad y precio deben ser mayores a cero en cada línea');
    return out;
  };
  const gruposConProblema = grupos.filter((g) => incluidos.has(g.so_id) && problemasDe(g).length > 0);

  async function confirmarCrear() {
    if (!streamId || incluidos.size === 0) return;
    setEstado('creando');
    onProcesando?.('🛒 Creando la(s) orden(es) de compra en 1CRM… Te aviso al terminar.');
    const drafts = grupos.filter((g) => incluidos.has(g.so_id)).map((g) => {
      const e = ed(g);
      return {
        so_id: g.so_id, proveedor_nombre: e.proveedor, currency_id: e.currency_id,
        terminos_pago: g.terminos_pago, tax_code_id: g.tax_code_id,
        terminos_documento: g.terminos_documento || '', terminos_usuario: g.terminos_usuario || '', proveedor_documento: g.proveedor_documento || '', iva: e.iva || 'auto',
        lineas: e.lineas, nombre: `Compra para ${g.so_nombre || g.so_id}`,
      };
    });
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user',
      content: `Crear ${drafts.length} orden(es) de compra`,
      procesado: false,
      metadata: { po_action: 'crear', grupos: drafts },
    });
    setEstado('listo');
  }

  async function cancelar() {
    if (!streamId) return;
    setEstado('cancelado');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Cancelar — ninguna coincide', procesado: false,
      metadata: { cancelar_accion: true },
    });
  }

  if (c.error) {
    return (
      <div className="bg-white border border-brain-border rounded-xl px-4 py-2.5 text-[12px] text-brain-error">
        {c.error}
      </div>
    );
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">🛒</span>
        <span className="text-[12px] font-semibold text-gray-900">Compra a proveedor</span>
        <span className="ml-auto text-[10px] text-gray-600">{c.resumen}</span>
      </div>

      {grupos.map((g) => (
        <div key={g.so_id} className="px-4 py-2.5 border-b border-brain-border">
          <label className={`flex items-start gap-2 ${g.sin_terminos_pago ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
            <input type="checkbox" checked={incluidos.has(g.so_id)} disabled={g.sin_terminos_pago}
              onChange={(e) => setIncluidos((prev) => { const n = new Set(prev); if (e.target.checked) n.add(g.so_id); else n.delete(g.so_id); return n; })}
              className="accent-brain-accent mt-0.5 disabled:opacity-40" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[12px]">
                <a href={g.so_url} target="_blank" rel="noreferrer" className="text-gray-900 hover:text-brain-accent truncate">
                  {g.so_nombre} {g.so_numero !== undefined && `· #${g.so_numero}`}
                </a>
                {g.cliente && <span className="text-gray-500 flex-shrink-0">{g.cliente}</span>}
                {g.ya_comprado && (
                  <a href={g.ya_comprado.url} target="_blank" rel="noreferrer"
                    className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-brain-warning-bg text-amber-700 hover:underline">
                    ⚠ ya hay un PO para esta SO
                  </a>
                )}
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {g.terminos_pago && <span>Términos <span className="text-gray-700">{g.terminos_pago}</span>{g.terminos_origen === 'documento' ? ' (según el documento del proveedor; el proveedor aún no los tiene en 1CRM)' : g.terminos_origen === 'usuario' ? ' (los indicaste tú para este PO; la cuenta del proveedor no se modifica)' : ' (del proveedor)'}</span>}
              </p>
              {g.proveedor_leido && (
                <p className="text-[11px] text-amber-700 mt-0.5">
                  El documento dice «{g.proveedor_leido}»; usé la cuenta de proveedor «{g.proveedor_nombre}» que ya tienes en 1CRM (cámbiala abajo si no es).
                </p>
              )}
              {g.sin_terminos_pago && (
                <p className="text-[11px] text-brain-error mt-0.5">
                  ⚠ No encontré Condiciones de pago para «{g.proveedor_nombre}» en 1CRM (campo obligatorio). Escríbelas aquí abajo en el chat
                  (por ejemplo «100% advance» o «net 30»), o captúralas en la cuenta del proveedor y vuelve a mandar el link.
                </p>
              )}
              <div className="mt-1 space-y-0.5">
                {g.links.map((l, i) => (
                  <div key={i} className="flex items-center gap-2 text-[11px]">
                    {l.url ? (
                      <a href={l.url} target="_blank" rel="noreferrer" className="text-gray-600 hover:text-brain-accent truncate max-w-[240px]">
                        {l.nombre || l.url}
                      </a>
                    ) : (
                      <span className="text-gray-600 truncate max-w-[240px]">{l.nombre}</span>
                    )}
                    <span className="font-mono text-gray-500">{l.part_number}</span>
                    {l.match_parcial && (
                      <span className="px-1 py-0.5 rounded text-[10px] bg-brain-warning-bg text-amber-700">≈ verificar</span>
                    )}
                    <span className="ml-auto text-gray-500 flex-shrink-0">{money(l.precio_costo)} {l.moneda}</span>
                  </div>
                ))}
              </div>
            </div>
          </label>
          {incluidos.has(g.so_id) && edits[g.so_id] && estado === 'idle' && (() => {
            const e = ed(g);
            const inp = 'bg-white border border-brain-border rounded px-1.5 py-1 text-[11px] text-gray-900 focus:outline-none focus:border-brain-accent';
            return (
              <div className="mt-2 ml-6 rounded-lg border border-brain-border bg-gray-50/60 p-3 text-[11px] space-y-2">
                <p className="text-[10px] uppercase tracking-wider text-gray-500">Borrador del Purchase Order · lo que se va a crear</p>
                <div className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 items-center">
                  <span className="text-gray-500">Nombre del PO</span>
                  <span className="text-gray-900 break-words">{nombrePO(g, e)}</span>
                  <span className="text-gray-500">Proveedor</span>
                  <input className={inp} value={e.proveedor} onChange={(ev) => setEd(g.so_id, { proveedor: ev.target.value })} />
                  <span className="text-gray-500">Moneda</span>
                  <select className={`${inp} ${!e.currency_id ? 'border-brain-error' : ''}`} value={e.currency_id} onChange={(ev) => setEd(g.so_id, { currency_id: ev.target.value })}>
                    {!e.currency_id && <option value="">— elige la moneda del proveedor —</option>}
                    {(g.monedas_opciones || []).map((m) => <option key={m.id} value={m.id}>{m.codigo} — {m.nombre}</option>)}
                  </select>
                  <span className="text-gray-500">Condiciones</span>
                  <span className="text-gray-900">{g.terminos_pago || '—'} <span className="text-gray-500">({g.terminos_origen === 'documento' ? 'según el documento del proveedor' : g.terminos_origen === 'usuario' ? 'las indicaste tú' : 'del proveedor'}; si cambias el proveedor se releen al crear)</span></span>
                  <span className="text-gray-500">Ligado a</span>
                  <a href={g.so_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">{g.so_nombre} · #{g.so_numero} — {g.cliente}</a>
                  <span className="text-gray-500">Estado</span>
                  <span className="text-gray-900">Ordered</span>
                </div>
                <div>
                  <div className="grid grid-cols-[1fr_110px_56px_60px_84px_84px] gap-1.5 text-[10px] text-gray-500 mb-1">
                    <span>Producto</span><span>No. de parte</span><span>Cant. (paq.)</span><span>Pzs/paq</span><span>Precio u. (paq.)</span><span className="text-right">Importe</span>
                  </div>
                  {e.lineas.map((l, i) => (
                    <div key={i} className="mb-1"><div className="grid grid-cols-[1fr_110px_56px_60px_84px_84px] gap-1.5 items-center">
                      <input className={inp} value={l.name} onChange={(ev) => setLinea(g.so_id, i, { name: ev.target.value })} />
                      <input className={`${inp} font-mono`} value={l.mfr_part_no || ''} onChange={(ev) => setLinea(g.so_id, i, { mfr_part_no: ev.target.value })} />
                      <input className={inp} type="number" min={0} value={l.quantity} onChange={(ev) => setLinea(g.so_id, i, { quantity: Number(ev.target.value) })} />
                      <input className={inp} type="number" min={1} step="1" value={l.piezas_por_paquete ?? 1} onChange={(ev) => setLinea(g.so_id, i, { piezas_por_paquete: Math.max(1, Math.floor(Number(ev.target.value) || 1)) })} />
                      <input className={inp} type="number" min={0} step="0.01" value={l.unit_price ?? 0} onChange={(ev) => setLinea(g.so_id, i, { unit_price: Number(ev.target.value) })} />
                      <span className="text-right text-gray-900">{money((Number(l.unit_price) || 0) * (Number(l.quantity) || 0))}</span>
                    </div>
                    {(() => {
                      const paq = l.piezas_por_paquete ?? 1;
                      const piezas = (Number(l.quantity) || 0) * paq;
                      const pide = l.cantidad_so ?? null;
                      if (paq <= 1 && pide === null) return null;
                      const dif = pide === null ? 0 : piezas - pide;
                      return (
                        <p className={`text-[10px] mt-0.5 ${pide !== null && dif < 0 ? 'text-brain-error' : 'text-gray-500'}`}>
                          = {piezas.toLocaleString('es-MX')} pzas {paq > 1 ? `(${l.quantity} × ${paq})` : ''}
                          {pide !== null && ` · la venta pide ${pide.toLocaleString('es-MX')}`}
                          {pide !== null && dif < 0 && ` · ⚠ faltarían ${(-dif).toLocaleString('es-MX')}`}
                          {pide !== null && dif > 0 && ` · sobran ${dif.toLocaleString('es-MX')}`}
                          {paq > 1 && ' · el stock se suma en piezas'}
                        </p>
                      );
                    })()}
                    </div>
                  ))}
                  <div className="flex justify-end gap-2 pt-1 border-t border-brain-border text-gray-900 font-semibold">
                    <span>Total</span><span>{money(totalDe(e))} {monedaCodigo(g, e)}</span>
                  </div>
                </div>
                <p className="text-gray-500">
                  También se crea la <span className="text-gray-700">cuenta por pagar (Bill)</span> ligada al PO por el mismo total, con fecha de hoy, vencimiento según las condiciones del proveedor y esas mismas condiciones.
                </p>
                <div className={`flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 ${g.iva_incierto && (e.iva || 'auto') === 'auto' ? 'bg-brain-warning-bg' : ''}`}>
                  <span className="text-gray-500">IVA de las líneas</span>
                  <select className={inp} value={e.iva || 'auto'} onChange={(ev) => setEd(g.so_id, { iva: ev.target.value as 'auto' | 'con' | 'sin' })}>
                    <option value="auto">Automático</option>
                    <option value="con">Con IVA (proveedor nacional)</option>
                    <option value="sin">Sin IVA (proveedor extranjero)</option>
                  </select>
                  <span className="text-gray-700">{(e.iva || 'auto') === 'auto' ? (g.iva_texto || '') : (e.iva === 'con' ? 'Con IVA según el perfil fiscal del cliente' : 'Sin IVA')}</span>
                </div>
                {g.iva_incierto && (e.iva || 'auto') === 'auto' && (
                  <p className="text-amber-700">⚠ No sé si este proveedor es nacional o extranjero (no tiene país en 1CRM): lo decidí por la moneda. Si es nacional lleva IVA aunque cotice en USD; confírmalo arriba.</p>
                )}
                {problemasDe(g).length > 0 && (
                  <p className="text-brain-error">⚠ Antes de crear: {problemasDe(g).join('; ')}.</p>
                )}
              </div>
            );
          })()}
        </div>
      ))}

      {sinMatch.length > 0 && (
        <div className="px-4 py-2.5 border-b border-brain-border bg-brain-warning-bg">
          <p className="text-[10px] uppercase tracking-wider text-amber-600 mb-1">
            Sin Sales Order — ¿es un gasto general?
          </p>
          {sinMatch.map((l, i) => (
            <p key={i} className="text-[11px] text-amber-700/80 truncate">• {l.nombre || l.url}</p>
          ))}
        </div>
      )}

      <div className="px-4 py-2.5 flex items-center gap-2">
        <span className="text-[10px] text-gray-600">
          {estado === 'cancelado' ? 'Cancelado' : 'Previo · no se ha creado nada en el CRM'}
        </span>
        {estado === 'idle' && (
          <button onClick={cancelar} className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-600 border border-brain-border hover:text-gray-900 hover:border-gray-300 transition">
            Ninguna coincide
          </button>
        )}
        <button onClick={confirmarCrear} disabled={incluidos.size === 0 || estado !== 'idle' || gruposConProblema.length > 0}
          title={gruposConProblema.length > 0 ? 'Corrige lo marcado en rojo en el borrador' : undefined}
          className={`${estado === 'idle' ? '' : 'ml-auto'} px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition`}>
          {estado === 'creando' ? 'Creando…' : estado === 'listo' ? 'Enviado ✓' : estado === 'cancelado' ? 'Cancelado' : `Confirmar y crear ${incluidos.size || ''} PO(s)`}
        </button>
      </div>
    </div>
  );
}

interface POCreadoResultado { ok?: boolean; error?: string; po_id?: string; po_url?: string; bill_id?: string; bill_url?: string; so_url?: string | null; proveedor?: string; total?: number; moneda?: string; iva?: string; lineas_creadas?: number; lineas_esperadas?: number }
function POCreadoWidget({ data, streamId, onProcesando }: { data: { resultados?: POCreadoResultado[] }; streamId?: string; onProcesando?: (text: string) => void }) {
  const resultados = data.resultados || [];
  const [deshechos, setDeshechos] = useState<Set<number>>(new Set());

  async function deshacer(i: number, r: POCreadoResultado) {
    if (!streamId) return;
    setDeshechos((prev) => new Set(prev).add(i));
    onProcesando?.('↩️ Deshaciendo el Purchase Order y la cuenta por pagar…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer Purchase Order', procesado: false,
      metadata: { po_action: 'deshacer', po_id: r.po_id, bill_id: r.bill_id },
    });
  }

  return (
    <div className="bg-white border border-brain-success/30 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>✅</span>
        <span className="text-[13px] font-semibold text-gray-900">Purchase Order(s) creados</span>
      </div>
      <div className="px-4 pb-3 space-y-2">
        {resultados.map((r, i) => (
          <div key={i} className="text-[12px] text-gray-700 border-t border-brain-border pt-2 first:border-0 first:pt-0">
            {r.ok ? (
              <>
                <p className="text-gray-600">{r.proveedor} {r.total !== undefined && `· $${Number(r.total).toLocaleString('es-MX')} ${r.moneda || ''}`}</p>
                {r.iva && <p className="text-[11px] text-gray-500">{r.iva}</p>}
                {r.lineas_creadas !== undefined && r.lineas_creadas !== r.lineas_esperadas && (
                  <p className="text-[11px] text-brain-error">⚠ El PO quedó con {r.lineas_creadas} de {r.lineas_esperadas} líneas: revísalo en 1CRM.</p>
                )}
                <div className="flex items-center gap-3 mt-0.5">
                  {r.po_url && <a href={r.po_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Purchase Order →</a>}
                  {r.bill_url && <a href={r.bill_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Cuenta por pagar →</a>}
                  {r.so_url && <a href={r.so_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Sales Order →</a>}
                  {deshechos.has(i) ? (
                    <span className="ml-auto text-[11px] text-gray-500">Deshacer solicitado (revisa el aviso en el chat)</span>
                  ) : (
                    <button onClick={() => deshacer(i, r)} className="ml-auto text-[11px] text-brain-error hover:text-brain-error">
                      Deshacer
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-brain-error">{r.error || 'No se pudo crear'}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ETAPA 2 — PAGOS: comprobante leído → elegir la Bill correcta → registrar Payment
// ─────────────────────────────────────────────────────────────
interface BillCandidata { id: string; tipo?: 'bill' | 'invoice'; direccion?: 'outgoing' | 'incoming'; nombre: string; amount_due: number; currency_id?: string; cuenta?: string; proveedor?: string; url?: string; completo?: boolean; moneda?: string; moneda_coincide?: boolean; excede?: number }
interface CotejoPagoData {
  comprobante?: { monto?: number | null; moneda?: string; fecha?: string; referencia?: string; notas?: string; error?: string };
  cotejo?: { candidatas?: BillCandidata[]; multiples?: boolean; por_monto?: boolean };
}
function CotejoPagoWidget({ data, streamId, yaConfirmado, onProcesando }: { data: CotejoPagoData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const comp = data.comprobante || {};
  const cands = data.cotejo?.candidatas || [];
  const sinMatch = data.cotejo?.por_monto === false;
  const [sel, setSel] = useState<string>(cands.length === 1 ? cands[0].id : '');
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo' | 'cancelado'>(yaConfirmado ? 'listo' : 'idle');
  const money = (n?: number | null) => (n === null || n === undefined) ? '—' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
  const seleccionada = cands.find((c) => c.id === sel);

  async function confirmar() {
    if (!sel || !streamId) return;
    setEstado('creando');
    onProcesando?.('🧾 Registrando el pago… Te aviso al terminar.');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Registrar pago', procesado: false,
      metadata: { pago_action: 'confirmar', tipo: seleccionada?.tipo || 'bill', registro_id: sel, monto: comp.monto, datos_comprobante: comp },
    });
    setEstado('listo');
  }

  async function cancelar() {
    if (!streamId) return;
    setEstado('cancelado');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Cancelar — ninguna coincide', procesado: false,
      metadata: { cancelar_accion: true },
    });
  }

  async function iniciarRegistro(direccion: 'outgoing' | 'incoming') {
    if (!streamId) return;
    setEstado('cancelado'); // ya no aplica el cotejo de este widget — la conversación sigue por texto
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user',
      content: direccion === 'outgoing' ? 'Registrar como compra nueva a proveedor' : 'Registrar como cobro de un cliente nuevo',
      procesado: false,
      metadata: { pago_action: 'iniciar_registro', direccion, monto: comp.monto, datos_comprobante: comp },
    });
  }

  if (comp.error) {
    return <div className="bg-white border border-brain-border rounded-xl px-4 py-2.5 text-[12px] text-brain-error">{comp.error}</div>;
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">🧾</span>
        <span className="text-[12px] font-semibold text-gray-900">Comprobante de pago</span>
        <span className="ml-auto text-[12px] text-gray-700">{money(comp.monto)} {comp.moneda}</span>
      </div>
      {(comp.fecha || comp.referencia) && (
        <div className="px-4 py-2 border-b border-brain-border text-[11px] text-gray-500">
          {comp.fecha && <span>{comp.fecha}</span>}{comp.fecha && comp.referencia && ' · '}{comp.referencia}
        </div>
      )}
      <div className="px-4 py-2.5 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">
          {sinMatch ? 'Sin match exacto por monto — elige una manualmente, o registra como algo nuevo' : '¿A cuál cuenta corresponde?'}
        </p>
        {typeof comp.monto === 'number' && !comp.moneda && (
          <p className="text-[11px] text-amber-700">⚠ No pude leer la moneda del comprobante (MXN, USD o EUR). Verifica que coincida con la de la cuenta que elijas.</p>
        )}
        {cands.length === 0 && <p className="text-[12px] text-gray-500">No hay cuentas abiertas.</p>}
        {cands.map((b) => (
          <label key={b.id} className="flex items-center gap-2 text-[12px] cursor-pointer">
            <input type="radio" name={`bill-${streamId}`} checked={sel === b.id} onChange={() => setSel(b.id)} className="accent-brain-accent" />
            <span className={`text-[9px] px-1.5 py-0.5 rounded ${b.tipo === 'invoice' ? 'bg-brain-success-bg text-brain-success' : 'bg-brain-warning-bg text-amber-700'}`}>
              {b.tipo === 'invoice' ? 'Cobro de cliente' : 'Pago a proveedor'}
            </span>
            <span className="text-gray-900">{b.nombre}</span>
            <span className="text-gray-500">{b.cuenta || b.proveedor}</span>
            <span className="ml-auto text-gray-600">{money(b.amount_due)} {b.moneda} pendiente</span>
            {b.moneda_coincide === false && (
              <span className="text-[10px] text-brain-error">⚠ moneda distinta (comprobante {comp.moneda}, cuenta {b.moneda})</span>
            )}
            {typeof comp.monto === 'number' && b.moneda_coincide !== false && (
              <span className={`text-[10px] ${b.excede ? 'text-brain-error' : b.completo ? 'text-brain-success' : 'text-amber-700'}`}>
                {b.excede ? `⚠ excede el saldo por ${money(b.excede)}` : b.completo ? 'cubre el total' : `parcial — quedan ${money(b.amount_due - comp.monto)}`}
              </span>
            )}
          </label>
        ))}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2 flex-wrap">
        <span className="text-[10px] text-gray-600">
          {estado === 'cancelado' ? 'Cancelado' : 'Previo · no se ha registrado nada'}
        </span>
        {estado === 'idle' && sinMatch && (
          <>
            <button onClick={() => iniciarRegistro('outgoing')} className="px-3 py-1.5 rounded-md text-[11px] font-medium text-amber-700 border border-brain-warning/40 bg-brain-warning-bg hover:opacity-80 transition-opacity">
              Es compra nueva a proveedor
            </button>
            <button onClick={() => iniciarRegistro('incoming')} className="px-3 py-1.5 rounded-md text-[11px] font-medium text-brain-success border border-brain-success/40 bg-brain-success-bg hover:opacity-80 transition-opacity">
              Es cobro de cliente nuevo
            </button>
          </>
        )}
        {estado === 'idle' && (
          <button onClick={cancelar} className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-600 border border-brain-border hover:text-gray-900 hover:border-gray-300 transition">
            Ninguna coincide
          </button>
        )}
        <button onClick={confirmar} disabled={!sel || estado !== 'idle' || seleccionada?.moneda_coincide === false}
          title={seleccionada?.moneda_coincide === false ? 'La moneda del comprobante no coincide con la de la cuenta' : undefined}
          className={`${estado === 'idle' ? '' : 'ml-auto'} px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition`}>
          {estado === 'creando' ? 'Registrando…' : estado === 'listo' ? 'Enviado ✓' : estado === 'cancelado' ? 'Cancelado' : 'Confirmar pago'}
        </button>
      </div>
    </div>
  );
}

function PagoRegistradoWidget({ data, streamId, onProcesando }: { data: { ok?: boolean; error?: string; payment_id?: string; payment_url?: string; tipo?: 'bill' | 'invoice'; registro_url?: string; bill_url?: string; monto?: number; aviso?: string }; streamId?: string; onProcesando?: (text: string) => void }) {
  const [deshecho, setDeshecho] = useState(false);
  async function deshacer() {
    if (!streamId) return;
    setDeshecho(true);
    onProcesando?.('↩️ Deshaciendo el pago…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer pago', procesado: false,
      metadata: { pago_action: 'deshacer', payment_id: data.payment_id },
    });
  }
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${data.ok ? 'border-brain-success/30' : 'border-brain-error/40'}`}>
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '✅' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">{data.ok ? 'Pago registrado' : 'No se pudo registrar'}</span>
      </div>
      <div className="px-4 pb-3 text-[12px] text-gray-700 space-y-1">
        {data.error && <p className="text-brain-error">{data.error}</p>}
        {data.ok && (
          <>
            <div className="flex items-center gap-3">
              {data.payment_url && <a href={data.payment_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Payment →</a>}
              {(data.registro_url || data.bill_url) && (
                <a href={data.registro_url || data.bill_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">
                  {data.tipo === 'invoice' ? 'Cuenta por cobrar →' : 'Cuenta por pagar →'}
                </a>
              )}
              {deshecho ? <span className="ml-auto text-[11px] text-gray-500">Deshecho</span> :
                <button onClick={deshacer} className="ml-auto text-[11px] text-brain-error hover:text-brain-error">Deshacer</button>}
            </div>
            {data.aviso && <p className="text-[11px] text-amber-700">{data.aviso}</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ETAPA 3 — RECEPCIÓN: tracking/foto → elegir el PO → cerrar (shipping_stage=Received)
// ─────────────────────────────────────────────────────────────
interface POCandidata { id: string; nombre: string; shipping_stage?: string; proveedor?: string; url?: string; lineas?: { name?: string; mfr_part_no?: string; quantity?: string | number }[]; so_id?: string; so_nombre?: string; so_cliente?: string; so_url?: string }
interface CotejoRecepcionData {
  tracking_texto?: string;
  contenido_foto?: { items_detectados?: string[]; notas?: string; error?: string } | null;
  candidatos?: POCandidata[];
  sin_match?: boolean;
}
function CotejoRecepcionWidget({ data, streamId, yaConfirmado, onProcesando }: { data: CotejoRecepcionData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const candidatos = data.candidatos || [];
  const [sel, setSel] = useState<string>(candidatos.length === 1 ? candidatos[0].id : '');
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo' | 'cancelado'>(yaConfirmado ? 'listo' : 'idle');
  const foto = data.contenido_foto;

  async function confirmar() {
    if (!sel || !streamId) return;
    setEstado('creando');
    onProcesando?.('📦 Cerrando la recepción del Purchase Order…');
    const po = candidatos.find((p) => p.id === sel);
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Confirmar recepción', procesado: false,
      metadata: { recepcion_action: 'confirmar', po_id: sel, tracking: data.tracking_texto || '', estado_anterior: po?.shipping_stage || '' },
    });
    setEstado('listo');
  }

  async function cancelar() {
    if (!streamId) return;
    setEstado('cancelado');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Cancelar — ninguna coincide', procesado: false,
      metadata: { cancelar_accion: true },
    });
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">📦</span>
        <span className="text-[12px] font-semibold text-gray-900">Recepción de mercancía</span>
      </div>
      {data.tracking_texto && (
        <div className="px-4 py-2 border-b border-brain-border text-[12px] text-gray-700">Tracking: <span className="font-mono">{data.tracking_texto}</span></div>
      )}
      {foto && !foto.error && (foto.items_detectados?.length ?? 0) > 0 && (
        <div className="px-4 py-2 border-b border-brain-border">
          <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1">Detectado en la foto</p>
          {foto.items_detectados!.map((it, i) => <p key={i} className="text-[12px] text-gray-700">• {it}</p>)}
          {foto.notas && <p className="text-[11px] text-amber-700 mt-1">{foto.notas}</p>}
        </div>
      )}
      <div className="px-4 py-2.5 space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">¿Cuál compra es esta?</p>
        {data.sin_match && (
          <p className="text-[11px] text-amber-700">
            No pude identificar cuál por el contenido — aquí están las más recientes en tránsito.
          </p>
        )}
        {candidatos.map((po) => (
          <label key={po.id} className="flex items-start gap-2 text-[12px] cursor-pointer">
            <input type="radio" name={`po-${streamId}`} checked={sel === po.id} onChange={() => setSel(po.id)} className="accent-brain-accent mt-0.5" />
            <div>
              <p className="text-gray-900">{po.nombre} <span className="text-gray-500">· {po.proveedor}</span></p>
              <p className="text-gray-500">{(po.lineas || []).map((l) => `${l.quantity}× ${l.name}`).join(', ')}</p>
            </div>
          </label>
        ))}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">
          {estado === 'cancelado' ? 'Cancelado' : 'Previo · no se ha cerrado nada'}
        </span>
        {estado === 'idle' && (
          <button onClick={cancelar} className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-600 border border-brain-border hover:text-gray-900 hover:border-gray-300 transition">
            Ninguna coincide
          </button>
        )}
        <button onClick={confirmar} disabled={!sel || estado !== 'idle'}
          className={`${estado === 'idle' ? '' : 'ml-auto'} px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition`}>
          {estado === 'creando' ? 'Cerrando…' : estado === 'listo' ? 'Enviado ✓' : estado === 'cancelado' ? 'Cancelado' : 'Confirma que coincide y cierra'}
        </button>
      </div>
    </div>
  );
}

interface AjusteStock { ok?: boolean; part_number?: string; producto?: string; motivo?: string; stock_anterior?: number; stock_nuevo?: number; delta?: number }
function AjustesStock({ ajustes }: { ajustes?: AjusteStock[] }) {
  if (!ajustes || ajustes.length === 0) return null;
  const aplicados = ajustes.filter((a) => a.ok);
  const fallidos = ajustes.filter((a) => !a.ok);
  return (
    <div className="mx-4 mb-3 rounded-lg border border-brain-border bg-brain-surface overflow-hidden">
      <div className="px-3 py-1.5 border-b border-brain-border flex items-center gap-1.5">
        <span className="text-[11px]">📦</span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-600">Stock actualizado en el catálogo</span>
      </div>
      <div className="px-3 py-1.5 space-y-1">
        {aplicados.map((a, i) => (
          <div key={`ok-${i}`} className="flex items-center gap-2 text-[11px]">
            <span className="flex-1 min-w-0 truncate text-gray-700">{a.producto || a.part_number}</span>
            <span className="text-gray-500 tabular-nums">{a.stock_anterior}</span>
            <span className="text-gray-400">→</span>
            <span className="text-gray-900 font-semibold tabular-nums">{a.stock_nuevo}</span>
            <span className="text-brain-success font-medium tabular-nums w-9 text-right">{a.delta && a.delta > 0 ? '+' : ''}{a.delta}</span>
          </div>
        ))}
        {fallidos.map((a, i) => (
          <p key={`no-${i}`} className="text-[11px] text-amber-700">
            <span className="font-mono">{a.part_number}</span>: {a.motivo || 'no se pudo ajustar'} — no se movió el stock.
          </p>
        ))}
      </div>
    </div>
  );
}
function PORecibidoWidget({ data, streamId, onProcesando }: { data: { ok?: boolean; error?: string; po_id?: string; po_url?: string; estado_anterior?: string; ajustes_stock?: AjusteStock[] }; streamId?: string; onProcesando?: (text: string) => void }) {
  const [deshecho, setDeshecho] = useState(false);
  async function deshacer() {
    if (!streamId) return;
    setDeshecho(true);
    onProcesando?.('↩️ Deshaciendo la recepción…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer recepción', procesado: false,
      metadata: { recepcion_action: 'deshacer', po_id: data.po_id, estado_anterior: data.estado_anterior || '' },
    });
  }
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${data.ok ? 'border-brain-success/30' : 'border-brain-error/40'}`}>
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '✅' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">{data.ok ? 'Purchase Order recibido' : 'No se pudo cerrar'}</span>
        {data.po_url && <a href={data.po_url} target="_blank" rel="noreferrer" className="ml-auto text-brain-accent hover:underline text-[12px]">Ver →</a>}
        {data.ok && (deshecho
          ? <span className="text-[11px] text-gray-500">Deshecho</span>
          : <button onClick={deshacer} className="text-[11px] text-brain-error hover:text-brain-error">Deshacer</button>)}
      </div>
      <AjustesStock ajustes={data.ajustes_stock} />
      {data.error && <p className="px-4 pb-2.5 text-[12px] text-brain-error">{data.error}</p>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// RECEIVING (nuevo) — evidencia (link/foto/tracking o packing list) -> elegir a cuál PO
// corresponde (mostrando también la Sales Order/cliente detrás) -> crear como PENDIENTE (sin
// tocar 1CRM) -> confirmar cantidades de ESTA entrega (puede haber varias por PO) -> suma al
// stock. Reemplaza el flujo de un solo paso de CotejoRecepcionWidget/PORecibidoWidget de arriba
// (esos quedan para renderizar mensajes históricos ya guardados con esos marcadores).
// ─────────────────────────────────────────────────────────────
// Receiving v2 — cotejo multi-modo: activar (order confirmation/packing list) · tracking (en
// tránsito) · recepcion (llegó el paquete → checklist). Un candidato puede venir como PO
// (id/nombre/lineas) o como receiving activo (po_id/po_nombre/lineas_po) — se normaliza.
interface ReceivingDoc { tipo?: string; items?: { nombre?: string; mfr_part_no?: string; cantidad?: number }[]; tracking?: string; notas?: string; error?: string }
interface ReceivingCand { id?: string; po_id?: string; nombre?: string; po_nombre?: string; proveedor?: string; so_nombre?: string; so_cliente?: string; so_id?: string; url?: string; so_url?: string; estatus?: string; packing_list?: { items?: { nombre?: string; mfr_part_no?: string; cantidad?: number }[] } | null; lineas?: { name?: string; mfr_part_no?: string; quantity?: string | number }[]; lineas_po?: { name?: string; mfr_part_no?: string; quantity?: string | number }[] }
interface ReceivingCotejoData {
  modo?: 'activar' | 'tracking' | 'recepcion';
  doc?: ReceivingDoc | null;
  tracking?: string;
  guia?: string;
  candidatos?: ReceivingCand[];
  sin_match?: boolean;
}
const candId = (c: ReceivingCand) => c.po_id || c.id || '';
const candNombre = (c: ReceivingCand) => c.po_nombre || c.nombre || '';
const candLineas = (c: ReceivingCand) => c.lineas_po || c.lineas || [];
function ReceivingCotejoWidget({ data, streamId, yaConfirmado, onProcesando }: { data: ReceivingCotejoData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const candidatos = data.candidatos || [];
  const modo = data.modo || 'activar';
  const [sel, setSel] = useState<string>(candidatos.length === 1 ? candId(candidatos[0]) : '');
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo' | 'cancelado'>(yaConfirmado ? 'listo' : 'idle');
  const doc = data.doc;

  const cfg = {
    activar:   { icon: '📦', title: 'Documento de recepción', progreso: 'El proveedor confirmó / mandó el packing list', cta: 'Es esta — activar receiving', busy: '📦 Activando el receiving…' },
    tracking:  { icon: '🚚', title: 'Tracking recibido', progreso: 'El envío ya va en camino', cta: 'Marcar en tránsito', busy: '🚚 Marcando en tránsito…' },
    recepcion: { icon: '📬', title: 'Llegó el paquete', progreso: 'Elige a cuál pedido pendiente corresponde', cta: 'Recibir este pedido', busy: '📬 Abriendo el checklist de recepción…' },
  }[modo];

  async function confirmar() {
    if (!sel || !streamId) return;
    const cand = candidatos.find((c) => candId(c) === sel);
    setEstado('creando');
    onProcesando?.(cfg.busy);
    const meta: Record<string, unknown> =
      modo === 'activar'   ? { receiving_action: 'activar', po_id: sel, candidato: cand, doc: doc || null, tracking: data.tracking || '' }
      : modo === 'tracking' ? { receiving_action: 'tracking', po_id: sel, tracking: data.tracking || '' }
      :                       { receiving_action: 'iniciar_recepcion', po_id: sel, guia: data.guia || '' };
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: cfg.cta, procesado: false, metadata: meta,
    });
    setEstado('listo');
  }

  async function cancelar() {
    if (!streamId) return;
    setEstado('cancelado');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Cancelar — ninguna coincide', procesado: false,
      metadata: { cancelar_accion: true },
    });
  }

  const items = doc?.items || [];
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">{cfg.icon}</span>
        <span className="text-[12px] font-semibold text-gray-900">{cfg.title}</span>
        {doc?.tipo && <span className="ml-auto text-[10px] uppercase tracking-wider text-gray-500">{doc.tipo.replace('_', ' ')}</span>}
      </div>
      {(data.tracking || data.guia) && (
        <div className="px-4 py-2 border-b border-brain-border text-[12px] text-gray-700">
          {data.guia ? 'Guía' : 'Tracking'}: <span className="font-mono">{data.guia || data.tracking}</span>
        </div>
      )}
      {items.length > 0 && (
        <div className="px-4 py-2 border-b border-brain-border">
          <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1">
            {modo === 'activar' ? 'Packing list detectado (será la lista de referencia)' : 'Detectado'}
          </p>
          {items.map((it, i) => (
            <p key={i} className="text-[12px] text-gray-700">
              • {it.cantidad}× {it.nombre} {it.mfr_part_no ? <span className="text-gray-500 font-mono">({it.mfr_part_no})</span> : null}
            </p>
          ))}
          {doc?.notas && <p className="text-[11px] text-amber-700 mt-1">{doc.notas}</p>}
        </div>
      )}
      {modo === 'activar' && items.length === 0 && doc && !doc.error && (
        <div className="px-4 py-2 border-b border-brain-border">
          <p className="text-[11px] text-amber-700">
            Sin cantidades legibles{doc.notas ? ` — ${doc.notas}` : ''}. Igual se puede activar el receiving; el checklist saldrá del PO.
          </p>
        </div>
      )}
      <div className="px-4 py-2.5 space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">
          {modo === 'recepcion' ? '¿A cuál pedido pendiente corresponde?' : '¿A cuál compra corresponde?'}
        </p>
        {data.sin_match && (
          <p className="text-[11px] text-amber-700">No pude identificarlo solo — elige el correcto.</p>
        )}
        {candidatos.map((po) => {
          const id = candId(po);
          return (
            <label key={id} className="flex items-start gap-2 text-[12px] cursor-pointer">
              <input type="radio" name={`recv-${modo}-${streamId}`} checked={sel === id} onChange={() => setSel(id)} className="accent-brain-accent mt-0.5" />
              <div>
                <p className="text-gray-900">{candNombre(po)} <span className="text-gray-500">· {po.proveedor}</span>
                  {po.estatus && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-brain-warning-bg text-amber-700">{po.estatus === 'en_transito' ? 'en tránsito' : 'esperando'}</span>}
                </p>
                {po.so_nombre && (
                  <p className="text-gray-500">Venta: <span className="text-gray-700">{po.so_nombre}</span>{po.so_cliente ? ` · ${po.so_cliente}` : ''}</p>
                )}
                <p className="text-gray-500">{candLineas(po).map((l) => `${l.quantity}× ${l.name}`).join(', ')}</p>
              </div>
            </label>
          );
        })}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">{estado === 'cancelado' ? 'Cancelado' : cfg.progreso}</span>
        {estado === 'idle' && (
          <button onClick={cancelar} className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-600 border border-brain-border hover:text-gray-900 hover:border-gray-300 transition">
            Ninguna coincide
          </button>
        )}
        <button onClick={confirmar} disabled={!sel || estado !== 'idle'}
          className={`${estado === 'idle' ? '' : 'ml-auto'} px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition`}>
          {estado === 'creando' ? '…' : estado === 'listo' ? 'Enviado ✓' : estado === 'cancelado' ? 'Cancelado' : cfg.cta}
        </button>
      </div>
    </div>
  );
}

// Estatus del sub-proceso de receiving (esperando envío / en tránsito), anclado a su PO/SO padre.
interface ReceivingEstadoData { po_id?: string; po_nombre?: string; proveedor?: string; so_nombre?: string; so_cliente?: string; po_url?: string; so_url?: string; estatus?: string; tracking?: string; packing_list?: { items?: { nombre?: string; mfr_part_no?: string; cantidad?: number }[]; notas?: string } | null; lineas_po?: { name?: string; mfr_part_no?: string; quantity?: string | number }[] }
function ReceivingEstadoWidget({ data }: { data: ReceivingEstadoData }) {
  const enTransito = data.estatus === 'en_transito';
  const ref = data.packing_list?.items || [];
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">{enTransito ? '🚚' : '📦'}</span>
        <span className="text-[12px] font-semibold text-gray-900">Recepción</span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded ${enTransito ? 'bg-brain-accent/10 text-brain-accent' : 'bg-brain-warning-bg text-amber-700'}`}>
          {enTransito ? 'En tránsito' : 'Esperando envío'}
        </span>
        {data.po_url && <a href={data.po_url} target="_blank" rel="noreferrer" className="ml-auto text-brain-accent hover:underline text-[12px]">Ver PO →</a>}
      </div>
      <div className="px-4 py-2 text-[12px]">
        <p className="text-gray-900">{data.po_nombre} <span className="text-gray-500">· {data.proveedor}</span></p>
        {data.so_nombre && <p className="text-gray-500">Venta: <span className="text-gray-700">{data.so_nombre}</span>{data.so_cliente ? ` · ${data.so_cliente}` : ''}</p>}
        {data.tracking && <p className="text-gray-500">Tracking: <span className="font-mono text-gray-700">{data.tracking}</span></p>}
      </div>
      {ref.length > 0 && (
        <div className="px-4 pb-2.5">
          <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1">Packing list de referencia</p>
          {ref.map((it, i) => (
            <p key={i} className="text-[12px] text-gray-700">• {it.cantidad}× {it.nombre} {it.mfr_part_no ? <span className="text-gray-500 font-mono">({it.mfr_part_no})</span> : null}</p>
          ))}
        </div>
      )}
      <div className="px-4 py-2 border-t border-brain-border text-[10px] text-gray-500">
        {enTransito ? 'Cuando llegue el paquete, sube una foto con la guía para recibir.' : 'Cuando el proveedor mande el tracking, lo registro y paso a tránsito.'}
      </div>
    </div>
  );
}

// Checklist de recepción: marca cada item recibido y su cantidad de ESTA entrega.
interface ReceivingReclLinea { name?: string; mfr_part_no?: string; cantidad_esperada?: number; cantidad_recibida_previo?: number; cantidad_restante?: number; cantidad_packing?: number | null; cantidad_sugerida?: number; recibido?: boolean }
interface ReceivingRecepcionData { po_id?: string; guia?: string; estado_anterior?: string; lineas?: ReceivingReclLinea[] }
function ReceivingRecepcionWidget({ data, streamId, yaConfirmado, onProcesando }: { data: ReceivingRecepcionData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const lineas = data.lineas || [];
  const [check, setCheck] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    lineas.forEach((l) => { if (l.mfr_part_no) init[l.mfr_part_no] = l.recibido ?? ((l.cantidad_sugerida ?? 0) > 0); });
    return init;
  });
  const [cant, setCant] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    lineas.forEach((l) => { if (l.mfr_part_no) init[l.mfr_part_no] = String(l.cantidad_sugerida ?? l.cantidad_restante ?? 0); });
    return init;
  });
  const [estado, setEstado] = useState<'idle' | 'confirmando' | 'listo'>(yaConfirmado ? 'listo' : 'idle');

  async function confirmar() {
    if (!streamId || !data.po_id) return;
    const cantidades: Record<string, number> = {};
    lineas.forEach((l) => {
      if (!l.mfr_part_no || !check[l.mfr_part_no]) return;
      const v = parseFloat(cant[l.mfr_part_no] || '0');
      if (v > 0) cantidades[l.mfr_part_no] = v;
    });
    setEstado('confirmando');
    onProcesando?.('📦 Confirmando la recepción y sumando al stock…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Confirmar recepción del paquete', procesado: false,
      metadata: { receiving_action: 'confirmar_recepcion', po_id: data.po_id, cantidades, estado_anterior: data.estado_anterior || '' },
    });
    setEstado('listo');
  }

  const algoMarcado = lineas.some((l) => l.mfr_part_no && check[l.mfr_part_no]);
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">📬</span>
        <span className="text-[12px] font-semibold text-gray-900">Recepción del paquete</span>
        {data.guia && <span className="ml-auto text-[11px] text-gray-500 font-mono">{data.guia}</span>}
      </div>
      <div className="px-4 py-2.5 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">Marca lo que recibiste y su cantidad</p>
        {lineas.map((l, i) => {
          const pn = l.mfr_part_no || '';
          const on = !!check[pn];
          return (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <input type="checkbox" disabled={estado !== 'idle'} checked={on}
                onChange={(e) => setCheck((c) => ({ ...c, [pn]: e.target.checked }))}
                className="accent-brain-accent" />
              <div className="flex-1 min-w-0">
                <p className={on ? 'text-gray-900 truncate' : 'text-gray-500 truncate'}>{l.name}</p>
                <p className="text-gray-500">
                  {pn && <span className="font-mono">{pn}</span>}
                  {' · falta '}{l.cantidad_restante ?? 0} de {l.cantidad_esperada ?? 0}
                  {(l.cantidad_packing ?? null) !== null && ` · packing ${l.cantidad_packing}`}
                </p>
              </div>
              <input type="number" min={0} disabled={estado !== 'idle' || !on}
                value={cant[pn] ?? ''}
                onChange={(e) => setCant((c) => ({ ...c, [pn]: e.target.value }))}
                className="w-20 bg-white border border-brain-border rounded-md px-2 py-1 text-[12px] text-gray-900 text-right focus:outline-none focus:ring-1 focus:ring-brain-accent disabled:opacity-40" />
            </div>
          );
        })}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">El PO se cierra solo cuando llegue todo</span>
        <button onClick={confirmar} disabled={estado !== 'idle' || !algoMarcado}
          className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
          {estado === 'confirmando' ? 'Confirmando…' : estado === 'listo' ? 'Enviado ✓' : 'Confirmar recepción'}
        </button>
      </div>
    </div>
  );
}

interface ReceivingLinea { name?: string; mfr_part_no?: string; cantidad_esperada?: number; cantidad_recibida_previo?: number; cantidad_restante?: number; cantidad_sugerida?: number }
interface ReceivingPendienteData { po_id?: string; tracking?: string; lineas?: ReceivingLinea[]; estado_anterior?: string; packing_list_notas?: string }
function ReceivingPendienteWidget({ data, streamId, yaConfirmado, onProcesando }: { data: ReceivingPendienteData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const lineas = data.lineas || [];
  const [cantidades, setCantidades] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    lineas.forEach((l) => { if (l.mfr_part_no) init[l.mfr_part_no] = String(l.cantidad_sugerida ?? l.cantidad_restante ?? 0); });
    return init;
  });
  const [estado, setEstado] = useState<'idle' | 'confirmando' | 'listo'>(yaConfirmado ? 'listo' : 'idle');

  async function confirmar() {
    if (!streamId || !data.po_id) return;
    const cant: Record<string, number> = {};
    lineas.forEach((l) => {
      if (!l.mfr_part_no) return;
      const v = parseFloat(cantidades[l.mfr_part_no] || '0');
      if (v > 0) cant[l.mfr_part_no] = v;
    });
    setEstado('confirmando');
    onProcesando?.('📦 Confirmando la recepción y sumando al stock…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Confirmar cantidades recibidas', procesado: false,
      metadata: { receiving_action: 'confirmar_final', po_id: data.po_id, cantidades: cant, estado_anterior: data.estado_anterior || '' },
    });
    setEstado('listo');
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">⏳</span>
        <span className="text-[12px] font-semibold text-gray-900">Recepción pendiente</span>
        {data.tracking && <span className="ml-auto text-[11px] text-gray-500 font-mono">{data.tracking}</span>}
      </div>
      {data.packing_list_notas && (
        <div className="px-4 py-2 border-b border-brain-border text-[11px] text-amber-700">{data.packing_list_notas}</div>
      )}
      <div className="px-4 py-2.5 space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">Cantidades de esta entrega</p>
        {lineas.map((l, i) => (
          <div key={i} className="flex items-center gap-2 text-[12px]">
            <div className="flex-1 min-w-0">
              <p className="text-gray-900 truncate">{l.name}</p>
              <p className="text-gray-500">
                {l.mfr_part_no && <span className="font-mono">{l.mfr_part_no}</span>}
                {' · restante '}{l.cantidad_restante ?? 0} de {l.cantidad_esperada ?? 0}
                {(l.cantidad_recibida_previo ?? 0) > 0 && ` (ya recibido ${l.cantidad_recibida_previo})`}
              </p>
            </div>
            <input
              type="number" min={0} disabled={estado !== 'idle'}
              value={cantidades[l.mfr_part_no || ''] ?? ''}
              onChange={(e) => setCantidades((c) => ({ ...c, [l.mfr_part_no || '']: e.target.value }))}
              className="w-20 bg-white border border-brain-border rounded-md px-2 py-1 text-[12px] text-gray-900 text-right focus:outline-none focus:ring-1 focus:ring-brain-accent disabled:opacity-50"
            />
          </div>
        ))}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">Pendiente · confirma ahora o cuando tengas el resto</span>
        <button onClick={confirmar} disabled={estado !== 'idle'}
          className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
          {estado === 'confirmando' ? 'Confirmando…' : estado === 'listo' ? 'Enviado ✓' : 'Confirmar recepción'}
        </button>
      </div>
    </div>
  );
}

function ReceivingConfirmadoWidget({ data, streamId, onProcesando }: { data: { ok?: boolean; error?: string; po_id?: string; po_url?: string; shipping_stage?: string; completo?: boolean; estado_anterior?: string; ajustes_stock?: AjusteStock[]; cantidades?: Record<string, number>; recepcion_id?: string }; streamId?: string; onProcesando?: (text: string) => void }) {
  const [deshecho, setDeshecho] = useState(false);
  async function deshacer() {
    if (!streamId) return;
    setDeshecho(true);
    onProcesando?.('↩️ Deshaciendo esta recepción…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer recepción', procesado: false,
      metadata: { receiving_action: 'deshacer', po_id: data.po_id, cantidades: data.cantidades || {}, estado_anterior: data.estado_anterior || '', recepcion_id: data.recepcion_id || '' },
    });
  }
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${data.ok ? 'border-brain-success/30' : 'border-brain-error/40'}`}>
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '✅' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">
          {data.ok ? (data.completo ? 'Purchase Order recibido completo' : 'Recepción parcial confirmada') : 'No se pudo confirmar'}
        </span>
        {data.ok && !data.completo && <span className="text-[10px] px-1.5 py-0.5 rounded bg-brain-warning-bg text-amber-700/90">Parcial</span>}
        {data.po_url && <a href={data.po_url} target="_blank" rel="noreferrer" className="ml-auto text-brain-accent hover:underline text-[12px]">Ver →</a>}
        {data.ok && (deshecho
          ? <span className="text-[11px] text-gray-500">Deshecho</span>
          : <button onClick={deshacer} className="text-[11px] text-brain-error hover:text-brain-error">Deshacer</button>)}
      </div>
      <AjustesStock ajustes={data.ajustes_stock} />
      {data.error && <p className="px-4 pb-2.5 text-[12px] text-brain-error">{data.error}</p>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// SHIPPING (stream 'ordenes' / Sales order) — envío al cliente
// tracking → elegir SO → form (líneas + peso/dims/costo) → In Preparation → "shipped" → Shipped
// ─────────────────────────────────────────────────────────────
interface ShippingCand {
  id?: string; nombre?: string; cliente?: string; so_stage?: string; url?: string; po_number?: string;
  lineas?: { name?: string; mfr_part_no?: string; quantity?: string | number }[];
  // para modo marcar_shipped, los candidatos son SHIPPING_CREADO:
  shipping_id?: string; so_id?: string; tracking?: string; shipping_url?: string;
}
interface ShippingCotejoData {
  modo?: 'elegir_so' | 'marcar_shipped';
  tracking?: string;
  candidatos?: ShippingCand[];
  sin_match?: boolean;
}
function ShippingCotejoWidget({ data, streamId, yaConfirmado, onProcesando }: { data: ShippingCotejoData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const candidatos = data.candidatos || [];
  const modo = data.modo || 'elegir_so';
  const idOf = (c: ShippingCand) => (modo === 'marcar_shipped' ? c.shipping_id : c.id) || '';
  const [sel, setSel] = useState<string>(candidatos.length === 1 ? idOf(candidatos[0]) : '');
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo' | 'cancelado'>(yaConfirmado ? 'listo' : 'idle');

  const cfg = modo === 'marcar_shipped'
    ? { icon: '🚚', title: 'Marcar como enviado', hint: 'Elige el envío que ya salió', cta: 'Marcar enviado', busy: '🚚 Marcando como enviado…' }
    : { icon: '📦', title: 'Envío al cliente', hint: 'Elige a cuál Sales Order corresponde', cta: 'Preparar envío', busy: '📦 Preparando el envío…' };

  async function confirmar() {
    if (!sel || !streamId) return;
    const cand = candidatos.find((c) => idOf(c) === sel);
    setEstado('creando');
    onProcesando?.(cfg.busy);
    const meta: Record<string, unknown> = modo === 'marcar_shipped'
      ? { shipping_action: 'marcar_shipped', shipping_id: sel, lineas: cand?.lineas || [], so_id: cand?.so_id || '', tracking: cand?.tracking || '' }
      : { shipping_action: 'preparar', so_id: sel, tracking: data.tracking || '' };
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: cfg.cta, procesado: false, metadata: meta,
    });
    setEstado('listo');
  }
  async function cancelar() {
    if (!streamId) return;
    setEstado('cancelado');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Cancelar — ninguna coincide', procesado: false, metadata: { cancelar_accion: true },
    });
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">{cfg.icon}</span>
        <span className="text-[12px] font-semibold text-gray-900">{cfg.title}</span>
      </div>
      {data.tracking && (
        <div className="px-4 py-2 border-b border-brain-border text-[12px] text-gray-700">Tracking: <span className="font-mono">{data.tracking}</span></div>
      )}
      <div className="px-4 py-2.5 space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">{cfg.hint}</p>
        {data.sin_match && <p className="text-[11px] text-amber-700">No pude identificarlo solo — elige el correcto.</p>}
        {candidatos.map((c) => {
          const id = idOf(c);
          return (
            <label key={id} className="flex items-start gap-2 text-[12px] cursor-pointer">
              <input type="radio" name={`ship-${modo}-${streamId}`} checked={sel === id} onChange={() => setSel(id)} className="accent-brain-accent mt-0.5" />
              <div>
                <p className="text-gray-900">{c.nombre}{c.cliente ? <span className="text-gray-500"> · {c.cliente}</span> : null}</p>
                {c.po_number && <p className="text-gray-500">PO <span className="font-mono">{c.po_number}</span></p>}
                {c.tracking && <p className="text-gray-500 font-mono">{c.tracking}</p>}
                <p className="text-gray-500">{(c.lineas || []).map((l) => `${l.quantity}× ${l.name}`).join(', ')}</p>
              </div>
            </label>
          );
        })}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">{estado === 'cancelado' ? 'Cancelado' : 'Previo · no se ha creado nada'}</span>
        {estado === 'idle' && (
          <button onClick={cancelar} className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-600 border border-brain-border hover:text-gray-900 hover:border-gray-300 transition">Ninguna coincide</button>
        )}
        <button onClick={confirmar} disabled={!sel || estado !== 'idle'}
          className={`${estado === 'idle' ? '' : 'ml-auto'} px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition`}>
          {estado === 'creando' ? '…' : estado === 'listo' ? 'Enviado ✓' : estado === 'cancelado' ? 'Cancelado' : cfg.cta}
        </button>
      </div>
    </div>
  );
}

interface ShippingFormLinea { name?: string; mfr_part_no?: string; cantidad_pedida?: number; cantidad_enviada_previo?: number; cantidad_restante?: number; cantidad_sugerida?: number; enviar?: boolean }
interface ShippingFormData { so_id?: string; tracking?: string; lineas?: ShippingFormLinea[] }
function ShippingFormWidget({ data, streamId, yaConfirmado, onProcesando }: { data: ShippingFormData; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const lineas = data.lineas || [];
  const [check, setCheck] = useState<Record<string, boolean>>(() => {
    const i: Record<string, boolean> = {}; lineas.forEach((l) => { if (l.mfr_part_no) i[l.mfr_part_no] = l.enviar ?? ((l.cantidad_restante ?? 0) > 0); }); return i;
  });
  const [cant, setCant] = useState<Record<string, string>>(() => {
    const i: Record<string, string> = {}; lineas.forEach((l) => { if (l.mfr_part_no) i[l.mfr_part_no] = String(l.cantidad_sugerida ?? l.cantidad_restante ?? 0); }); return i;
  });
  const [peso, setPeso] = useState(''); const [dims, setDims] = useState(''); const [costo, setCosto] = useState(''); const [paquetes, setPaquetes] = useState('1');
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo'>(yaConfirmado ? 'listo' : 'idle');

  async function confirmar() {
    if (!streamId || !data.so_id) return;
    const ls = lineas.filter((l) => l.mfr_part_no && check[l.mfr_part_no] && parseFloat(cant[l.mfr_part_no] || '0') > 0)
      .map((l) => ({ name: l.name, mfr_part_no: l.mfr_part_no, quantity: parseFloat(cant[l.mfr_part_no!] || '0') }));
    if (ls.length === 0) return;
    setEstado('creando');
    onProcesando?.('📦 Creando el envío en preparación…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Crear envío', procesado: false,
      metadata: { shipping_action: 'crear', so_id: data.so_id, lineas: ls,
        datos: { tracking: data.tracking || '', peso_lbs: parseFloat(peso || '0') || 0, dimensiones: dims,
                 costo_envio: parseFloat(costo || '0') || 0, num_packages: parseInt(paquetes || '1') || 1 } },
    });
    setEstado('listo');
  }
  const algo = lineas.some((l) => l.mfr_part_no && check[l.mfr_part_no]);
  const inputCls = 'w-full bg-white border border-brain-border rounded-md px-2 py-1 text-[12px] text-gray-900 focus:outline-none focus:ring-1 focus:ring-brain-accent disabled:opacity-40';

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">📦</span>
        <span className="text-[12px] font-semibold text-gray-900">Preparar envío</span>
        {data.tracking && <span className="ml-auto text-[11px] text-gray-500 font-mono">{data.tracking}</span>}
      </div>
      <div className="px-4 py-2.5 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">Qué se envía</p>
        {lineas.map((l, i) => {
          const pn = l.mfr_part_no || ''; const on = !!check[pn];
          return (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <input type="checkbox" disabled={estado !== 'idle'} checked={on} onChange={(e) => setCheck((c) => ({ ...c, [pn]: e.target.checked }))} className="accent-brain-accent" />
              <div className="flex-1 min-w-0">
                <p className={on ? 'text-gray-900 truncate' : 'text-gray-500 truncate'}>{l.name}</p>
                <p className="text-gray-500">{pn && <span className="font-mono">{pn}</span>}{' · falta '}{l.cantidad_restante ?? 0} de {l.cantidad_pedida ?? 0}</p>
              </div>
              <input type="number" min={0} disabled={estado !== 'idle' || !on} value={cant[pn] ?? ''} onChange={(e) => setCant((c) => ({ ...c, [pn]: e.target.value }))}
                className="w-20 bg-white border border-brain-border rounded-md px-2 py-1 text-[12px] text-gray-900 text-right focus:outline-none focus:ring-1 focus:ring-brain-accent disabled:opacity-40" />
            </div>
          );
        })}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border grid grid-cols-2 gap-2">
        <label className="text-[10px] uppercase tracking-wider text-gray-600">Peso (lbs)
          <input type="number" min={0} disabled={estado !== 'idle'} value={peso} onChange={(e) => setPeso(e.target.value)} className={inputCls} /></label>
        <label className="text-[10px] uppercase tracking-wider text-gray-600">Paquetes
          <input type="number" min={1} disabled={estado !== 'idle'} value={paquetes} onChange={(e) => setPaquetes(e.target.value)} className={inputCls} /></label>
        <label className="text-[10px] uppercase tracking-wider text-gray-600">Dimensiones
          <input type="text" disabled={estado !== 'idle'} value={dims} onChange={(e) => setDims(e.target.value)} placeholder="40x30x20 cm" className={inputCls} /></label>
        <label className="text-[10px] uppercase tracking-wider text-gray-600">Costo de envío
          <input type="number" min={0} disabled={estado !== 'idle'} value={costo} onChange={(e) => setCosto(e.target.value)} className={inputCls} /></label>
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">Queda en preparación · luego teclea «shipped»</span>
        <button onClick={confirmar} disabled={estado !== 'idle' || !algo}
          className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
          {estado === 'creando' ? 'Creando…' : estado === 'listo' ? 'Enviado ✓' : 'Crear envío'}
        </button>
      </div>
    </div>
  );
}

function ShippingCreadoWidget({ data }: { data: { ok?: boolean; error?: string; shipping_url?: string; tracking?: string; lineas?: { name?: string; quantity?: number }[] } }) {
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${data.ok ? 'border-brain-border' : 'border-brain-error/40'}`}>
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '📦' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">{data.ok ? 'Envío en preparación' : 'No se pudo crear el envío'}</span>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-brain-warning-bg text-amber-700">In Preparation</span>
        {data.shipping_url && <a href={data.shipping_url} target="_blank" rel="noreferrer" className="ml-auto text-brain-accent hover:underline text-[12px]">Ver →</a>}
      </div>
      {data.ok && (
        <div className="px-4 pb-2 text-[12px] text-gray-700">
          {(data.lineas || []).map((l, i) => <span key={i}>{i > 0 ? ', ' : ''}{l.quantity}× {l.name}</span>)}
          <p className="text-[10px] text-gray-500 mt-1">Cuando salga físicamente, teclea «shipped» para descontar el stock.</p>
        </div>
      )}
      {data.error && <p className="px-4 pb-2.5 text-[12px] text-brain-error">{data.error}</p>}
    </div>
  );
}

function ShippingEnviadoWidget({ data, streamId, onProcesando }: { data: { ok?: boolean; error?: string; shipping_id?: string; so_id?: string; so_stage?: string; so_stage_anterior?: string; shipping_url?: string; so_url?: string; ajustes_stock?: AjusteStock[]; lineas?: { name?: string; mfr_part_no?: string; quantity?: number }[] }; streamId?: string; onProcesando?: (text: string) => void }) {
  const [deshecho, setDeshecho] = useState(false);
  async function deshacer() {
    if (!streamId) return;
    setDeshecho(true);
    onProcesando?.('↩️ Deshaciendo el envío…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer envío', procesado: false,
      metadata: { shipping_action: 'deshacer', shipping_id: data.shipping_id, lineas: data.lineas || [], so_id: data.so_id, estaba_enviado: true, so_stage_anterior: data.so_stage_anterior || 'Ordered' },
    });
  }
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${data.ok ? 'border-brain-success/30' : 'border-brain-error/40'}`}>
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '✅' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">{data.ok ? 'Envío marcado como enviado' : 'No se pudo marcar'}</span>
        {data.so_stage && <span className="text-[10px] px-1.5 py-0.5 rounded bg-brain-accent/10 text-brain-accent">{data.so_stage}</span>}
        {data.so_url && <a href={data.so_url} target="_blank" rel="noreferrer" className="ml-auto text-brain-accent hover:underline text-[12px]">Ver SO →</a>}
        {data.ok && (deshecho
          ? <span className="text-[11px] text-gray-500">Deshecho</span>
          : <button onClick={deshacer} className="text-[11px] text-brain-error hover:text-brain-error">Deshacer</button>)}
      </div>
      <AjustesStock ajustes={data.ajustes_stock} />
      {data.error && <p className="px-4 pb-2.5 text-[12px] text-brain-error">{data.error}</p>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ETAPA 4 — CIERRE DE VENTA: elegir la Sales Order → confirmar entrega/factura → so_stage
// ─────────────────────────────────────────────────────────────
interface SOCandidata { id: string; nombre: string; so_stage?: string; cliente?: string; url?: string }
function CotejoCierreWidget({ data, streamId, yaConfirmado, onProcesando }: { data: { candidatos?: SOCandidata[] }; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const candidatos = data.candidatos || [];
  const [sel, setSel] = useState<string>('');
  const [facturado, setFacturado] = useState(false);
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo' | 'cancelado'>(yaConfirmado ? 'listo' : 'idle');

  async function confirmar() {
    if (!sel || !streamId) return;
    setEstado('creando');
    onProcesando?.('📄 Actualizando el cierre de la venta…');
    const so = candidatos.find((s) => s.id === sel);
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Actualizar cierre de venta', procesado: false,
      // Lo enviado se deriva del historial de envíos; aquí solo se marca si ya está la factura.
      metadata: { cierre_action: 'confirmar', so_id: sel, facturado, estado_anterior: so?.so_stage || '' },
    });
    setEstado('listo');
  }

  async function cancelar() {
    if (!streamId) return;
    setEstado('cancelado');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Cancelar — ninguna coincide', procesado: false,
      metadata: { cancelar_accion: true },
    });
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">📄</span>
        <span className="text-[12px] font-semibold text-gray-900">Cierre de venta</span>
      </div>
      <div className="px-4 py-2.5 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">¿Cuál Sales Order?</p>
        {candidatos.map((so) => (
          <label key={so.id} className="flex items-center gap-2 text-[12px] cursor-pointer">
            <input type="radio" name={`so-cierre-${streamId}`} checked={sel === so.id} onChange={() => setSel(so.id)} className="accent-brain-accent" />
            <span className="text-gray-900">{so.nombre}</span>
            <span className="text-gray-500">{so.cliente}</span>
            <span className="ml-auto text-[10px] text-gray-600">{so.so_stage}</span>
          </label>
        ))}
      </div>
      {sel && (
        <div className="px-4 py-2.5 border-t border-brain-border space-y-1 text-[12px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
            <input type="checkbox" checked={facturado} onChange={(e) => setFacturado(e.target.checked)} className="accent-brain-accent" /> Ya está la factura
          </label>
          <p className="text-[10px] text-gray-500">
            Lo enviado se toma solo de los envíos (shipping). El SO se cierra cuando esté todo enviado y facturado.
          </p>
        </div>
      )}
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">
          {estado === 'cancelado' ? 'Cancelado' : 'Previo · no se ha actualizado nada'}
        </span>
        {estado === 'idle' && (
          <button onClick={cancelar} className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-600 border border-brain-border hover:text-gray-900 hover:border-gray-300 transition">
            Ninguna es
          </button>
        )}
        <button onClick={confirmar} disabled={!sel || estado !== 'idle'}
          className={`${estado === 'idle' ? '' : 'ml-auto'} px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition`}>
          {estado === 'creando' ? 'Actualizando…' : estado === 'listo' ? 'Enviado ✓' : estado === 'cancelado' ? 'Cancelado' : 'Actualizar factura'}
        </button>
      </div>
    </div>
  );
}

function SOCerradaEtapa4Widget({ data, streamId, onProcesando }: { data: { ok?: boolean; error?: string; so_id?: string; so_stage?: string; so_url?: string; estado_anterior?: string; ajustes_stock?: AjusteStock[] }; streamId?: string; onProcesando?: (text: string) => void }) {
  const [deshecho, setDeshecho] = useState(false);
  async function deshacer() {
    if (!streamId) return;
    setDeshecho(true);
    onProcesando?.('↩️ Deshaciendo el cierre de la venta…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer cierre de venta', procesado: false,
      metadata: { cierre_action: 'deshacer', so_id: data.so_id, estado_anterior: data.estado_anterior || '' },
    });
  }
  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${data.ok ? 'border-brain-success/30' : 'border-brain-error/40'}`}>
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '✅' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">{data.ok ? `Sales Order → ${data.so_stage}` : 'No se pudo actualizar'}</span>
        {data.so_url && <a href={data.so_url} target="_blank" rel="noreferrer" className="ml-auto text-brain-accent hover:underline text-[12px]">Ver →</a>}
        {data.ok && (deshecho
          ? <span className="text-[11px] text-gray-500">Deshecho</span>
          : <button onClick={deshacer} className="text-[11px] text-brain-error hover:text-brain-error">Deshacer</button>)}
      </div>
      <AjustesStock ajustes={data.ajustes_stock} />
      {data.error && <p className="px-4 pb-2.5 text-[12px] text-brain-error">{data.error}</p>}
    </div>
  );
}

function AccionDeshechaWidget({ data }: { data: { ok?: boolean; error?: string; que?: string } }) {
  return (
    <div className="bg-white border border-brain-border rounded-xl px-4 py-2.5 flex items-center gap-2">
      <span>{data.ok ? '↩️' : '⚠️'}</span>
      <span className="text-[12px] text-gray-700">
        {data.ok ? `Deshecho: ${data.que || 'la acción anterior'}` : (data.error || 'No se pudo deshacer')}
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ESTADO OPERATIVO — rollup Vendido→Comprado→Pagado→Recibido→Facturado por Sales Order
// ─────────────────────────────────────────────────────────────
interface VentaEstado {
  so_id: string; so_nombre?: string; so_numero?: string | number; so_stage?: string;
  cliente?: string; so_url?: string;
  comprado?: { total: number; hecho: number; pos?: { id: string; nombre?: string; url?: string }[] };
  pagado?: { total: number; hecho: number; parcial?: number };
  recibido?: { total: number; hecho: number };
  facturado?: boolean;
}
function EtapaPill({ label, hecho, total, siempre, parcial }: { label: string; hecho: number; total?: number; siempre?: boolean; parcial?: number }) {
  const completo = siempre || (total !== undefined && total > 0 && hecho >= total);
  const pendiente = !siempre && (!total || total === 0);
  const color = completo ? 'bg-brain-success-bg text-brain-success' : pendiente ? 'bg-gray-100 text-gray-500' : 'bg-brain-warning-bg text-amber-700';
  return (
    <div className="flex items-center gap-1.5">
      <span className={`px-2 py-1 rounded text-[10px] font-medium whitespace-nowrap ${color}`}>
        {label}{!siempre && total ? ` ${hecho}/${total}` : ''}{parcial ? ` (${parcial} parcial${parcial > 1 ? 'es' : ''})` : ''}
      </span>
    </div>
  );
}
function VentaEstadoRow({ v }: { v: VentaEstado }) {
  const comprado = v.comprado || { total: 0, hecho: 0 };
  const pagado = v.pagado || { total: 0, hecho: 0 };
  const recibido = v.recibido || { total: 0, hecho: 0 };
  return (
    <div className="px-4 py-2.5 border-b border-brain-border last:border-0">
      <div className="flex items-center gap-2 text-[12px] mb-1.5">
        <a href={v.so_url} target="_blank" rel="noreferrer" className="text-gray-900 hover:text-brain-accent truncate">
          {v.so_nombre} {v.so_numero !== undefined && `· #${v.so_numero}`}
        </a>
        {v.cliente && <span className="text-gray-500 flex-shrink-0">{v.cliente}</span>}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        <EtapaPill label="Vendido ✓" hecho={1} siempre />
        <span className="text-gray-700">→</span>
        <EtapaPill label="Comprado" hecho={comprado.hecho} total={comprado.total} />
        <span className="text-gray-700">→</span>
        <EtapaPill label="Pagado" hecho={pagado.hecho} total={pagado.total} parcial={pagado.parcial} />
        <span className="text-gray-700">→</span>
        <EtapaPill label="Recibido" hecho={recibido.hecho} total={recibido.total} />
        <span className="text-gray-700">→</span>
        <EtapaPill label="Facturado" hecho={v.facturado ? 1 : 0} total={1} />
      </div>
      {comprado.pos && comprado.pos.length > 0 && (
        <div className="mt-1.5 flex items-center gap-3 flex-wrap">
          {comprado.pos.map((po) => (
            <a key={po.id} href={po.url} target="_blank" rel="noreferrer" className="text-[10px] text-gray-500 hover:text-brain-accent truncate">
              {po.nombre} →
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
function EstadoOperativoWidget({ data }: { data: { ventas?: VentaEstado[] } }) {
  const ventas = data.ventas || [];
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">📊</span>
        <span className="text-[12px] font-semibold text-gray-900">Estado operativo</span>
      </div>
      {ventas.length === 0
        ? <p className="px-4 py-3 text-[12px] text-gray-500">Sin ventas para mostrar.</p>
        : ventas.map((v) => <VentaEstadoRow key={v.so_id} v={v} />)}
    </div>
  );
}

// Widget bulk de productos extraídos de varios links: cada fila tiene su propio botón Publicar
// (secuencial). Al publicar, se manda un mensaje al chat para que el backend publique ESE producto.
function ProductosPreviewWidget({ productos, onSendMessage }: { productos: ProdPreviewItem[]; onSendMessage?: (text: string) => void }) {
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  const keyOf = (p: ProdPreviewItem, idx: number) => p.part_number || p.nombre || String(idx);
  const allSent = productos.every((p, idx) => sent.has(keyOf(p, idx)));
  const publicarUno = (p: ProdPreviewItem, key: string) => {
    setSent((s) => new Set(s).add(key));
    const nom = p.nombre ? ` (${p.nombre})` : '';
    onSendMessage?.(`Publica el producto ${p.part_number || p.nombre}${nom}.`);
  };
  const publicarTodos = () => {
    setSent(new Set(productos.map(keyOf)));
    onSendMessage?.('Publica todos los productos del preview.');
  };
  return (
    <div className="rounded-xl overflow-hidden border border-[#2c2c2e] bg-[#1c1c1e]">
      <div className="px-4 py-2.5 bg-[#161618] border-b border-[#2c2c2e] flex items-center gap-2">
        <span className="text-[13px]">📦</span>
        <span className="text-[12px] font-semibold text-white">{productos.length} productos extraídos</span>
        {!allSent && (
          <button
            onClick={publicarTodos}
            className="flex items-center gap-1 text-[11px] text-[#4ade80] hover:text-[#86efac] transition-colors ml-auto"
          >
            <Send className="w-3 h-3" /> Publicar todos ({productos.length})
          </button>
        )}
      </div>
      {productos.map((p, idx) => {
        const key = keyOf(p, idx);
        const isSent = sent.has(key);
        const isExp = expanded === key;
        return (
          <div key={key} className="border-b border-[#2c2c2e] last:border-0">
            <div className="flex gap-3 px-4 py-3 items-center">
              <div className="flex-shrink-0 w-14 h-14 rounded-lg bg-white/5 border border-[#3a3a3a] flex items-center justify-center overflow-hidden">
                {p.imagen_url
                  ? <img src={p.imagen_url} alt={p.nombre || ''} className="w-full h-full object-contain p-1" />
                  : <PackageCheck className="w-6 h-6 text-[#3a3a3a]" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-white truncate">{p.nombre || p.part_number}</p>
                <p className="text-[11px] text-gray-500 truncate">
                  Parte <span className="font-mono text-gray-300">{p.part_number || '—'}</span>
                  {p.marca ? <> · <span className="text-gray-300">{p.marca}</span></> : null}
                </p>
                {p.precio_costo
                  ? <p className="text-[11px] text-gray-500">Costo <span className="text-gray-300">{p.precio_costo} {p.moneda || ''}</span></p>
                  : <p className="text-[11px] text-gray-600">Sin precio — lo defines en el CRM</p>}
              </div>
              {isSent
                ? <span className="text-[11px] text-[#555] whitespace-nowrap flex items-center gap-1"><Check className="w-3 h-3" /> Enviado</span>
                : (
                  <button
                    onClick={() => publicarUno(p, key)}
                    className="flex items-center gap-1 text-[11px] text-[#4ade80] hover:text-[#86efac] transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3 h-3" /> Publicar
                  </button>
                )}
            </div>
            {(p.descripcion || (p.caracteristicas && p.caracteristicas.length > 0)) && (
              <div className="px-4 pb-2 -mt-1">
                <button onClick={() => setExpanded(isExp ? null : key)} className="text-[10px] text-gray-500 hover:text-gray-300 transition-colors">
                  {isExp ? '▾ ocultar detalle' : '▸ ver detalle'}
                </button>
                {isExp && (
                  <div className="mt-2 space-y-2">
                    {p.descripcion && <p className="text-[11px] text-gray-400 leading-relaxed">{p.descripcion}</p>}
                    {p.caracteristicas && p.caracteristicas.length > 0 && (
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                        {p.caracteristicas.map((c, i) => {
                          const ci = c.indexOf(':');
                          const label = ci > -1 ? c.slice(0, ci) : c;
                          const val = ci > -1 ? c.slice(ci + 1).trim() : '';
                          return (
                            <div key={i} className="text-[10px] leading-snug">
                              <span className="text-gray-500">{label}</span>{val && <span className="text-gray-300"> {val}</span>}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// FACTURACIÓN CON ALEGRA (stream 'ordenes'): Sales Order de 1CRM → factura de venta en Alegra.
// ─────────────────────────────────────────────────────────────
interface AlegraSO { id: string; nombre: string; cliente?: string; so_number?: string | number; so_stage?: string }
function AlegraElegirWidget({ data, streamId, yaConfirmado, onProcesando }: { data: { sos?: AlegraSO[] }; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const sos = data.sos || [];
  const [sel, setSel] = useState('');
  const [estado, setEstado] = useState<'idle' | 'listo'>(yaConfirmado ? 'listo' : 'idle');
  async function armar() {
    if (!sel || !streamId) return;
    setEstado('listo');
    onProcesando?.('🧾 Armando el borrador de la factura…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Facturar en Alegra', procesado: false,
      metadata: { alegra_action: 'borrador', so_id: sel },
    });
  }
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">🧾</span>
        <span className="text-[12px] font-semibold text-gray-900">Facturar en Alegra</span>
      </div>
      <div className="px-4 py-2.5 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-gray-600">¿Cuál Sales Order?</p>
        {sos.length === 0 && <p className="text-[12px] text-gray-500">No hay Sales Orders abiertas.</p>}
        {sos.map((so) => (
          <label key={so.id} className="flex items-center gap-2 text-[12px] cursor-pointer">
            <input type="radio" name={`so-alegra-${streamId}`} checked={sel === so.id} disabled={estado !== 'idle'} onChange={() => setSel(so.id)} className="accent-brain-accent" />
            <span className="text-gray-900 truncate">{so.so_number ? `#${so.so_number} · ` : ''}{so.nombre}</span>
            <span className="text-gray-500 flex-shrink-0">{so.cliente}</span>
          </label>
        ))}
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">Previo · no se ha creado nada</span>
        <button onClick={armar} disabled={!sel || estado !== 'idle'}
          className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
          {estado === 'listo' ? 'Enviado ✓' : 'Armar borrador'}
        </button>
      </div>
    </div>
  );
}

interface AlegraLinea { nombre: string; referencia?: string; cantidad: number; precio: number; iva_pct?: number; descuento_pct?: number; clave_sat?: string }
interface AlegraBorrador {
  so_id: string; so_nombre?: string; so_numero?: string | number; so_url?: string; po_cliente?: string;
  cliente: { nombre: string; rfc?: string; regimeClient?: string; regimen_1crm?: string; email?: string; cp?: string; alegra_id?: string };
  moneda?: string; fecha?: string; vence?: string; terminos?: string; paymentType?: string; paymentMethod?: string; cfdiUse?: string;
  lineas: AlegraLinea[]; subtotal?: number; iva?: number; total?: number; avisos?: string[]; timbrable?: boolean;
  cuenta_alegra?: { empresa?: string; timbrado_listo?: boolean; faltan_para_timbrar?: string[]; avisos?: string[] };
  bloqueos?: string[]; puede_crear?: boolean; modo?: string;
  error?: string;
}
const CFDI_USOS = [['G01', 'G01 · Adquisición de mercancías'], ['G03', 'G03 · Gastos en general'], ['I01', 'I01 · Construcciones'],
  ['I04', 'I04 · Equipo de cómputo'], ['I08', 'I08 · Otra maquinaria y equipo'], ['D01', 'D01 · Honorarios médicos'], ['S01', 'S01 · Sin efectos fiscales']];
function AlegraBorradorWidget({ data, streamId, yaConfirmado, onProcesando }: { data: AlegraBorrador; streamId?: string; yaConfirmado?: boolean; onProcesando?: (text: string) => void }) {
  const [cfdiUse, setCfdiUse] = useState(data.cfdiUse || 'G03');
  const [lineas, setLineas] = useState<AlegraLinea[]>(() => data.lineas.map((l) => ({ ...l, clave_sat: l.clave_sat || '01010101' })));
  const [estado, setEstado] = useState<'idle' | 'creando' | 'listo'>(yaConfirmado ? 'listo' : 'idle');
  const money = (n?: number) => (n === undefined || n === null) ? '—' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
  const inp = 'bg-white border border-brain-border rounded px-1.5 py-1 text-[11px] text-gray-900 focus:outline-none focus:border-brain-accent';
  // Moneda: las facturas son solo en MXN; una venta en otra moneda queda bloqueada.
  const bloqueado = data.puede_crear === false;
  const enPrueba = (data.modo || 'prueba') !== 'produccion';
  async function crear(timbrar: boolean) {
    if (!streamId) return;
    setEstado('creando');
    onProcesando?.(timbrar ? '🧾 Creando y timbrando la factura en Alegra…' : '🧾 Creando el borrador en Alegra…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: timbrar ? 'Crear y timbrar factura en Alegra' : 'Crear borrador de factura en Alegra',
      procesado: false,
      metadata: { alegra_action: 'crear', timbrar, draft: { ...data, cfdiUse, lineas } },
    });
    setEstado('listo');
  }
  if (data.error) return <div className="bg-white border border-brain-border rounded-xl px-4 py-2.5 text-[12px] text-brain-error">{data.error}</div>;
  const c = data.cliente;
  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-brain-border flex items-center gap-2">
        <span className="text-[13px]">🧾</span>
        <span className="text-[12px] font-semibold text-gray-900">Factura para Alegra</span>
        <a href={data.so_url} target="_blank" rel="noreferrer" className="ml-auto text-[11px] text-brain-accent hover:underline">SO #{data.so_numero} →</a>
      </div>
      <div className="px-4 py-3 text-[11px] space-y-3">
        <div className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 items-center">
          <span className="text-gray-500">Cliente</span>
          <span className="text-gray-900">{c.nombre} {c.alegra_id ? <span className="text-gray-500">· ya existe en Alegra</span> : <span className="text-gray-500">· se dará de alta en Alegra</span>}</span>
          <span className="text-gray-500">RFC</span><span className="text-gray-900">{c.rfc || '—'}</span>
          <span className="text-gray-500">Régimen fiscal</span><span className="text-gray-900">{c.regimen_1crm || '—'}{c.regimeClient ? ` (${c.regimeClient})` : ''}</span>
          <span className="text-gray-500">C.P. fiscal</span><span className="text-gray-900">{c.cp || '—'}</span>
          <span className="text-gray-500">PO del cliente</span><span className="text-gray-900">{data.po_cliente || '—'}</span>
          <span className="text-gray-500">Fecha / vence</span><span className="text-gray-900">{data.fecha} → {data.vence} <span className="text-gray-500">({data.terminos || 'contado'})</span></span>
          <span className="text-gray-500">Pago</span><span className="text-gray-900">{data.paymentType === 'PUE' ? 'PUE · una sola exhibición' : 'PPD · diferido / parcialidades'}</span>
          <span className="text-gray-500">Uso de CFDI</span>
          <select className={inp} value={cfdiUse} disabled={estado !== 'idle'} onChange={(e) => setCfdiUse(e.target.value)}>
            {CFDI_USOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="text-gray-500">Moneda</span><span className="text-gray-900">{data.moneda}</span>
        </div>
        {enPrueba && (
          <div className="rounded-lg border border-amber-300 bg-brain-warning-bg px-3 py-2 text-amber-700">
            🧪 <b>MODO PRUEBA</b> — la empresa de Alegra es la real, así que aquí solo se crea un <b>borrador marcado «[PRUEBA]»</b> en Alegra (se verifica contra lo que Alegra guardó y se puede eliminar). No se timbra, no se crea la Invoice en 1CRM y no se marca la venta como facturada.
          </div>
        )}
        {(data.bloqueos?.length ?? 0) > 0 && (
          <div className="rounded-lg border border-brain-error/40 bg-red-50 px-3 py-2 text-brain-error space-y-0.5">
            {(data.bloqueos || []).map((b, i) => <p key={i}>⛔ {b}</p>)}
          </div>
        )}
        <div>
          <div className="grid grid-cols-[1fr_90px_44px_80px_80px] gap-1.5 text-[10px] text-gray-500 mb-1">
            <span>Producto</span><span>Clave SAT</span><span>Cant.</span><span>Precio u.</span><span className="text-right">Importe</span>
          </div>
          {lineas.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_90px_44px_80px_80px] gap-1.5 items-center mb-1">
              <span className="text-gray-900 truncate" title={l.nombre}>{l.nombre}</span>
              <input className={`${inp} font-mono`} value={l.clave_sat} disabled={estado !== 'idle'}
                onChange={(e) => setLineas((prev) => prev.map((x, j) => j === i ? { ...x, clave_sat: e.target.value } : x))} />
              <span className="text-gray-700">{l.cantidad}</span>
              <span className="text-gray-700">{money(l.precio)}</span>
              <span className="text-right text-gray-900">{money(l.cantidad * l.precio)}</span>
            </div>
          ))}
          <div className="mt-1 pt-1 border-t border-brain-border space-y-0.5 text-right text-gray-700">
            <div>Subtotal {money(data.subtotal)}</div><div>IVA {money(data.iva)}</div>
            <div className="text-gray-900 font-semibold">Total {money(data.total)} {data.moneda}</div>
          </div>
        </div>
        {(data.avisos?.length || data.cuenta_alegra?.faltan_para_timbrar?.length || data.cuenta_alegra?.avisos?.length) ? (
          <div className="rounded-lg bg-brain-warning-bg px-3 py-2 text-amber-700 space-y-0.5">
            {(data.avisos || []).map((a, i) => <p key={i}>⚠ {a}</p>)}
            {(data.cuenta_alegra?.faltan_para_timbrar || []).map((a, i) => <p key={`f${i}`}>⚠ En Alegra falta: {a}.</p>)}
            {(data.cuenta_alegra?.avisos || []).map((a, i) => <p key={`n${i}`}>ℹ {a}</p>)}
            <p className="text-amber-700/80">La clave SAT 01010101 es genérica: pon la real de cada producto antes de timbrar.</p>
          </div>
        ) : null}
        <p className="text-gray-500">Se crea primero como <span className="text-gray-700">borrador en Alegra</span> (reversible) y se genera la <span className="text-gray-700">Invoice en 1CRM</span> ligada a la SO; los cobros de Alegra se registran solos en 1CRM. Timbrar es un paso aparte y solo se habilita cuando no falta ningún dato fiscal.</p>
      </div>
      <div className="px-4 py-2.5 border-t border-brain-border flex items-center gap-2">
        <span className="text-[10px] text-gray-600">Previo · no se ha creado nada en Alegra</span>
        <button onClick={() => crear(false)} disabled={estado !== 'idle' || bloqueado}
          title={bloqueado ? 'No se puede crear: la venta no está en MXN' : undefined}
          className="ml-auto px-3 py-1.5 rounded-md text-[12px] font-medium text-gray-700 border border-brain-border hover:border-gray-300 disabled:opacity-40 disabled:cursor-not-allowed transition">
          {estado === 'creando' ? 'Creando…' : estado === 'listo' ? 'Enviado ✓' : (enPrueba ? 'Crear borrador de PRUEBA' : 'Crear borrador')}
        </button>
        <button onClick={() => crear(true)} disabled={estado !== 'idle' || !data.timbrable || bloqueado}
          title={enPrueba ? 'Modo prueba: no se timbra (ALEGRA_MODO=produccion lo habilita)' : (data.timbrable ? '' : 'Faltan datos fiscales (ver avisos)')}
          className="px-3 py-1.5 rounded-md text-[12px] font-medium bg-brain-accent text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition">
          Crear y timbrar
        </button>
      </div>
    </div>
  );
}

interface AlegraCreada { prueba?: boolean; verificacion?: { ok?: boolean; diferencias?: string[]; total_alegra?: number }; ok?: boolean; error?: string; invoice_id?: string; estado?: string; numero?: string; total?: number; url?: string; cliente?: string; timbrada?: boolean; cliente_nuevo?: boolean; aviso?: string; crm_invoice?: { ok?: boolean; id?: string; url?: string; error?: string; numero?: string | number } }
function AlegraCreadaWidget({ data, streamId, onProcesando }: { data: AlegraCreada; streamId?: string; onProcesando?: (text: string) => void }) {
  const [deshecho, setDeshecho] = useState(false);
  async function deshacer() {
    if (!streamId || !data.invoice_id) return;
    setDeshecho(true);
    onProcesando?.('↩️ Eliminando el borrador de Alegra…');
    await supabase.from('mensajes').insert({
      stream_id: streamId, role: 'user', content: 'Deshacer factura en Alegra', procesado: false,
      metadata: { alegra_action: 'deshacer', invoice_id: data.invoice_id, crm_invoice_id: data.crm_invoice?.id || '' },
    });
  }
  return (
    <div className="bg-white border border-brain-success/30 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 flex items-center gap-2">
        <span>{data.ok ? '✅' : '⚠️'}</span>
        <span className="text-[13px] font-semibold text-gray-900">{data.ok ? (data.timbrada ? 'Factura timbrada en Alegra' : 'Borrador creado en Alegra') : 'No se pudo crear la factura'}</span>
      </div>
      <div className="px-4 pb-3 text-[12px] text-gray-700 space-y-1">
        {data.ok ? (
          <>
            <p>{data.cliente} · {data.total !== undefined && `$${Number(data.total).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`} · estado: {data.estado}{data.cliente_nuevo ? ' · cliente dado de alta' : ''}</p>
            {data.aviso && <p className="text-amber-700">{data.prueba ? '🧪' : '⚠'} {data.aviso}</p>}
            {data.verificacion && (data.verificacion.ok
              ? <p className="text-brain-success">✓ Verificada contra Alegra: cliente, líneas, cantidades, precios, IVA y total coinciden{data.verificacion.total_alegra !== undefined ? ` (total ${Number(data.verificacion.total_alegra).toLocaleString('es-MX', { minimumFractionDigits: 2 })})` : ''}.</p>
              : <div className="text-brain-error"><p>⚠ Alegra guardó algo distinto de lo enviado:</p>{(data.verificacion.diferencias || []).map((d, i) => <p key={i}>• {d}</p>)}</div>)}
            {data.crm_invoice && !data.crm_invoice.ok && !(data.crm_invoice as { omitido?: string }).omitido && <p className="text-amber-700">⚠ No se creó la Invoice en 1CRM: {data.crm_invoice.error}</p>}
            <div className="flex items-center gap-3">
              {data.url && <a href={data.url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Ver en Alegra →</a>}
              {data.crm_invoice?.ok && data.crm_invoice.url && <a href={data.crm_invoice.url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Invoice en 1CRM →</a>}
              {data.estado === 'draft' && (deshecho ? <span className="ml-auto text-[11px] text-gray-500">Deshecho</span>
                : <button onClick={deshacer} className="ml-auto text-[11px] text-brain-error">Deshacer (eliminar borrador)</button>)}
            </div>
          </>
        ) : <p className="text-brain-error">{data.error}</p>}
      </div>
    </div>
  );
}

interface AlegraCobro { alegra_id?: string; numero?: string; cliente?: string; monto?: number; pagado?: number; total?: number; saldo?: number; payment_url?: string; invoice_url?: string; url?: string }
function AlegraCobroWidget({ data }: { data: AlegraCobro }) {
  const m = (n?: number) => (n === undefined || n === null) ? '—' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
  return (
    <div className="bg-white border border-brain-success/30 rounded-xl px-4 py-2.5">
      <p className="text-[13px] font-semibold text-gray-900">💰 Cobro en Alegra · {m(data.monto)}</p>
      <p className="text-[12px] text-gray-700">{data.cliente} · factura {data.numero || data.alegra_id} · cobrado {m(data.pagado)} de {m(data.total)} · saldo {m(data.saldo)}</p>
      <div className="flex items-center gap-3 text-[12px] mt-0.5">
        <span className="text-gray-500">Registrado en 1CRM</span>
        {data.payment_url && <a href={data.payment_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Pago →</a>}
        {data.invoice_url && <a href={data.invoice_url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Invoice →</a>}
        {data.url && <a href={data.url} target="_blank" rel="noreferrer" className="text-brain-accent hover:underline">Alegra →</a>}
      </div>
    </div>
  );
}

interface AlegraEstatus { alegra_id?: string; evento?: string; numero?: string; cliente?: string; uuid?: string | null; url?: string }
function AlegraEstatusWidget({ data }: { data: AlegraEstatus }) {
  const anulada = data.evento === 'anulada';
  return (
    <div className={`bg-white border rounded-xl px-4 py-2.5 ${anulada ? 'border-brain-error/30' : 'border-brain-success/30'}`}>
      <p className="text-[13px] font-semibold text-gray-900">{anulada ? '🚫 Factura anulada en Alegra' : '🧾 Factura emitida en Alegra'}</p>
      <p className="text-[12px] text-gray-700">
        {data.cliente} · {data.numero || data.alegra_id}{data.uuid ? ` · UUID ${data.uuid}` : ''}
        {anulada ? ' · la Invoice de 1CRM quedó cancelada' : ' · Sales Order marcada como facturada'}
      </p>
      {data.url && <a href={data.url} target="_blank" rel="noreferrer" className="text-[12px] text-brain-accent hover:underline">Ver en Alegra →</a>}
    </div>
  );
}

interface MessageBubbleProps {
  message: Message;
  onSendMessage?: (text: string) => void;
  onProcesando?: (text: string) => void;
  yaConfirmadoSO?: boolean;
  yaConfirmadoPO?: boolean;
  yaConfirmadoPago?: boolean;
  yaConfirmadoRecepcion?: boolean;
  yaConfirmadoCierre?: boolean;
  yaConfirmadoAlegraElegir?: boolean;
  yaConfirmadoAlegraBorrador?: boolean;
  yaConfirmadoReceivingCotejo?: boolean;
  yaConfirmadoReceivingPendiente?: boolean;
  yaConfirmadoReceivingRecepcion?: boolean;
  yaConfirmadoShippingCotejo?: boolean;
  yaConfirmadoShippingForm?: boolean;
}
function MessageBubble({ message, onSendMessage, onProcesando, yaConfirmadoSO, yaConfirmadoPO, yaConfirmadoPago, yaConfirmadoRecepcion, yaConfirmadoCierre, yaConfirmadoAlegraElegir, yaConfirmadoAlegraBorrador, yaConfirmadoReceivingCotejo, yaConfirmadoReceivingPendiente, yaConfirmadoReceivingRecepcion, yaConfirmadoShippingCotejo, yaConfirmadoShippingForm }: MessageBubbleProps) {
  const contenido = message.contenido as { text?: string };
  const isUser = message.rol === 'user';
  const [decided, setDecided] = useState<string | null>(null);

  if (isUser) {
    return (
      <div className="flex items-start gap-2.5 justify-end">
        <div className="max-w-[80%] min-w-0 px-4 py-2.5 rounded-xl bg-[#4A3F8F] text-white text-[12px] leading-relaxed rounded-br-sm break-words [overflow-wrap:anywhere]">
          {contenido.text || ''}
        </div>
        <img src="/man.png" alt="Yo" className="flex-shrink-0 w-8 h-8 rounded-full object-cover -mr-10" />
      </div>
    );
  }

  const rawText = contenido.text || '';
  const decisionMatch = rawText.match(/\[DECISION:\s*(.+?)\]/s);
  const productoMatch = rawText.match(/\[PRODUCTO_PREVIEW\]\s*(\{[\s\S]*?\})/);
  let productoPreview: {
    nombre?: string; marca?: string; part_number?: string;
    precio_costo?: string | number; moneda?: string; imagen_url?: string;
    descripcion?: string; caracteristicas?: string[];
  } | null = null;
  if (productoMatch) { try { productoPreview = JSON.parse(productoMatch[1]); } catch { productoPreview = null; } }
  const productosRes = extractMarkerJson(rawText, '[PRODUCTOS_PREVIEW]');
  const productosPreview: ProdPreviewItem[] | null =
    (productosRes?.json && Array.isArray((productosRes.json as { productos?: ProdPreviewItem[] }).productos))
      ? (productosRes.json as { productos: ProdPreviewItem[] }).productos
      : null;
  const correoRes = extractMarkerJson(rawText, '[CORREO_ENTRANTE]');
  const correoEntrante = (correoRes?.json || null) as { de?: string; asunto?: string; snippet?: string; gmail_id?: string } | null;
  const oportRes = extractMarkerJson(rawText, '[OPORTUNIDADES]');
  const oportunidadesData: OportunidadesData | null = oportRes?.json || null;
  const oportUnoRes = extractMarkerJson(rawText, '[OPORTUNIDAD]');
  const oportunidadData: OportunidadData | null = oportUnoRes?.json || null;
  const opcionesRes = extractMarkerJson(rawText, '[OPCIONES]');
  const opcionesData: OpcionesData | null = opcionesRes?.json || null;
  const oportCreadaRes = extractMarkerJson(rawText, '[OPORTUNIDAD_CREADA]');
  const oportCreadaData: OportunidadCreadaData | null = oportCreadaRes?.json || null;
  const cotejoRes = extractMarkerJson(rawText, '[COTEJO_PO]');
  const cotejoPOData: CotejoPOData | null = cotejoRes?.json || null;
  const soCreadaRes = extractMarkerJson(rawText, '[SO_CREADA]');
  const soCreadaData = (soCreadaRes?.json || null) as { so_numero?: string | number; nombre?: string; url: string; lineas_finales?: number } | null;
  const cotejoProveedorRes = extractMarkerJson(rawText, '[COTEJO_PROVEEDOR]');
  const cotejoProveedorData: CotejoProveedorData | null = cotejoProveedorRes?.json || null;
  const poCreadoRes = extractMarkerJson(rawText, '[PO_CREADO]');
  const poCreadoData = (poCreadoRes?.json || null) as { resultados?: { ok?: boolean; error?: string; po_url?: string; bill_url?: string; so_url?: string | null; proveedor?: string; total?: number }[] } | null;
  const cotejoPagoRes = extractMarkerJson(rawText, '[COTEJO_PAGO]');
  const cotejoPagoData: CotejoPagoData | null = cotejoPagoRes?.json || null;
  const pagoRegistradoRes = extractMarkerJson(rawText, '[PAGO_REGISTRADO]');
  const pagoRegistradoData = (pagoRegistradoRes?.json || null) as { ok?: boolean; error?: string; payment_url?: string; bill_url?: string; monto?: number; aviso?: string } | null;
  const cotejoRecepcionRes = extractMarkerJson(rawText, '[COTEJO_RECEPCION]');
  const cotejoRecepcionData: CotejoRecepcionData | null = cotejoRecepcionRes?.json || null;
  const poRecibidoRes = extractMarkerJson(rawText, '[PO_RECIBIDO]');
  const poRecibidoData = (poRecibidoRes?.json || null) as { ok?: boolean; error?: string; po_url?: string } | null;
  const alegraElegirRes = extractMarkerJson(rawText, '[ALEGRA_ELEGIR]');
  const alegraElegirData = (alegraElegirRes?.json || null) as { sos?: AlegraSO[] } | null;
  const alegraBorradorRes = extractMarkerJson(rawText, '[ALEGRA_BORRADOR]');
  const alegraBorradorData: AlegraBorrador | null = alegraBorradorRes?.json || null;
  const alegraCreadaRes = extractMarkerJson(rawText, '[ALEGRA_CREADA]');
  const alegraCreadaData: AlegraCreada | null = alegraCreadaRes?.json || null;
  const alegraCobroRes = extractMarkerJson(rawText, '[ALEGRA_COBRO]');
  const alegraCobroData: AlegraCobro | null = alegraCobroRes?.json || null;
  const alegraEstatusRes = extractMarkerJson(rawText, '[ALEGRA_ESTATUS]');
  const alegraEstatusData: AlegraEstatus | null = alegraEstatusRes?.json || null;
  const cotejoCierreRes = extractMarkerJson(rawText, '[COTEJO_CIERRE]');
  const cotejoCierreData = (cotejoCierreRes?.json || null) as { candidatos?: SOCandidata[] } | null;
  const soCerradaEtapa4Res = extractMarkerJson(rawText, '[SO_CERRADA_ETAPA4]');
  const soCerradaEtapa4Data = (soCerradaEtapa4Res?.json || null) as { ok?: boolean; error?: string; so_stage?: string; so_url?: string } | null;
  const accionDeshechaRes = extractMarkerJson(rawText, '[ACCION_DESHECHA]');
  const accionDeshechaData = (accionDeshechaRes?.json || null) as { ok?: boolean; error?: string; que?: string } | null;
  const estadoOperativoRes = extractMarkerJson(rawText, '[ESTADO_OPERATIVO]');
  const estadoOperativoData = (estadoOperativoRes?.json || null) as { ventas?: VentaEstado[] } | null;
  const receivingCotejoRes = extractMarkerJson(rawText, '[RECEIVING_COTEJO]');
  const receivingCotejoData: ReceivingCotejoData | null = receivingCotejoRes?.json || null;
  const receivingPendienteRes = extractMarkerJson(rawText, '[RECEIVING_PENDIENTE]');
  const receivingPendienteData: ReceivingPendienteData | null = receivingPendienteRes?.json || null;
  const receivingEstadoRes = extractMarkerJson(rawText, '[RECEIVING_ESTADO]');
  const receivingEstadoData: ReceivingEstadoData | null = receivingEstadoRes?.json || null;
  const receivingRecepcionRes = extractMarkerJson(rawText, '[RECEIVING_RECEPCION]');
  const receivingRecepcionData: ReceivingRecepcionData | null = receivingRecepcionRes?.json || null;
  const shippingCotejoRes = extractMarkerJson(rawText, '[SHIPPING_COTEJO]');
  const shippingCotejoData: ShippingCotejoData | null = shippingCotejoRes?.json || null;
  const shippingFormRes = extractMarkerJson(rawText, '[SHIPPING_FORM]');
  const shippingFormData: ShippingFormData | null = shippingFormRes?.json || null;
  const shippingCreadoRes = extractMarkerJson(rawText, '[SHIPPING_CREADO]');
  const shippingCreadoData = (shippingCreadoRes?.json || null) as { ok?: boolean; error?: string; shipping_url?: string; tracking?: string; lineas?: { name?: string; quantity?: number }[] } | null;
  const shippingEnviadoRes = extractMarkerJson(rawText, '[SHIPPING_ENVIADO]');
  const shippingEnviadoData = (shippingEnviadoRes?.json || null) as { ok?: boolean; error?: string; shipping_id?: string; so_id?: string; so_stage?: string; so_stage_anterior?: string; shipping_url?: string; so_url?: string; ajustes_stock?: AjusteStock[]; lineas?: { name?: string; mfr_part_no?: string; quantity?: number }[] } | null;
  const receivingConfirmadoRes = extractMarkerJson(rawText, '[RECEIVING_CONFIRMADO]');
  const receivingConfirmadoData = (receivingConfirmadoRes?.json || null) as { ok?: boolean; error?: string; po_id?: string; po_url?: string; shipping_stage?: string; completo?: boolean; estado_anterior?: string; ajustes_stock?: AjusteStock[]; cantidades?: Record<string, number> } | null;
  let displayText = rawText
    .replace(/\[DECISION:\s*.+?\]/s, '')
    .replace(/\[PRODUCTO_PREVIEW\]\s*\{[\s\S]*?\}/, '')
    .trimEnd();
  if (oportRes) displayText = displayText.replace(oportRes.raw, '').trimEnd();
  if (opcionesRes) displayText = displayText.replace(opcionesRes.raw, '').trimEnd();
  if (oportCreadaRes) displayText = displayText.replace(oportCreadaRes.raw, '').trimEnd();
  if (productosRes) displayText = displayText.replace(productosRes.raw, '').trimEnd();
  if (correoRes) displayText = displayText.replace(correoRes.raw, '').trimEnd();
  if (oportUnoRes) displayText = displayText.replace(oportUnoRes.raw, '').trimEnd();
  if (cotejoRes) displayText = displayText.replace(cotejoRes.raw, '').trimEnd();
  if (soCreadaRes) displayText = displayText.replace(soCreadaRes.raw, '').trimEnd();
  if (cotejoProveedorRes) displayText = displayText.replace(cotejoProveedorRes.raw, '').trimEnd();
  if (poCreadoRes) displayText = displayText.replace(poCreadoRes.raw, '').trimEnd();
  if (cotejoPagoRes) displayText = displayText.replace(cotejoPagoRes.raw, '').trimEnd();
  if (pagoRegistradoRes) displayText = displayText.replace(pagoRegistradoRes.raw, '').trimEnd();
  if (cotejoRecepcionRes) displayText = displayText.replace(cotejoRecepcionRes.raw, '').trimEnd();
  if (poRecibidoRes) displayText = displayText.replace(poRecibidoRes.raw, '').trimEnd();
  if (alegraElegirRes) displayText = displayText.replace(alegraElegirRes.raw, '').trimEnd();
  if (alegraBorradorRes) displayText = displayText.replace(alegraBorradorRes.raw, '').trimEnd();
  if (alegraCreadaRes) displayText = displayText.replace(alegraCreadaRes.raw, '').trimEnd();
  if (alegraCobroRes) displayText = displayText.replace(alegraCobroRes.raw, '').trimEnd();
  if (alegraEstatusRes) displayText = displayText.replace(alegraEstatusRes.raw, '').trimEnd();
  if (cotejoCierreRes) displayText = displayText.replace(cotejoCierreRes.raw, '').trimEnd();
  if (soCerradaEtapa4Res) displayText = displayText.replace(soCerradaEtapa4Res.raw, '').trimEnd();
  if (accionDeshechaRes) displayText = displayText.replace(accionDeshechaRes.raw, '').trimEnd();
  if (estadoOperativoRes) displayText = displayText.replace(estadoOperativoRes.raw, '').trimEnd();
  if (receivingCotejoRes) displayText = displayText.replace(receivingCotejoRes.raw, '').trimEnd();
  if (receivingPendienteRes) displayText = displayText.replace(receivingPendienteRes.raw, '').trimEnd();
  if (receivingEstadoRes) displayText = displayText.replace(receivingEstadoRes.raw, '').trimEnd();
  if (receivingRecepcionRes) displayText = displayText.replace(receivingRecepcionRes.raw, '').trimEnd();
  if (receivingConfirmadoRes) displayText = displayText.replace(receivingConfirmadoRes.raw, '').trimEnd();
  if (shippingCotejoRes) displayText = displayText.replace(shippingCotejoRes.raw, '').trimEnd();
  if (shippingFormRes) displayText = displayText.replace(shippingFormRes.raw, '').trimEnd();
  if (shippingCreadoRes) displayText = displayText.replace(shippingCreadoRes.raw, '').trimEnd();
  if (shippingEnviadoRes) displayText = displayText.replace(shippingEnviadoRes.raw, '').trimEnd();

  function handleDecisionClick(answer: string) {
    setDecided(answer);
    onSendMessage?.(answer);
  }

  return (
    <div className="flex items-start gap-2.5">
      <img src="/genie.png" alt="MyGenie" className="flex-shrink-0 w-8 h-8 rounded-full object-contain bg-brain-accent-soft p-0.5 -ml-10" />
      <div className="flex-1 min-w-0 max-w-[92%] space-y-2">
        {cotejoPOData && <CotejoPOWidget data={cotejoPOData} streamId={message.stream_id} yaConfirmado={yaConfirmadoSO} onProcesando={onProcesando} />}
        {soCreadaData && <SOCreadaWidget data={soCreadaData} />}
        {cotejoProveedorData && <CotejoProveedorWidget data={cotejoProveedorData} streamId={message.stream_id} yaConfirmado={yaConfirmadoPO} onProcesando={onProcesando} />}
        {poCreadoData && <POCreadoWidget data={poCreadoData} streamId={message.stream_id} onProcesando={onProcesando} />}
        {cotejoPagoData && <CotejoPagoWidget data={cotejoPagoData} streamId={message.stream_id} yaConfirmado={yaConfirmadoPago} onProcesando={onProcesando} />}
        {pagoRegistradoData && <PagoRegistradoWidget data={pagoRegistradoData} streamId={message.stream_id} onProcesando={onProcesando} />}
        {cotejoRecepcionData && <CotejoRecepcionWidget data={cotejoRecepcionData} streamId={message.stream_id} yaConfirmado={yaConfirmadoRecepcion} onProcesando={onProcesando} />}
        {poRecibidoData && <PORecibidoWidget data={poRecibidoData} streamId={message.stream_id} onProcesando={onProcesando} />}
        {alegraElegirData && <AlegraElegirWidget data={alegraElegirData} streamId={message.stream_id} yaConfirmado={yaConfirmadoAlegraElegir} onProcesando={onProcesando} />}
        {alegraBorradorData && <AlegraBorradorWidget data={alegraBorradorData} streamId={message.stream_id} yaConfirmado={yaConfirmadoAlegraBorrador} onProcesando={onProcesando} />}
        {alegraCreadaData && <AlegraCreadaWidget data={alegraCreadaData} streamId={message.stream_id} onProcesando={onProcesando} />}
        {alegraCobroData && <AlegraCobroWidget data={alegraCobroData} />}
        {alegraEstatusData && <AlegraEstatusWidget data={alegraEstatusData} />}
        {cotejoCierreData && <CotejoCierreWidget data={cotejoCierreData} streamId={message.stream_id} yaConfirmado={yaConfirmadoCierre} onProcesando={onProcesando} />}
        {soCerradaEtapa4Data && <SOCerradaEtapa4Widget data={soCerradaEtapa4Data} streamId={message.stream_id} onProcesando={onProcesando} />}
        {receivingCotejoData && <ReceivingCotejoWidget data={receivingCotejoData} streamId={message.stream_id} yaConfirmado={yaConfirmadoReceivingCotejo} onProcesando={onProcesando} />}
        {receivingPendienteData && <ReceivingPendienteWidget data={receivingPendienteData} streamId={message.stream_id} yaConfirmado={yaConfirmadoReceivingPendiente} onProcesando={onProcesando} />}
        {receivingEstadoData && <ReceivingEstadoWidget data={receivingEstadoData} />}
        {receivingRecepcionData && <ReceivingRecepcionWidget data={receivingRecepcionData} streamId={message.stream_id} yaConfirmado={yaConfirmadoReceivingRecepcion} onProcesando={onProcesando} />}
        {receivingConfirmadoData && <ReceivingConfirmadoWidget data={receivingConfirmadoData} streamId={message.stream_id} onProcesando={onProcesando} />}
        {shippingCotejoData && <ShippingCotejoWidget data={shippingCotejoData} streamId={message.stream_id} yaConfirmado={yaConfirmadoShippingCotejo} onProcesando={onProcesando} />}
        {shippingFormData && <ShippingFormWidget data={shippingFormData} streamId={message.stream_id} yaConfirmado={yaConfirmadoShippingForm} onProcesando={onProcesando} />}
        {shippingCreadoData && <ShippingCreadoWidget data={shippingCreadoData} />}
        {shippingEnviadoData && <ShippingEnviadoWidget data={shippingEnviadoData} streamId={message.stream_id} onProcesando={onProcesando} />}
        {accionDeshechaData && <AccionDeshechaWidget data={accionDeshechaData} />}
        {estadoOperativoData && <EstadoOperativoWidget data={estadoOperativoData} />}
        {oportunidadData && <OportunidadWidget data={oportunidadData} />}
        {oportunidadesData && <OportunidadesWidget data={oportunidadesData} onSendMessage={onSendMessage} />}
        {opcionesData && <OpcionesWidget data={opcionesData} onSendMessage={onSendMessage} />}
        {oportCreadaData && <OportunidadCreadaWidget data={oportCreadaData} />}
        {productoPreview && (
          <div className="bg-[#1c1c1e] border border-[#2c2c2e] rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#2c2c2e] flex items-center gap-2">
              <span className="text-[13px]">📦</span>
              <span className="text-[12px] font-semibold text-white">Producto extraído del link</span>
            </div>
            <div className="p-4 flex gap-4 items-center">
              {productoPreview.imagen_url && (
                <div className="flex-shrink-0 w-24 h-24 rounded-lg bg-white p-1.5 flex items-center justify-center">
                  <img src={productoPreview.imagen_url} alt={productoPreview.nombre || ''} className="max-w-full max-h-full object-contain" />
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <p className="text-[14px] font-semibold text-white leading-snug">{productoPreview.nombre}</p>
                {productoPreview.part_number && (
                  <p className="text-[12px] text-gray-500">Parte <span className="text-gray-200 font-mono">{productoPreview.part_number}</span></p>
                )}
                {productoPreview.marca && (
                  <p className="text-[12px] text-gray-500">Marca <span className="text-gray-200">{productoPreview.marca}</span></p>
                )}
                {productoPreview.precio_costo ? (
                  <p className="text-[12px] text-gray-500">Costo proveedor <span className="text-gray-200">{productoPreview.precio_costo} {productoPreview.moneda || ''}</span> <span className="text-gray-600">(interno)</span></p>
                ) : null}
              </div>
            </div>
            {productoPreview.descripcion && (
              <div className="px-4 pb-3 -mt-1">
                <p className="text-[12px] text-gray-400 leading-relaxed">{productoPreview.descripcion}</p>
              </div>
            )}
            {productoPreview.caracteristicas && productoPreview.caracteristicas.length > 0 && (
              <div className="px-4 pb-4 border-t border-[#2c2c2e] pt-3">
                <p className="text-[11px] font-semibold text-gray-300 mb-2">Ficha técnica</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {productoPreview.caracteristicas.map((c, i) => {
                    const idx = c.indexOf(':');
                    const label = idx > -1 ? c.slice(0, idx) : c;
                    const val = idx > -1 ? c.slice(idx + 1).trim() : '';
                    return (
                      <div key={i} className="text-[11px] leading-snug">
                        <span className="text-gray-500">{label}</span>{val && <span className="text-gray-300"> {val}</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
        {correoEntrante && (
          <div className="rounded-xl overflow-hidden border border-[#2c2c2e] bg-[#1c1c1e]">
            <div className="px-4 py-2.5 bg-[#161618] border-b border-[#2c2c2e] flex items-center gap-2">
              <span className="text-[13px]">✉</span>
              <span className="text-[12px] font-semibold text-white">Correo nuevo</span>
            </div>
            <div className="px-4 py-3">
              <p className="text-[13px] font-semibold text-white break-words">{correoEntrante.asunto || '(sin asunto)'}</p>
              <p className="text-[11px] text-gray-500 truncate mt-0.5">{correoEntrante.de}</p>
              {correoEntrante.snippet && <p className="text-[11px] text-gray-400 mt-2 leading-relaxed">{correoEntrante.snippet}</p>}
              <button
                onClick={() => onSendMessage?.(`Revisa el correo de "${correoEntrante.de}" con asunto "${correoEntrante.asunto}" y dime si es una oportunidad (léelo completo con leer_emails_gmail).`)}
                className="mt-3 flex items-center gap-1 text-[11px] text-[#4ade80] hover:text-[#86efac] transition-colors"
              >
                <Search className="w-3 h-3" /> Detectar oportunidad
              </button>
            </div>
          </div>
        )}
        {productosPreview && productosPreview.length > 0 && (
          <ProductosPreviewWidget productos={productosPreview} onSendMessage={onSendMessage} />
        )}
        {displayText && (
          <div className="px-4 py-2.5 rounded-xl bg-white border border-brain-border text-gray-700 text-[12px] leading-relaxed rounded-bl-sm break-words [overflow-wrap:anywhere]">
            <SimpleMarkdown text={displayText} />
          </div>
        )}
        {decisionMatch && (
          <div className="bg-[#FFFBEA] border border-[#F0D88A] rounded-xl px-4 py-3">
            <p className="text-[11px] font-semibold text-[#7A5000] mb-2.5">⚡ {decisionMatch[1].trim()}</p>
            {decided ? (
              <span className={`text-[11px] font-semibold ${decided === 'Sí' ? 'text-emerald-600' : 'text-red-500'}`}>
                {decided === 'Sí' ? '✓ Aprobado' : '✗ Rechazado'}
              </span>
            ) : (
              <div className="flex gap-2">
                <button
                  onClick={() => handleDecisionClick('Sí')}
                  className="px-4 py-1.5 text-[11px] font-semibold text-emerald-700 border border-emerald-300 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition-colors"
                >
                  ✓ Sí
                </button>
                <button
                  onClick={() => handleDecisionClick('No')}
                  className="px-4 py-1.5 text-[11px] font-semibold text-red-600 border border-red-200 bg-red-50 rounded-lg hover:bg-red-100 transition-colors"
                >
                  ✗ No
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function RFQWidget({ message, onPublicar }: { message: Message; onPublicar: (rfqId: string, proveedorRank: number) => void }) {
  const [selectedRank, setSelectedRank] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const contenido = message.contenido as {
    rfq_id?: string;
    producto?: string;
    cantidad?: number;
    en_crm?: string;
    fx?: string;
    estado?: string;
    proveedores?: { rank: number; nombre: string; precio: string; disponibilidad: string; score: string }[];
  };

  const proveedores = contenido.proveedores || [];
  const selected = proveedores.find((p) => p.rank === selectedRank);

  if (confirmed && selected) {
    return (
      <div className="bg-white border border-emerald-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 flex items-center gap-2 bg-emerald-50 border-b border-emerald-200">
          <span className="text-[14px]">&#x2713;</span>
          <span className="text-[13px] font-semibold text-emerald-700">
            Producto publicado en CRM &mdash; {contenido.rfq_id || ''}
          </span>
        </div>
        <div className="px-4 py-4 space-y-2">
          <InfoRow label="Producto" value={contenido.producto || ''} />
          <InfoRow label="Proveedor" value={selected.nombre} />
          <InfoRow label="Precio" value={selected.precio} />
          <InfoRow label="Disponibilidad" value={selected.disponibilidad} valueColor="text-brain-success" />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-brain-border">
        <div className="flex items-center gap-2">
          <span className="text-[14px]">&#x1F4CA;</span>
          <span className="text-[13px] font-semibold text-[#1E3A5F]">
            Resultado b&uacute;squeda &mdash; {contenido.rfq_id || ''}
          </span>
        </div>
        {proveedores.length > 0 && (
          <span className="text-[10px] font-semibold text-brain-success border border-brain-success/30 px-2.5 py-1 rounded-full">
            {selectedRank ? 'Seleccionado' : 'Selecciona proveedor'}
          </span>
        )}
      </div>

      {/* Body */}
      <div className="px-4 py-4">
        {/* Info rows */}
        <div className="space-y-2 mb-5">
          <InfoRow label="Producto" value={contenido.producto || ''} />
          {contenido.cantidad != null && (
            <InfoRow label="Cantidad" value={String(contenido.cantidad)} />
          )}
          <InfoRow label="En 1CRM" value={contenido.en_crm || 'No existe — requiere publicación'} valueColor={contenido.en_crm?.startsWith('Encontrado') ? 'text-brain-success' : 'text-brain-error'} />
          {contenido.fx && (
            <InfoRow label="FX USD/MXN" value={contenido.fx} />
          )}
          {contenido.estado && (
            <InfoRow label="Estado" value={contenido.estado} />
          )}
        </div>

        {/* Suppliers table or empty state */}
        {proveedores.length > 0 ? (
          <div>
            {/* Table header */}
            <div className="flex items-center py-2 border-b border-brain-border text-[10px] text-[#888] font-medium uppercase">
              <span className="w-6">#</span>
              <span className="flex-1">Proveedor</span>
              <span className="w-16 text-right">Precio</span>
              <span className="w-20 text-right">Disp.</span>
              <span className="w-14 text-right">Score</span>
            </div>
            {/* Clickable rows */}
            {proveedores.map((p) => {
              const isSelected = selectedRank === p.rank;
              return (
                <div
                  key={p.rank}
                  onClick={() => setSelectedRank(isSelected ? null : p.rank)}
                  className={`flex items-center py-2.5 px-1 -mx-1 rounded-lg cursor-pointer transition-all duration-150 border ${
                    isSelected
                      ? 'bg-[#3B82F6]/8 border-[#3B82F6]/30 shadow-sm'
                      : 'border-transparent hover:bg-brain-surface hover:border-brain-border'
                  }`}
                >
                  <span className={`w-6 text-[12px] font-bold ${isSelected ? 'text-[#3B82F6]' : 'text-brain-accent'}`}>{p.rank}</span>
                  <span className={`flex-1 text-[12px] ${isSelected ? 'text-[#3B82F6] font-semibold' : 'text-gray-800'}`}>{p.nombre}</span>
                  <span className="w-16 text-right text-[12px] font-semibold text-gray-900">{p.precio}</span>
                  <span className="w-20 text-right text-[11px] text-brain-success">{p.disponibilidad}</span>
                  <span className="w-14 text-right text-[11px] text-[#888]">{p.score}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-5 flex items-center justify-center border border-dashed border-brain-border rounded-lg">
            <span className="text-[12px] text-[#999]">Sin opciones de proveedores disponibles</span>
          </div>
        )}

        {/* Selection confirmation */}
        {selected && (
          <div className="mt-4 px-3 py-2.5 bg-[#3B82F6]/5 border border-[#3B82F6]/20 rounded-lg flex items-center justify-between animate-fade-in">
            <span className="text-[11px] text-gray-700">
              Publicar <span className="font-semibold text-[#3B82F6]">{contenido.producto || ''}</span> v&iacute;a {selected.nombre} a {selected.precio}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedRank(null)}
                className="text-[10px] text-[#888] hover:text-gray-600 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  if (contenido.rfq_id && selectedRank != null) {
                    onPublicar(contenido.rfq_id, selectedRank);
                  }
                  setConfirmed(true);
                }}
                className="px-3 py-1 text-[10px] font-semibold text-white bg-[#3B82F6] rounded-md hover:bg-[#2563EB] transition-colors"
              >
                Publicar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoRow({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[12px] text-[#888]">{label}</span>
      <span className={`text-[12px] font-medium ${valueColor || 'text-gray-900'}`}>{value}</span>
    </div>
  );
}

function DecisionWidget({ message, onDecision }: { message: Message; onDecision: (messageId: string, approved: boolean) => void }) {
  const contenido = message.contenido as { text?: string; resolved?: boolean; approved?: boolean };
  // Feedback LOCAL inmediato: al hacer click se marca la decisi\u00f3n al instante (antes de que el
  // backend responda con resolved) para que el usuario vea que s\u00ed proces\u00f3.
  const [elegido, setElegido] = useState<null | boolean>(null);
  const resuelto = contenido.resolved || elegido !== null;
  const aprobado = contenido.resolved ? !!contenido.approved : elegido === true;

  function decidir(ok: boolean) {
    if (resuelto) return;
    setElegido(ok);
    onDecision(message.id, ok);
  }

  if (resuelto) {
    const procesando = !contenido.resolved;  // click dado, a\u00fan esperando al backend
    return (
      <div className={`rounded-xl overflow-hidden border ${aprobado ? 'border-brain-success/30 bg-brain-success-bg' : 'border-brain-error/40 bg-brain-error-bg'}`}>
        <div className="px-4 py-3 flex items-center gap-2">
          <span className="text-[14px]">{aprobado ? '\u2713' : '\u2717'}</span>
          <span className={`text-[13px] font-semibold ${aprobado ? 'text-brain-success' : 'text-brain-error'}`}>
            {aprobado ? 'Aprobado' : 'Rechazado'}
          </span>
          {procesando && <span className="text-[11px] text-gray-500">\u00b7 procesando\u2026</span>}
          <span className="text-[11px] text-gray-500 ml-2 truncate">{contenido.text}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-brain-border rounded-xl overflow-hidden">
      <div className="bg-brain-warning-bg px-4 py-2.5 border-b border-[#F0D88A]">
        <div className="flex items-center gap-2">
          <span className="text-[14px]">&#x26A1;</span>
          <span className="text-[13px] font-semibold text-[#7A5000]">Decisi&oacute;n requerida &mdash; Agente esperando</span>
        </div>
      </div>
      <div className="px-4 py-4 flex items-center gap-4">
        <span className="text-[12px] text-gray-700 flex-1">
          {contenido.text || ''}
        </span>
        <button
          onClick={() => decidir(true)}
          className="px-4 py-1.5 text-[11px] font-semibold text-brain-success border border-brain-success/40 bg-brain-success-bg rounded-lg hover:opacity-80 transition-opacity whitespace-nowrap"
        >
          &#x2713; S&iacute;
        </button>
        <button
          onClick={() => decidir(false)}
          className="px-4 py-1.5 text-[11px] font-semibold text-brain-error border border-brain-error/40 bg-brain-error-bg rounded-lg hover:opacity-80 transition-opacity whitespace-nowrap"
        >
          &#x2717; No
        </button>
      </div>
    </div>
  );
}

function ParseConfirmWidget({ message, onConfirm }: { message: Message; onConfirm: (messageId: string, confirmed: boolean, data: { marca: string; modelo: string; qty: number; urgente: boolean; imageUrl?: string }) => void }) {
  const contenido = message.contenido as {
    marca?: string;
    modelo?: string;
    qty?: number;
    urgente?: boolean;
    source?: string;
    imageUrl?: string;
    resolved?: boolean;
    confirmed?: boolean;
  };

  const [editMarca, setEditMarca] = useState(contenido.marca || '');
  const [editModelo, setEditModelo] = useState(contenido.modelo || '');
  const [editQty, setEditQty] = useState(String(contenido.qty || 1));

  if (contenido.resolved) {
    return (
      <div className="rounded-xl border border-brain-border bg-brain-surface p-3 max-w-sm">
        <p className="text-xs text-gray-500 text-center">
          {contenido.confirmed ? 'Busqueda iniciada' : 'Busqueda cancelada'} &#x2713;
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-brain-border bg-brain-surface p-4 space-y-3 max-w-sm">
      <div className="flex items-center gap-2 text-sm font-semibold text-brain-text">
        <Search className="w-4 h-4" />
        <span>{contenido.source === 'image' ? 'Datos extraidos de imagen' : 'Busqueda detectada'}</span>
      </div>

      {contenido.imageUrl && (
        <div className="rounded-lg overflow-hidden border border-brain-border bg-white">
          <img src={contenido.imageUrl} alt="Referencia" className="w-full h-32 object-contain p-1" />
        </div>
      )}

      <div className="space-y-2">
        <div>
          <label className="text-[10px] font-medium text-gray-500 uppercase">Marca</label>
          <input
            type="text"
            value={editMarca}
            onChange={(e) => setEditMarca(e.target.value)}
            className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-brain-border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-brain-accent"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium text-gray-500 uppercase">Modelo / No. Parte</label>
          <input
            type="text"
            value={editModelo}
            onChange={(e) => setEditModelo(e.target.value)}
            className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-brain-border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-brain-accent"
          />
        </div>
        <div>
          <label className="text-[10px] font-medium text-gray-500 uppercase">Cantidad</label>
          <input
            type="number"
            min="1"
            value={editQty}
            onChange={(e) => setEditQty(e.target.value)}
            className="w-20 mt-0.5 px-2.5 py-1.5 text-sm border border-brain-border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-brain-accent"
          />
        </div>
      </div>

      {contenido.urgente && (
        <span className="inline-block text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
          URGENTE
        </span>
      )}

      <div className="flex gap-2">
        <button
          onClick={() => onConfirm(message.id, true, { marca: editMarca.trim() || '(detectar)', modelo: editModelo.trim(), qty: parseInt(editQty) || 1, urgente: contenido.urgente || false, imageUrl: contenido.imageUrl })}
          disabled={!editModelo.trim()}
          className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-sm font-medium hover:bg-sky-100 disabled:opacity-50 transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          Buscar
        </button>
        <button
          onClick={() => onConfirm(message.id, false, { marca: '', modelo: '', qty: 1, urgente: false })}
          className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-100 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

function ImagenListaWidget({ message, onDecision }: { message: Message; onDecision: (rfqId: string, approved: boolean) => Promise<void> }) {
  const contenido = message.contenido as {
    rfq_id?: string;
    producto?: string;
    foto_url?: string;
    proveedor_top?: string;
    precio_top?: string;
    disponibilidad_top?: string;
  };

  const [resolved, setResolved] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleClick = async (aprobado: boolean) => {
    if (!contenido.rfq_id) return;
    setLoading(true);
    await onDecision(contenido.rfq_id, aprobado);
    setResolved(true);
    setLoading(false);
  };

  return (
    <div className="rounded-xl border border-brain-border bg-white overflow-hidden max-w-md">
      {/* Header */}
      <div className="px-4 py-3 border-b border-brain-border bg-brain-surface flex items-center gap-2">
        <ImageIcon className="w-4 h-4 text-brain-accent" />
        <span className="text-[13px] font-semibold text-gray-800">Imagen procesada &mdash; Aprobacion requerida</span>
      </div>

      {/* Image */}
      {contenido.foto_url && (
        <div className="px-4 pt-4">
          <div className="rounded-lg overflow-hidden border border-brain-border bg-[#FAFAFA] flex items-center justify-center p-3">
            <img
              src={contenido.foto_url}
              alt={contenido.producto}
              className="max-w-full max-h-64 object-contain rounded"
            />
          </div>
        </div>
      )}

      {/* Product info */}
      <div className="px-4 py-4 space-y-2">
        {contenido.producto && (
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[#888]">Producto</span>
            <span className="text-[12px] font-semibold text-gray-900">{contenido.producto}</span>
          </div>
        )}
        {contenido.proveedor_top && (
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[#888]">Mejor proveedor</span>
            <span className="text-[12px] font-medium text-gray-900">{contenido.proveedor_top}</span>
          </div>
        )}
        {contenido.precio_top && (
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[#888]">Precio</span>
            <span className="text-[12px] font-semibold text-gray-900">{contenido.precio_top}</span>
          </div>
        )}
        {contenido.disponibilidad_top && (
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[#888]">Disponibilidad</span>
            <span className="text-[12px] font-medium text-brain-success">{contenido.disponibilidad_top}</span>
          </div>
        )}
        <p className="text-[11px] text-[#888] pt-1">Imagen optimizada por IA (500x500, fondo blanco)</p>
      </div>

      {/* Actions */}
      {!resolved ? (
        <div className="px-4 pb-4 flex gap-2">
          <button
            onClick={() => handleClick(true)}
            disabled={loading}
            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12px] font-semibold hover:bg-emerald-100 disabled:opacity-50 transition-colors"
          >
            <PackageCheck className="w-3.5 h-3.5" />
            Publicar en 1CRM
          </button>
          <button
            onClick={() => handleClick(false)}
            disabled={loading}
            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[12px] font-semibold hover:bg-red-100 disabled:opacity-50 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Rechazar foto
          </button>
        </div>
      ) : (
        <div className="px-4 pb-4">
          <p className="text-xs text-gray-500 text-center py-2 bg-brain-surface rounded-lg">Decision registrada &#x2713;</p>
        </div>
      )}
    </div>
  );
}

function ImagenFallidaWidget({ message, onRetry, onManualUpload }: { message: Message; onRetry: (rfqId: string) => Promise<void>; onManualUpload: (rfqId: string, file: File) => Promise<void> }) {
  const contenido = message.contenido as { rfq_id?: string; resolved?: boolean };
  const [resolved, setResolved] = useState(false);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (resolved || contenido.resolved) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
        <p className="text-xs text-gray-500 text-center">Accion tomada &#x2713;</p>
      </div>
    );
  }

  const handleRetry = async () => {
    if (!contenido.rfq_id) return;
    setLoading(true);
    await onRetry(contenido.rfq_id);
    setResolved(true);
    setLoading(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !contenido.rfq_id) return;
    setLoading(true);
    await onManualUpload(contenido.rfq_id, file);
    setResolved(true);
    setLoading(false);
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3 max-w-sm">
      <div className="flex items-center gap-2">
        <span className="text-base">&#x26A0;</span>
        <span className="text-sm font-semibold text-amber-800">No se encontro imagen automaticamente</span>
      </div>
      <p className="text-xs text-amber-700">
        El agente no pudo obtener una foto valida. Puedes subir una foto manualmente o reintentar.
      </p>
      <div className="flex gap-2">
        <button
          onClick={handleRetry}
          disabled={loading}
          className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-sm font-medium hover:bg-sky-100 disabled:opacity-50 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reintentar imagen
        </button>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={loading}
          className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-medium hover:bg-emerald-100 disabled:opacity-50 transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          Subir foto manual
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}

function RFQStatusWidget({ message }: { message: Message }) {
  const contenido = message.contenido as {
    rfq_id?: string;
    estado?: string;
    producto?: string;
    crm_producto_id?: string | null;
  };

  if (contenido.estado === 'procesando_imagen') {
    return (
      <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 max-w-sm">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
          <div>
            <p className="text-sm font-medium text-sky-800">Procesando imagen con IA...</p>
            <p className="text-xs text-sky-600 mt-0.5">Claude esta buscando y optimizando la foto del producto.</p>
          </div>
        </div>
      </div>
    );
  }

  if (contenido.estado === 'publicando') {
    return (
      <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 max-w-sm">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
          <div>
            <p className="text-sm font-medium text-sky-800">Publicando en 1CRM...</p>
            <p className="text-xs text-sky-600 mt-0.5">Creando producto en el catalogo del sitio propio.</p>
          </div>
        </div>
      </div>
    );
  }

  if (contenido.estado === 'publicado') {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 max-w-sm">
        <div className="flex items-center gap-3">
          <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center">
            <Check className="w-4 h-4 text-white" />
          </div>
          <div>
            <p className="text-sm font-medium text-emerald-800">Publicado en 1CRM</p>
            {contenido.producto && (
              <p className="text-xs text-emerald-600 mt-0.5">{contenido.producto}</p>
            )}
            {contenido.crm_producto_id && (
              <p className="text-xs text-emerald-600 mt-0.5">ID: {contenido.crm_producto_id}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}

function RFQLogBubble({ message }: { message: Message }) {
  const contenido = message.contenido as { text?: string; rfqId?: string; status?: string };
  const isUser = message.rol === 'user';

  const statusConfig: Record<string, { icon: typeof Search; color: string; bg: string; border: string; pulse: boolean }> = {
    created: { icon: PackageCheck, color: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200', pulse: false },
    searching: { icon: Search, color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200', pulse: true },
    querying: { icon: Radio, color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200', pulse: true },
    crm: { icon: UserCheck, color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', pulse: false },
  };

  const config = statusConfig[contenido.status || 'created'] || statusConfig.created;
  const Icon = config.icon;

  return (
    <div className={`flex items-start gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <img src="/genie.png" alt="MyGenie" className="flex-shrink-0 w-8 h-8 rounded-full object-contain bg-brain-accent-soft p-0.5 -ml-10" />
      )}
      <div className={`flex items-start gap-2.5 max-w-[88%] min-w-0 px-3.5 py-2.5 rounded-xl ${config.bg} border ${config.border} ${config.pulse ? 'animate-pulse-subtle' : ''}`}>
        <div className={`flex-shrink-0 w-6 h-6 rounded-md ${config.bg} flex items-center justify-center mt-0.5`}>
          <Icon className={`w-3.5 h-3.5 ${config.color}`} />
        </div>
        <div className="flex-1 min-w-0">
          {contenido.rfqId && (
            <span className={`text-[10px] font-semibold ${config.color} uppercase tracking-wide`}>
              {contenido.rfqId}
            </span>
          )}
          <p className={`text-[12px] ${config.color} leading-relaxed mt-0.5 break-words [overflow-wrap:anywhere]`}>
            {contenido.text || ''}
          </p>
        </div>
      </div>
      {isUser && (
        <img src="/man.png" alt="Yo" className="flex-shrink-0 w-8 h-8 rounded-full object-cover -mr-10" />
      )}
    </div>
  );
}

function DocsProductsWidget({ message, onConfirm }: { message: Message; onConfirm: (messageId: string, products: { marca: string; modelo: string; qty: number }[]) => void }) {
  const contenido = message.contenido as {
    products?: { marca: string; modelo: string; qty: number }[];
    source?: string;
    imageUrl?: string;
    resolved?: boolean;
    count?: number;
  };

  const [selected, setSelected] = useState<Set<number>>(() => new Set<number>());
  const [products, setProducts] = useState(contenido.products || []);

  if (contenido.resolved) {
    return (
      <div className="rounded-xl border border-[#2a2a2a] bg-[#1a1a1a] px-4 py-2.5 max-w-md">
        <p className="text-[11px] text-[#555]">
          {contenido.count ? `${contenido.count} producto(s) enviados a búsqueda ✓` : 'Sin productos seleccionados'}
        </p>
      </div>
    );
  }

  function toggleSelect(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === products.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(products.map((_, i) => i)));
    }
  }

  function updateProduct(i: number, field: 'marca' | 'modelo' | 'qty', value: string) {
    setProducts((prev) => prev.map((p, idx) => idx === i ? { ...p, [field]: field === 'qty' ? (parseInt(value) || 1) : value } : p));
  }

  function handleConfirm() {
    const selectedProducts = products.filter((_, i) => selected.has(i));
    onConfirm(message.id, selectedProducts);
  }

  return (
    <div className="rounded-xl border border-[#333] bg-[#1e1e1e] overflow-hidden font-sans text-[12px] max-w-lg">
      {contenido.imageUrl && (
        <div className="overflow-hidden border-b border-[#2a2a2a]">
          <img src={contenido.imageUrl} alt="Fuente" className="w-full max-h-32 object-cover object-top opacity-80" />
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#252525] border-b border-[#2e2e2e]">
        <div className="flex items-center gap-2">
          <FileText className="w-3.5 h-3.5 text-[#555]" />
          <span className="text-[#ccc] font-sans font-semibold text-[12px]">Productos extraídos</span>
        </div>
        <span className="text-[10px] text-[#555]">{contenido.source}</span>
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-[16px_1fr_120px_40px] gap-2 px-3 py-1.5 border-b border-[#2a2a2a] bg-[#222]">
        <button onClick={toggleAll} className="w-3.5 h-3.5 rounded border border-[#444] flex items-center justify-center hover:border-[#666] transition-colors mt-0.5">
          {selected.size === products.length && selected.size > 0 && <Check className="w-2.5 h-2.5 text-[#60a5fa]" />}
        </button>
        <span className="text-[10px] text-[#555] uppercase tracking-wider">Marca</span>
        <span className="text-[10px] text-[#555] uppercase tracking-wider">Modelo / Parte</span>
        <span className="text-[10px] text-[#555] uppercase tracking-wider text-right">Qty</span>
      </div>

      {/* Rows */}
      <div className="max-h-48 overflow-y-auto divide-y divide-[#252525]">
        {products.map((p, i) => (
          <div
            key={i}
            className={`grid grid-cols-[16px_1fr_120px_40px] gap-2 px-3 py-1.5 transition-colors ${
              selected.has(i) ? 'bg-[#1e1e1e]' : 'bg-[#1a1a1a] opacity-50'
            }`}
          >
            <button
              onClick={() => toggleSelect(i)}
              className={`w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${
                selected.has(i) ? 'border-[#60a5fa] bg-[#60a5fa]' : 'border-[#444]'
              }`}
            >
              {selected.has(i) && <Check className="w-2.5 h-2.5 text-[#0a0a0a]" />}
            </button>
            <input
              value={p.marca}
              onChange={(e) => updateProduct(i, 'marca', e.target.value)}
              className="text-[11px] text-[#d4d4d4] bg-transparent border-b border-transparent hover:border-[#333] focus:border-[#60a5fa] focus:outline-none px-0.5 py-0 font-sans min-w-0"
            />
            <input
              value={p.modelo}
              onChange={(e) => updateProduct(i, 'modelo', e.target.value)}
              className="text-[11px] text-[#d4d4d4] bg-transparent border-b border-transparent hover:border-[#333] focus:border-[#60a5fa] focus:outline-none px-0.5 py-0 font-mono"
            />
            <input
              value={String(p.qty)}
              onChange={(e) => updateProduct(i, 'qty', e.target.value)}
              type="number"
              min="1"
              className="text-[11px] text-[#d4d4d4] text-right bg-transparent border-b border-transparent hover:border-[#333] focus:border-[#60a5fa] focus:outline-none px-0.5 py-0"
            />
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-4 py-2.5 border-t border-[#2a2a2a] bg-[#1a1a1a]">
        <span className="text-[11px] text-[#555] font-sans">{selected.size} de {products.length} seleccionados</span>
        <div className="flex items-center gap-4">
          <button
            onClick={() => onConfirm(message.id, [])}
            className="text-[11px] text-[#555] hover:text-[#888] font-sans transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={handleConfirm}
            disabled={selected.size === 0}
            className="flex items-center gap-1 text-[11px] text-[#60a5fa] hover:text-[#93c5fd] disabled:opacity-30 font-sans transition-colors"
          >
            <Search className="w-3 h-3" />
            Buscar{selected.size > 1 ? ` (${selected.size})` : ''} →
          </button>
        </div>
      </div>
    </div>
  );
}

