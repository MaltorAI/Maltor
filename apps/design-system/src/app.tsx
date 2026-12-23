import { Toaster } from "@maltor/ui/components/ui/toast";
import { TooltipProvider } from "@maltor/ui/components/ui/tooltip";
import { MotionProvider } from "@maltor/ui/motion/provider";

import { PreviewFrame } from "./workbench/preview-frame";
import { useWorkbenchRoute } from "./workbench/routing";
import { WorkbenchShell } from "./workbench/shell";

const RoutedApp = () => {
  const route = useWorkbenchRoute();

  if (route.kind === "preview") {
    return (
      <PreviewFrame caseName={route.caseName} fixtureId={route.fixtureId} />
    );
  }

  return <WorkbenchShell route={route} />;
};

export const App = () => (
  <MotionProvider>
    <TooltipProvider>
      <Toaster>
        <RoutedApp />
      </Toaster>
    </TooltipProvider>
  </MotionProvider>
);
