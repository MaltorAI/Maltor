import {
  Activity01Icon,
  Add01Icon,
  MonitorIcon,
  Moon02Icon,
  Remove01Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Separator } from "@maltor/ui/components/ui/separator";
import { Switch } from "@maltor/ui/components/ui/switch";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@maltor/ui/components/ui/tabs";
import {
  CODE_FONT_SIZE_OPTIONS,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
  PROSE_FONT_SIZE_OPTIONS,
} from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import type { AccentPreset, ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import type { ReactNode } from "react";
import { useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { useFocusScope } from "@/hooks/use-focus-scope";
import type { SupportedLanguage } from "@/i18n";
import { setAppLanguage } from "@/i18n";
import { cn } from "@/lib/utils";

import {
  applyDesktopZoomFactor,
  DESKTOP_ZOOM_MAX,
  DESKTOP_ZOOM_MIN,
  DESKTOP_ZOOM_STEP,
  hasDesktopZoomBridge,
  readDesktopZoomFactor,
} from "../zoom";

export type SettingsTab = "appearance" | "typography" | "hosts";

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialTab?: SettingsTab;
  readonly hostsSlot: ReactNode;
  readonly onOpenDiagnostics: () => void;
}

const APPEARANCE_OPTIONS: readonly {
  readonly value: ThemePreference;
  readonly icon: typeof MonitorIcon;
}[] = [
  { value: "system", icon: MonitorIcon },
  { value: "light", icon: Sun03Icon },
  { value: "dark", icon: Moon02Icon },
];

const renderAccentSwatch = (
  preset: AccentPreset,
  resolvedTheme: "light" | "dark"
) => {
  if (preset.swatch === undefined) {
    return (
      <span
        aria-hidden="true"
        className="border-foreground/30 bg-primary size-3.5 shrink-0 rounded-full border"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="border-foreground/20 size-3.5 shrink-0 rounded-full border"
      style={{ backgroundColor: preset.swatch[resolvedTheme] }}
    />
  );
};

interface AppearanceTabContentProps {
  readonly zoomFactor: number;
  readonly onZoomChange: (factor: number) => void;
}

const AppearanceTabContent = ({
  zoomFactor,
  onZoomChange,
}: AppearanceTabContentProps) => {
  const { t } = useTranslation();
  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const allPacks = [...theme.builtinPacks, ...theme.customPacks];
  const showDesktopZoom = hasDesktopZoomBridge();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-foreground text-xs font-medium">
          {t("settings.appearanceMode")}
        </span>
        <div className="grid grid-cols-3 gap-2">
          {APPEARANCE_OPTIONS.map((option) => {
            const active = theme.theme === option.value;
            return (
              <Button
                aria-pressed={active}
                className="justify-center"
                data-testid={`settings-theme-${option.value}`}
                key={option.value}
                onClick={() => {
                  themeStore.setTheme(option.value);
                }}
                size="sm"
                type="button"
                variant={active ? "default" : "outline"}
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  icon={option.icon}
                  strokeWidth={1.75}
                />
                {t(`theme.${option.value}`)}
              </Button>
            );
          })}
        </div>
      </div>

      <Separator />

      <div className="flex flex-col gap-2">
        <span className="text-foreground text-xs font-medium">
          {t("settings.themePack")}
        </span>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {allPacks.map((pack) => {
            const active = theme.activePackId === pack.id;
            return (
              <Button
                aria-pressed={active}
                className="justify-start truncate"
                data-testid={`settings-pack-${pack.id}`}
                key={pack.id}
                onClick={() => {
                  themeStore.setActivePack(pack.id);
                }}
                size="sm"
                type="button"
                variant={active ? "secondary" : "outline"}
              >
                <span className="truncate">{pack.name}</span>
              </Button>
            );
          })}
        </div>
      </div>

      <Separator />

      <div className="flex flex-col gap-2">
        <span className="text-foreground text-xs font-medium">
          {t("settings.accentColor")}
        </span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {theme.accents.map((preset) => {
            const active = theme.accentId === preset.id;
            return (
              <Button
                aria-pressed={active}
                className={cn(
                  "justify-start gap-2",
                  active ? "border-foreground/30" : undefined
                )}
                data-accent-id={preset.id}
                data-testid={`settings-accent-${preset.id}`}
                key={preset.id}
                onClick={() => {
                  themeStore.setAccent(preset.id);
                }}
                size="sm"
                type="button"
                variant={active ? "secondary" : "outline"}
              >
                {renderAccentSwatch(preset, theme.resolvedTheme)}
                <span className="truncate">
                  {t(`settings.accents.${preset.id}`)}
                </span>
              </Button>
            );
          })}
        </div>
      </div>

      <Separator />

      <div className="flex flex-col gap-2">
        <span className="text-foreground text-xs font-medium">
          {t("settings.codeTheme")}
        </span>
        <div className="grid grid-cols-2 gap-2">
          {theme.codeThemes.map((pair) => {
            const active = theme.codeThemeId === pair.id;
            return (
              <Button
                aria-pressed={active}
                className="justify-start"
                data-testid={`settings-code-theme-${pair.id}`}
                key={pair.id}
                onClick={() => {
                  themeStore.setCodeTheme(pair.id);
                }}
                size="sm"
                type="button"
                variant={active ? "secondary" : "outline"}
              >
                {pair.name}
              </Button>
            );
          })}
        </div>
      </div>

      {showDesktopZoom ? (
        <>
          <Separator />
          <div
            className="flex items-center justify-between gap-3"
            data-testid="settings-zoom-controls"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-foreground text-xs font-medium">
                {t("settings.desktopZoom")}
              </span>
              <span className="text-muted-foreground text-xs">
                {t("settings.desktopZoomHint")}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                aria-label={t("settings.zoomOut")}
                data-testid="settings-zoom-out"
                disabled={zoomFactor <= DESKTOP_ZOOM_MIN}
                onClick={() => {
                  onZoomChange(
                    applyDesktopZoomFactor(zoomFactor - DESKTOP_ZOOM_STEP)
                  );
                }}
                size="icon-sm"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Remove01Icon}
                  strokeWidth={2}
                />
              </Button>
              <span
                className="text-foreground min-w-12 text-center font-mono text-xs tabular-nums"
                data-testid="settings-zoom-value"
              >
                {Math.round(zoomFactor * 100)}%
              </span>
              <Button
                aria-label={t("settings.zoomIn")}
                data-testid="settings-zoom-in"
                disabled={zoomFactor >= DESKTOP_ZOOM_MAX}
                onClick={() => {
                  onZoomChange(
                    applyDesktopZoomFactor(zoomFactor + DESKTOP_ZOOM_STEP)
                  );
                }}
                size="icon-sm"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Add01Icon}
                  strokeWidth={2}
                />
              </Button>
              <Button
                data-testid="settings-zoom-reset"
                onClick={() => {
                  onZoomChange(applyDesktopZoomFactor(1));
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                {t("settings.zoomReset")}
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};

const selectLanguage = (lang: SupportedLanguage): void => {
  // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
  setAppLanguage(lang);
};

const TypographyTabContent = () => {
  const { t, i18n } = useTranslation();
  const fonts = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const ligaturesId = useId();
  const activeLanguage: SupportedLanguage =
    i18n.language === "zh-CN" ? "zh-CN" : "en";

  const activeSansLabel =
    OFFICIAL_SANS_PRESETS.find(
      (preset) => preset.id === fonts.preferences.sansPresetId
    )?.name ?? fonts.preferences.sansPresetId;
  const activeMonoLabel =
    OFFICIAL_MONO_PRESETS.find(
      (preset) => preset.id === fonts.preferences.monoPresetId
    )?.name ?? fonts.preferences.monoPresetId;

  return (
    <div className="flex flex-col gap-4">
      <FieldGroup>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>{t("settings.sansFont")}</FieldLabel>
            <Select
              onValueChange={(value) => {
                if (typeof value === "string") {
                  fontStore.setSansPreset(value);
                }
              }}
              value={fonts.preferences.sansPresetId}
            >
              <SelectTrigger
                className="w-full"
                data-testid="settings-sans-font-trigger"
              >
                <SelectValue>{activeSansLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {OFFICIAL_SANS_PRESETS.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      {preset.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel>{t("settings.monoFont")}</FieldLabel>
            <Select
              onValueChange={(value) => {
                if (typeof value === "string") {
                  fontStore.setMonoPreset(value);
                }
              }}
              value={fonts.preferences.monoPresetId}
            >
              <SelectTrigger
                className="w-full"
                data-testid="settings-mono-font-trigger"
              >
                <SelectValue>{activeMonoLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {OFFICIAL_MONO_PRESETS.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      {preset.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>{t("settings.proseSize")}</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {PROSE_FONT_SIZE_OPTIONS.map((size) => {
                const active = fonts.preferences.proseFontSize === size;
                return (
                  <Button
                    aria-pressed={active}
                    className="tabular-nums"
                    key={size}
                    onClick={() => {
                      fontStore.setProseFontSize(size);
                    }}
                    size="sm"
                    type="button"
                    variant={active ? "default" : "outline"}
                  >
                    {size}px
                  </Button>
                );
              })}
            </div>
          </Field>

          <Field>
            <FieldLabel>{t("settings.codeSize")}</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {CODE_FONT_SIZE_OPTIONS.map((size) => {
                const active = fonts.preferences.codeFontSize === size;
                return (
                  <Button
                    aria-pressed={active}
                    className="tabular-nums"
                    key={size}
                    onClick={() => {
                      fontStore.setCodeFontSize(size);
                    }}
                    size="sm"
                    type="button"
                    variant={active ? "default" : "outline"}
                  >
                    {size}px
                  </Button>
                );
              })}
            </div>
          </Field>
        </div>

        <Field orientation="horizontal">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <FieldLabel htmlFor={ligaturesId}>
              {t("settings.codeLigatures")}
            </FieldLabel>
            <FieldDescription>
              {t("settings.codeLigaturesHint")}
            </FieldDescription>
          </div>
          <Switch
            checked={fonts.preferences.codeLigatures}
            data-testid="settings-code-ligatures"
            id={ligaturesId}
            onCheckedChange={(checked) => {
              fontStore.setCodeLigatures(checked);
            }}
          />
        </Field>
      </FieldGroup>

      <Separator />

      <div className="flex flex-col gap-2">
        <span className="text-foreground text-xs font-medium">
          {t("app.language")}
        </span>
        <div className="grid grid-cols-2 gap-2">
          <Button
            aria-pressed={activeLanguage === "en"}
            data-testid="settings-lang-en"
            onClick={() => {
              selectLanguage("en");
            }}
            size="sm"
            type="button"
            variant={activeLanguage === "en" ? "default" : "outline"}
          >
            English (EN)
          </Button>
          <Button
            aria-pressed={activeLanguage === "zh-CN"}
            data-testid="settings-lang-zh-CN"
            onClick={() => {
              selectLanguage("zh-CN");
            }}
            size="sm"
            type="button"
            variant={activeLanguage === "zh-CN" ? "default" : "outline"}
          >
            简体中文
          </Button>
        </div>
      </div>
    </div>
  );
};

/** Global Maltor Settings modal covering appearance, typography/language, desktop zoom, and hosts. */
export const SettingsDialog = ({
  open,
  onOpenChange,
  initialTab = "appearance",
  hostsSlot,
  onOpenDiagnostics,
}: SettingsDialogProps) => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [zoomFactor, setZoomFactor] = useState<number>(() =>
    readDesktopZoomFactor()
  );

  useFocusScope("dialog-drawer", open);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setActiveTab(initialTab);
      setZoomFactor(readDesktopZoomFactor());
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent
        className="max-h-[85dvh] overflow-y-auto sm:max-w-lg"
        data-testid="settings-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <Tabs
          onValueChange={(value: unknown) => {
            if (
              value === "appearance" ||
              value === "typography" ||
              value === "hosts"
            ) {
              setActiveTab(value);
            }
          }}
          value={activeTab}
        >
          <TabsList className="w-full">
            <TabsTrigger
              data-testid="settings-tab-appearance"
              value="appearance"
            >
              {t("settings.tabs.appearance")}
            </TabsTrigger>
            <TabsTrigger
              data-testid="settings-tab-typography"
              value="typography"
            >
              {t("settings.tabs.typography")}
            </TabsTrigger>
            <TabsTrigger data-testid="settings-tab-hosts" value="hosts">
              {t("settings.tabs.hosts")}
            </TabsTrigger>
          </TabsList>

          <TabsContent className="pt-3" value="appearance">
            <AppearanceTabContent
              onZoomChange={setZoomFactor}
              zoomFactor={zoomFactor}
            />
          </TabsContent>

          <TabsContent className="pt-3" value="typography">
            <TypographyTabContent />
          </TabsContent>

          <TabsContent className="pt-3" value="hosts">
            <div className="flex flex-col gap-3">
              {hostsSlot}
              <Separator />
              <Button
                data-testid="settings-open-diagnostics"
                onClick={() => {
                  onOpenChange(false);
                  onOpenDiagnostics();
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  icon={Activity01Icon}
                  strokeWidth={1.75}
                />
                {t("settings.openDiagnostics")}
              </Button>
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <DialogClose
            render={<Button size="sm" type="button" variant="ghost" />}
          >
            {t("hostSwitcherDialog.close")}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
