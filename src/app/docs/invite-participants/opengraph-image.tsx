import { DOCS_INDEX, docsEntry } from "@/lib/docs";
import { publicShareCard } from "@/lib/public-share-card";

const { title, summary } = docsEntry("/docs/invite-participants");
const card = publicShareCard({ title, description: summary }, DOCS_INDEX.title);

export const alt = card.alt;
export const size = card.size;
export const contentType = card.contentType;
export default card.Image;
