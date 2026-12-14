import type { ReactNode } from "react";

export type ComparisonRow = {
  feature: string;
  ours: ReactNode;
  theirs: ReactNode;
};

/** `.compare-table` — semantic three-column comparison for public comparison
 *  pages. Full-width three columns on desktop; stacked per-feature blocks with
 *  inline column labels at phone widths (`<= 720px`). */
export function ComparisonTable({
  caption,
  oursLabel,
  theirsLabel,
  rows,
}: {
  caption: string;
  oursLabel: string;
  theirsLabel: string;
  rows: readonly ComparisonRow[];
}) {
  return (
    <div className="compare-table__wrap">
      <table className="compare-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Feature</th>
            <th scope="col" className="compare-table__ours">{oursLabel}</th>
            <th scope="col" className="compare-table__theirs">{theirsLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ feature, ours, theirs }) => (
            <tr key={feature}>
              <th scope="row">{feature}</th>
              <td className="compare-table__ours">
                <span className="compare-table__col-label">{oursLabel}</span>
                {ours}
              </td>
              <td className="compare-table__theirs">
                <span className="compare-table__col-label">{theirsLabel}</span>
                {theirs}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
