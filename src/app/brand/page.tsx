import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { BrandKit } from "@/components/screens/BrandKit";
import { readBrandFacts } from "@/lib/brand-facts";

export const metadata: Metadata = {
  title: "Brand kit",
  description: "Download AskOne logo and icon files and find the colours, typefaces and usage guidelines.",
  alternates: { canonical: "/brand" },
};

const facts = readBrandFacts(readFileSync(join(process.cwd(), "design/tokens.css"), "utf8"));

export default function BrandPage() {
  return <BrandKit facts={facts} />;
}
