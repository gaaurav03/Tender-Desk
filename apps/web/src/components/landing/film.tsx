'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { blockState, scramble, seeded, WINDOWS } from '@/lib/film';
import { curve, sectionProgress, STEPS, stepAt } from '@/lib/motion';
import { markNo3d, webgl2Works } from './flags';

/**
 * The landing page's light-fibre film (D-031). A pinned WebGL stage plays one continuous story as the page scrolls,
 * and the four text blocks come and go with it. The engine loads after the page has drawn, and only when WebGL2
 * works, motion is welcome and data saving is off. Otherwise <html> gets `no-3d` and the blocks read as ordinary
 * sections, the dashboard flat.
 */
export function Film({ children }: { children: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const el = section.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const skip = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'reduced-motion'
      : conn?.saveData
        ? 'save-data'
        : webgl2Works()
          ? null
          : 'webgl';
    if (skip) {
      markNo3d(skip);
      return () => root.classList.remove('no-3d');
    }

    const blocks = STEPS.map((s) => el.querySelector<HTMLElement>(`[data-step="${s}"]`));
    const dash = el.querySelector<HTMLElement>('.film-dash');
    const progress = () => {
      const r = el.getBoundingClientRect();
      return sectionProgress(r.top, r.height, window.innerHeight);
    };
    const decoders = new Map<HTMLElement, number>();
    const decode = (block: HTMLElement) => {
      const node = block.querySelector<HTMLElement>('.film-eyebrow [aria-hidden]');
      const text = node?.dataset.text;
      if (!node || !text) return;
      const random = seeded(text.length);
      const t0 = performance.now();
      const tick = (now: number) => {
        const shown = Math.floor((now - t0) / 28);
        node.textContent = scramble(text, shown, random);
        if (shown < text.length) decoders.set(block, requestAnimationFrame(tick));
        else decoders.delete(block);
      };
      cancelAnimationFrame(decoders.get(block) ?? 0);
      decoders.set(block, requestAnimationFrame(tick));
    };

    const leaving = new Map<HTMLElement, number>();
    let active = '';
    const onFrame = (p: number) => {
      STEPS.forEach((step, i) => {
        const block = blocks[i];
        if (!block) return;
        const { on, out } = blockState(p, WINDOWS[step]);
        const was = block.classList.contains('is-on');
        if (on && !was && i > 0) decode(block);
        if (was !== on) {
          // Going off: keep it visible while its words slide away, then hide it.
          window.clearTimeout(leaving.get(block));
          block.classList.toggle('is-leaving', !on);
          if (!on)
            leaving.set(
              block,
              window.setTimeout(() => block.classList.remove('is-leaving'), 800),
            );
        }
        block.classList.toggle('is-on', on);
        block.style.setProperty('--out', out.toFixed(4));
      });
      dash?.style.setProperty('--rise', RISE(p).toFixed(4));
      const step = stepAt(p);
      if (step !== active) {
        active = step;
        el.dataset.activeStep = step;
      }
    };

    let stopped = false;
    let stop: (() => void) | undefined;
    import('./film/engine')
      .then(({ createFilm }) => {
        if (stopped) return;
        stop = createFilm({
          canvas: cv,
          progress,
          onFrame,
          onReady: () => {
            root.classList.remove('no-3d');
            root.classList.add('is-3d');
          },
          onFail: (why) => markNo3d(why),
        }).stop;
      })
      .catch(() => markNo3d('load'));
    return () => {
      stopped = true;
      stop?.();
      decoders.forEach((id) => cancelAnimationFrame(id));
      leaving.forEach((id) => window.clearTimeout(id));
      root.classList.remove('is-3d', 'no-3d');
    };
  }, []);

  return (
    <section ref={section} id="story" data-active-step="watch" className="film relative">
      <div className="film-stage">
        <div aria-hidden="true" className="film-backdrop" />
        <canvas ref={canvas} aria-hidden="true" className="film-canvas" />
        {children}
      </div>
    </section>
  );
}

/** How far the dashboard has risen out of the iris at the end of the film: 0 below the screen, 1 in place. */
const RISE = curve([
  [0.905, 0],
  [0.93, 0.45],
  [0.965, 0.85],
  [1, 1],
]);
