import {
  CheckmarkCircle02Icon,
  PaintBoardIcon,
  SlidersHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@maltor/ui/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Separator } from "@maltor/ui/components/ui/separator";
import { themeStore } from "@maltor/ui/theme";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

interface ThemePopoverProps {
  readonly onOpenCustomizer: () => void;
}

/** Global theme popover managing UI ThemePack selection, independent Code & Terminal palette selection, and customizer entry. */
export const ThemePopover = ({ onOpenCustomizer }: ThemePopoverProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  const allPacks = [...snapshot.builtinPacks, ...snapshot.customPacks];
  const activeCodeThemeName =
    snapshot.codeThemes.find((item) => item.id === snapshot.codeThemeId)
      ?.name ?? snapshot.codeThemeId;

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <Button
            aria-label={t("themeControls.triggerLabel")}
            data-testid="theme-settings-trigger"
            size="sm"
            type="button"
            variant="outline"
          />
        }
      >
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={PaintBoardIcon}
          strokeWidth={1.75}
        />
        <span className="hidden md:inline">
          {t("themeControls.buttonText")}
        </span>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80">
        <div className="flex flex-col gap-3.5 p-1.5">
          <PopoverHeader>
            <PopoverTitle>{t("themeControls.title")}</PopoverTitle>
            <PopoverDescription>
              {t("themeControls.description")}
            </PopoverDescription>
          </PopoverHeader>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>{t("themeControls.uiPackLabel")}</Label>
                {snapshot.hasTransientOverride ? (
                  <Badge variant="outline">
                    {t("themeControls.draftBadge")}
                  </Badge>
                ) : null}
              </div>
              <div className="flex flex-col gap-1">
                {allPacks.map((pack) => {
                  const isActive = snapshot.activePackId === pack.id;
                  return (
                    <Button
                      aria-pressed={isActive}
                      className="w-full justify-between"
                      data-testid={`theme-pack-option-${pack.id}`}
                      key={pack.id}
                      onClick={() => {
                        themeStore.setActivePack(pack.id);
                      }}
                      size="sm"
                      type="button"
                      variant={isActive ? "secondary" : "ghost"}
                    >
                      <span className="min-w-0 truncate">{pack.name}</span>
                      {isActive ? (
                        <HugeiconsIcon
                          aria-hidden="true"
                          className="text-primary size-4 shrink-0"
                          icon={CheckmarkCircle02Icon}
                          strokeWidth={2}
                        />
                      ) : null}
                    </Button>
                  );
                })}
              </div>
            </div>

            <Separator />

            <div className="flex flex-col gap-1.5">
              <Label>{t("themeControls.codeThemeLabel")}</Label>
              <Select
                onValueChange={(nextValue) => {
                  if (typeof nextValue === "string") {
                    themeStore.setCodeTheme(nextValue);
                  }
                }}
                value={snapshot.codeThemeId}
              >
                <SelectTrigger
                  aria-label={t("themeControls.codeThemeLabel")}
                  className="w-full"
                  data-testid="code-theme-select"
                >
                  <SelectValue>{activeCodeThemeName}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {snapshot.codeThemes.map((preset) => (
                      <SelectItem
                        data-testid={`code-theme-${preset.id}`}
                        key={preset.id}
                        value={preset.id}
                      >
                        {preset.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                {t("themeControls.codeThemeHint")}
              </p>
            </div>

            <Separator />

            <Button
              className="w-full justify-center"
              data-testid="open-theme-customizer"
              onClick={() => {
                setOpen(false);
                onOpenCustomizer();
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <HugeiconsIcon
                aria-hidden="true"
                data-icon="inline-start"
                icon={SlidersHorizontalIcon}
                strokeWidth={1.75}
              />
              {t("themeControls.customizeAction")}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
