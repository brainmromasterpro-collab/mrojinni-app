/**
 * Accesos rápidos — la forma principal de operar MRO: el cliente arranca él cada proceso.
 *
 * Tres pantallas:
 *   1. un botón por tipo de stream (orden de TIPO_CONFIG) + la caja que busca procesos o le habla a Genie;
 *   2. al tocar uno, sus agentes (label y desc, tal cual);
 *   3. al elegir uno, el proceso completo: qué hace, con qué arrancas, Arrancar y cómo va.
 * Arriba, siempre, el espacio de Genie: su mensaje y sus botones, que cambian con la pantalla.
 *
 * Nada se inventa: agentes y entradas salen de TIPO_CONFIG; las burbujas, de `notificaciones` sin leer
 * del stream; arrancar usa la misma vía que el chat (onLaunch → handleSendMessage / handleFileUploaded
 * en App.tsx, que insertan en `mensajes`), y el avance son los mensajes de ese stream.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Camera, Check, ChevronRight, ClipboardCheck, FileQuestion, FileText, Link2, Loader2, Mail, Megaphone,
  MessageCircle, Mic, Package, Pencil, Search, ShoppingCart, Square, Upload, Wallet, X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { subirArchivoStream, esImagen, type ArchivoSubido } from '../../lib/streamSend';
import { TIPO_CONFIG, type AgenteConfig } from '../RightPanel';
import type { Message, Stream } from '../../lib/types';

// Mismo orden que TIPO_CONFIG en RightPanel.tsx
const TIPOS: { tipo: string; icon: React.ElementType }[] = [
  { tipo: 'correo', icon: Mail },
  { tipo: 'rfq', icon: FileQuestion },
  { tipo: 'compras', icon: ShoppingCart },
  { tipo: 'pagos', icon: Wallet },
  { tipo: 'whatsapp', icon: MessageCircle },
  { tipo: 'busquedas', icon: Search },
  { tipo: 'publicacion', icon: Megaphone },
  { tipo: 'cotizacion', icon: FileText },
  { tipo: 'ordenes', icon: ClipboardCheck },
  { tipo: 'catalogo', icon: Package },
];

type Entrada = 'text' | 'doc' | 'photo' | 'link';
const ENTRADA_UI: Record<Entrada, { label: string; icon: React.ElementType }> = {
  text: { label: 'Escribir', icon: Pencil },
  doc: { label: 'Subir documento', icon: Upload },
  photo: { label: 'Foto o captura', icon: Camera },
  link: { label: 'Link', icon: Link2 },
};
// Del ícono de cada `inventario.entradas` a la forma de arrancar.
const POR_ICONO: Record<string, Entrada[]> = {
  '🔗': ['link'], '📷': ['photo'], '📄': ['doc'], '📊': ['doc'], '📋': ['doc'], '🧾': ['photo', 'doc'],
  '📦': ['photo'], '🚚': ['text'], '💬': ['text'],
};
// Streams sin `inventario`: lo que su propio «queHago» dice que recibe.
const SIN_INVENTARIO: Record<string, Entrada[]> = {
  correo: ['text'],                         // lee la bandeja; aquí solo se le pide
  whatsapp: ['text'],
  cotizacion: ['text'],
  rfq: ['text', 'photo', 'doc'],            // «texto o captura de pantalla»
  busquedas: ['text', 'photo', 'doc'],      // número de parte, foto o ficha técnica
  publicacion: ['link', 'doc'],             // link de la página o ficha técnica
  catalogo: ['link', 'photo', 'doc', 'text'],
};
const ORDEN: Entrada[] = ['text', 'doc', 'photo', 'link'];

function entradasDe(tipo: string): Entrada[] {
  const inv = TIPO_CONFIG[tipo]?.inventario;
  if (!inv) return SIN_INVENTARIO[tipo] || ['text'];
  const set = new Set<Entrada>(['text']); // el chat del stream siempre acepta texto
  inv.entradas.forEach((e) => (POR_ICONO[e.icon] || []).forEach((k) => set.add(k)));
  return ORDEN.filter((k) => set.has(k));
}

// En estos streams una imagen va directo (el chat no pregunta intención); en los demás, el chat
// pregunta «publicar al catálogo» o «buscar/cotizar»: aquí lo decide el agente elegido.
const IMG_DIRECTO = new Set(['compras', 'rfq', 'pagos', 'ordenes']);
function intencionImagen(tipo: string, agente: string): 'publish' | 'quote' | undefined {
  if (IMG_DIRECTO.has(tipo)) return undefined;
  if (tipo === 'publicacion' || agente === 'publicador') return 'publish';
  return 'quote';
}

export type Arranque =
  | { kind: 'text'; text: string }
  | { kind: 'files'; files: ArchivoSubido[]; note?: string; intent?: 'publish' | 'quote' };

interface Aviso { id: string; stream_id: string | null; titulo: string; created_at: string }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const LABEL = 'text-[11px] leading-4 font-semibold uppercase tracking-[0.08em] text-brain-muted';
const CARD = 'rounded-xl bg-white border border-brain-border';
const BTN = 'h-10 px-4 rounded-lg text-[13px] font-medium bg-brain-accent text-white hover:bg-brain-accent-hover transition-colors';
const BTN_SOFT = 'h-10 px-4 rounded-lg text-[13px] font-medium text-brain-accent border border-brain-accent/40 hover:bg-brain-accent-soft transition-colors';

function saludo() {
  const h = new Date().getHours();
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}
function primerParrafo(s: string) {
  const p = s.split('\n\n')[0].trim();
  return p.endsWith(':') ? `${p.slice(0, -1)}.` : p;
}
// Las respuestas pueden traer un bloque para el chat («[MARCADOR]{…}»): aquí se muestra solo el texto
// y se avisa que hay algo que revisar en la conversación.
function limpiarRespuesta(text: string): { texto: string; conBloque: boolean } {
  const i = text.search(/\[[A-Z_ÁÉÍÓÚÑ]{3,}\]\s*[{[]/);
  if (i === -1) return { texto: text.trim(), conBloque: false };
  return { texto: text.slice(0, i).trim(), conBloque: true };
}
function textoMensaje(m: Message): string {
  const c = m.contenido as any;
  if (m.tipo === 'file-upload') return `📎 ${c?.name || 'archivo'}`;
  return typeof c?.text === 'string' ? c.text : '';
}

type View = { kind: 'home' } | { kind: 'stream'; tipo: string } | { kind: 'proc'; tipo: string; agente: string };
type GenieMsg = { text: string; actions?: { label: string; go: () => void; soft?: boolean }[] };

// ── Voz (dictado del navegador) ──
function useDictado(onFinal: (s: string) => void, onInterim: (s: string) => void) {
  const recRef = useRef<any>(null);
  const [escuchando, setEscuchando] = useState(false);
  const SR = typeof window !== 'undefined' ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;
  function start() {
    if (!SR) return;
    const rec = new SR();
    rec.lang = 'es-MX';
    rec.interimResults = true;
    rec.continuous = false;
    let final = '';
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript; else interim += r[0].transcript;
      }
      onInterim((final + interim).trim());
    };
    rec.onerror = () => setEscuchando(false);
    rec.onend = () => { setEscuchando(false); if (final.trim()) onFinal(final.trim()); };
    recRef.current = rec;
    setEscuchando(true);
    rec.start();
  }
  function stop() { recRef.current?.stop(); }
  useEffect(() => () => recRef.current?.abort?.(), []);
  return { disponible: !!SR, escuchando, start, stop };
}

interface Props {
  streams: Stream[];
  equipo: boolean;
  /** Mensajes del stream activo (los mismos que ve el chat) — de ahí sale «cómo va» */
  activeStreamId: string;
  messages: Message[];
  /** Arranca el proceso por la misma vía que el chat del stream */
  onLaunch: (streamId: string, arranque: Arranque) => void;
  /** Pasa a la conversación con Genie (stream general) y le manda esto */
  onAskGenie: (text: string) => void;
  /** Abre la conversación de un stream */
  onOpenChat: (streamId: string) => void;
  onCreateStream: (tipo: string) => void;
}

