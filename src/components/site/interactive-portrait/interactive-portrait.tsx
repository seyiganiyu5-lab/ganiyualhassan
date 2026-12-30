"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { createPortraitMotion, damp, toLook, type Attention } from "./motion";
import { createPortraitRenderer, EYES_AT, hasFastGraphics, PORTRAIT_BOX, PORTRAIT_SRC, type PortraitRenderer } from "./renderer";

type Props = {
  /** Describes the photo for screen readers. */
  alt: string;
  /** Starts the entrance; tracking wakes up shortly after. */
  play?: boolean;
  /** How strongly the eyes and head follow the cursor. 0 turns it off. */
  trackingIntensity?: number;
  parallaxIntensity?: number;
  /** 1 is a natural rate, 0 turns blinking off. */
  blinkFrequency?: number;
  idleIntensity?: number;
  glowIntensity?: number;
  className?: string;
};

const WAKE_MS = 300; // after the entrance, before it notices the cursor
const TOUCH_MS = 2400; // how long it keeps looking at the last touch

/**
 * A living version of the hero photo. The eyes follow the cursor (or a touch),
 * and look at any element marked `data-gaze` while it is hovered or focused.
 *
 * All motion runs in one animation frame loop outside React: nothing here
 * re-renders while the cursor moves. Without WebGL, or with reduced motion
 * switched on, visitors simply see the photo.
 */
