import { DOCS_INDEX, docsEntry } from "@/lib/docs";
import { INTEGRATION_PAGES } from "@/lib/integration-pages";
import { publicShareCard } from "@/lib/public-share-card";

const { title, summary } = docsEntry(INTEGRATION_PAGES.claude.guide);
const card = publicShareCard({ title, description: summary }, DOCS_INDEX.title);

export const alt = card.alt;
export const size = card.size;
export const contentType = card.contentType;
export default card.Image;
