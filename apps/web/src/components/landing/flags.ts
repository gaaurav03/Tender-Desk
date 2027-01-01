/**
 * The two classes on <html> that say whether the landing page's film runs (D-030, D-031). CSS reads only these.
 * This file imports nothing, so checking them does not load the film's engine.
 */
export function markNo3d(why: string): null {
  const root = document.documentElement;
  root.classList.remove('is-3d');
  root.classList.add('no-3d');
  root.dataset.no3d = why;
  return null;
}

/** Whether this browser can draw WebGL2, asked once on a throwaway canvas. */
export function webgl2Works(): boolean {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}
