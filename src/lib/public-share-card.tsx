import type { Metadata } from "next";
import { ImageResponse } from "next/og";
import { LOCKUP } from "@/lib/brand-lockup";
import { imageFonts } from "@/lib/image-fonts";

const size = { width: 1200, height: 630 };
const contentType = "image/png";

// ImageResponse cannot consume CSS or var(--token). These dark palette
// literals come from design/tokens.css under the exception in design/README.md.
const HOUSE = "#121016";
const TEXT = "#F1EEF6";
const MUTE = "#948EA6";
const AMBER = "#FFB338";

export function publicShareCard({ title, description }: Pick<Metadata, "title" | "description">, section?: string) {
  const headline = typeof title === "string" ? title : title && "absolute" in title ? title.absolute : undefined;
  if (!headline || !description) throw new Error("A public share card needs a page title and description");

  const alt = `${section ? `${section} — ` : ""}${headline}. ${description}`;

  async function Image() {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            background: HOUSE,
            padding: 72,
            fontFamily: "Figtree",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: LOCKUP.gap }}>
            <div style={{ width: LOCKUP.lamp, height: LOCKUP.lamp, borderRadius: 999, background: AMBER }} />
            <div style={{ fontFamily: "Bricolage Grotesque", fontSize: LOCKUP.fontSize, color: TEXT, fontWeight: LOCKUP.fontWeight, letterSpacing: LOCKUP.letterSpacing }}>
              {LOCKUP.word}
            </div>
          </div>
          <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "center", gap: 22 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {section && <div style={{ fontSize: 24, fontWeight: 500, color: AMBER }}>{section}</div>}
              <div
                style={{
                  fontFamily: "Bricolage Grotesque",
                  fontSize: 62,
                  lineHeight: 1.08,
                  color: TEXT,
                  fontWeight: 700,
                  letterSpacing: -1.6,
                }}
              >
                {headline}
              </div>
            </div>
            <div style={{ fontSize: 30, color: MUTE, maxWidth: 860, lineHeight: 1.4, textWrap: "balance" }}>
              {description}
            </div>
          </div>
        </div>
      ),
      { ...size, fonts: await imageFonts() },
    );
  }

  return { alt, size, contentType, Image };
}
