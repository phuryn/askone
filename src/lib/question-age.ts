export type QuestionAgeKind = "asked" | "waiting" | "answered" | "answeredChip" | "waitingByline";

export function formatQuestionAge(timestamp: string, now: number, kind: QuestionAgeKind): string | null {
  const elapsed = now - Date.parse(timestamp);
  if (!Number.isFinite(elapsed)) return null;

  const minutes = Math.max(0, Math.floor(elapsed / 60_000));
  if (minutes === 0) {
    if (kind === "answered") return "answered just now";
    if (kind === "waitingByline") return "waiting just now";
    return "just now";
  }

  const duration = minutes < 60 ? `${minutes} min`
    : minutes < 1440 ? `${Math.floor(minutes / 60)} h`
    : `${Math.floor(minutes / 1440)} d`;
  if (kind === "waiting") return duration;
  if (kind === "waitingByline") return `waiting ${duration}`;
  return kind === "answered" ? `answered ${duration} ago` : `${duration} ago`;
}
