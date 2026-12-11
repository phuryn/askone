import { DOCS_INDEX } from "@/lib/docs";
import { publicShareCard } from "@/lib/public-share-card";

const card = publicShareCard({ title: DOCS_INDEX.title, description: DOCS_INDEX.summary });

export const alt = card.alt;
export const size = card.size;
export const contentType = card.contentType;
export default card.Image;
