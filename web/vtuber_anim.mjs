/**
 * Compatibilidad legado.
 * La animación antigua fue desactivada a favor del runtime procedural 3.5.
 */
export function createVtuberAnimator() {
  console.warn('[legacy vtuber_anim] desactivado: usa avatar_qt_only.mjs / avatar_motion_controller.mjs');
  return {
    bind() {},
    update() { return 0; },
  };
}
