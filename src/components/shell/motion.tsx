"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/lib/navigation";

// The persistent shell owns the indicator so route changes can reverse mid-flight.
export function ShellMotion() {
  const path = usePathname();
  const previous = useRef(-1);
  useEffect(() => {
    const brand = document.querySelector<SVGElement>(
      matchMedia("(min-width: 1024px)").matches ? ".rail .brand svg" : ".toolbar .brand svg",
    );
    if (!brand || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    try {
      if (sessionStorage.getItem("jarvis-brand-shown")) return;
      sessionStorage.setItem("jarvis-brand-shown", "1");
    } catch {
      return;
    }
    const intro = brand.animate(
      [
        { opacity: 0.46, transform: "scale(.84) rotate(-12deg)" },
        { opacity: 1, transform: "scale(1) rotate(0)" },
      ],
      { duration: 480, easing: "cubic-bezier(.2,.75,.22,1)" },
    );
    const skip = () => intro.cancel();
    const cleanup = () => {
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    intro.onfinish = cleanup;
    intro.oncancel = cleanup;
    return () => {
      cleanup();
      skip();
    };
  }, []);
  useLayoutEffect(() => {
    const index = NAV_ITEMS.findIndex((item) => item.href === path);
    const direction = Math.sign(index - previous.current);
    const main = document.querySelector("main");
    let slide: Animation | undefined;
    if (
      main &&
      index >= 0 &&
      previous.current >= 0 &&
      direction &&
      matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      slide = main.animate(
        [
          { translate: direction * 8 + "px 0", opacity: 0.82 },
          { translate: "0px 0", opacity: 1 },
        ],
        { duration: 210, easing: "cubic-bezier(.2,.75,.22,1)" },
      );
    }
    previous.current = index;
    const observer = new ResizeObserver(position);
    const bars = document.querySelectorAll<HTMLElement>(".rail nav, .mobile-dock");
    function position() {
      for (const bar of bars) {
        const active = bar.querySelector<HTMLElement>(
          '[aria-current="page"],[data-current="more"]',
        );
        bar.toggleAttribute("data-marker", !!active);
        if (!active || !bar.clientWidth) continue;
        const box = active.getBoundingClientRect(),
          base = bar.getBoundingClientRect();
        bar.style.setProperty("--mark-x", box.left - base.left + box.width / 2 + "px");
        bar.style.setProperty("--mark-y", box.top - base.top + box.height / 2 + "px");
      }
    }
    position();
    for (const bar of bars) observer.observe(bar);
    return () => {
      observer.disconnect();
      slide?.cancel();
    };
  }, [path]);

  useEffect(() => {
    const enabled = matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    let frame = 0;
    let active: HTMLElement | null = null;
    function clear() {
      cancelAnimationFrame(frame);
      active?.removeAttribute("data-tracking");
      active = null;
    }
    function move(event: PointerEvent) {
      if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
      const next = event.target.closest<HTMLElement>(
        '.workspace-link,.jv-button.bg-primary:not(:disabled),.metric-card,[data-panel="available"],[data-panel="networth"]',
      );
      if (next !== active) clear();
      if (!next) return;
      active = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = next.getBoundingClientRect();
        const x = event.clientX - box.left,
          y = event.clientY - box.top;
        if (next.matches(".workspace-link,.jv-button")) {
          next.style.setProperty("--pull-x", (x / box.width - 0.5) * 6 + "px");
          next.style.setProperty("--pull-y", (y / box.height - 0.5) * 4 + "px");
        } else {
          next.style.setProperty("--light-x", x + "px");
          next.style.setProperty("--light-y", y + "px");
        }
        next.setAttribute("data-tracking", "");
      });
    }
    function sync() {
      clear();
      if (enabled.matches) document.addEventListener("pointermove", move, { passive: true });
      else document.removeEventListener("pointermove", move);
    }
    sync();
    enabled.addEventListener("change", sync);
    document.addEventListener("pointerleave", clear);
    window.addEventListener("blur", clear);
    return () => {
      clear();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", clear);
      enabled.removeEventListener("change", sync);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return <QuickAccess />;
}
function QuickAccess() {
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function show() {
      if (document.querySelector("dialog[open]")) return;
      setSearch("");
      ref.current?.showModal();
      field.current?.focus();
    }
    function keyboard(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
    }
    const button = document.querySelector(".command-trigger");
    window.addEventListener("keydown", keyboard);
    button?.addEventListener("click", show);
    return () => {
      window.removeEventListener("keydown", keyboard);
      button?.removeEventListener("click", show);
    };
  }, []);
  const matches = NAV_ITEMS.filter((item) =>
    item.label.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <dialog ref={ref} className="reactor-command" aria-labelledby="quick-title">
      <div>
        <h2 id="quick-title">Quick access</h2>
        <button type="button" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
      <input
        ref={field}
        type="search"
        autoComplete="off"
        aria-label="Find a section"
        placeholder="Find a section"
        maxLength={60}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.preventDefault();
            ref.current?.close();
          }
          if (e.key === "Enter") ref.current?.querySelector("a")?.click();
        }}
      />
      {matches.map((m) => (
        <Link key={m.href} href={m.href} prefetch={false} onClick={() => ref.current?.close()}>
          {m.label}
          <span aria-hidden>↗</span>
        </Link>
      ))}
      {!matches.length && <p role="status">No matching sections.</p>}
    </dialog>
  );
}
