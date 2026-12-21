import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import { useState } from "react";

import { resolveCatalogEntry } from "../catalog/registry";
import { EntryRenderer } from "../entries/renderer";
import type { WorkbenchRoute } from "../routing/navigation";
import { ThemeCustomizer } from "../workbench/theme-customizer";
import { WorkbenchHeader } from "./header";
import { NavigationRail } from "./navigation-rail";

interface WorkbenchShellProps {
  readonly route: Exclude<WorkbenchRoute, { kind: "preview" }>;
}

/** Geist-style 1220px 1px hairline-framed documentation shell with 260px sticky rail and non-blocking customizer. */
export const WorkbenchShell = ({ route }: WorkbenchShellProps) => {
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const entry = resolveCatalogEntry(route.slug);

  return (
    <div className="bg-background text-foreground min-h-dvh">
      <WorkbenchHeader
        activeSlug={entry.slug}
        onOpenCustomizer={() => {
          setCustomizerOpen(true);
        }}
      />

      <div className="border-hairline mx-auto min-h-[calc(100dvh-4rem)] max-w-305 border-x">
        <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="border-hairline sticky top-16 hidden h-[calc(100dvh-4rem)] border-r lg:block">
            <ScrollArea className="h-full">
              <NavigationRail activeSlug={entry.slug} />
            </ScrollArea>
          </aside>

          <main className="min-w-0">
            <EntryRenderer entry={entry} query={route.query} />
          </main>
        </div>
      </div>

      <ThemeCustomizer onOpenChange={setCustomizerOpen} open={customizerOpen} />
    </div>
  );
};
