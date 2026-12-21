import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  Copy01Icon,
  Delete02Icon,
  RotateLeft01Icon,
  SparklesIcon,
  Upload01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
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
  FieldError,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import { Label } from "@maltor/ui/components/ui/label";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Separator } from "@maltor/ui/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@maltor/ui/components/ui/sheet";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@maltor/ui/components/ui/tabs";
import { toast } from "@maltor/ui/components/ui/toast";
import type { MaltorThemePack, ThemeTokenKey } from "@maltor/ui/theme";
import {
  DEFAULT_DARK_TOKENS,
  DEFAULT_LIGHT_TOKENS,
  evaluateThemePackContrast,
  hexToOklch,
  isValidOklchColor,
  oklchToHex,
  parseOklch,
  parseThemePack,
  themeStore,
} from "@maltor/ui/theme";
import { cn } from "cn";
import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

const SPONSOR_SAMPLE_PACK = JSON.stringify(
  {
    id: "bamboo-ink",
    name: "Bamboo Ink · 竹影",
    tier: "sponsor",
    colorScheme: "light dark",
    radius: "0.75rem",
    tokens: {
      light: {
        background: "oklch(0.99 0.008 118)",
        sidebar: "oklch(0.945 0.016 122)",
        muted: "oklch(0.945 0.016 122)",
        card: "oklch(1 0 0)",
        accent: "oklch(0.905 0.022 122)",
        primary: "oklch(0.36 0.07 142)",
        "primary-foreground": "oklch(0.985 0.006 122)",
      },
      dark: {
        background: "oklch(0.195 0.014 138)",
        sidebar: "oklch(0.16 0.012 138)",
        muted: "oklch(0.16 0.012 138)",
        card: "oklch(0.232 0.016 138)",
        accent: "oklch(0.28 0.022 138)",
        primary: "oklch(0.82 0.075 138)",
        "primary-foreground": "oklch(0.18 0.03 142)",
      },
    },
    decorations: {
      previewTone: "oklch(0.945 0.016 122)",
      emptyStateIllustration: "bamboo-desk-v1",
      composerCompanion: "bamboo-leaf-idle",
    },
  },
  null,
  2
);

const RADIUS_PRESETS = [
  "0rem",
  "0.375rem",
  "0.625rem",
  "0.75rem",
  "1rem",
] as const;

type EditableTokenKey =
  | "background"
  | "card"
  | "muted"
  | "accent"
  | "primary"
  | "primary-foreground"
  | "ring";

const EDITABLE_TOKENS: readonly {
  readonly key: EditableTokenKey;
  readonly swatchClass: string;
}[] = [
  { key: "background", swatchClass: "bg-background" },
  { key: "card", swatchClass: "bg-card" },
  { key: "muted", swatchClass: "bg-muted" },
  { key: "accent", swatchClass: "bg-accent" },
  { key: "primary", swatchClass: "bg-primary" },
  { key: "primary-foreground", swatchClass: "bg-primary-foreground" },
  { key: "ring", swatchClass: "bg-ring" },
];

const useIsDesktop = (): boolean => {
  const [isDesktop, setIsDesktop] = useState(() =>
    globalThis.window === undefined
      ? true
      : globalThis.window.matchMedia("(min-width: 768px)").matches
  );

  useEffect(() => {
    if (globalThis.window === undefined) {
      return () => {
        // SSR/node no-op.
      };
    }
    const media = globalThis.window.matchMedia("(min-width: 768px)");
    const update = () => {
      setIsDesktop(media.matches);
    };
    update();
    media.addEventListener("change", update);
    return () => {
      media.removeEventListener("change", update);
    };
  }, []);

  return isDesktop;
};

const createDraftFromPack = (pack: MaltorThemePack): MaltorThemePack => {
  const isBuiltin = pack.tier === "builtin" || pack.id === "default";
  return {
    id: isBuiltin ? "custom-studio" : pack.id,
    name: isBuiltin ? "Custom Studio" : pack.name,
    tier: pack.tier === "sponsor" ? "sponsor" : "community",
    colorScheme: pack.colorScheme ?? "light dark",
    radius: pack.radius ?? "0.625rem",
    tokens: {
      ...(pack.tokens.light === undefined
        ? {}
        : { light: { ...pack.tokens.light } }),
      ...(pack.tokens.dark === undefined
        ? {}
        : { dark: { ...pack.tokens.dark } }),
    },
    ...(pack.decorations === undefined
      ? {}
      : { decorations: { ...pack.decorations } }),
  };
};