export default function ProcessLauncher({ streams, equipo, activeStreamId, messages, onLaunch, onAskGenie, onOpenChat, onCreateStream }: Props) {
  const [view, setView] = useState<View>({ kind: 'home' });
  const [q, setQ] = useState('');
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [procGenie, setProcGenie] = useState<GenieMsg | null>(null);

  // El stream de cada tipo (el primero en el orden del usuario)
  const streamDe = useMemo(() => {
    const m: Record<string, Stream> = {};
    streams.forEach((s) => { if (!m[s.tipo]) m[s.tipo] = s; });
    return m;
  }, [streams]);
  // Invitados: solo los tipos que tienen; el equipo ve todos (los que faltan se pueden crear).
  const tiles = TIPOS.filter((t) => TIPO_CONFIG[t.tipo] && (equipo || streamDe[t.tipo]));

  // Lo que espera al usuario: avisos sin leer de cada stream (tabla `notificaciones`)
  useEffect(() => {
    let vivo = true;
    const cargar = () => supabase.from('notificaciones')
      .select('id, stream_id, titulo, created_at').eq('leida', false)
      .order('created_at', { ascending: false }).limit(300)
      .then(({ data }) => { if (vivo && data) setAvisos(data as Aviso[]); });
    cargar();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 30_000);
    return () => { vivo = false; window.clearInterval(id); };
  }, []);
  const avisosPorTipo = useMemo(() => {
    const tipoDe: Record<string, string> = {};
    streams.forEach((s) => { tipoDe[s.id] = s.tipo; });
    const out: Record<string, Aviso[]> = {};
    avisos.forEach((a) => {
      const t = a.stream_id ? tipoDe[a.stream_id] : undefined;
      if (t) (out[t] ||= []).push(a);
    });
    return out;
  }, [avisos, streams]);

  const hits = useMemo(() => {
    const s = norm(q.trim());
    if (!s) return [];
    const out: { tipo: string; a: AgenteConfig }[] = [];
    tiles.forEach(({ tipo }) => {
      const cfg = TIPO_CONFIG[tipo];
      cfg.agentes.forEach((a) => { if (norm(`${a.label} ${a.desc} ${cfg.label}`).includes(s)) out.push({ tipo, a }); });
    });
    return out.slice(0, 6);
  }, [q, tiles]);

  const voz = useDictado((s) => { setQ(''); onAskGenie(s); }, (s) => setQ(s));
  function preguntar() {
    const text = q.trim();
    if (!text) return;
    setQ('');
    onAskGenie(text);
  }

  // ── El espacio de Genie (cambia con la pantalla) ──
  let genie: GenieMsg;
  if (voz.escuchando) {
    genie = { text: 'Te escucho…' };
  } else if (view.kind === 'home') {
    const conAvisos = tiles.filter((t) => avisosPorTipo[t.tipo]?.length);
    const total = conAvisos.reduce((n, t) => n + avisosPorTipo[t.tipo].length, 0);
    if (total > 0) {
      const detalle = conAvisos.map((t) => `${avisosPorTipo[t.tipo].length} en ${TIPO_CONFIG[t.tipo].label}`).join(', ');
      genie = {
        text: `Tienes ${total} ${total === 1 ? 'aviso' : 'avisos'} sin leer: ${detalle}.`,
        actions: conAvisos.slice(0, 3).map((t, i) => ({ label: `Ver ${TIPO_CONFIG[t.tipo].label}`, go: () => setView({ kind: 'stream', tipo: t.tipo }), soft: i > 0 })),
      };
    } else {
      genie = { text: 'Todo al día. ¿Qué proceso arrancamos?' };
    }
  } else if (view.kind === 'stream') {
    const cfg = TIPO_CONFIG[view.tipo];
    const s = streamDe[view.tipo];
    const pend = avisosPorTipo[view.tipo] || [];
    if (!s) {
      genie = {
        text: `Todavía no tienes un stream de ${cfg.label}. Créalo y sus procesos quedan listos para arrancar aquí.`,
        actions: equipo ? [{ label: `Crear ${cfg.label}`, go: () => onCreateStream(view.tipo) }] : undefined,
      };
    } else if (pend.length) {
      genie = {
        text: `${pend.length === 1 ? 'Te espera 1 aviso' : `Te esperan ${pend.length} avisos`} en ${cfg.label}: «${pend[0].titulo}».`,
        actions: [{ label: 'Verlo en la conversación', go: () => onOpenChat(s.id) }],
      };
    } else {
      genie = { text: primerParrafo(cfg.queHago) };
    }
  } else {
    genie = procGenie || { text: '' };
  }
  const compacto = view.kind !== 'home';

  const back = () => {
    if (view.kind === 'proc') setView({ kind: 'stream', tipo: view.tipo });
    else setView({ kind: 'home' });
  };

  return (
    <div className="flex-1 min-h-0 min-w-0 bg-brain-surface overflow-y-auto scrollbar-light">
      <main className="mx-auto w-full max-w-[720px] px-4 sm:px-6 pt-6 sm:pt-12 pb-16">
        {view.kind !== 'home' && (
          <button onClick={back} className="h-10 pl-2 pr-3 -ml-2 rounded-lg flex items-center gap-2 text-[13px] text-brain-muted hover:text-gray-800 hover:bg-brain-surface-hover">
            <ArrowLeft className="w-4 h-4" />{view.kind === 'proc' ? TIPO_CONFIG[view.tipo].label : 'Accesos rápidos'}
          </button>
        )}

        {/* Genie: su mensaje y sus botones */}
        <section className={compacto ? 'flex items-start gap-4 pt-4 pb-6' : 'flex flex-col items-center text-center pb-8'}>
          <img src="/genie.png" alt="" className={`${compacto ? 'w-10 h-10' : 'w-16 h-16'} object-contain shrink-0 ${voz.escuchando ? 'animate-pulse' : ''}`} />
          <div className={compacto ? 'min-w-0 pt-1' : 'mt-4'}>
            {!compacto && <p className={LABEL}>{saludo()}</p>}
            {genie.text && (
              <p className={compacto ? 'text-[15px] leading-6 text-gray-800' : 'mt-2 text-[22px] sm:text-[24px] leading-snug font-light tracking-[-0.01em] text-gray-900 max-w-[560px]'}>
                {genie.text}
              </p>
            )}
            {genie.actions && genie.actions.length > 0 && (
              <div className={`mt-4 flex flex-wrap gap-2 ${compacto ? '' : 'justify-center'}`}>
                {genie.actions.map((a) => <button key={a.label} onClick={a.go} className={a.soft ? BTN_SOFT : BTN}>{a.label}</button>)}
              </div>
            )}
          </div>
        </section>

        {view.kind === 'home' && (
          <>
            {/* Una sola caja: busca procesos o le habla a Genie (Enter o voz) */}
            <div className="flex items-center gap-2 h-14 pl-4 pr-2 rounded-2xl bg-white border border-brain-border shadow-sm focus-within:border-brain-accent/60">
              <Search className="w-4 h-4 text-brain-muted shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && preguntar()}
                placeholder="Busca o pídeselo a Genie"
                aria-label="Busca un proceso o pídeselo a Genie"
                className="flex-1 min-w-0 bg-transparent text-[14px] text-gray-800 placeholder-[#999] focus:outline-none" />
              {voz.disponible && (
                <button onClick={() => (voz.escuchando ? voz.stop() : voz.start())} aria-label={voz.escuchando ? 'Detener' : 'Hablar'}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${voz.escuchando ? 'bg-red-600 text-white' : 'text-brain-muted hover:text-brain-accent hover:bg-brain-accent-soft'}`}>
                  {voz.escuchando ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </div>

            {q.trim() ? (
              <div className="mt-6">
                <p className={`${LABEL} mb-2`}>Procesos</p>
                <div className="flex flex-col gap-2">
                  {hits.map(({ tipo, a }) => {
                    const I = TIPOS.find((t) => t.tipo === tipo)?.icon || Search;
                    return (
                      <button key={`${tipo}-${a.key}`} onClick={() => { setQ(''); setView({ kind: 'proc', tipo, agente: a.key }); }}
                        className={`flex items-center gap-3 min-h-14 px-4 py-2 ${CARD} hover:border-brain-accent/40 text-left`}>
                        <Chip icon={I} />
                        <span className="flex-1 min-w-0"><span className="block text-[14px] font-medium text-gray-900 truncate">{a.label}</span><span className="block text-[12px] text-brain-muted">{TIPO_CONFIG[tipo].label}</span></span>
                        <ChevronRight className="w-4 h-4 text-[#bbb]" />
                      </button>
                    );
                  })}
                  {!hits.length && <p className="text-[12px] text-brain-muted px-1 py-2">Ningún proceso coincide.</p>}
                  <button onClick={preguntar} className={`flex items-center gap-3 min-h-14 px-4 py-2 ${CARD} hover:border-brain-accent/40 text-left`}>
                    <img src="/genie.png" alt="" className="w-8 h-8 object-contain shrink-0" />
                    <span className="flex-1 text-[14px] text-gray-800">Pedírselo a Genie <span className="text-brain-muted">«{q.trim()}»</span></span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className={`${LABEL} mt-6 mb-3`}>Accesos rápidos</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {tiles.map(({ tipo, icon }) => {
                    const n = avisosPorTipo[tipo]?.length || 0;
                    const falta = !streamDe[tipo];
                    return (
                      <button key={tipo} onClick={() => setView({ kind: 'stream', tipo })}
                        className={`relative h-[112px] px-2 ${CARD} hover:border-brain-accent/40 hover:shadow-sm flex flex-col items-center justify-center gap-3 transition ${falta ? 'opacity-60' : ''}`}>
                        <Chip icon={icon} big />
                        <span className="text-[13px] font-medium text-gray-900 text-center leading-tight">{TIPO_CONFIG[tipo].label}</span>
                        {n > 0 && (
                          <span className="absolute top-2 right-2 min-w-5 h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-semibold flex items-center justify-center"
                            title={`${n} ${n === 1 ? 'aviso' : 'avisos'} sin leer`}>{n > 99 ? '99+' : n}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}

        {view.kind === 'stream' && (() => {
          const cfg = TIPO_CONFIG[view.tipo];
          const I = TIPOS.find((t) => t.tipo === view.tipo)?.icon || Search;
          const s = streamDe[view.tipo];
          return (
            <>
              <div className="flex items-center gap-3 mb-6">
                <Chip icon={I} big />
                <div className="flex-1 min-w-0"><p className={LABEL}>Stream</p><h1 className="text-[20px] font-semibold tracking-[-0.01em] text-gray-900 truncate">{cfg.label}</h1></div>
                {s && <button onClick={() => onOpenChat(s.id)} className="h-10 px-3 rounded-lg text-[13px] text-brain-muted hover:text-brain-accent hover:bg-brain-accent-soft">Abrir conversación</button>}
              </div>
              <div className="flex flex-col gap-2">
                {cfg.agentes.map((a) => (
                  <button key={a.key} onClick={() => setView({ kind: 'proc', tipo: view.tipo, agente: a.key })}
                    className={`flex items-center gap-3 min-h-16 px-4 py-3 ${CARD} hover:border-brain-accent/40 text-left`}>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-medium text-gray-900">{a.label}</span>
                      <span className="block text-[12px] text-brain-muted mt-0.5">{a.desc}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#bbb] shrink-0" />
                  </button>
                ))}
              </div>
            </>
          );
        })()}

        {view.kind === 'proc' && (
          <ProcessView
            key={`${view.tipo}-${view.agente}`}
            tipo={view.tipo}
            agenteKey={view.agente}
            stream={streamDe[view.tipo]}
            equipo={equipo}
            activeStreamId={activeStreamId}
            messages={messages}
            setGenie={setProcGenie}
            onLaunch={onLaunch}
            onOpenChat={onOpenChat}
            onCreateStream={onCreateStream}
            onBack={() => setView({ kind: 'stream', tipo: view.tipo })}
          />
        )}
      </main>
    </div>
  );
}

function Chip({ icon: I, big }: { icon: React.ElementType; big?: boolean }) {
  return (
    <span className={`${big ? 'w-10 h-10 rounded-xl' : 'w-8 h-8 rounded-lg'} bg-brain-accent-soft text-brain-accent flex items-center justify-center shrink-0`}>
      <I className={big ? 'w-5 h-5' : 'w-4 h-4'} />
    </span>
  );
}

// ── Pantalla 3: el proceso completo ──────────────────────────────────────────

function ProcessView({ tipo, agenteKey, stream, equipo, activeStreamId, messages, setGenie, onLaunch, onOpenChat, onCreateStream, onBack }: {
  tipo: string; agenteKey: string; stream?: Stream; equipo: boolean; activeStreamId: string; messages: Message[];
  setGenie: (m: GenieMsg | null) => void; onLaunch: (streamId: string, a: Arranque) => void;
  onOpenChat: (streamId: string) => void; onCreateStream: (tipo: string) => void; onBack: () => void;
}) {
  const cfg = TIPO_CONFIG[tipo];
  const agente = cfg.agentes.find((a) => a.key === agenteKey) || cfg.agentes[0];
  const entradas = entradasDe(tipo);
  const [entrada, setEntrada] = useState<Entrada>(entradas[0]);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState('');
  const [subiendo, setSubiendo] = useState(false);
  const [desde, setDesde] = useState<number | null>(null);   // cuándo se arrancó (para leer cómo va)
  const fileRef = useRef<HTMLInputElement>(null);

  // Cómo va: los mensajes de este stream desde que se arrancó
  const avance = useMemo(() => {
    if (desde == null || !stream || activeStreamId !== stream.id) return [];
    const corte = new Date(desde - 15_000).toISOString(); // margen por el reloj del servidor
    return messages.filter((m) => m.stream_id === stream.id && (m.created_at || '') >= corte);
  }, [desde, messages, stream, activeStreamId]);
  const procesando = avance.find((m) => (m.contenido as any)?.procesando);
  const respuestas = avance.filter((m) => m.rol === 'assistant' && !(m.contenido as any)?.procesando && textoMensaje(m));
  const ultima = respuestas[respuestas.length - 1];
  const ultimaLimpia = ultima ? limpiarRespuesta(textoMensaje(ultima)) : null;

  useEffect(() => {
    if (!stream) {
      setGenie({
        text: `Para arrancar «${agente.label}» necesitas un stream de ${cfg.label}.`,
        actions: equipo ? [{ label: `Crear ${cfg.label}`, go: () => onCreateStream(tipo) }] : undefined,
      });
    } else if (desde == null) {
      setGenie({ text: agente.desc });
    } else if (!ultima) {
      setGenie({ text: 'Ya lo tomé. Aquí te muestro cómo va; puedes salir de esta pantalla y sigue corriendo.' });
    } else if (ultimaLimpia?.conBloque) {
      setGenie({ text: 'Ya está el resultado y te toca revisarlo o confirmarlo en la conversación.', actions: [{ label: 'Abrir en la conversación', go: () => onOpenChat(stream.id) }] });
    } else {
      setGenie({ text: 'Ya respondió. Si quieres seguir, continúa en la conversación.', actions: [{ label: 'Abrir en la conversación', go: () => onOpenChat(stream.id) }, { label: `Volver a ${cfg.label}`, go: onBack, soft: true }] });
    }
  }, [stream?.id, desde, ultima?.id, ultimaLimpia?.conBloque]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setGenie(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  function elegir(list: FileList | null) {
    if (!list?.length) return;
    const nuevos = Array.from(list);
    setFiles((p) => [...p, ...nuevos]);
    setErr('');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function arrancar() {
    if (!stream) return;
    setErr('');
    if (entrada === 'text' || entrada === 'link') {
      const t = text.trim();
      if (!t) { setErr(entrada === 'link' ? 'Pega el link.' : 'Escribe qué necesitas.'); return; }
      if (entrada === 'link' && !/^https?:\/\/\S+/i.test(t)) { setErr('Ese no parece un link (debe empezar con http).'); return; }
      onLaunch(stream.id, { kind: 'text', text: t });
      setDesde(Date.now());
      return;
    }
    if (!files.length) { setErr(entrada === 'photo' ? 'Elige la foto o captura.' : 'Elige el documento.'); return; }
    setSubiendo(true);
    try {
      const subidos: ArchivoSubido[] = [];
      for (const f of files) subidos.push(await subirArchivoStream(stream.id, f));
      if (subidos.some((s) => s.url.startsWith('blob:'))) { setErr('No se pudo subir el archivo. Intenta de nuevo.'); return; }
      onLaunch(stream.id, { kind: 'files', files: subidos, note: text.trim() || undefined, intent: entrada === 'photo' || subidos.every(esImagen) ? intencionImagen(tipo, agente.key) : undefined });
      setDesde(Date.now());
    } finally {
      setSubiendo(false);
    }
  }

  const etapas = cfg.inventario?.etapas;
  const aceptaVarios = tipo === 'rfq';

  return (
    <>
      <div className="mb-6">
        <p className={LABEL}>{cfg.label}</p>
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-gray-900 mt-1">{agente.label}</h1>
      </div>
      <div className="grid md:grid-cols-[1fr_1.2fr] gap-2">
        {/* Qué hace: las etapas del stream o, si no las tiene, su cadena de agentes */}
        <div className={`${CARD} p-4`}>
          <p className={`${LABEL} mb-3`}>Qué hace</p>
          <p className="text-[13px] leading-5 text-gray-700 mb-4">{primerParrafo(cfg.queHago)}</p>
          {etapas ? (
            <ol className="flex flex-col gap-3">
              {etapas.filter((e) => !/siempre/i.test(e.titulo)).map((e, k) => (
                <li key={k} className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-semibold bg-brain-surface text-brain-muted">{k + 1}</span>
                  <span className="text-[13px] pt-[3px] text-gray-800">{e.titulo.replace(/^Etapa \d+ · /, '')}{e.undo && <span className="ml-2 text-[11px] text-brain-muted">↩ se puede deshacer</span>}</span>
                </li>
              ))}
            </ol>
          ) : (
            <ol className="flex flex-col gap-3">
              {cfg.agentes.map((a, k) => {
                const este = a.key === agente.key;
                return (
                  <li key={a.key} className="flex items-start gap-3">
                    <span className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-semibold ${este ? 'bg-brain-accent text-white' : 'bg-brain-surface text-brain-muted'}`}>{k + 1}</span>
                    <span className={`text-[13px] pt-[3px] ${este ? 'text-gray-900 font-medium' : 'text-gray-600'}`}>{a.label}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className={`${CARD} p-4 flex flex-col`}>
          {!stream ? (
            <div className="flex-1 flex flex-col justify-center text-center py-6">
              <p className="text-[13px] text-gray-700">No tienes un stream de {cfg.label}.</p>
              {equipo && <button onClick={() => onCreateStream(tipo)} className={`${BTN} mt-4 self-center`}>Crear {cfg.label}</button>}
            </div>
          ) : desde == null ? (
            <>
              <p className="text-[12px] text-brain-muted mb-2">¿Con qué arrancas?</p>
              <div className="flex flex-wrap gap-2">
                {entradas.map((k) => {
                  const { label, icon: I } = ENTRADA_UI[k];
                  const on = entrada === k;
                  return (
                    <button key={k} onClick={() => { setEntrada(k); setErr(''); setText(''); setFiles([]); }}
                      className={`h-8 px-3 rounded-md flex items-center gap-1.5 text-[12px] transition-colors ${on ? 'bg-brain-accent-soft text-brain-accent font-medium' : 'bg-brain-surface text-gray-600 hover:bg-brain-surface-hover'}`}>
                      <I className="w-3.5 h-3.5" />{label}
                    </button>
                  );
                })}
              </div>
              {cfg.inventario && (
                <p className="mt-2 text-[11px] leading-4 text-brain-muted">Acepta: {cfg.inventario.entradas.map((e) => e.label).join(' · ')}</p>
              )}
              <div className="mt-3 flex-1">
                {entrada === 'text' && (
                  <textarea value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} rows={4} placeholder="Escribe qué necesitas, como en el chat del stream"
                    className="w-full rounded-lg bg-white border border-brain-border px-3 py-2 text-[13px] text-gray-800 outline-none focus:border-brain-accent/60 placeholder-[#aaa]" />
                )}
                {entrada === 'link' && (
                  <input value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} placeholder="https://…"
                    className="w-full h-10 rounded-lg bg-white border border-brain-border px-3 text-[13px] text-gray-800 outline-none focus:border-brain-accent/60 placeholder-[#aaa]" />
                )}
                {(entrada === 'doc' || entrada === 'photo') && (
                  <>
                    <input ref={fileRef} type="file" multiple={aceptaVarios || entrada === 'doc'} className="hidden"
                      accept={entrada === 'photo' ? 'image/*' : '.pdf,.doc,.docx,.xls,.xlsx,.txt,.png,.jpg,.jpeg,.webp'}
                      onChange={(e) => elegir(e.target.files)} />
                    <button onClick={() => fileRef.current?.click()} disabled={subiendo}
                      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); elegir(e.dataTransfer.files); }}
                      className="w-full rounded-lg border border-dashed border-brain-border py-6 px-4 text-center hover:bg-brain-surface disabled:opacity-50">
                      {entrada === 'doc' ? <Upload className="w-5 h-5 mx-auto text-brain-accent" /> : <Camera className="w-5 h-5 mx-auto text-brain-accent" />}
                      <span className="block text-[12px] text-brain-muted mt-2">{entrada === 'doc' ? 'Arrastra el documento o tócalo para elegirlo' : 'Toma la foto o elige la captura'}</span>
                    </button>
                    {files.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {files.map((f, i) => (
                          <span key={`${f.name}-${i}`} className="h-7 pl-2.5 pr-1.5 rounded-md bg-brain-surface flex items-center gap-1.5 text-[11px] text-gray-700">
                            {f.name}
                            <button onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} aria-label="Quitar" className="text-brain-muted hover:text-gray-800"><X className="w-3 h-3" /></button>
                          </span>
                        ))}
                      </div>
                    )}
                    <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nota (opcional): qué es o qué hacer con él"
                      className="mt-2 w-full h-10 rounded-lg bg-white border border-brain-border px-3 text-[13px] text-gray-800 outline-none focus:border-brain-accent/60 placeholder-[#aaa]" />
                  </>
                )}
              </div>
              {err && <p className="text-[12px] text-red-600 mt-2">{err}</p>}
              <div className="flex justify-end mt-4">
                <button onClick={arrancar} disabled={subiendo} className={`${BTN} px-6 font-semibold flex items-center gap-2 disabled:opacity-60`}>
                  {subiendo && <Loader2 className="w-4 h-4 animate-spin" />}Arrancar
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-3">
              <p className={LABEL}>Cómo va</p>
              {avance.filter((m) => m.rol === 'user').map((m) => (
                <p key={m.id} className="self-end max-w-[85%] rounded-lg bg-brain-accent-soft px-3 py-2 text-[12px] text-gray-800 break-words">{textoMensaje(m)}</p>
              ))}
              {procesando && (
                <div className="flex items-start gap-2 text-[13px] text-gray-700">
                  <Loader2 className="w-4 h-4 mt-0.5 shrink-0 text-brain-accent animate-spin" />
                  <span>{textoMensaje(procesando)}</span>
                </div>
              )}
              {!procesando && !ultima && (
                <div className="flex items-center gap-2 text-[13px] text-gray-700"><Loader2 className="w-4 h-4 text-brain-accent animate-spin" />Enviado al stream…</div>
              )}
              {ultima && ultimaLimpia && (
                <div className="flex items-start gap-2">
                  <span className="w-6 h-6 rounded-full bg-brain-success text-white flex items-center justify-center shrink-0"><Check className="w-3.5 h-3.5" /></span>
                  <div className="min-w-0">
                    {ultimaLimpia.texto && <p className="text-[13px] leading-5 text-gray-800 whitespace-pre-line line-clamp-[10]">{ultimaLimpia.texto}</p>}
                    {ultimaLimpia.conBloque && <p className="text-[12px] text-brain-muted mt-1">Hay un resultado para revisar en la conversación.</p>}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 mt-2">
                <button onClick={() => onOpenChat(stream.id)} className={BTN_SOFT}>Abrir en la conversación</button>
                <button onClick={() => { setDesde(null); setText(''); setFiles([]); }} className="h-10 px-3 rounded-lg text-[13px] text-brain-muted hover:text-gray-800 hover:bg-brain-surface">Arrancar otro</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
