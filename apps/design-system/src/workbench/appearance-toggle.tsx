import { MonitorIcon, Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import type { ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

/** Global header appearance pill segmented control (`System | Light | Dark`) with spring sliding thumb. */
export const AppearanceToggle = () => {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <SegmentedControl<ThemePreference>
      ariaLabel={t("appearance.label")}
      iconOnly
      layoutId="workbench-appearance"
      onValueChange={(picked) => {
        themeStore.setTheme(picked);
      }}
      options={[
        {
          value: "system",
          label: t("appearance.system"),
          testId: "appearance-system",
          icon: (
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3.5"
              icon={MonitorIcon}
              strokeWidth={1.75}
            />
          ),
        },
        {
          value: "light",
          label: t("appearance.light"),
          testId: "appearance-light",
          icon: (
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3.5"
              icon={Sun03Icon}
              strokeWidth={1.75}
            />
          ),
        },
        {
          value: "dark",
          label: t("appearance.dark"),
          testId: "appearance-dark",
          icon: (
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3.5"
              icon={Moon02Icon}
              strokeWidth={1.75}
            />
          ),
        },
      ]}
      size="sm"
      testId="appearance-toggle"
      value={snapshot.theme}
    />
  );
};
