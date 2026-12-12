"use client";

import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { useEffect } from "react";

/**
 * Landing page motion, after the Solais reference. Nothing here runs when the visitor asks for
 * reduced motion, and nothing is hidden until this has run, so the page reads fine without it.
 *
 * - Smooth, eased scrolling (Lenis).
 * - `data-reveal`: fades up once when it enters the viewport; `--d` on the element delays it.
 * - `data-progress="start end"`: sets `--p` from 0 to 1 while the element scrolls from its top at
 *   `start` × viewport height to its bottom at `end` × viewport height.
 * - `data-parallax`: drifts up to 20px toward the pointer.
 */
export function Motion() {
  useEffect(() => {
    const root = document.documentElement;
    // The nav's concave corners meet the hero card's top edge only at the top of the page.
    const onScroll = () => root.toggleAttribute("data-scrolled", scrollY > 0);
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => removeEventListener("scroll", onScroll);
    root.classList.add("motion");

    const lenis = new Lenis({ autoRaf: true, anchors: true });

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    document.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));

    const tracked = [...document.querySelectorAll<HTMLElement>("[data-progress]")];
    const measure = () => {
      const vh = innerHeight;
      for (const el of tracked) {
        const [start, end] = el.dataset.progress!.split(" ").map(Number);
        const r = el.getBoundingClientRect();
        const p = (start * vh - r.top) / ((start - end) * vh + r.height);
        el.style.setProperty("--p", Math.min(1, Math.max(0, p)).toFixed(3));
      }
    };
    measure();
    lenis.on("scroll", measure);
    addEventListener("resize", measure);

    // Pointer parallax: ease toward the target each frame, and stop the loop once it settles.
    const layers = [...document.querySelectorAll<HTMLElement>("[data-parallax]")];
    const at = { x: 0, y: 0 };
    const to = { x: 0, y: 0 };
    let frame = 0;
    const step = () => {
      at.x += (to.x - at.x) * 0.06;
      at.y += (to.y - at.y) * 0.06;
      for (const l of layers) l.style.transform = `translate3d(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px, 0)`;
      frame = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) > 0.05 ? requestAnimationFrame(step) : 0;
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      to.x = (e.clientX / innerWidth - 0.5) * 40;
      to.y = (e.clientY / innerHeight - 0.5) * 40;
      if (!frame) frame = requestAnimationFrame(step);
    };
    if (layers.length) addEventListener("pointermove", onPointer);

    return () => {
      root.classList.remove("motion");
      root.removeAttribute("data-scrolled");
      removeEventListener("scroll", onScroll);
      lenis.destroy();
      io.disconnect();
      removeEventListener("resize", measure);
      removeEventListener("pointermove", onPointer);
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
