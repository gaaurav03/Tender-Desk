'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { STEPS, stepAt } from '@/lib/motion';
import { EXAMPLE } from './example';
import { markNo3d, webglWorks } from './flags';
import type { Pin } from './scene';

/**
 * The landing page's story section (D-030): a pinned 3D stage behind four steps of plain HTML. The scene is loaded
 * after the page has drawn, and only when WebGL works, motion is welcome and data saving is off. Otherwise <html>
 * gets `no-3d` and the steps read as ordinary sections.
 */
export function Story({ children }: { children: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const quotePin = useRef<HTMLDivElement>(null);
  const scorePin = useRef<HTMLDivElement>(null);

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
        : webglWorks()
          ? null
          : 'webgl';
    if (skip) {
      markNo3d(skip);
      return () => root.classList.remove('no-3d');
    }

    const steps = Array.from(el.querySelectorAll<HTMLElement>('[data-step]'));
    // Piecewise by step, so a step taller than the screen (long text on a phone) still rests on its own pose.
    const progress = () => {
      const top = el.getBoundingClientRect().top;
      const tops = steps.map((s) => s.getBoundingClientRect().top - top);
      const scrolled = -top;
      const last = steps.length - 1;
      for (let i = 0; i < last; i++) {
        if (scrolled < tops[i + 1]!) return Math.max(0, (i + (scrolled - tops[i]!) / (tops[i + 1]! - tops[i]!)) / last);
      }
      return 1;
    };

    let active = -1;
    const place = (node: HTMLDivElement | null, pin: Pin, width: number) => {
      if (!node) return;
      node.style.opacity = String(pin.alpha);
      node.style.transform = `translate3d(${pin.x}px, ${pin.y}px, 0)`;
      node.dataset.side = pin.x > width - 210 ? 'left' : 'right';
    };

    let stopped = false;
    let stop: (() => void) | undefined;
    import('./scene')
      .then(({ createLandingScene }) =>
        createLandingScene({
          canvas: cv,
          progress,
          onFrame: ({ p, quote, score }) => {
            const step = STEPS.indexOf(stepAt(p));
            if (step !== active) {
              active = step;
              el.dataset.activeStep = STEPS[step];
              steps.forEach((s, i) => s.classList.toggle('is-active', i === step));
            }
            place(quotePin.current, quote, cv.clientWidth);
            place(scorePin.current, score, cv.clientWidth);
          },
        }),
      )
      .then((stage) => {
        if (stopped) stage?.stop();
        else stop = stage?.stop;
      })
      .catch(() => markNo3d('load'));
    return () => {
      stopped = true;
      stop?.();
      root.classList.remove('is-3d', 'no-3d');
    };
  }, []);

  return (
    <section
      ref={section}
      id="story"
      data-active-step="watch"
      className="landing-story relative bg-[#0a0d1f] text-white"
    >
      <div aria-hidden="true" className="landing-stage sticky top-0 h-[100svh] overflow-hidden">
        <div className="landing-backdrop absolute inset-0" />
        <canvas ref={canvas} className="landing-canvas absolute inset-0 h-full w-full" />
        <div ref={quotePin} className="landing-pin" style={{ opacity: 0 }}>
          <span className="landing-pin-dot" />
          <span className="landing-pin-label">
            <b>Page {EXAMPLE.quotePage}</b> · {EXAMPLE.value}
          </span>
        </div>
        <div ref={scorePin} className="landing-pin" style={{ opacity: 0 }}>
          <span className="landing-pin-dot" />
          <span className="landing-pin-label">
            <b className="text-[18px]">{EXAMPLE.score}</b> / 100
          </span>
        </div>
        <div className="landing-fade absolute inset-x-0 bottom-0 h-40" />
      </div>
      <div className="landing-steps relative">{children}</div>
    </section>
  );
}
