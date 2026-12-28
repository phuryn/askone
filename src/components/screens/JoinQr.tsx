"use client";

import { useState, type ReactNode } from "react";
import { Cluster, MonoAction, Qr, QrActions, QrUrl } from "@/components/kit";
import type { JoinCode } from "@/lib/qr";
import { CopyLink } from "./CopyLink";

/** The console offers the PNG for slides directly. Standalone QR codes
 *  can also be shown on screen for scanning. */
export function JoinQr({
  code,
  large,
  fileName,
  actions,
}: {
  code: JoinCode;
  large?: boolean;
  /** What the downloaded PNG is called — the room's code. */
  fileName: string;
  /** Additional join-link actions on the console. */
  actions?: ReactNode;
}) {
  const [shown, setShown] = useState(false);

  const download = <MonoAction btn={!!actions} href={code.png} download={`askone-${fileName}.png`}>
    {actions ? "Download QR" : "Download PNG"}
  </MonoAction>;
  if (actions) return <Cluster><CopyLink url={code.url} />{download}{actions}</Cluster>;
  if (!shown) {
    return <MonoAction onClick={() => setShown(true)}>Show QR</MonoAction>;
  }

  return (
    <Qr code={code} large={large}>
      <QrActions>
        <CopyLink url={code.url} />
        {download}
        <MonoAction onClick={() => setShown(false)}>Hide</MonoAction>
      </QrActions>
      <QrUrl>{code.url.replace(/^https?:\/\//, "")}</QrUrl>
    </Qr>
  );
}
