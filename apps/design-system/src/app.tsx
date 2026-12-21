import { Toaster } from "@maltor/ui/components/ui/toast";
import { I18nextProvider } from "react-i18next";

import { i18n } from "./i18n";
import { PreviewFrame } from "./preview/frame";
import { useWorkbenchRoute } from "./routing/navigation";
import { WorkbenchShell } from "./shell/workbench";

const RoutedApp = () => {
  const route = useWorkbenchRoute();

  if (route.kind === "preview") {
    return <PreviewFrame initialState={route.initialState} slug={route.slug} />;
  }

  return <WorkbenchShell route={route} />;
};

export const App = () => (
  <I18nextProvider i18n={i18n}>
    <Toaster>
      <RoutedApp />
    </Toaster>
  </I18nextProvider>
);
