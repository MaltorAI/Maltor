import {
  Add01Icon,
  Cancel01Icon,
  KeyboardIcon,
  PaintBoardIcon,
  Remove01Icon,
  ServerStack01Icon,
  TextFontIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { DesktopLoginItemState } from "@maltor/contract";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import { Input } from "@maltor/ui/components/ui/input";
import { Kbd } from "@maltor/ui/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Switch } from "@maltor/ui/components/ui/switch";
import { toast } from "@maltor/ui/components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import {
  CODE_FONT_SIZE_OPTIONS,
  OFFICIAL_MONO_PRESETS,
  OFFICIAL_SANS_PRESETS,
  PROSE_FONT_SIZE_OPTIONS,
} from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import type { ThemePreference } from "@maltor/ui/theme";
import { themeStore } from "@maltor/ui/theme";
import type { KeyboardEvent, ReactNode } from "react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

import { useFocusScope } from "@/hooks/use-focus-scope";
import type { SupportedLanguage } from "@/i18n";
import { setAppLanguage } from "@/i18n";
import { isMacPlatform } from "@/lib/platform";
import type { AppShortcutId } from "@/lib/shortcuts";
import { formatAppShortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

import {
  applyDesktopZoomFactor,
  DESKTOP_ZOOM_MAX,
  DESKTOP_ZOOM_MIN,
  DESKTOP_ZOOM_STEP,
  getDesktopZoomSnapshot,
  hasDesktopZoomBridge,
  subscribeDesktopZoom,
} from "../zoom";

export type SettingsTab = "appearance" | "typography" | "hosts" | "keybindings";

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialTab?: SettingsTab;
  readonly hostsSlot: ReactNode;
}

interface SettingsCategoryDef {
  readonly id: SettingsTab;
  readonly icon: typeof PaintBoardIcon;
  readonly keywords: readonly string[];
}

const CATEGORIES: readonly SettingsCategoryDef[] = [
  {
    id: "appearance",
    icon: PaintBoardIcon,
    keywords: [
      "appearance",
      "theme",
      "dark",
      "light",
      "color",
      "shiki",
      "zoom",
      "launch",
      "login",
      "startup",
      "language",
      "外观",
      "主题",
      "缩放",
      "开机",
      "自启",
      "语言",
    ],
  },
  {
    id: "typography",
    icon: TextFontIcon,
    keywords: [
      "typography",
      "font",
      "sans",
      "mono",
      "size",
      "ligatures",
      "字体",
      "字号",
      "连字",
    ],
  },
  {
    id: "hosts",
    icon: ServerStack01Icon,
    keywords: [
      "hosts",
      "daemon",
      "maltord",
      "connection",
      "rpc",
      "echo",
      "主机",
      "连接",
    ],
  },
  {
    id: "keybindings",
    icon: KeyboardIcon,
    keywords: [
      "keybindings",
      "shortcuts",
      "keyboard",
      "hotkeys",
      "快捷键",
      "键盘",
    ],
  },
];

const SHORTCUT_ORDER: readonly AppShortcutId[] = [
  "openSettings",
  "toggleSidebar",
  "toggleInspect",
  "toggleTerminal",
  "swapPanes",
];

interface SettingsRowProps {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
  readonly testId?: string;
}

const SettingsRow = ({
  title,
  description,
  children,
  testId,
}: SettingsRowProps) => (
  <div
    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
    data-testid={testId}
  >
    <div className="min-w-0 flex-1 pr-2">
      <div className="text-foreground text-sm font-medium">{title}</div>
      <div className="text-muted-foreground mt-0.5 text-xs">{description}</div>
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
      {children}
    </div>
  </div>
);

const selectLanguage = (lang: SupportedLanguage): void => {
  // oxlint-disable-next-line typescript/no-floating-promises -- Synchronous in-memory i18next switch.
  setAppLanguage(lang);
};

