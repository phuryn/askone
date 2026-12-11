"use client";

import { Copy, Download } from "lucide-react";
import { Icon } from "./Icon";
import { Btn, Cluster } from "./primitives";
import { useSvgCopy } from "./useSvgCopy";

export function BrandAsset({ base, title, theme, widths }: {
  base: string; title: string; theme: "light" | "dark"; widths: string;
}) {
  const file = `${base}.svg`;
  const href = `/brand/${file}`;
  const { copy, status } = useSvgCopy(href);
  return <article className="brand-asset" aria-label={title}>
    <div className="brand-asset__tile" data-theme={theme}>
      <img className={`brand-asset__image${base === "askone-mark" ? " brand-asset__image--mark" : ""}`} src={href} alt={title} />
    </div>
    <div className="brand-asset__info">
      <h3>{title}</h3>
      <p><code>{file}</code></p>
      <p>PNG widths in the kit · {widths}</p>
      <Cluster>
        <Btn href={href} fullLoad download={file} size="sm" tap variant="ghost">
          <Icon glyph={Download} /> Download SVG
        </Btn>
        <Btn type="button" onClick={copy} size="sm" tap variant="ghost">
          <Icon glyph={Copy} /> Copy SVG
        </Btn>
      </Cluster>
      <span className="brand-asset__status" role="status">{status}</span>
    </div>
  </article>;
}
