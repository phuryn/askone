import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout } from "@/components/kit/Reading";
import { GuideShot } from "@/components/guide/GuideShot";
import { BRAND_SCHEMES } from "@/lib/brand-scale";
import { BRAND_OPTIONS, PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { docsEntry } from "@/lib/docs";
import { FREE, PREMIUM } from "@/lib/plan";
import { MAX_LOGO_BYTES, MAX_LOGO_SIDE } from "@/lib/logo-image";

const GUIDE = docsEntry("/docs/branding");
const sections = {
  open: { id: "open", title: "Open Branding" },
  colours: { id: "colours", title: "Choose your colours" },
  logo: { id: "logo", title: "Add your logo" },
  save: { id: "save", title: "Save" },
  free: { id: "free", title: "On Free" },
  downgrade: { id: "downgrade", title: "If you go back to Free" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

/** The scheme names, the offer and the logo limits render from the modules the
 *  Branding page reads, so a renamed scheme or a new limit cannot leave this
 *  guide behind. What each plan does with a saved choice is the claim with a
 *  cost if wrong; `tests/unit/docs-branding.test.ts` holds each sentence to
 *  the Branding page's own copy and to the SQL that stamps rooms. */
export default function BrandingGuidePage() {
  return (
    <DocsGuide
      entry={GUIDE}
      details={{
        facts: {
          who: "Organization administrator",
          plan: `${FREE.planName} to preview and save a choice. ${PREMIUM.planName} to apply it.`,
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/custom-branding", title: "Custom branding" },
      }}
      intro={<>
        <p>
          Branding is part of Premium: {PREMIUM_BRANDING_OFFER}. On Free you can choose and preview
          everything, and keep your choice for when you upgrade. This guide covers choosing colours,
          adding a logo, what your audience sees, and what happens when your plan changes.
        </p>
      </>}
    >
      <GuideSteps>
        <GuideStep {...sections.open} shot={<GuideShot scene="branding-entry" />}>
          <p>
            On the <strong>Rooms</strong> page, select <strong>Branding</strong> beside{" "}
            <strong>New room</strong>, or open the organization switcher at the top, choose{" "}
            <strong>Manage</strong>, then <strong>Branding</strong>. Only administrators can open it. On
            Free, the Rooms page also offers <strong>Try your branding</strong> until you keep a choice
            or choose <strong>Not now</strong>.
          </p>
        </GuideStep>

        <GuideStep {...sections.colours} shot={<GuideShot scene="branding-colours" />}>
          <p>Under <strong>Colours</strong>, pick a scheme:</p>
          <ul>
            {BRAND_SCHEMES.map(scheme => (
              <li key={scheme}>
                <strong>{BRAND_OPTIONS[scheme].name}</strong>: {BRAND_OPTIONS[scheme].description}
              </li>
            ))}
          </ul>
          <p>
            With <strong>{BRAND_OPTIONS.custom.name}</strong>, type a <strong>Hex colour</strong> or use
            the <strong>Colour picker</strong>. Once you have uploaded a logo, the colours in it are
            offered too. AskOne keeps every button readable in light and dark: when your exact colour
            would make a button&rsquo;s label hard to read or the button hard to see, it adjusts the
            shade and says so under the fields. It also tells you when your colour is grey, or close to
            the colours AskOne uses for errors and for answered questions.
          </p>
          <p>
            <strong>Audience preview</strong> shows your choice on a light phone, a dark phone and the
            wall before you save. Participants keep their own light or dark setting; the wall is always
            dark.
          </p>
        </GuideStep>

        <GuideStep {...sections.logo} shot={<GuideShot scene="branding-logo" />}>
          <p>
            Under <strong>Logo</strong>, choose a PNG, JPEG or WebP of up to {MAX_LOGO_BYTES / 1024} KB
            and {MAX_LOGO_SIDE} pixels on its longest side, then <strong>Upload</strong>. It appears
            above the room&rsquo;s name on phones and on the wall, so pick one that reads on light and
            dark screens. <strong>Replace</strong> and <strong>Remove</strong> change it later.
          </p>
        </GuideStep>

        <GuideStep {...sections.save} shot={<GuideShot scene="branding-preview" />}>
          <ReadingCallout kind="Premium">
            <p>
              On Premium, <strong>Save</strong> applies your choice at once to every room your organization
              has, open, upcoming and closed. Your audience sees it on their phones, on the wall, and in the
              Zoom and Google Meet audience panels, and your rooms no longer show AskOne&rsquo;s own offers
              to them. Your organization&rsquo;s pages in AskOne, such as Rooms and each room&rsquo;s
              console, take your colours too, for administrators and moderators alike.
            </p>
          </ReadingCallout>
        </GuideStep>

      </GuideSteps>

      <DocsSection {...sections.free}>
        <p>
          Choose, preview and upload as much as you like. <strong>Keep this choice</strong> stores it
          without applying it: your pages and your open and upcoming rooms keep AskOne&rsquo;s look.
          If you had Premium before, closed rooms that carried your branding take the choice you
          keep (below).{" "}
          <strong>Upgrade to apply</strong> opens <Link href="/pricing">Pricing</Link>. After you
          upgrade, your organization&rsquo;s pages and the rooms you open from then on use the choice
          you kept. Rooms you opened before upgrading keep AskOne&rsquo;s look until you{" "}
          <strong>Save</strong> on Branding, which says how many are left.
        </p>
      </DocsSection>

      <DocsSection {...sections.downgrade}>
        <p>
          AskOne keeps your colours and logo for your next upgrade. Your organization&rsquo;s pages
          return to AskOne&rsquo;s look straight away, and so does every room you open from then on.
          Rooms that were already open or upcoming keep your branding until each is next opened, or
          until you keep a new choice. Closed rooms keep your branding, and show your colours as they
          are now: a choice you keep on Free reaches them. A logo you upload or remove on Free reaches
          every room that still shows your branding, open ones included.
        </p>
        <ReadingCallout kind="Note">
          <p>
            Rooms started without an account, in Zoom, Google Meet, Google Slides or ChatGPT, show
            AskOne&rsquo;s look. Once you keep one in your organization, your next{" "}
            <strong>Save</strong> brands it with the rest.
          </p>
        </ReadingCallout>
      </DocsSection>
    </DocsGuide>
  );
}
