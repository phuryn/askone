/** No identifier: only an explicit presentation preference. Absence is System. */
export const THEME_COOKIE = "askone-theme";
export const EMBED_THEME_COOKIE = "askone-embed-theme";
/** Browser metadata cannot read CSS. The layout tests match these to --house. */
export const THEME_COLORS = { light: "#F6F3F9", dark: "#121016" } as const;
export type Theme = "light" | "dark";
export type ThemePreference = "system" | Theme;

export function themePreference(value: string | undefined | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/** A choice matching the device resumes its live preference without a cookie. */
export function preferenceForChoice(choice: Theme, device: Theme): ThemePreference {
  return choice === device ? "system" : choice;
}
