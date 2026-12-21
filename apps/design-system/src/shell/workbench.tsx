import { resolveCatalogItem } from "../catalog/registry";
import { CatalogPage } from "../pages/catalog/page";
import { FontsPage } from "../pages/fonts/page";
import { ThemesPage } from "../pages/themes/page";
import type { WorkbenchRoute } from "../routing/navigation";
import { WorkbenchHeader } from "./header";
import { NavigationRail } from "./navigation-rail";

interface WorkbenchShellProps {
  route: Exclude<WorkbenchRoute, { kind: "preview" }>;
}

/** Borderless documentation shell (`bg-background`, sticky header, and divider-free 2-column docs grid). */
export const WorkbenchShell = ({ route }: WorkbenchShellProps) => {
  const renderMainContent = () => {
    if (route.kind === "themes") {
      return <ThemesPage />;
    }
    if (route.kind === "fonts") {
      return <FontsPage />;
    }
    const item = resolveCatalogItem(route.slug);
    return <CatalogPage item={item} />;
  };

  return (
    <div className="bg-background text-foreground min-h-dvh">
      <WorkbenchHeader route={route} />
      <div className="mx-auto max-w-360 px-4 md:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[216px_minmax(0,1fr)] xl:gap-12">
          <aside className="sticky top-14 hidden max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain bg-transparent py-6 lg:block">
            <NavigationRail route={route} />
          </aside>
          <main className="max-w-4xl min-w-0 scroll-pt-16 py-6 pb-16 md:py-8">
            {renderMainContent()}
          </main>
        </div>
      </div>
    </div>
  );
};
