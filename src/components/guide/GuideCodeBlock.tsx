import { GuideCopyButton } from "./GuideCopyButton";

export function GuideCodeBlock({ code }: { code: string }) {
  return <div className="guide-code">
    <GuideCopyButton text={code} />
    <pre><code>{code}</code></pre>
  </div>;
}
