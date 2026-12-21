import { Menu01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { AppShell } from "@maltor/ui/layouts/app-shell";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection } from "../../doc/section";
import { ViewportSandbox } from "../../preview/sandbox";
import type { PreviewQueryState } from "../../routing/query";

/** Pure isolated AppShell preview rendered edge-to-edge inside `/preview/layouts/app-shell`. */
export const AppShellPreview = () => {
  const { t } = useTranslation();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeHost, setActiveHost] = useState<"local" | "remote">("local");

  return (
    <AppShell
      headerActions={
        <Badge variant="outline">
          {activeHost === "local"
            ? t("appShellSpecimen.localHost")
            : t("appShellSpecimen.remoteHost")}
        </Badge>
      }
      headerTitle={
        <span className="text-foreground truncate text-sm font-semibold">
          {t("appShellSpecimen.workspaceTitle")}
        </span>
      }
      isMacDesktop={false}
      mobileLeadingAction={
        <Button
          aria-label={t("shell.openMenu")}
          onClick={() => {
            setActiveHost((prev) => (prev === "local" ? "remote" : "local"));
          }}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <HugeiconsIcon aria-hidden="true" icon={Menu01Icon} strokeWidth={2} />
        </Button>
      }
      onToggleSidebar={() => {
        setSidebarOpen((prev) => !prev);
      }}
      sidebarContent={
        <div className="flex flex-col gap-1">
          <Button
            aria-pressed={activeHost === "local"}
            className="justify-start"
            onClick={() => {
              setActiveHost("local");
            }}
            size="sm"
            type="button"
            variant={activeHost === "local" ? "secondary" : "ghost"}
          >
            {t("appShellSpecimen.localHost")}
          </Button>
          <Button
            aria-pressed={activeHost === "remote"}
            className="justify-start"
            onClick={() => {
              setActiveHost("remote");
            }}
            size="sm"
            type="button"
            variant={activeHost === "remote" ? "secondary" : "ghost"}
          >
            {t("appShellSpecimen.remoteHost")}
          </Button>
        </div>
      }
      sidebarHeader={
        <span className="text-sidebar-foreground truncate text-sm font-semibold">
          {t("appShellSpecimen.brand")}
        </span>
      }
      sidebarOpen={sidebarOpen}
      toggleSidebarLabel={
        sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")
      }
    >
      <div className="mx-auto flex max-w-xl flex-col gap-3">
        <p className="text-foreground text-base font-semibold">
          {t("appShellSpecimen.canvasHeading")}
        </p>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t("appShellSpecimen.canvasBody")}
        </p>
      </div>
    </AppShell>
  );
};

interface AppShellEntryProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

export const AppShellEntry = ({ entry, query }: AppShellEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("appShellDoc.sandboxDesc")}
        title={t("appShellDoc.sandboxTitle")}
      >
        <ViewportSandbox
          entry={entry}
          initialViewport={query.viewport}
          state={query.state}
          variant={query.variant}
        />
      </DocSection>
    </DocPage>
  );
};
