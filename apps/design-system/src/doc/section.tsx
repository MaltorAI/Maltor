import { cn } from "cn";
import type { ReactNode } from "react";

interface DocSectionProps {
  readonly title: string;
  readonly description?: string;
  readonly id?: string;
  readonly children: ReactNode;
  readonly className?: string;
}

/** Geist-style full-bleed documentation section separated by a 1px hairline border. */
export const DocSection = ({
  title,
  description,
  id,
  children,
  className,
}: DocSectionProps) => (
  <section
    className={cn(
      "border-hairline flex flex-col gap-5 border-b px-6 py-8 md:px-10 md:py-10",
      className
    )}
    id={id}
  >
    <div className="flex flex-col gap-1.5">
      <h2 className="text-foreground text-lg leading-snug font-semibold tracking-tight">
        {title}
      </h2>
      {description === undefined ? null : (
        <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
          {description}
        </p>
      )}
    </div>
    <div className="min-w-0">{children}</div>
  </section>
);

interface LiveCanvasProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly flush?: boolean;
}

/** Framed inline live rendering surface consuming active `@maltor/ui` tokens with zero iframe overhead. */
export const LiveCanvas = ({
  children,
  className,
  flush = false,
}: LiveCanvasProps) => (
  <div
    className={cn(
      "border-hairline bg-card rounded-xl border",
      flush ? "overflow-hidden p-0" : "p-5 md:p-6",
      className
    )}
  >
    {children}
  </div>
);

export interface SpecRow {
  readonly key: string;
  readonly cells: readonly (string | ReactNode)[];
}

interface SpecTableProps {
  readonly headers: readonly string[];
  readonly rows: readonly SpecRow[];
}

/** Clean tabular specification view replacing static copy-code blocks with factual contracts. */
export const SpecTable = ({ headers, rows }: SpecTableProps) => (
  <div className="border-hairline overflow-x-auto rounded-xl border">
    <table className="w-full border-collapse text-left text-sm">
      <thead>
        <tr className="border-hairline bg-muted/50 border-b">
          {headers.map((header) => (
            <th
              className="text-muted-foreground px-4 py-2.5 text-xs font-medium whitespace-nowrap"
              key={header}
              scope="col"
            >
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            className="border-hairline border-b last:border-b-0"
            key={row.key}
          >
            {row.cells.map((cell, index) => (
              <td
                className="text-foreground px-4 py-3 align-middle text-xs leading-relaxed"
                key={`${row.key}-${index}`}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
