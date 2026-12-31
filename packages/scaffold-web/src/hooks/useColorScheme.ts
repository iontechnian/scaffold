import { useSyncExternalStore } from "react";

const QUERY = "(prefers-color-scheme: dark)";

function subscribe(onChange: () => void) {
  if (typeof matchMedia !== "function") return () => {};
  const media = matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const isDark = () => typeof matchMedia === "function" && matchMedia(QUERY).matches;

/** The app's theme, which follows the system's (styles/base.css), updated when it changes. */
export function useColorScheme(): "light" | "dark" {
  return useSyncExternalStore(subscribe, isDark) ? "dark" : "light";
}
