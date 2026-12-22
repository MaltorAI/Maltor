import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  ComputerTerminal01Icon,
  File01Icon,
  Folder01Icon,
  Home01Icon,
  InboxIcon,
  Layers01Icon,
  MoreHorizontalIcon,
  PanelRightIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Switch } from "@maltor/ui/components/ui/switch";
import type {
  ShellBreakpoint,
  ShellPlatform,
} from "@maltor/ui/layouts/app-shell";
import { AppShell } from "@maltor/ui/layouts/app-shell";
import {
  SidebarBranch,
  SidebarChildItem,
  SidebarGroup,
  SidebarItem,
  SidebarRail,
} from "@maltor/ui/layouts/sidebar-rail";
import type { WorkspaceSideState } from "@maltor/ui/layouts/workspace-panes";
import { WorkspacePanes } from "@maltor/ui/layouts/workspace-panes";
import { cn } from "cn";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, SpecTable } from "../../doc/section";
import { ViewportSandbox } from "../../preview/sandbox";
import { navigateTo } from "../../routing/navigation";
import type { PreviewQueryState } from "../../routing/query";
import { serializePreviewQuery } from "../../routing/query";

type AppShellScenarioState =
  | "default"
  | "settings-modal"
  | "collapsed"
  | "immersive";

type SettingsCategoryId = "appearance" | "workspace" | "shortcuts" | "network";

const APP_SHELL_STATES: readonly AppShellScenarioState[] = [
  "default",
  "settings-modal",
  "collapsed",
  "immersive",
];

const APP_SHELL_PLATFORMS: readonly ShellPlatform[] = [
  "mac-desktop",
  "win-linux-desktop",
  "web",
];

const SETTINGS_CATEGORIES: readonly {
  readonly id: SettingsCategoryId;
  readonly labelKey:
    | "appShellSpecimen.settingsModal.catAppearance"
    | "appShellSpecimen.settingsModal.catWorkspace"
    | "appShellSpecimen.settingsModal.catShortcuts"
    | "appShellSpecimen.settingsModal.catNetwork";
}[] = [
  {
    id: "appearance",
    labelKey: "appShellSpecimen.settingsModal.catAppearance",
  },
  { id: "workspace", labelKey: "appShellSpecimen.settingsModal.catWorkspace" },
  { id: "shortcuts", labelKey: "appShellSpecimen.settingsModal.catShortcuts" },
  { id: "network", labelKey: "appShellSpecimen.settingsModal.catNetwork" },
];

const STATE_LABEL_KEYS: Record<
  AppShellScenarioState,
  | "appShellDoc.states.default"
  | "appShellDoc.states.settingsModal"
  | "appShellDoc.states.collapsed"
  | "appShellDoc.states.immersive"
> = {
  default: "appShellDoc.states.default",
  "settings-modal": "appShellDoc.states.settingsModal",
  collapsed: "appShellDoc.states.collapsed",
  immersive: "appShellDoc.states.immersive",
};

const PLATFORM_LABEL_KEYS: Record<
  ShellPlatform,
  | "appShellDoc.platforms.macDesktop"
  | "appShellDoc.platforms.winLinuxDesktop"
  | "appShellDoc.platforms.web"
> = {
  "mac-desktop": "appShellDoc.platforms.macDesktop",
  "win-linux-desktop": "appShellDoc.platforms.winLinuxDesktop",
  web: "appShellDoc.platforms.web",
};

const isAppShellScenarioState = (
  value: string | null | undefined
): value is AppShellScenarioState =>
  value === "default" ||
  value === "settings-modal" ||
  value === "collapsed" ||
  value === "immersive";

const isShellPlatform = (
  value: string | null | undefined
): value is ShellPlatform =>
  value === "mac-desktop" || value === "win-linux-desktop" || value === "web";

