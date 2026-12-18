import { cookies, headers } from "next/headers";
import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { Clarity, CLARITY_PROJECT_ID } from "@/components/Clarity";
import { clerkAppearance } from "@/lib/clerk-appearance";
import { PITCH, SHARE, SITE_NAME, TAGLINE } from "@/lib/metadata";
import { siteUrl } from "@/lib/site-url";
import { THEME_COOKIE, EMBED_THEME_COOKIE, THEME_COLORS, themePreference } from "@/lib/theme";
import { ThemeProvider } from "@/components/ThemeSwitch";
import { EMBED_HEADER, FOLLOW_PRIVACY_HEADER } from "@/lib/embed-policy";
import "./globals.css";

const reading = Figtree({
  subsets: ["latin"],
  variable: "--figtree",
  display: "swap",
});

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--bricolage",
  axes: ["opsz"],
  display: "swap",
});

/* The absolute base every relative metadata URL is resolved against. Without
   it Next emits relative `og:image` paths, which most crawlers refuse — the
   card then renders as a bare link. */
const SITE = siteUrl();

const NAME = SITE_NAME;

export const metadata: Metadata = {
  metadataBase: SITE,
  /* Every page sets its own `title`; this frames it. The landing page uses
     `absolute` so it reads as a claim rather than "Home — AskOne". */
  title: { default: `${NAME} — ${TAGLINE}`, template: `%s — ${NAME}` },
  description: PITCH,
  applicationName: NAME,
  keywords: [
    "live Q&A",
    "audience questions",
    "webinar Q&A",
    "town hall questions",
    "question moderation",
    "upvote questions",
  ],
  authors: [{ name: "HURYN Sp. z o.o." }],
  alternates: { canonical: "/" },
  /* The app's only `openGraph`/`twitter` declaration. Every page's own card is
     built from the `title` and `description` it already states; see
     `src/lib/metadata.ts` for why declaring one per page loses its image. */
  ...SHARE,
  /* A room and a projector are unlisted by design: the code in the URL is the
     only thing protecting them (`AGENTS.md § 1.1`), so nothing may index one.
     The public pages opt back in for themselves. */
  robots: { index: true, follow: true },
};

/** Browser chrome follows the same cookie as HTML. Media queries handle System
 * without the server guessing the person's device preference. These two meta
 * colours are pinned to --house by the layout unit suite. */
export async function generateViewport(): Promise<Viewport> {
  const embed = (await headers()).get(EMBED_HEADER) === "embed";
  const theme = themePreference((await cookies()).get(embed ? EMBED_THEME_COOKIE : THEME_COOKIE)?.value);
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: theme === "system" ? [
      { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
      { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
    ] : THEME_COLORS[theme],
    colorScheme: theme === "system" ? "dark light" : theme,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const surface = requestHeaders.get(EMBED_HEADER);
  const embed = surface === "embed";
  const theme = themePreference((await cookies()).get(embed ? EMBED_THEME_COOKIE : THEME_COOKIE)?.value);
  const document = (
      <html lang="en" data-theme={theme === "system" ? undefined : theme} className={`${reading.variable} ${display.variable}`}>
        <head>
          {!embed && requestHeaders.get(FOLLOW_PRIVACY_HEADER) !== "1" && <Clarity projectId={CLARITY_PROJECT_ID} nonce={nonce} />}
        </head>
        {/* Mask the body so portals appended by Clerk inherit it as well. */}
        <body data-clarity-mask="True"><ThemeProvider theme={theme} embed={embed}>{children}</ThemeProvider></body>
      </html>
  );
  // Neither the iframe nor the audience's own room loads Clerk's browser UI:
  // nobody signs in there (`isPublicRoomPath`). Every other page keeps it.
  return embed || surface === "room" ? document
    : <ClerkProvider nonce={nonce} appearance={clerkAppearance}
        signInFallbackRedirectUrl="/rooms" signUpFallbackRedirectUrl="/rooms" afterSignOutUrl="/">
        {document}
      </ClerkProvider>;
}
