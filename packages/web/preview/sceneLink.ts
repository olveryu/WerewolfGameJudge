/** Shared embedded route used by the gallery, workbench captures and the visual projects. */
export function sceneLink(game: string, phase: string, viewer: string) {
  return `/preview/?${new URLSearchParams({ game, phase, viewer, page: 'room', embedded: '1' })}`;
}
