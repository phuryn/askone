import { Shot } from "@/components/kit/Shot";
import { SURVEY_SPECIMENS } from "@/lib/survey-specimens";
import type { PublicSurvey } from "@/lib/surveys";
import { newSurveyInput, type SurveyInput } from "@/lib/validation";
import { SurveyPreview } from "./SurveyPreview";

const rating = newSurveyInput("rating") as Extract<SurveyInput, { kind: "rating" }>;
const ratingOptions = Array.from({ length: rating.range }, (_, i) => ({
  id: `rating-${i}`, label: String(i + 1), position: i + 1, score: i + 1, count: [0, 0, 1, 4, 7][i] ?? 0,
}));
const quiz = newSurveyInput("quiz") as Extract<SurveyInput, { kind: "choice" }>;
const quizOptions = quiz.options.map((label, i) => ({
  id: `quiz-${i}`, label, position: i + 1, count: [9, 2, 1, 0][i] ?? 0,
}));

const specimens: Record<"poll" | "rating" | "cloud" | "quiz", { survey: PublicSurvey; caption: string }> = {
  poll: { survey: SURVEY_SPECIMENS[0], caption: "Example poll results. The room chose time to try it themselves." },
  rating: { survey: {
    id: "rating", kind: "rating", mode: "single", status: "closed", question: rating.question,
    ratingMinLabel: rating.ratingMinLabel, ratingMaxLabel: rating.ratingMaxLabel, options: ratingOptions, mine: [],
    disclosure: { state: "visible", aggregate: { respondents: 12, average: 4.5, options: ratingOptions } },
  }, caption: "Example rating. The bars show the spread of scores beside the average." },
  cloud: { survey: SURVEY_SPECIMENS[1], caption: "Example word cloud. Repeated responses appear larger." },
  quiz: { survey: {
    id: "quiz", kind: "choice", mode: "single", status: "closed", question: quiz.question, options: quizOptions, mine: [],
    answerKey: { correctOptionId: quizOptions[quiz.correctOption!].id },
    disclosure: { state: "visible", aggregate: { respondents: 12, options: quizOptions } },
  }, caption: "Example closed quiz. The phone shows the correct answer and the room’s results." },
};

export function SurveyShot({ kind, wall = false }: { kind: keyof typeof specimens; wall?: boolean }) {
  const { survey, caption } = specimens[kind];
  return <Shot frame={wall ? "wall" : "phone"} label={wall ? "Wall · audience" : "Phone · audience"}
    caption={wall ? "The same example quiz on the wall for everyone to see." : caption}>
    {wall
      ? <div className="shot__wall shot__wall--survey" data-theme="dark"><SurveyPreview survey={survey} picture /></div>
      : <SurveyPreview survey={survey} picture />}
  </Shot>;
}
