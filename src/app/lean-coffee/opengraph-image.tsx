import { metadata } from "./page";
import { publicShareCard } from "@/lib/public-share-card";

const card = publicShareCard(metadata);

export const alt = card.alt;
export const size = card.size;
export const contentType = card.contentType;
export default card.Image;
