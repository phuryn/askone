import { notFound } from "next/navigation";
import { env } from "@/lib/env";
import { faultTestEnabled } from "@/lib/env-schema";

export const dynamic = "force-dynamic";

function requireTestSite() {
  if (!faultTestEnabled(env())) notFound();
}

async function testFault(_data: FormData) {
  "use server";
  requireTestSite();
  throw new TypeError("Deliberate development server fault");
}

export default function TestFaultPage() {
  requireTestSite();
  return <form action={testFault}>
    <input type="hidden" name="test" value="synthetic_form_sentinel" />
    <button type="submit">Trigger development error</button>
  </form>;
}
