/**
 * The two classes on <html> that say whether the landing page's 3D scene runs (D-030). CSS reads only these. This
 * file imports nothing, so checking them does not load three.js.
 */
export function markNo3d(why: string): null {
  const root = document.documentElement;
  root.classList.remove('is-3d');
  root.classList.add('no-3d');
  root.dataset.no3d = why;
  return null;
}

/** Whether this browser can draw WebGL at all, asked once on a throwaway canvas. */
export function webglWorks(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}
