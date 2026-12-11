"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { Icon } from "@/components/kit/Icon";
import { MonoAction } from "@/components/kit/primitives";
import { preferenceForChoice, THEME_COOKIE, EMBED_THEME_COOKIE, themePreference, type Theme, type ThemePreference } from "@/lib/theme";

const ThemeContext = createContext<{ theme: ThemePreference; embed: boolean }>({ theme: "system", embed: false });
const CHANGE = "askone-theme-change";
const LIGHT = "(prefers-color-scheme: light)";
const SWITCH_TO_DARK = "Switch to dark theme";
const SWITCH_TO_LIGHT = "Switch to light theme";

/** The server's value is also the hydration snapshot: no guessed client theme. */
export function ThemeProvider({ theme, embed = false, children }: { theme: ThemePreference; embed?: boolean; children: ReactNode }) {
  return <ThemeContext.Provider value={{ theme, embed }}>{children}</ThemeContext.Provider>;
}

function subscribe(notify: () => void) {
  const device = window.matchMedia(LIGHT);
  window.addEventListener(CHANGE, notify);
  device.addEventListener("change", notify);
  return () => {
    window.removeEventListener(CHANGE, notify);
    device.removeEventListener("change", notify);
  };
}

function deviceTheme(): Theme {
  return window.matchMedia(LIGHT).matches ? "light" : "dark";
}

function currentTheme(): Theme {
  const preference = themePreference(document.documentElement.getAttribute("data-theme"));
  return preference === "system" ? deviceTheme() : preference;
}

/** The palette on screen now, for a vendor control that must be told which to
 *  draw (Google's Sign in with Google button). Null before hydration while
 *  the server only knows "follow the device". */
export function useShownTheme(): Theme | null {
  const { theme } = useContext(ThemeContext);
  return useSyncExternalStore(subscribe, currentTheme, () => (theme === "system" ? null : theme));
}

export function ThemeSwitch({ labelled = false }: { labelled?: boolean }) {
  const { embed } = useContext(ThemeContext);
  const router = useRouter();

  function toggleTheme() {
    const choice = currentTheme() === "light" ? "dark" : "light";
    const next = preferenceForChoice(choice, deviceTheme());
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // Same surface's cookie scope when setting and deleting. Nothing is written
    // until the person chooses; choosing the device's current palette returns
    // to following it. Later device changes never erase an explicit preference.
    const scope = embed ? "; Path=/embed; SameSite=None; Secure; Partitioned" : `; Path=/; SameSite=Lax${secure}`;
    document.cookie = `${embed ? EMBED_THEME_COOKIE : THEME_COOKIE}=${next === "system" ? "" : next}; Max-Age=${next === "system" ? 0 : 31_536_000}${scope}`;
    if (next === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", next);
    window.dispatchEvent(new Event(CHANGE));
    // The attribute repaints immediately. Refresh reconciles server HTML and
    // viewport metadata with the cookie; React does not observe cookie writes.
    router.refresh();
  }

  const labelClass = labelled ? undefined : "visually-hidden";
  return <MonoAction type="button" className="theme-switch" icon={!labelled} quiet={!labelled} row={labelled} onClick={toggleTheme}>
    <span className="theme-switch__action theme-switch__to-dark" title={labelled ? undefined : SWITCH_TO_DARK}>
      <span className={labelClass}>{SWITCH_TO_DARK}</span>
      <Icon glyph={Moon} size={20} />
    </span>
    <span className="theme-switch__action theme-switch__to-light" title={labelled ? undefined : SWITCH_TO_LIGHT}>
      <span className={labelClass}>{SWITCH_TO_LIGHT}</span>
      <Icon glyph={Sun} size={20} />
    </span>
  </MonoAction>;
}
