import type { ReactNode } from "react";

/** One column of an InfoTable: its head, and the cell it draws for a row */
export interface InfoCol<R> {
  head: ReactNode;
  /** the head's class ("num": a right-aligned count) */
  headClass?: string;
  /** the cells' class: one for the column, or one per row (a Qdrant vector's size is a number unless it's sparse) */
  cls?: string | ((row: R) => string | undefined);
  cell: (row: R) => ReactNode;
}

/**
 * A pane's read-only info table (indexes, foreign keys, fields, a mapping, DynamoDB keys): a heading, a note under
 * it, then the rows in the shared grid look, or `empty` when there are none. The heading and the note show either way.
 * `label` makes the table a focusable region of that name, for one that stands alone in its view.
 */
export function InfoTable<R>({ title, note, cols, rows, rowKey, empty, label }: { title?: ReactNode; note?: ReactNode; cols: InfoCol<R>[]; rows: readonly R[]; rowKey: (row: R) => string; empty?: ReactNode; label?: string }) {
  return (
    <>
      {title && <h3>{title}</h3>}
      {note && <p className="fields-note">{note}</p>}
      {rows.length ? (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only with label, and then the role is region
        <div className="grid-wrap" role={label ? "region" : undefined} tabIndex={label ? 0 : undefined} aria-label={label}>
          <table className="grid">
            <thead>
              <tr>
                {cols.map((c, i) => (
                  <th key={i} scope="col" className={c.headClass}>
                    {c.head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={rowKey(r)}>
                  {cols.map((c, i) => (
                    <td key={i} className={typeof c.cls === "function" ? c.cls(r) : c.cls}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        empty
      )}
    </>
  );
}