interface ThemeCustomizerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * Responsive accessible theme customizer built on `@maltor/ui` `Sheet`:
 * - Desktop (`md+`): non-modal (`modal={false}`, no backdrop) so the user can interact with the left canvas live.
 * - Mobile (`< md`): standard modal `Sheet`.
 *
 * Live edits apply transiently via `themeStore.applyTransientThemeState({ previewPack })` (zero `localStorage` writes);
 * closing or canceling calls `clearTransientThemeState()` to restore the exact persisted baseline.
 */
export const ThemeCustomizer = ({
  open,
  onOpenChange,
}: ThemeCustomizerProps) => {
  const { t } = useTranslation();
  const isDesktop = useIsDesktop();
  const jsonInputId = useId();
  const jsonErrorId = useId();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  const [draft, setDraft] = useState<MaltorThemePack>(() =>
    createDraftFromPack(snapshot.activePack)
  );
  const [draftDirty, setDraftDirty] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MaltorThemePack | null>(
    null
  );

  useEffect(() => {
    if (!open) {
      themeStore.clearTransientThemeState();
    }
    return () => {
      themeStore.clearTransientThemeState();
    };
  }, [open]);

  const activeBranch = snapshot.resolvedTheme;
  const branchDefaults =
    activeBranch === "dark" ? DEFAULT_DARK_TOKENS : DEFAULT_LIGHT_TOKENS;

  const commitDraftPreview = (nextDraft: MaltorThemePack) => {
    setDraft(nextDraft);
    setDraftDirty(true);
    const validated = parseThemePack(nextDraft);
    if (validated.ok) {
      themeStore.applyTransientThemeState({ previewPack: validated.pack });
    }
  };

  const getTokenValue = (key: EditableTokenKey): string =>
    draft.tokens[activeBranch]?.[key] ?? branchDefaults[key];

  const handleTokenChange = (key: ThemeTokenKey, nextOklch: string) => {
    const currentBranch = draft.tokens[activeBranch] ?? {};
    const nextDraft: MaltorThemePack = {
      ...draft,
      tokens: {
        ...draft.tokens,
        [activeBranch]: {
          ...currentBranch,
          [key]: nextOklch,
        },
      },
    };
    commitDraftPreview(nextDraft);
  };

  const contrastWarnings = useMemo(() => {
    const parsed = parseThemePack(draft);
    if (!parsed.ok) {
      return [];
    }
    return evaluateThemePackContrast(parsed.pack);
  }, [draft]);

  const draftValidation = useMemo(() => parseThemePack(draft), [draft]);

  const handleSaveDraft = () => {
    const result = themeStore.importCustomPack(JSON.stringify(draft));
    if (!result.ok) {
      toast.add({
        title: t("customizer.saveFailed"),
        description: result.error,
        type: "error",
      });
      return;
    }
    themeStore.clearTransientThemeState();
    themeStore.setActivePack(result.pack.id);
    setDraftDirty(false);
    toast.add({
      title: t("customizer.savedToast"),
      description:
        result.warnings.length > 0
          ? t("packs.contrastWarningDescription", {
              count: result.warnings.length,
            })
          : result.pack.name,
      type: result.warnings.length > 0 ? "warning" : "success",
    });
  };

  const handleResetDraft = () => {
    themeStore.clearTransientThemeState();
    setDraft(createDraftFromPack(themeStore.getSnapshot().activePack));
    setDraftDirty(false);
  };

  const handleCopyActiveJson = async () => {
    const payload = draftDirty
      ? JSON.stringify(draft, null, 2)
      : themeStore.exportPackJson();
    if (globalThis.navigator?.clipboard === undefined) {
      setJsonText(payload);
      return;
    }
    try {
      await globalThis.navigator.clipboard.writeText(payload);
      toast.add({ title: t("packs.copiedToast"), type: "success" });
    } catch {
      setJsonText(payload);
    }
  };

  const handleImportJson = () => {
    const result = themeStore.importCustomPack(jsonText);
    if (!result.ok) {
      setJsonError(result.error);
      return;
    }
    themeStore.clearTransientThemeState();
    themeStore.setActivePack(result.pack.id);
    setDraft(createDraftFromPack(result.pack));
    setDraftDirty(false);
    setJsonError(null);
    toast.add({
      title: t("packs.importedToast"),
      description:
        result.warnings.length > 0
          ? t("packs.contrastWarningDescription", {
              count: result.warnings.length,
            })
          : result.pack.name,
      type: result.warnings.length > 0 ? "warning" : "success",
    });
  };

  const activeCodeThemeName =
    snapshot.codeThemes.find((item) => item.id === snapshot.codeThemeId)
      ?.name ?? snapshot.codeThemeId;

  const renderContrastPanel = () => {
    if (!draftValidation.ok) {
      return (
        <div className="border-status-danger-border bg-status-danger-subtle text-status-danger-foreground flex items-start gap-2 rounded-lg border p-3 text-xs">
          <HugeiconsIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
            icon={Alert02Icon}
            strokeWidth={1.75}
          />
          <span>{draftValidation.error}</span>
        </div>
      );
    }

    if (contrastWarnings.length === 0) {
      return (
        <div className="border-status-success-border bg-status-success-subtle text-status-success-foreground flex items-center gap-2 rounded-lg border p-3 text-xs">
          <HugeiconsIcon
            aria-hidden="true"
            className="size-4 shrink-0"
            icon={CheckmarkCircle02Icon}
            strokeWidth={1.75}
          />
          <span>{t("customizer.contrastPass")}</span>
        </div>
      );
    }

    return (
      <div className="border-status-warning-border bg-status-warning-subtle text-status-warning-foreground flex flex-col gap-1.5 rounded-lg border p-3 text-xs">
        <span className="font-medium">
          {t("packs.contrastWarningDescription", {
            count: contrastWarnings.length,
          })}
        </span>
        <ul className="flex flex-col gap-1 font-mono">
          {contrastWarnings.slice(0, 5).map((warning) => (
            <li
              key={`${warning.appearance}-${warning.foregroundToken}-${warning.backgroundToken}`}
            >
              {warning.appearance}: {warning.foregroundToken} /{" "}
              {warning.backgroundToken} = {warning.ratio.toFixed(2)}:1 (&lt;
              {warning.minimum}:1)
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <>
      <Sheet
        modal={!isDesktop}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setDraft(createDraftFromPack(themeStore.getSnapshot().activePack));
          } else {
            themeStore.clearTransientThemeState();
          }
          setDraftDirty(false);
          onOpenChange(nextOpen);
        }}
        open={open}
      >
        <SheetContent
          className="flex w-full flex-col gap-0 sm:max-w-md"
          data-testid="theme-customizer-drawer"
          showOverlay={!isDesktop}
          side="right"
        >
          <div className="border-hairline border-b">
            <SheetHeader>
              <SheetTitle>{t("customizer.title")}</SheetTitle>
              <SheetDescription>{t("customizer.description")}</SheetDescription>
            </SheetHeader>
          </div>

          <Tabs
            className="flex min-h-0 flex-1 flex-col gap-0"
            defaultValue="visual"
          >
            <div className="border-hairline border-b px-4 py-2.5">
              <TabsList className="w-full">
                <TabsTrigger value="visual">
                  {t("customizer.tabs.visual")}
                </TabsTrigger>
                <TabsTrigger value="json">
                  {t("customizer.tabs.json")}
                </TabsTrigger>
              </TabsList>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <TabsContent value="visual">
                <div className="flex flex-col gap-5 p-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label>{t("customizer.nameLabel")}</Label>
                      <Input
                        onChange={(event) => {
                          commitDraftPreview({
                            ...draft,
                            name: event.target.value,
                          });
                        }}
                        value={draft.name}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label>{t("customizer.idLabel")}</Label>
                      <Input
                        onChange={(event) => {
                          commitDraftPreview({
                            ...draft,
                            id: event.target.value.toLowerCase(),
                          });
                        }}
                        value={draft.id}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Label>{t("customizer.radiusLabel")}</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {RADIUS_PRESETS.map((radius) => (
                        <Button
                          aria-pressed={draft.radius === radius}
                          key={radius}
                          onClick={() => {
                            commitDraftPreview({ ...draft, radius });
                          }}
                          size="xs"
                          type="button"
                          variant={
                            draft.radius === radius ? "default" : "outline"
                          }
                        >
                          {radius}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label>
                        {t("customizer.tokensHeading", { mode: activeBranch })}
                      </Label>
                      <Badge variant="outline">{activeBranch}</Badge>
                    </div>

                    {EDITABLE_TOKENS.map(({ key, swatchClass }) => {
                      const tokenValue = getTokenValue(key);
                      const parsedColor = parseOklch(tokenValue);
                      const hexForPicker = oklchToHex(tokenValue) ?? "#808080";
                      const valid = isValidOklchColor(tokenValue);

                      return (
                        <div className="flex items-center gap-2.5" key={key}>
                          <span
                            aria-hidden="true"
                            className={cn(
                              swatchClass,
                              "border-hairline-strong size-6 shrink-0 rounded-md border"
                            )}
                          />
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="text-muted-foreground font-mono text-xs">
                              --{key}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                aria-label={`${key} color`}
                                className="border-input bg-background h-8 w-9 shrink-0 cursor-pointer rounded-md border p-0.5"
                                onChange={(event) => {
                                  const existingAlpha =
                                    parsedColor !== null &&
                                    parsedColor.alpha < 1
                                      ? parsedColor.alpha
                                      : undefined;
                                  const converted = hexToOklch(
                                    event.target.value,
                                    existingAlpha
                                  );
                                  if (converted !== null) {
                                    handleTokenChange(key, converted);
                                  }
                                }}
                                type="color"
                                value={hexForPicker}
                              />
                              <Input
                                aria-invalid={!valid}
                                onChange={(event) => {
                                  handleTokenChange(key, event.target.value);
                                }}
                                value={tokenValue}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-2">
                    <Label>{t("customizer.contrastHeading")}</Label>
                    {renderContrastPanel()}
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
                      <SelectTrigger className="w-full">
                        <SelectValue>{activeCodeThemeName}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {snapshot.codeThemes.map((preset) => (
                          <SelectItem key={preset.id} value={preset.id}>
                            {preset.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-muted-foreground text-xs">
                      {t("themeControls.codeThemeHint")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      <Button
                        disabled={!draftDirty}
                        onClick={handleResetDraft}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <HugeiconsIcon
                          aria-hidden="true"
                          data-icon="inline-start"
                          icon={RotateLeft01Icon}
                          strokeWidth={1.75}
                        />
                        {t("customizer.cancelDraft")}
                      </Button>
                      <Button
                        disabled={snapshot.activePackId === "default"}
                        onClick={() => {
                          themeStore.clearTransientThemeState();
                          themeStore.resetToDefault();
                          setDraft(
                            createDraftFromPack(
                              themeStore.getSnapshot().activePack
                            )
                          );
                          setDraftDirty(false);
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t("packs.resetDefault")}
                      </Button>
                    </div>
                    <Button
                      disabled={!draftValidation.ok}
                      onClick={handleSaveDraft}
                      size="sm"
                      type="button"
                    >
                      {t("customizer.savePack")}
                    </Button>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="json">
                <div className="flex flex-col gap-5 p-4">
                  <div className="flex flex-col gap-2">
                    <Label>{t("packs.customHeading")}</Label>
                    {snapshot.customPacks.length === 0 ? (
                      <p className="text-muted-foreground border-hairline rounded-lg border border-dashed p-3 text-xs">
                        {t("packs.noCustomPacks")}
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {snapshot.customPacks.map((pack) => {
                          const isActive = snapshot.activePackId === pack.id;
                          return (
                            <div
                              className="border-hairline flex items-center justify-between gap-2 rounded-lg border p-2.5"
                              key={pack.id}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-foreground truncate text-xs font-medium">
                                  {pack.name}
                                </p>
                                <p className="text-muted-foreground truncate font-mono text-xs">
                                  {pack.id}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  onClick={() => {
                                    themeStore.setActivePack(pack.id);
                                    setDraft(createDraftFromPack(pack));
                                    setDraftDirty(false);
                                  }}
                                  size="xs"
                                  type="button"
                                  variant={isActive ? "default" : "outline"}
                                >
                                  {isActive
                                    ? t("packs.active")
                                    : t("packs.apply")}
                                </Button>
                                <Button
                                  aria-label={`${t("packs.removePack")}: ${pack.name}`}
                                  onClick={() => {
                                    setPendingDelete(pack);
                                  }}
                                  size="icon-xs"
                                  type="button"
                                  variant="ghost"
                                >
                                  <HugeiconsIcon
                                    aria-hidden="true"
                                    icon={Delete02Icon}
                                    strokeWidth={1.75}
                                  />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <Separator />

                  <Field data-invalid={jsonError !== null || undefined}>
                    <FieldLabel htmlFor={jsonInputId}>
                      {t("packs.jsonLabel")}
                    </FieldLabel>
                    <textarea
                      aria-describedby={
                        jsonError === null ? undefined : jsonErrorId
                      }
                      aria-invalid={jsonError !== null}
                      className="border-input bg-card text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 min-h-48 w-full resize-y rounded-lg border p-3 font-mono text-base leading-relaxed outline-none focus-visible:ring-3 sm:text-xs"
                      id={jsonInputId}
                      onChange={(event) => {
                        setJsonText(event.target.value);
                        if (jsonError !== null) {
                          setJsonError(null);
                        }
                      }}
                      placeholder={t("packs.jsonPlaceholder")}
                      spellCheck={false}
                      value={jsonText}
                    />
                    <FieldDescription>{t("packs.jsonHint")}</FieldDescription>
                    {jsonError === null ? null : (
                      <FieldError id={jsonErrorId}>{jsonError}</FieldError>
                    )}
                  </Field>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      onClick={() => {
                        setJsonText(SPONSOR_SAMPLE_PACK);
                        setJsonError(null);
                      }}
                      size="xs"
                      type="button"
                      variant="outline"
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        data-icon="inline-start"
                        icon={SparklesIcon}
                        strokeWidth={1.75}
                      />
                      {t("packs.loadSponsorSample")}
                    </Button>
                    <Button
                      onClick={() => {
                        void handleCopyActiveJson();
                      }}
                      size="xs"
                      type="button"
                      variant="outline"
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        data-icon="inline-start"
                        icon={Copy01Icon}
                        strokeWidth={1.75}
                      />
                      {t("packs.copyCurrentJson")}
                    </Button>
                    <Button onClick={handleImportJson} size="xs" type="button">
                      <HugeiconsIcon
                        aria-hidden="true"
                        data-icon="inline-start"
                        icon={Upload01Icon}
                        strokeWidth={1.75}
                      />
                      {t("packs.validateAndImport")}
                    </Button>
                  </div>
                </div>
              </TabsContent>
            </ScrollArea>
          </Tabs>
        </SheetContent>
      </Sheet>

      <Dialog
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPendingDelete(null);
          }
        }}
        open={pendingDelete !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("deletePackDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("deletePackDialog.description", {
                name: pendingDelete?.name ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose
              render={<Button size="sm" type="button" variant="outline" />}
            >
              {t("deletePackDialog.cancel")}
            </DialogClose>
            <Button
              onClick={() => {
                if (pendingDelete !== null) {
                  themeStore.removeCustomPack(pendingDelete.id);
                  toast.add({
                    title: t("packs.removedToast"),
                    description: pendingDelete.name,
                    type: "info",
                  });
                }
                setPendingDelete(null);
              }}
              size="sm"
              type="button"
              variant="destructive"
            >
              {t("deletePackDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