interface MountTracker {
  readonly getSnapshot: () => number;
  readonly increment: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const createMountTracker = (): MountTracker => {
  let count = 0;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => count,
    increment: () => {
      count += 1;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

interface WorkspacePersistenceProbeProps {
  readonly breakMode: boolean;
  readonly mountTracker: MountTracker;
}

const WorkspacePersistenceProbe = ({
  breakMode,
  mountTracker,
}: WorkspacePersistenceProbeProps) => {
  const { t } = useTranslation();
  const draftId = useId();
  const countedRef = useRef(false);
  const recordedMounts = useSyncExternalStore(
    mountTracker.subscribe,
    mountTracker.getSnapshot,
    mountTracker.getSnapshot
  );
  const mountNumber = Math.max(1, recordedMounts);

  useEffect(() => {
    if (countedRef.current) {
      return;
    }
    countedRef.current = true;
    mountTracker.increment();
  }, [mountTracker]);

  return (
    <div className="border-hairline bg-muted/30 flex flex-col gap-2.5 rounded-xl border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={draftId}>{t("appShellSpecimen.draftLabel")}</Label>
        <Badge
          data-testid="app-shell-workspace-mount"
          variant={mountNumber === 1 ? "secondary" : "destructive"}
        >
          <span className="font-mono tabular-nums">
            {t("appShellSpecimen.mountBadge", { count: mountNumber })}
          </span>
        </Badge>
      </div>
      <textarea
        className="border-hairline bg-background text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 min-h-22 w-full resize-y rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-3 sm:text-sm"
        data-testid="app-shell-workspace-draft"
        defaultValue={
          breakMode
            ? `${t("appShellSpecimen.draftDefault")} — 0123456789-overflow-guard-verification-segment-without-breaks`
            : t("appShellSpecimen.draftDefault")
        }
        id={draftId}
        placeholder={t("appShellSpecimen.draftPlaceholder")}
      />
      <p className="text-muted-foreground text-xs leading-relaxed">
        {t("appShellSpecimen.persistenceHint")}
      </p>
    </div>
  );
};

interface AppShellSidebarSpecimenProps {
  readonly activeItem: string;
  readonly breakMode: boolean;
  readonly onOpenSettings: () => void;
  readonly onSelectItem: (id: string) => void;
}

const AppShellSidebarSpecimen = ({
  activeItem,
  breakMode,
  onOpenSettings,
  onSelectItem,
}: AppShellSidebarSpecimenProps) => {
  const { t } = useTranslation();
  const [branchExpanded, setBranchExpanded] = useState(true);
  const sidebarItemCount = breakMode ? 22 : 8;
  const sidebarItems = Array.from({ length: sidebarItemCount }, (_, index) => {
    const num = index + 1;
    const base = `${t("appShellSpecimen.sidebarItemPrefix")} ${num}`;
    return {
      id: `item-${num}`,
      label: breakMode
        ? `${base} — extended-unbroken-label-token-for-truncation-check-${num}`
        : base,
    };
  });

  return (
    <SidebarRail
      bottom={
        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <Button
            data-testid="sidebar-open-settings"
            onClick={onOpenSettings}
            size="sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={Settings01Icon}
              strokeWidth={1.75}
            />
            {t("appShellSpecimen.settingsButtonLabel")}
          </Button>
          <Badge variant="outline">
            {t("appShellSpecimen.hostStatusPlaceholder")}
          </Badge>
        </div>
      }
      top={
        <SidebarGroup label={t("appShellSpecimen.sidebarQuickGroup")}>
          <SidebarItem
            active={activeItem === "quick-home"}
            icon={
              <HugeiconsIcon
                aria-hidden="true"
                className="size-4"
                icon={Home01Icon}
                strokeWidth={1.75}
              />
            }
            onClick={() => {
              onSelectItem("quick-home");
            }}
          >
            {t("appShellSpecimen.sidebarQuickHome")}
          </SidebarItem>
          <SidebarItem
            active={activeItem === "quick-inbox"}
            icon={
              <HugeiconsIcon
                aria-hidden="true"
                className="size-4"
                icon={InboxIcon}
                strokeWidth={1.75}
              />
            }
            onClick={() => {
              onSelectItem("quick-inbox");
            }}
          >
            {t("appShellSpecimen.sidebarQuickInbox")}
          </SidebarItem>
        </SidebarGroup>
      }
    >
      <SidebarGroup label={t("appShellSpecimen.sidebarItemsGroup")}>
        {sidebarItems.map((item, idx) => (
          <div className="flex flex-col gap-0.5" key={item.id}>
            <SidebarItem
              active={activeItem === item.id}
              aria-expanded={idx === 1 ? branchExpanded : undefined}
              badge={
                idx === 1 && !branchExpanded ? (
                  <Badge variant="secondary">+2</Badge>
                ) : null
              }
              icon={
                <HugeiconsIcon
                  aria-hidden="true"
                  className="size-4"
                  icon={idx === 1 ? Folder01Icon : File01Icon}
                  strokeWidth={1.75}
                />
              }
              onClick={() => {
                onSelectItem(item.id);
                if (idx === 1) {
                  setBranchExpanded((prev) => !prev);
                }
              }}
              trailing={
                idx === 1 ? (
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="size-3.5"
                    icon={branchExpanded ? ArrowDown01Icon : ArrowRight01Icon}
                    strokeWidth={1.75}
                  />
                ) : undefined
              }
              trailingAction={
                idx === 0 ? (
                  <Button
                    aria-label={t("appShellSpecimen.sidebarMoreAction")}
                    onClick={onOpenSettings}
                    size="icon-xs"
                    type="button"
                    variant="ghost"
                  >
                    <HugeiconsIcon
                      aria-hidden="true"
                      icon={MoreHorizontalIcon}
                      strokeWidth={1.75}
                    />
                  </Button>
                ) : undefined
              }
            >
              {item.label}
            </SidebarItem>

            {idx === 1 && branchExpanded ? (
              <SidebarBranch>
                <SidebarChildItem
                  active={activeItem === "child-1"}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={File01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  onClick={() => {
                    onSelectItem("child-1");
                  }}
                >
                  {t("appShellSpecimen.sidebarChildPrefix")} A
                </SidebarChildItem>
                <SidebarChildItem
                  active={activeItem === "child-2"}
                  icon={
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4"
                      icon={File01Icon}
                      strokeWidth={1.75}
                    />
                  }
                  isLast
                  onClick={() => {
                    onSelectItem("child-2");
                  }}
                >
                  {t("appShellSpecimen.sidebarChildPrefix")} B
                </SidebarChildItem>
              </SidebarBranch>
            ) : null}
          </div>
        ))}
        <SidebarItem
          href="#app-shell-link"
          icon={
            <HugeiconsIcon
              aria-hidden="true"
              className="size-4"
              icon={Layers01Icon}
              strokeWidth={1.75}
            />
          }
          onClick={(event) => {
            event.preventDefault();
            onSelectItem("link-item");
          }}
        >
          {t("appShellSpecimen.sidebarLinkItem")}
        </SidebarItem>
      </SidebarGroup>
    </SidebarRail>
  );
};

interface GlobalSettingsModalSpecimenProps {
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
}

const GlobalSettingsModalSpecimen = ({
  onOpenChange,
  open,
}: GlobalSettingsModalSpecimenProps) => {
  const { t } = useTranslation();
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategoryId>("appearance");
  const [prefSwitchA, setPrefSwitchA] = useState(true);
  const [prefSwitchB, setPrefSwitchB] = useState(false);
  const [prefDensity, setPrefDensity] = useState<"standard" | "compact">(
    "standard"
  );
  const prefSwitchAId = useId();
  const prefSwitchBId = useId();

  const activeCategoryLabelKey =
    SETTINGS_CATEGORIES.find((cat) => cat.id === activeCategory)?.labelKey ??
    "appShellSpecimen.settingsModal.catAppearance";

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="flex max-h-140 flex-col gap-4 overflow-hidden sm:max-w-2xl"
        data-testid="global-settings-modal"
      >
        <DialogHeader>
          <DialogTitle>{t("appShellSpecimen.settingsModal.title")}</DialogTitle>
          <DialogDescription>
            {t("appShellSpecimen.settingsModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="border-hairline grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-xl border sm:grid-cols-[180px_minmax(0,1fr)]">
          <nav
            aria-label={t("appShellSpecimen.settingsModal.categoriesLabel")}
            className="border-hairline bg-muted/40 flex flex-row gap-1 overflow-x-auto border-b p-2 sm:flex-col sm:overflow-x-visible sm:border-r sm:border-b-0"
          >
            {SETTINGS_CATEGORIES.map((category) => (
              <Button
                className="justify-start"
                key={category.id}
                onClick={() => {
                  setActiveCategory(category.id);
                }}
                size="sm"
                type="button"
                variant={activeCategory === category.id ? "secondary" : "ghost"}
              >
                {t(category.labelKey)}
              </Button>
            ))}
          </nav>

          <div className="shell-safe-bottom flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
            <div className="flex flex-col gap-1">
              <h3 className="text-foreground text-sm font-semibold">
                {t(activeCategoryLabelKey)}
              </h3>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {t("appShellSpecimen.settingsModal.placeholderPrefDesc")}
              </p>
            </div>

            <div className="border-hairline flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={prefSwitchAId}>
                  {t("appShellSpecimen.settingsModal.placeholderSwitchA")}
                </Label>
                <Switch
                  checked={prefSwitchA}
                  id={prefSwitchAId}
                  onCheckedChange={setPrefSwitchA}
                  size="sm"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={prefSwitchBId}>
                  {t("appShellSpecimen.settingsModal.placeholderSwitchB")}
                </Label>
                <Switch
                  checked={prefSwitchB}
                  id={prefSwitchBId}
                  onCheckedChange={setPrefSwitchB}
                  size="sm"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-foreground text-xs font-medium">
                  {t("appShellSpecimen.settingsModal.placeholderSelectLabel")}
                </span>
                <Select
                  onValueChange={(nextValue) => {
                    if (nextValue === "standard" || nextValue === "compact") {
                      setPrefDensity(nextValue);
                    }
                  }}
                  value={prefDensity}
                >
                  <SelectTrigger className="w-36" size="sm">
                    <SelectValue>
                      {prefDensity === "standard"
                        ? t(
                            "appShellSpecimen.settingsModal.placeholderOptStandard"
                          )
                        : t(
                            "appShellSpecimen.settingsModal.placeholderOptCompact"
                          )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="standard">
                        {t(
                          "appShellSpecimen.settingsModal.placeholderOptStandard"
                        )}
                      </SelectItem>
                      <SelectItem value="compact">
                        {t(
                          "appShellSpecimen.settingsModal.placeholderOptCompact"
                        )}
                      </SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="border-status-info-border bg-status-info-subtle text-status-info-foreground rounded-lg border px-3 py-2 text-xs leading-relaxed">
              {t("appShellSpecimen.settingsModal.persistenceProofNote")}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            onClick={() => {
              onOpenChange(false);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("appShellSpecimen.settingsModal.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

interface AppShellMobileOverlaySpecimenProps {
  readonly onClose: () => void;
}

const AppShellMobileOverlaySpecimen = ({
  onClose,
}: AppShellMobileOverlaySpecimenProps) => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full flex-col justify-between gap-4 p-4">
      <div className="flex flex-col gap-2">
        <Badge variant="secondary">{t("appShellSpecimen.overlayToggle")}</Badge>
        <h2 className="text-foreground text-base font-semibold">
          {t("appShellSpecimen.overlayBannerTitle")}
        </h2>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t("appShellSpecimen.overlayBannerDesc")}
        </p>
      </div>
      <Button onClick={onClose} size="sm" type="button" variant="outline">
        {t("appShellSpecimen.closeOverlay")}
      </Button>
    </div>
  );
};

interface AppShellMainStageProps {
  readonly breakMode: boolean;
  readonly isFullscreen: boolean;
  readonly mobileImmersive: boolean;
  readonly mobileOverlayVisible: boolean;
  readonly mountTracker: MountTracker;
  readonly onOpenSettings: () => void;
  readonly onSelectPlatform: (next: ShellPlatform) => void;
  readonly onToggleFullscreen: () => void;
  readonly onToggleImmersive: () => void;
  readonly onToggleOverlay: () => void;
  readonly platform: ShellPlatform;
}

const AppShellMainStage = ({
  breakMode,
  isFullscreen,
  mobileImmersive,
  mobileOverlayVisible,
  mountTracker,
  onOpenSettings,
  onSelectPlatform,
  onToggleFullscreen,
  onToggleImmersive,
  onToggleOverlay,
  platform,
}: AppShellMainStageProps) => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-foreground truncate text-sm font-semibold">
            {t("appShellSpecimen.primaryStageTitle")}
          </h2>
          <p className="text-muted-foreground text-xs">
            {t("appShellSpecimen.primaryStageDesc")}
          </p>
        </div>
        <Button
          onClick={onOpenSettings}
          size="sm"
          type="button"
          variant="outline"
        >
          <HugeiconsIcon
            aria-hidden="true"
            data-icon="inline-start"
            icon={Settings01Icon}
            strokeWidth={1.75}
          />
          {t("appShellSpecimen.openSettings")}
        </Button>
      </div>

      <div className="border-hairline bg-muted/25 flex flex-wrap items-center gap-1.5 rounded-xl border p-2.5">
        {APP_SHELL_PLATFORMS.map((item) => (
          <Button
            key={item}
            onClick={() => {
              onSelectPlatform(item);
            }}
            size="xs"
            type="button"
            variant={platform === item ? "secondary" : "ghost"}
          >
            {t(PLATFORM_LABEL_KEYS[item])}
          </Button>
        ))}
        <Button
          aria-pressed={isFullscreen}
          onClick={onToggleFullscreen}
          size="xs"
          type="button"
          variant={isFullscreen ? "secondary" : "outline"}
        >
          {t("appShellSpecimen.fullscreenToggle")}
        </Button>
        <Button
          aria-pressed={mobileImmersive}
          onClick={onToggleImmersive}
          size="xs"
          type="button"
          variant={mobileImmersive ? "secondary" : "outline"}
        >
          {t("appShellSpecimen.immersiveToggle")}
        </Button>
        <Button
          aria-pressed={mobileOverlayVisible}
          onClick={onToggleOverlay}
          size="xs"
          type="button"
          variant={mobileOverlayVisible ? "secondary" : "outline"}
        >
          {t("appShellSpecimen.overlayToggle")}
        </Button>
      </div>

      <WorkspacePersistenceProbe
        breakMode={breakMode}
        mountTracker={mountTracker}
      />
    </div>
  );
};

interface AppShellSecondaryInspectorProps {
  readonly isFullscreen: boolean;
  readonly mobileImmersive: boolean;
  readonly platform: ShellPlatform;
  readonly settingsOpen: boolean;
}

const AppShellSecondaryInspector = ({
  isFullscreen,
  mobileImmersive,
  platform,
  settingsOpen,
}: AppShellSecondaryInspectorProps) => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-foreground truncate text-sm font-semibold">
          {t("appShellSpecimen.secondaryInspectorTitle")}
        </h3>
        <Badge variant="outline">S1</Badge>
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed">
        {t("appShellSpecimen.secondaryInspectorDesc")}
      </p>
      <div className="border-hairline bg-muted/30 flex flex-col gap-1.5 rounded-lg border p-3 font-mono text-xs">
        <span className="text-muted-foreground">platform: {platform}</span>
        <span className="text-muted-foreground">
          fullscreen: {isFullscreen ? "true" : "false"}
        </span>
        <span className="text-muted-foreground">
          immersive: {mobileImmersive ? "true" : "false"}
        </span>
        <span
          className={cn(
            "truncate",
            settingsOpen ? "text-foreground" : "text-muted-foreground"
          )}
        >
          settingsModal: {settingsOpen ? "open" : "closed"}
        </span>
      </div>
    </div>
  );
};

interface AppShellPreviewProps {
  readonly initialState?: string | null;
  readonly variant?: string | null;
  readonly breakMode?: boolean;
}

/**
 * Pure isolated integrated Γ-frame workbench preview rendered edge-to-edge inside
 * `/preview/layouts/app-shell`. Composes `AppShell` + `SidebarRail` + `WorkspacePanes`
 * plus a responsive 0-business Global Settings Modal mounted in `AppShell`'s `overlays` prop.
 */
export const AppShellPreview = ({
  initialState = "default",
  variant = "mac-desktop",
  breakMode = false,
}: AppShellPreviewProps) => {
  const { t } = useTranslation();
  const resolvedInitialState: AppShellScenarioState = isAppShellScenarioState(
    initialState
  )
    ? initialState
    : "default";
  const resolvedInitialPlatform: ShellPlatform = isShellPlatform(variant)
    ? variant
    : "mac-desktop";

  const [platform, setPlatform] = useState<ShellPlatform>(
    resolvedInitialPlatform
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(
    resolvedInitialState !== "collapsed"
  );
  const [mobileImmersive, setMobileImmersive] = useState(
    resolvedInitialState === "immersive"
  );
  const [mobileOverlayVisible, setMobileOverlayVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(
    resolvedInitialState === "settings-modal"
  );
  const [activeItem, setActiveItem] = useState("item-1");
  const [sideState, setSideState] = useState<WorkspaceSideState>("split");
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [shellBreakpoint, setShellBreakpoint] =
    useState<ShellBreakpoint>("wide");
  const [workspaceNarrow, setWorkspaceNarrow] = useState(false);
  const mountTracker = useMemo(() => createMountTracker(), []);

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const sideVisuallyVisible =
    sideState === "expanded" || (sideState === "split" && !workspaceNarrow);
  const sideFocusedOnMobile = sideState === "expanded";
  const showWcoGuide = platform === "win-linux-desktop" && !isFullscreen;

  const handleToggleSide = useCallback(
    (pressed: boolean) => {
      if (!pressed) {
        setSideState("hidden");
        return;
      }
      // On narrow Expanded/Tablet viewports (e.g., 768px with 240px sidebar open),
      // auto-collapse the left rail so Main + Side appear cleanly side-by-side.
      if (workspaceNarrow && sidebarOpen && shellBreakpoint === "expanded") {
        setSidebarOpen(false);
        setSideState("split");
        return;
      }
      setSideState(workspaceNarrow ? "expanded" : "split");
    },
    [shellBreakpoint, sidebarOpen, workspaceNarrow]
  );

  const handleSidebarOpenChange = useCallback((nextOpen: boolean) => {
    setSidebarOpen(nextOpen);
    if (nextOpen) {
      setSideState((prev) => (prev === "expanded" ? "split" : prev));
    }
  }, []);

  return (
    <div className="relative h-dvh w-full">
      <AppShell
        isFullscreen={isFullscreen}
        mobileFullscreenOverlay={
          mobileOverlayVisible ? (
            <AppShellMobileOverlaySpecimen
              onClose={() => {
                setMobileOverlayVisible(false);
              }}
            />
          ) : undefined
        }
        mobileImmersive={mobileImmersive}
        mobileNav={
          <div className="grid grid-cols-3 gap-1 px-2 py-1.5">
            <Button
              onClick={() => {
                setSideState("hidden");
              }}
              size="sm"
              type="button"
              variant={sideFocusedOnMobile ? "ghost" : "secondary"}
            >
              {t("appShellSpecimen.mobileNavWorkspace")}
            </Button>
            <Button
              onClick={() => {
                setSideState((prev) =>
                  prev === "expanded" ? "hidden" : "expanded"
                );
              }}
              size="sm"
              type="button"
              variant={sideFocusedOnMobile ? "secondary" : "ghost"}
            >
              {t("appShellSpecimen.mobileNavInspector")}
            </Button>
            <Button
              onClick={openSettings}
              size="sm"
              type="button"
              variant="ghost"
            >
              {t("appShellSpecimen.mobileNavSettings")}
            </Button>
          </div>
        }
        onBreakpointChange={setShellBreakpoint}
        onSidebarOpenChange={handleSidebarOpenChange}
        overlays={
          <GlobalSettingsModalSpecimen
            onOpenChange={setSettingsOpen}
            open={settingsOpen}
          />
        }
        platform={platform}
        sidebar={
          <AppShellSidebarSpecimen
            activeItem={activeItem}
            breakMode={breakMode}
            onOpenSettings={openSettings}
            onSelectItem={setActiveItem}
          />
        }
        sidebarOpen={sidebarOpen}
        titlebarCenter={
          <span className="text-muted-foreground truncate text-xs font-medium">
            {breakMode
              ? t("appShellSpecimen.breakWorkspaceTitle")
              : t("appShellSpecimen.workspaceTitle")}
          </span>
        }
        titlebarLeading={
          <span className="text-sidebar-foreground truncate text-xs font-semibold">
            {t("appShellSpecimen.brand")}
          </span>
        }
        titlebarTrailing={
          <div className="flex items-center gap-1">
            <Button
              aria-label={t("appShellSpecimen.sideToggle")}
              aria-pressed={sideVisuallyVisible}
              onClick={() => {
                handleToggleSide(!sideVisuallyVisible);
              }}
              size="icon-sm"
              type="button"
              variant={sideVisuallyVisible ? "secondary" : "ghost"}
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={PanelRightIcon}
                strokeWidth={1.75}
              />
            </Button>
            <Button
              aria-label={t("appShellSpecimen.terminalToggle")}
              aria-pressed={terminalOpen}
              onClick={() => {
                setTerminalOpen((prev) => !prev);
              }}
              size="icon-sm"
              type="button"
              variant={terminalOpen ? "secondary" : "ghost"}
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={ComputerTerminal01Icon}
                strokeWidth={1.75}
              />
            </Button>
            <Button
              aria-label={t("appShellSpecimen.openSettings")}
              data-testid="titlebar-open-settings"
              onClick={openSettings}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={Settings01Icon}
                strokeWidth={1.75}
              />
            </Button>
          </div>
        }
        toggleSidebarLabel={
          sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")
        }
      >
        <WorkspacePanes
          main={
            <AppShellMainStage
              breakMode={breakMode}
              isFullscreen={isFullscreen}
              mobileImmersive={mobileImmersive}
              mobileOverlayVisible={mobileOverlayVisible}
              mountTracker={mountTracker}
              onOpenSettings={openSettings}
              onSelectPlatform={setPlatform}
              onToggleFullscreen={() => {
                setIsFullscreen((prev) => !prev);
              }}
              onToggleImmersive={() => {
                setMobileImmersive((prev) => !prev);
              }}
              onToggleOverlay={() => {
                setMobileOverlayVisible((prev) => !prev);
              }}
              platform={platform}
            />
          }
          onNarrowChange={setWorkspaceNarrow}
          onSideStateChange={setSideState}
          onTerminalOpenChange={setTerminalOpen}
          resizeHandleLabels={{
            horizontal: t("workspacePanesSpecimen.handleHorizontalLabel"),
            vertical: t("workspacePanesSpecimen.handleVerticalLabel"),
          }}
          side={
            <AppShellSecondaryInspector
              isFullscreen={isFullscreen}
              mobileImmersive={mobileImmersive}
              platform={platform}
              settingsOpen={settingsOpen}
            />
          }
          sideState={sideState}
          terminal={
            <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-3 font-mono text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-foreground font-medium">
                  {t("appShellSpecimen.terminalBufferTitle")}
                </span>
                <Badge variant="outline">Plan A</Badge>
              </div>
              <p className="text-muted-foreground">
                $ {t("appShellSpecimen.terminalBufferLine")}
              </p>
            </div>
          }
          terminalOpen={terminalOpen}
        />
      </AppShell>

      {showWcoGuide ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-0 z-10 hidden h-[var(--shell-titlebar-height)] w-[var(--shell-wco-fallback-width)] items-center justify-end pr-2 sm:flex"
          data-slot="wco-reservation-guide"
        >
          <span className="border-hairline-strong text-muted-foreground inline-flex h-6 items-center gap-3 rounded-md border border-dashed px-2.5 font-mono text-xs select-none">
            <span>—</span>
            <span>□</span>
            <span>×</span>
          </span>
        </div>
      ) : null}
    </div>
  );
};

interface AppShellEntryProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

export const AppShellEntry = ({ entry, query }: AppShellEntryProps) => {
  const { t } = useTranslation();
  const breakSwitchId = useId();
  const initialScenario: AppShellScenarioState = isAppShellScenarioState(
    query.state
  )
    ? query.state
    : "default";
  const initialPlatform: ShellPlatform = isShellPlatform(query.variant)
    ? query.variant
    : "mac-desktop";

  const [scenario, setScenario] =
    useState<AppShellScenarioState>(initialScenario);
  const [platform, setPlatform] = useState<ShellPlatform>(initialPlatform);
  const [breakMode, setBreakMode] = useState(query.breakMode);

  const syncUrl = (
    nextState: AppShellScenarioState,
    nextPlatform: ShellPlatform,
    nextBreak: boolean
  ) => {
    const search = serializePreviewQuery({
      breakMode: nextBreak,
      state: nextState === "default" ? null : nextState,
      variant: nextPlatform === "mac-desktop" ? null : nextPlatform,
      viewport: query.viewport,
    });
    navigateTo(`${entry.path}${search}`, { replace: true });
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("appShellDoc.sandboxDesc")}
        title={t("appShellDoc.sandboxTitle")}
      >
        <ViewportSandbox
          breakMode={breakMode}
          controls={
            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                onValueChange={(nextValue) => {
                  if (isAppShellScenarioState(nextValue)) {
                    setScenario(nextValue);
                    syncUrl(nextValue, platform, breakMode);
                  }
                }}
                value={scenario}
              >
                <SelectTrigger
                  aria-label={t("preview.scenarioLabel")}
                  className="w-36"
                  size="sm"
                >
                  <SelectValue>{t(STATE_LABEL_KEYS[scenario])}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {APP_SHELL_STATES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(STATE_LABEL_KEYS[item])}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Select
                onValueChange={(nextValue) => {
                  if (isShellPlatform(nextValue)) {
                    setPlatform(nextValue);
                    syncUrl(scenario, nextValue, breakMode);
                  }
                }}
                value={platform}
              >
                <SelectTrigger
                  aria-label={t("preview.platformLabel")}
                  className="w-36"
                  size="sm"
                >
                  <SelectValue>{t(PLATFORM_LABEL_KEYS[platform])}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {APP_SHELL_PLATFORMS.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(PLATFORM_LABEL_KEYS[item])}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1.5">
                <Switch
                  checked={breakMode}
                  id={breakSwitchId}
                  onCheckedChange={(checked) => {
                    setBreakMode(checked);
                    syncUrl(scenario, platform, checked);
                  }}
                  size="sm"
                />
                <Label htmlFor={breakSwitchId}>
                  {t("preview.breakModeLabel")}
                </Label>
              </div>
            </div>
          }
          entry={entry}
          initialViewport={query.viewport}
          state={scenario}
          variant={platform}
        />
      </DocSection>

      <DocSection
        description={t("appShellDoc.breakpointsDesc")}
        title={t("appShellDoc.breakpointsTitle")}
      >
        <SpecTable
          headers={[
            t("appShellDoc.table.tier"),
            t("appShellDoc.table.range"),
            t("appShellDoc.table.behavior"),
          ]}
          rows={[
            {
              key: "wide",
              cells: [
                t("appShellDoc.table.wideTier"),
                <code className="font-mono" key="r">
                  {t("appShellDoc.table.wideRange")}
                </code>,
                t("appShellDoc.table.wideBehavior"),
              ],
            },
            {
              key: "expanded",
              cells: [
                t("appShellDoc.table.expandedTier"),
                <code className="font-mono" key="r">
                  {t("appShellDoc.table.expandedRange")}
                </code>,
                t("appShellDoc.table.expandedBehavior"),
              ],
            },
            {
              key: "medium",
              cells: [
                t("appShellDoc.table.mediumTier"),
                <code className="font-mono" key="r">
                  {t("appShellDoc.table.mediumRange")}
                </code>,
                t("appShellDoc.table.mediumBehavior"),
              ],
            },
            {
              key: "compact",
              cells: [
                t("appShellDoc.table.compactTier"),
                <code className="font-mono" key="r">
                  {t("appShellDoc.table.compactRange")}
                </code>,
                t("appShellDoc.table.compactBehavior"),
              ],
            },
            {
              key: "overlays",
              cells: [
                t("appShellDoc.table.overlaysTier"),
                <code className="font-mono" key="r">
                  {t("appShellDoc.table.overlaysRange")}
                </code>,
                t("appShellDoc.table.overlaysBehavior"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
