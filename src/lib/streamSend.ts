import { supabase } from './supabase';

// Subida de archivos de un stream: la usan el chat (StreamArea) y los Accesos rápidos. Lo que se
// sube aquí después se manda por la misma vía del chat (handleFileUploaded en App.tsx), que inserta
// en `mensajes` y lo toman los workers.

export interface ArchivoSubido { name: string; type: string; size: number; url: string }

export function sanitizeFilename(name: string): string {
  const ext = name.includes('.') ? '.' + name.split('.').pop()!.toLowerCase() : '';
  const base = name.replace(/\.[^.]+$/, '');
  const normalized = base.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const clean = normalized
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);
  return (clean || `file_${Date.now()}`) + ext;
}

export const esImagen = (f: { name: string; type: string }) =>
  f.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(f.name);
export const esPdf = (f: { name: string; type: string }) =>
  /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
export const esDocumentoOffice = (f: { name: string; type: string }) =>
  /\.(docx?|xlsx?)$/i.test(f.name) || /word|spreadsheet|excel/i.test(f.type);

/** Sube un archivo al storage del stream (imágenes → product-images, lo demás → rfq-files; si falla,
 *  reintenta en rfq-files). Si ambas fallan, devuelve una URL local (blob:) como hacía el chat. */
export async function subirArchivoStream(streamId: string, file: File): Promise<ArchivoSubido> {
  const safeName = sanitizeFilename(file.name);
  const bucket = file.type.startsWith('image/') ? 'product-images' : 'rfq-files';
  const path = `${streamId}/${Date.now()}-${safeName}`;
  let url = '';

  const { data, error } = await supabase.storage.from(bucket).upload(path, file);
  if (!error && data) {
    url = supabase.storage.from(bucket).getPublicUrl(data.path).data.publicUrl;
  } else {
    console.error(`[upload] Primary upload failed (${bucket}):`, error?.message);
    const fallbackPath = `${streamId}/${Date.now()}-${safeName}`;
    const { data: fbData, error: fbError } = await supabase.storage.from('rfq-files').upload(fallbackPath, file);
    if (!fbError && fbData) {
      url = supabase.storage.from('rfq-files').getPublicUrl(fbData.path).data.publicUrl;
    } else {
      console.error('[upload] Fallback also failed:', fbError?.message);
    }
  }
  return { name: file.name, type: file.type, size: file.size, url: url || URL.createObjectURL(file) };
}
