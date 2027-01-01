"use client";
import { Sun, Moon } from "lucide-react";
import { useSyncExternalStore } from "react";
const key = "jarvis-theme";
type Theme = "light" | "dark";
let switching: { theme: Theme; transition: ViewTransition } | undefined;

function cancelReveal() {
  switching?.transition.skipTransition();
  switching = undefined;
  delete document.documentElement.dataset.themeReveal;
}

function switchTheme() {
  const root = document.documentElement;
  const next: Theme = (switching?.theme ?? root.dataset.theme) === "light" ? "dark" : "light";
  cancelReveal();
  const apply = () => {
    root.dataset.theme = next;
    try {
      localStorage.setItem(key, next);
    } catch {
      /* Keep switching available when site storage is blocked. */
    }
    window.dispatchEvent(new Event(key));
  };
  if (
    next === root.dataset.theme ||
    !document.startViewTransition ||
    !matchMedia("(prefers-reduced-motion: no-preference)").matches ||
    matchMedia(
      "(forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce)",
    ).matches ||
    document.visibilityState !== "visible"
  ) {
    apply();
    return;
  }
  // Capture the two complete palettes once. Never tween individual text colours.
  root.dataset.themeReveal = next;
  try {
    const transition = document.startViewTransition(() => {
      // A skipped transition can still invoke its update after the next click.
      if (switching?.transition === transition) apply();
    });
    switching = { theme: next, transition };
    const finish = () => {
      if (switching?.transition !== transition) return;
      switching = undefined;
      delete root.dataset.themeReveal;
    };
    void transition.ready.catch(() => {});
    void transition.finished.then(finish, finish);
  } catch {
    cancelReveal();
    apply();
  }
}

function subscribe(refresh: () => void) {
  const update = (event: StorageEvent) => {
    if (event.key === key) {
      cancelReveal();
      document.documentElement.dataset.theme = event.newValue === "light" ? "light" : "dark";
      refresh();
    }
  };
  window.addEventListener("storage", update);
  window.addEventListener(key, refresh);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(key, refresh);
  };
}
export function ThemeToggle() {
  const dark = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme !== "light",
    () => true,
  );
  return (
    <button
      type="button"
      className="theme-control"
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      onClick={switchTheme}
    >
      <Sun size={19} aria-hidden />
      <Moon size={19} aria-hidden />
    </button>
  );
}
