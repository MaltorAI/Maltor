import { ScrollArea, ScrollBar } from "@maltor/ui/components/ui/scroll-area";
import type { ReactNode } from "react";

export interface TokenTableRow {
  readonly key: string;
  readonly cells: readonly [ReactNode, ReactNode, ReactNode];
}

interface TokenTableProps {
  readonly headers: readonly [string, string, string];
  readonly rows: readonly TokenTableRow[];
}

/** Compact three-column reference table (`Example | Token | Usage`) for foundation fixtures. */
export const TokenTable = ({ headers, rows }: TokenTableProps) => (
  <div className="border-border overflow-hidden rounded-xl border">
    <ScrollArea className="w-full" viewportClassName="overscroll-y-auto">
      <table className="w-full min-w-136 border-collapse text-left text-xs">
        <thead>
          <tr className="border-border bg-muted/40 text-muted-foreground border-b">
            {headers.map((header) => (
              <th
                className="px-3.5 py-2.5 font-medium"
                key={header}
                scope="col"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {rows.map((row) => (
            <tr className="align-middle" key={row.key}>
              <td className="px-3 py-2.5">{row.cells[0]}</td>
              <td className="px-3 py-2.5">{row.cells[1]}</td>
              <td className="text-muted-foreground px-3 py-2.5 leading-relaxed">
                {row.cells[2]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  </div>
);
