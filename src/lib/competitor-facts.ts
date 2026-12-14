/** Dated third-party competitor facts for `/slido-alternative` and
 *  `/mentimeter-alternative`.
 *
 *  Every Slido and Mentimeter figure here comes from each vendor's own public
 *  pricing, plans, integrations and help pages, checked on 2 December 2026.
 *  Keep this as the sole source of third-party currency figures in `src/`:
 *  AskOne prices never live in source — AskOne defers every price to Clerk's
 *  `PricingTable` on `/pricing` (`tests/unit/marketing-pricing.test.ts`). */

export const COMPETITOR_FACTS_CHECKED = "2 December 2026";

/** The other tools /slido-alternative names. Claper: its GitHub LICENSE (AGPL-3.0), claper.co's FAQ (Docker)
 *  and docs.claper.co/usage/manager.html (delete, ban, pin; no approval queue described), read 2 December 2026.
 *  Kahoot: kahoot.com/schools ("live kahoots, leaderboards, and real-time scores"), read 14 December 2026.
 *  Sources gathered by the Editor SEO session (`competitors-B.md`). */
export const OTHER_TOOLS_CHECKED = { claper: "2 December 2026", kahoot: "14 December 2026" } as const;

export const SLIDO_FACTS = {
  planName: "Slido (Basic, free)",
  participantLimit: "Up to 100 participants per event (every device that joins)",
  activeRooms: "Unlimited slidos",
  qa: "Unlimited questions and upvotes",
  pollsAndQuizzes: "3 polls and 1 quiz per slido",
  moderation: "Paid only, starting on Professional ($75/month billed annually in the US, €60/month in Europe)",
  moderators: "Up to 10 co-hosts per slido free (cannot hold questions for approval on Basic)",
  audienceAccount: "No",
  meetingAndSlideApps: "Browser, PowerPoint add-in, Google Slides add-on, Zoom app, Microsoft Teams app, Webex",
  aiToolsAndApi: "Not listed on Slido’s integrations page",
  postSessionExport: "Check Slido’s current plan table",
  paidEntryPoint: "Engage: $17.50/month billed annually ($210/year USD; €15/month EUR excl. VAT), 1 member, no moderation; one-time Engage event pass from $60 USD",
  engagePrice: "$17.50/month billed annually",
  professionalPrice: "$75/month billed annually in the US, or €60/month in Europe",
  professionalPriceShort: "$75/month billed annually in the US, €60/month in Europe",
  professionalAnnualUs: "$75/month billed annually ($900/year in the US)",
  oneTimeEventPasses: "one-time event plans start at $60 for Engage and $240 for Professional in the US",
  trademarkNotice: "Slido is a trademark of Cisco. Mentimeter, Claper and Kahoot are trademarks of their respective owners. AskOne is not affiliated with or endorsed by any of them.",
} as const;

export const MENTIMETER_FACTS = {
  planName: "Mentimeter (Free)",
  coreSetup: "Interactive presentation deck (23 slide types on Free)",
  participantLimit: "Split by signup date since 4 Nov 2026: accounts created after that date have unlimited participants; older accounts have 50/month (plus one 8-hour overflow per month)",
  viewingResults: "Limited on accounts created after 4 Nov 2026 (interactive and quiz slide results hidden in editor until upgrade)",
  exportingOnFree: "No export on Free (no image, PDF or Excel; Excel starts on Basic)",
  activeRooms: "Unlimited presentations",
  moderation: "Paid only, starting on Pro ($24.99/presenter/month billed yearly USD; €28 EU)",
  audienceAccount: "No",
  meetingAndSlideApps: "Browser, PowerPoint add-in, Zoom app, Microsoft Teams integration, Webex multimedia panels; Google Slides embed on Pro only; no Google Meet app listed",
  aiToolsAndApi: "Not listed on Mentimeter’s integrations page",
  paidPricingModel: "Per presenter, billed yearly: Basic $11.99/month (€14 EU), Pro $24.99/month (€28 EU), excl. tax (monthly Basic billing noted in US FAQ only)",
  proModerationPrice: "$24.99 per presenter per month billed yearly in the US, or €28 in Europe",
  proModerationPriceShort: "$24.99 per presenter per month billed yearly in the US, €28 in Europe",
  perPresenterRates: "$11.99/month for Basic, $24.99/month for Pro in the US; €14 and €28 in Europe",
  faqBasicAndPro: "Mentimeter Basic is $11.99 per presenter per month and Pro (the tier that adds Q&A moderation) is $24.99 per presenter per month, billed yearly in the US (€14 and €28 in Europe).",
  trademarkNotice: "Mentimeter is a trademark of Mentimeter AB. Slido is a trademark of Cisco. AskOne is not affiliated with or endorsed by either company.",
} as const;
