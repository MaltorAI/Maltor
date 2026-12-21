import { MonitorIcon, Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@maltor/ui/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import type { ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

const APPEARANCE_ITEMS: readonly {
  readonly value: ThemePreference;
  readonly icon: typeof MonitorIcon;
  readonly labelKey:
    | "appearance.system"
    | "appearance.light"
    | "appearance.dark";
}[] = [
  { value: "system", icon: MonitorIcon, labelKey: "appearance.system" },
  { value: "light", icon: Sun03Icon, labelKey: "appearance.light" },
  { value: "dark", icon: Moon02Icon, labelKey: "appearance.dark" },
];

const isThemePreference = (value: string): value is ThemePreference =>
  value === "system" || value === "light" || value === "dark";

/** Global header appearance segmented control (`System | Light | Dark`) mirroring Geist's top bar. */
export const AppearanceToggle = () => {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <ToggleGroup
      aria-label={t("appearance.label")}
      data-testid="appearance-toggle"
      onValueChange={(values) => {
        const [picked] = values;
        if (picked !== undefined && isThemePreference(picked)) {
          themeStore.setTheme(picked);
        }
      }}
      size="sm"
      spacing={0}
      value={[snapshot.theme]}
      variant="outline"
    >
      {APPEARANCE_ITEMS.map((item) => (
        <Tooltip key={item.value}>
          <TooltipTrigger
            render={
              <ToggleGroupItem
                aria-label={t(item.labelKey)}
                data-testid={`appearance-${item.value}`}
                value={item.value}
              />
            }
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-3.5"
              icon={item.icon}
              strokeWidth={1.75}
            />
          </TooltipTrigger>
          <TooltipContent>{t(item.labelKey)}</TooltipContent>
        </Tooltip>
      ))}
    </ToggleGroup>
  );
};
