import type { ReactNode } from "react";

export type Column<T> = { header: string; cell: (row: T) => ReactNode; className?: string };

/**
 * One table for every width: below md each row stacks into a card and each value carries its
 * column name (see .rtable in index.css). Explicit roles keep table semantics when display changes.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
}) {
  return (
    <div className="md:overflow-x-auto md:rounded-xl md:border">
      <table role="table" className="rtable w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((c) => (
              <th key={c.header} role="columnheader" scope="col" className="h-11 px-3 text-left font-medium text-muted-foreground">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row, i) => (
            <tr key={rowKey(row, i)} role="row">
              {columns.map((c) => (
                <td key={c.header} role="cell" data-label={c.header} className={c.className}>
                  <div className="min-w-0">{c.cell(row)}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
