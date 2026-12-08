/**
 * Cómo abre la app: el panel de Accesos rápidos (procesos de cada stream en botones) o la conversación.
 * En MRO el panel es el inicio por defecto: el cliente arranca él cada proceso. Se guarda en este navegador.
 */
export type HomeView = 'panel' | 'chat';

const KEY = 'mro_home_view';

export function getHomeView(): HomeView {
  try {
    return localStorage.getItem(KEY) === 'chat' ? 'chat' : 'panel';
  } catch {
    return 'panel';
  }
}

export function setHomeView(v: HomeView) {
  try { localStorage.setItem(KEY, v); } catch { /* sin localStorage */ }
}
