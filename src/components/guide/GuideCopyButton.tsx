"use client";

import { Copy } from "lucide-react";
import { useState } from "react";
import { Btn, Icon } from "@/components/kit";

export function GuideCopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return <div className="guide-code__actions">
    <span role="status">{status === "copied" ? "Copied." : status === "failed" ? "Couldn’t copy. Select the code to copy it manually." : ""}</span>
    <Btn type="button" variant="ghost" size="sm" tap onClick={copy}><Icon glyph={Copy} />Copy</Btn>
  </div>;
}