const DesktopZoomControls = () => {
  const { t } = useTranslation();
  const zoomFactor = useSyncExternalStore(
    subscribeDesktopZoom,
    getDesktopZoomSnapshot
  );

  return (
    <SettingsRow
      description={t("settings.desktopZoomHint")}
      testId="settings-zoom-controls"
      title={t("settings.desktopZoom")}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={t("settings.zoomOut")}
              data-testid="settings-zoom-out"
              disabled={zoomFactor <= DESKTOP_ZOOM_MIN}
              onClick={() => {
                applyDesktopZoomFactor(zoomFactor - DESKTOP_ZOOM_STEP);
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
          }
        />
        <TooltipContent>{t("settings.zoomOut")}</TooltipContent>
      </Tooltip>
      <span
        className="text-foreground min-w-11 text-center font-mono text-xs tabular-nums"
        data-testid="settings-zoom-value"
      >
        {Math.round(zoomFactor * 100)}%
      </span>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={t("settings.zoomIn")}
              data-testid="settings-zoom-in"
              disabled={zoomFactor >= DESKTOP_ZOOM_MAX}
              onClick={() => {
                applyDesktopZoomFactor(zoomFactor + DESKTOP_ZOOM_STEP);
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
          }
        />
        <TooltipContent>{t("settings.zoomIn")}</TooltipContent>
      </Tooltip>
      <Button
        data-testid="settings-zoom-reset"
        onClick={() => {
          applyDesktopZoomFactor(1);
        }}
        size="xs"
        type="button"
        variant="ghost"
      >
        {t("settings.zoomReset")}
      </Button>
    </SettingsRow>
  );
};

const DesktopLoginItemRow = () => {
  const { t } = useTranslation();
  const switchId = useId();
  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  const [loginItem, setLoginItem] = useState<DesktopLoginItemState | null>(
    null
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    if (bridge === undefined) {
      return () => {
        mountedRef.current = false;
      };
    }
    let cancelled = false;
    const loadLoginItem = async () => {
      try {
        const nextState = await bridge.getLoginItemSettings();
        if (!cancelled) {
          setLoginItem(nextState);
        }
      } catch {
        // Hide the toggle on query failure instead of showing a broken control.
        if (!cancelled) {
          setLoginItem(null);
        }
      }
    };
    void loadLoginItem();
    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, []);

  if (loginItem === null || !loginItem.supported) {
    return null;
  }

  const handleCheckedChange = (next: boolean) => {
    const bridge = globalThis.window?.__MALTOR_DESKTOP__;
    // Synchronous guard blocks rapid double-toggles before batched isSaving disables the switch.
    if (bridge === undefined || savingRef.current) {
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    const saveLoginItem = async () => {
      try {
        const updated = await bridge.setLoginItemSettings(next);
        savingRef.current = false;
        if (mountedRef.current) {
          setLoginItem(updated);
          setIsSaving(false);
        }
      } catch (error: unknown) {
        savingRef.current = false;
        if (mountedRef.current) {
          setIsSaving(false);
        }
        const detail = error instanceof Error ? error.message : String(error);
        toast.add({
          title: t("settings.launchAtLogin.error"),
          description: detail,
          type: "error",
        });
      }
    };
    void saveLoginItem();
  };

  return (
    <SettingsRow
      description={t("settings.launchAtLogin.description")}
      testId="settings-launch-at-login"
      title={t("settings.launchAtLogin.title")}
    >
      <Switch
        aria-label={t("settings.launchAtLogin.ariaLabel")}
        checked={loginItem.openAtLogin}
        data-testid="settings-launch-at-login-switch"
        disabled={isSaving}
        id={switchId}
        onCheckedChange={handleCheckedChange}
      />
    </SettingsRow>
  );
};

const AppearanceSection = () => {
  const { t, i18n } = useTranslation();
  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const allPacks = [...theme.builtinPacks, ...theme.customPacks];
  const activePackName =
    allPacks.find((pack) => pack.id === theme.activePackId)?.name ??
    theme.activePackId;
  const activeCodeThemeName =
    theme.codeThemes.find((pair) => pair.id === theme.codeThemeId)?.name ??
    theme.codeThemeId;
  const activeLanguage: SupportedLanguage =
    i18n.language === "zh-CN" ? "zh-CN" : "en";

  return (
    <div className="divide-border flex flex-col divide-y">
      <SettingsRow
        description={t("settings.appearanceModeHint")}
        title={t("settings.appearanceMode")}
      >
        <SegmentedControl<ThemePreference>
          ariaLabel={t("settings.appearanceMode")}
          layoutId="settings-appearance-mode"
          onValueChange={(next) => {
            themeStore.setTheme(next);
          }}
          options={[
            {
              value: "light",
              label: t("theme.light"),
              testId: "settings-theme-light",
            },
            {
              value: "dark",
              label: t("theme.dark"),
              testId: "settings-theme-dark",
            },
            {
              value: "system",
              label: t("theme.system"),
              testId: "settings-theme-system",
            },
          ]}
          value={theme.theme}
        />
      </SettingsRow>

      <SettingsRow
        description={t("settings.themePackHint")}
        title={t("settings.themePack")}
      >
        <Select
          onValueChange={(value) => {
            if (typeof value === "string") {
              themeStore.setActivePack(value);
            }
          }}
          value={theme.activePackId}
        >
          <SelectTrigger
            className="w-48"
            data-testid="settings-theme-pack-trigger"
          >
            <SelectValue>{activePackName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {allPacks.map((pack) => (
                <SelectItem
                  data-testid={`settings-pack-${pack.id}`}
                  key={pack.id}
                  value={pack.id}
                >
                  {pack.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingsRow>

      <SettingsRow
        description={t("settings.codeThemeHint")}
        title={t("settings.codeTheme")}
      >
        <Select
          onValueChange={(value) => {
            if (typeof value === "string") {
              themeStore.setCodeTheme(value);
            }
          }}
          value={theme.codeThemeId}
        >
          <SelectTrigger
            className="w-48"
            data-testid="settings-code-theme-trigger"
          >
            <SelectValue>{activeCodeThemeName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {theme.codeThemes.map((pair) => (
                <SelectItem
                  data-testid={`settings-code-theme-${pair.id}`}
                  key={pair.id}
                  value={pair.id}
                >
                  {pair.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingsRow>

      {hasDesktopZoomBridge() ? (
        <>
          <DesktopZoomControls />
          <DesktopLoginItemRow />
        </>
      ) : null}

      <SettingsRow
        description={t("app.languageHint")}
        title={t("app.language")}
      >
        <SegmentedControl<SupportedLanguage>
          ariaLabel={t("app.language")}
          layoutId="settings-ui-language"
          onValueChange={selectLanguage}
          options={[
            {
              value: "en",
              label: "English",
              testId: "settings-lang-en",
            },
            {
              value: "zh-CN",
              label: "简体中文",
              testId: "settings-lang-zh-CN",
            },
          ]}
          value={activeLanguage}
        />
      </SettingsRow>
    </div>
  );
};

const TypographySection = () => {
  const { t } = useTranslation();
  const fonts = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );
  const ligaturesId = useId();

  const activeSansLabel =
    OFFICIAL_SANS_PRESETS.find(
      (preset) => preset.id === fonts.preferences.sansPresetId
    )?.name ?? fonts.preferences.sansPresetId;
  const activeMonoLabel =
    OFFICIAL_MONO_PRESETS.find(
      (preset) => preset.id === fonts.preferences.monoPresetId
    )?.name ?? fonts.preferences.monoPresetId;

  return (
    <div className="divide-border flex flex-col divide-y">
      <SettingsRow
        description={t("settings.sansFontHint")}
        title={t("settings.sansFont")}
      >
        <Select
          onValueChange={(value) => {
            if (typeof value === "string") {
              fontStore.setSansPreset(value);
            }
          }}
          value={fonts.preferences.sansPresetId}
        >
          <SelectTrigger
            className="w-44"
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
      </SettingsRow>

      <SettingsRow
        description={t("settings.monoFontHint")}
        title={t("settings.monoFont")}
      >
        <Select
          onValueChange={(value) => {
            if (typeof value === "string") {
              fontStore.setMonoPreset(value);
            }
          }}
          value={fonts.preferences.monoPresetId}
        >
          <SelectTrigger
            className="w-44"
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
      </SettingsRow>

      <SettingsRow
        description={t("settings.proseSizeHint")}
        title={t("settings.proseSize")}
      >
        <SegmentedControl
          ariaLabel={t("settings.proseSize")}
          layoutId="settings-prose-size"
          onValueChange={(raw) => {
            const parsed = Number(raw);
            const matched = PROSE_FONT_SIZE_OPTIONS.find((s) => s === parsed);
            if (matched !== undefined) {
              fontStore.setProseFontSize(matched);
            }
          }}
          options={PROSE_FONT_SIZE_OPTIONS.map((size) => ({
            value: String(size),
            label: `${size}px`,
          }))}
          value={String(fonts.preferences.proseFontSize)}
        />
      </SettingsRow>

      <SettingsRow
        description={t("settings.codeSizeHint")}
        title={t("settings.codeSize")}
      >
        <SegmentedControl
          ariaLabel={t("settings.codeSize")}
          layoutId="settings-code-size"
          onValueChange={(raw) => {
            const parsed = Number(raw);
            const matched = CODE_FONT_SIZE_OPTIONS.find((s) => s === parsed);
            if (matched !== undefined) {
              fontStore.setCodeFontSize(matched);
            }
          }}
          options={CODE_FONT_SIZE_OPTIONS.map((size) => ({
            value: String(size),
            label: `${size}px`,
          }))}
          value={String(fonts.preferences.codeFontSize)}
        />
      </SettingsRow>

      <SettingsRow
        description={t("settings.codeLigaturesHint")}
        title={t("settings.codeLigatures")}
      >
        <Switch
          aria-label={t("settings.codeLigatures")}
          checked={fonts.preferences.codeLigatures}
          data-testid="settings-code-ligatures"
          id={ligaturesId}
          onCheckedChange={(checked) => {
            fontStore.setCodeLigatures(checked);
          }}
        />
      </SettingsRow>
    </div>
  );
};

const KeybindingsSection = () => {
  const { t } = useTranslation();
  const isMacDesktop = isMacPlatform(
    globalThis.window?.__MALTOR_DESKTOP__?.platform
  );

  return (
    <div className="divide-border/50 flex flex-col divide-y">
      {SHORTCUT_ORDER.map((id) => (
        <div
          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
          key={id}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-foreground truncate text-sm">
              {t(`settings.shortcuts.${id}`)}
            </span>
            <Badge variant="secondary">
              {isMacDesktop
                ? t("settings.shortcuts.ownerNativeMenu")
                : t("settings.shortcuts.ownerWorkspace")}
            </Badge>
          </div>
          <Kbd>{formatAppShortcut(id)}</Kbd>
        </div>
      ))}
    </div>
  );
};

interface CategoryNavProps {
  readonly activeTab: SettingsTab;
  readonly visibleCategories: readonly SettingsCategoryDef[];
  readonly onSelectTab: (tab: SettingsTab) => void;
}

const CategoryNav = ({
  activeTab,
  visibleCategories,
  onSelectTab,
}: CategoryNavProps) => {
  const { t } = useTranslation();
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleRovingKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    const count = visibleCategories.length;
    if (count === 0) {
      return;
    }
    let nextIndex = -1;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex >= 0) {
      event.preventDefault();
      const nextCategory = visibleCategories[nextIndex];
      if (nextCategory !== undefined) {
        onSelectTab(nextCategory.id);
        itemRefs.current[nextIndex]?.focus();
      }
    }
  };

  if (visibleCategories.length === 0) {
    return (
      <p className="text-muted-foreground px-2 py-3 text-xs">
        {t("settings.noResults")}
      </p>
    );
  }

  return (
    <nav
      aria-label={t("settings.title")}
      className="flex flex-row gap-1 overflow-x-auto overscroll-x-contain sm:flex-col sm:gap-0.5 sm:overflow-x-visible"
    >
      {visibleCategories.map((category, index) => {
        const isActive = category.id === activeTab;
        return (
          <button
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
              isActive
                ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                : "text-sidebar-foreground/80 hover:bg-sidebar-accent/55 hover:text-sidebar-foreground"
            )}
            data-testid={`settings-tab-${category.id}`}
            key={category.id}
            onClick={() => {
              onSelectTab(category.id);
            }}
            onKeyDown={(event) => {
              handleRovingKeyDown(event, index);
            }}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            tabIndex={isActive ? 0 : -1}
            type="button"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0",
                isActive ? "text-foreground" : "text-muted-foreground"
              )}
              icon={category.icon}
              strokeWidth={1.75}
            />
            <span className="truncate">
              {t(`settings.tabs.${category.id}`)}
            </span>
          </button>
        );
      })}
    </nav>
  );
};

/** Left-right two-column desktop Settings modal with category search and roving keyboard navigation. */
export const SettingsDialog = ({
  open,
  onOpenChange,
  initialTab = "appearance",
  hostsSlot,
}: SettingsDialogProps) => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [filterQuery, setFilterQuery] = useState("");
  const [prevOpen, setPrevOpen] = useState(open);
  const searchInputRef = useRef<HTMLInputElement>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setActiveTab(initialTab);
      setFilterQuery("");
    }
  }

  // Re-assert dialog focus when reopened rapidly during Base UI's exit transition
  // so no outside sidebar button retains focus when the user dismisses via Escape.
  useEffect(() => {
    if (!open) {
      return () => {
        // No pending focus frame while Settings is closed.
      };
    }
    const rafId = globalThis.requestAnimationFrame(() => {
      const input = searchInputRef.current;
      if (input !== null && document.activeElement !== input) {
        input.focus({ preventScroll: true });
      }
    });
    return () => {
      globalThis.cancelAnimationFrame(rafId);
    };
  }, [open]);

  useFocusScope("dialog-drawer", open);

  const normalizedQuery = filterQuery.trim().toLowerCase();
  const visibleCategories =
    normalizedQuery.length === 0
      ? CATEGORIES
      : CATEGORIES.filter((category) => {
          const translatedLabel = t(
            `settings.tabs.${category.id}`
          ).toLowerCase();
          return (
            translatedLabel.includes(normalizedQuery) ||
            category.keywords.some((kw) => kw.includes(normalizedQuery))
          );
        });

  const effectiveTab = visibleCategories.some((cat) => cat.id === activeTab)
    ? activeTab
    : (visibleCategories[0]?.id ?? activeTab);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="flex max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-[760px] flex-col gap-0 overflow-hidden p-0 sm:h-[540px] sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:max-w-[760px] sm:flex-row"
        data-testid="settings-dialog"
        finalFocus={false}
        initialFocus={searchInputRef}
        showCloseButton={false}
      >
        <aside className="bg-sidebar border-border/50 flex shrink-0 flex-col gap-2 border-b p-3 sm:w-[204px] sm:border-r sm:border-b-0">
          <div className="flex items-center justify-between gap-2 px-1.5 pt-0.5">
            <DialogTitle className="text-sidebar-foreground text-sm font-semibold">
              {t("settings.title")}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t("settings.description")}
            </DialogDescription>
            <DialogClose
              render={
                <Button
                  aria-label={t("settings.close")}
                  className="text-muted-foreground hover:text-foreground sm:hidden"
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                />
              }
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={Cancel01Icon}
                strokeWidth={1.75}
              />
            </DialogClose>
          </div>

          <Input
            aria-label={t("settings.searchPlaceholder")}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className="bg-background/85 px-2.5 text-xs"
            data-testid="settings-search-input"
            onChange={(event) => {
              setFilterQuery(event.target.value);
            }}
            placeholder={t("settings.searchPlaceholder")}
            ref={searchInputRef}
            spellCheck={false}
            type="search"
            value={filterQuery}
          />

          <CategoryNav
            activeTab={effectiveTab}
            onSelectTab={setActiveTab}
            visibleCategories={visibleCategories}
          />
        </aside>

        <div className="bg-background flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="border-border/50 flex shrink-0 items-start justify-between gap-3 border-b px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <h2 className="text-foreground truncate text-sm font-semibold">
                {t(`settings.tabs.${effectiveTab}`)}
              </h2>
              <p className="text-muted-foreground mt-0.5 text-xs">
                {t(`settings.sectionDescriptions.${effectiveTab}`)}
              </p>
            </div>
            <DialogClose
              render={
                <Button
                  aria-label={t("settings.close")}
                  className="text-muted-foreground hover:text-foreground hidden sm:inline-flex"
                  data-testid="settings-close-button"
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                />
              }
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={Cancel01Icon}
                strokeWidth={1.75}
              />
            </DialogClose>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
            {effectiveTab === "appearance" ? <AppearanceSection /> : null}
            {effectiveTab === "typography" ? <TypographySection /> : null}
            {effectiveTab === "hosts" ? hostsSlot : null}
            {effectiveTab === "keybindings" ? <KeybindingsSection /> : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