export function InteractivePortrait({
  alt,
  play = true,
  trackingIntensity = 1,
  parallaxIntensity = 1,
  blinkFrequency = 1,
  idleIntensity = 1,
  glowIntensity = 1,
  className,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!play || !root || !image || !canvas) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const touch = window.matchMedia("(hover: none), (pointer: coarse)").matches;
    const scale = touch ? 0.6 : window.innerWidth < 1024 ? 0.75 : 1; // calmer on phones and tablets
    const tuning = {
      tracking: trackingIntensity * (touch ? 0.85 : 1),
      parallax: parallaxIntensity * scale,
      blink: blinkFrequency,
      idle: idleIntensity * scale,
    };
    const frameGap = touch ? 1000 / 32 : 0; // about 30 fps on touch devices to save battery

    const step = createPortraitMotion();
    const input: Attention = { look: null, proximity: 0, focused: false, scroll: 0 };
    const light = { x: 0.3, y: 0.2 };
    let renderer: PortraitRenderer | null = null;
    let pointer: { x: number; y: number; at: number } | null = null;
    let target: Element | null = null;
    let rect = root.getBoundingClientRect();
    let rectStale = true;
    let visible = true;
    let frame = 0;
    let last = 0;
    let wakeAt = 0;
    let quality = 1;
    let frames = 0;
    let slowFrames = 0;

    const readInput = (now: number) => {
      if (rectStale) {
        rect = root.getBoundingClientRect();
        rectStale = false;
      }
      const eyeX = rect.left + rect.width * EYES_AT.x;
      const eyeY = rect.top + rect.height * EYES_AT.y;
      input.scroll = window.scrollY / window.innerHeight;

      if (touch && pointer && now - pointer.at > TOUCH_MS) pointer = null;
      if (target && !target.isConnected) target = null;
      let point: { x: number; y: number } | null = pointer;
      if (target) {
        const r = target.getBoundingClientRect();
        point = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      if (now < wakeAt) point = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

      input.focused = target !== null && now >= wakeAt;
      if (!point) {
        input.look = null;
        input.proximity = 0;
        return;
      }
      const dx = point.x - eyeX;
      const dy = point.y - eyeY;
      input.look = { x: toLook(dx, window.innerWidth * 0.22), y: toLook(dy, window.innerHeight * 0.3) };
      input.proximity = Math.max(0, 1 - Math.hypot(dx, dy) / (rect.width * 1.3));
    };

    // data-lite also parks the hero's cursor light, the costliest thing to repaint.
    const goLite = (next: number) => {
      quality = next;
      root.setAttribute("data-lite", "");
      resize();
    };
    // Without a graphics chip the browser draws WebGL on the processor. Following
    // the cursor promptly matters more than sharpness, so slow machines get fewer pixels.
    const keepUp = (ms: number) => {
      frames++;
      if (ms > frameGap + 26) slowFrames++;
      if (frames < 12) return;
      if (slowFrames >= 9 && quality > 0.6) goLite(quality * 0.75);
      frames = slowFrames = 0;
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < frameGap) return;
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      keepUp(dt * 1000); // before drawing: resizing clears the canvas
      readInput(now);
      const pose = step(dt, input, tuning);

      const lit = pointer ?? { x: rect.left + rect.width * 0.25, y: rect.top + rect.height * 0.2 };
      const lx = Math.min(1.5, Math.max(-0.5, (lit.x - rect.left) / rect.width));
      const ly = Math.min(1.5, Math.max(-0.5, (lit.y - rect.top) / rect.height));
      light.x = damp(light.x, lx, 10, Math.min(dt, 0.1));
      light.y = damp(light.y, ly, 10, Math.min(dt, 0.1));

      renderer?.draw(pose, light, tuning.parallax, glowIntensity);
      // Only now is there something on the canvas, so the photo can step aside.
      if (!root.hasAttribute("data-live")) root.setAttribute("data-live", "");
      // The glow sits furthest back, so it drifts against the portrait.
      if (glowRef.current) {
        const x = (-pose.headX * 9 * tuning.parallax).toFixed(2);
        const y = (-pose.headY * 6 * tuning.parallax).toFixed(2);
        glowRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
    };

    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const update = () => {
      const run = renderer !== null && visible && !document.hidden && !reduced.matches;
      if (run && !frame) {
        last = 0;
        rectStale = true;
        frame = requestAnimationFrame(tick);
      } else if (!run) stop();
      if (!renderer || reduced.matches) root.removeAttribute("data-live");
    };

    const resize = () => {
      rectStale = true;
      const ratio = Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2) * quality;
      renderer?.resize(Math.round(root.clientWidth * ratio), Math.round(root.clientHeight * ratio));
    };
    const start = () => {
      if (renderer || reduced.matches) return update();
      renderer = createPortraitRenderer(canvas, image);
      wakeAt = performance.now() + WAKE_MS;
      if (renderer && quality === 1 && !hasFastGraphics()) goLite(0.67);
      else resize();
      update();
    };

    const events = new AbortController();
    const on = { signal: events.signal, passive: true };
    const track = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY, at: performance.now() };
    };
    const gazeTarget = (e: Event) => {
      target = e.target instanceof Element ? e.target.closest("[data-gaze]") : null;
    };
    window.addEventListener("pointermove", track, on);
    window.addEventListener("pointerdown", track, on);
    window.addEventListener("scroll", () => (rectStale = true), on);
    document.addEventListener("pointerover", gazeTarget, on);
    document.addEventListener("focusin", gazeTarget, on);
    document.addEventListener("focusout", () => (target = null), on);
    document.documentElement.addEventListener("pointerleave", () => {
      if (!touch) pointer = null;
      target = null;
    }, on);
    document.addEventListener("visibilitychange", update, on);
    reduced.addEventListener("change", start, on);
    // If the graphics chip resets, fall back to the photo, then rebuild.
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      renderer = null;
      update();
    }, { signal: events.signal });
    canvas.addEventListener("webglcontextrestored", start, on);

    const sizes = new ResizeObserver(resize);
    sizes.observe(root);
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    view.observe(root);

    if (image.complete && image.naturalWidth > 0) start();
    else image.addEventListener("load", start, { signal: events.signal, once: true });

    return () => {
      events.abort();
      sizes.disconnect();
      view.disconnect();
      stop();
      renderer?.dispose();
      root.removeAttribute("data-live");
    };
  }, [play, trackingIntensity, parallaxIntensity, blinkFrequency, idleIntensity, glowIntensity]);

  return (
    <div
      ref={rootRef}
      className={cn("portrait group relative isolate", className)}
      style={{ aspectRatio: `${PORTRAIT_BOX.w} / ${PORTRAIT_BOX.h}`, "--glow": glowIntensity } as React.CSSProperties}
    >
      <div ref={glowRef} aria-hidden className="portrait-glow" />
      {/* Plain <img>: it doubles as the WebGL texture, so it must be the untouched file. */}
      <img
        ref={imageRef}
        src={PORTRAIT_SRC}
        alt={alt}
        width={PORTRAIT_BOX.w * 2}
        height={PORTRAIT_BOX.h * 2}
        fetchPriority="high"
        draggable={false}
        className="portrait-layer portrait-photo group-data-live:opacity-0"
      />
      <canvas ref={canvasRef} aria-hidden className="portrait-layer pointer-events-none opacity-0 group-data-live:opacity-100" />
    </div>
  );
}
