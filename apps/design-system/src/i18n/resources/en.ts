export const en = {
  shell: {
    brand: "Maltor UI",
    openMenu: "Open navigation menu",
    collapseSidebar: "Collapse navigation sidebar",
    expandSidebar: "Expand navigation sidebar",
    navHeading: "Component Catalog",
    studioGroup: "Studios",
    studioLinks: {
      themes: "Theme Studio",
      fonts: "Fonts",
    },
  },
  catalog: {
    previousItem: "Previous: {{name}}",
    nextItem: "Next: {{name}}",
    layers: {
      foundations: "Foundations",
      primitives: "Primitives",
      blocks: "Blocks",
      layouts: "Layouts",
    },
    items: {
      surfaces: {
        nav: "Surfaces & Hairlines",
        title: "Surfaces & Hairlines",
        description:
          "Three neutral elevation layers (S0 recessed tray, S1 canvas, S2 interactive overlay) paired with concentric radii and 7% / 8% hairline borders.",
      },
      statuses: {
        nav: "Status Colors",
        title: "Status Colors",
        description:
          "Four semantic status families (Info, Success, Warning, Danger) with complete solid, subtle, border, and foreground slots.",
      },
      typography: {
        nav: "Typography Scale",
        title: "Typography Scale",
        description:
          "UI Sans, 65ch Prose reading flow, and Monospace metrics with tabular-nums to prevent horizontal layout jitter.",
      },
      button: {
        nav: "Button",
        title: "Button",
        description:
          "Core action trigger across five semantic variants, four sizes, and all eight micro interaction states.",
      },
      badge: {
        nav: "Badge",
        title: "Badge",
        description:
          "Compact status and metadata indicators built on semantic surface tokens.",
      },
      input: {
        nav: "Input & Field",
        title: "Input & Field",
        description:
          "Mobile-safe text fields (16px on small viewports to prevent iOS Safari auto-zoom) with accessible error associations.",
      },
      dialog: {
        nav: "Dialog",
        title: "Dialog",
        description:
          "Accessible Base UI modal dialogs supporting standard informational prompts and destructive confirmations with safe long-string wrapping.",
      },
      toast: {
        nav: "Toast",
        title: "Toast",
        description:
          "Stacked transient notifications with semantic status icons and swipe/keyboard dismissal.",
      },
      composer: {
        nav: "Composer",
        title: "Composer",
        description:
          "Recessed tray and elevated prompt well across ready, streaming, approval, long-prompt, and error states.",
      },
      appShell: {
        nav: "AppShell",
        title: "AppShell",
        description:
          "Pure-slot responsive workspace shell with collapsible desktop sidebar, titlebar drag regions, and mobile header controls.",
      },
    },
  },
  preview: {
    label: "Preview",
    viewportGroupLabel: "Preview viewport width",
    viewports: {
      desktop: "Desktop 100%",
      tablet: "Tablet 768px",
      mobile: "Mobile 390px",
    },
    reset: "Reset preview",
    openStandalone: "Open preview in new tab",
    scenarioLabel: "Scenario",
  },
  sections: {
    themeDeck: "Theme Studio",
    themeDeckDesc:
      "Switch System / Light / Dark appearance, activate built-in OKLCH theme packs, or import and export validated JSON theme packs.",
  },
  fonts: {
    title: "Fonts",
    description:
      "Official V1 typography presets with Inter + JetBrains Mono bundled by default, on-demand loading for Geist and IBM Plex, and an OS-native System option.",
    restoreDefaults: "Restore Defaults",
    pairsHeading: "Official Font Pairs",
    pairsDesc:
      "Select a curated interface and code font pairing. Non-default families load on demand without bloating initial paint.",
    customMixBadge: "Custom Mix",
    pairs: {
      interRole: "Default · Balanced neutral sans paired with developer mono",
      geistRole: "Tech · Crisp geometric precision for dense interfaces",
      ibmPlexRole:
        "Engineering · Technical clarity with structured proportions",
      systemRole: "Native · Follows operating system UI and monospace fonts",
    },
    advancedHeading: "Independent Font Controls",
    advancedDesc:
      "Mix interface and code fonts independently. Changing one channel never overwrites the other.",
    interfaceFontLabel: "Interface Font",
    interfaceFontHint:
      "Applies to font-sans across headings, body copy, and Chinese system fallback.",
    codeFontLabel: "Code / Terminal Font",
    codeFontHint:
      "Applies to font-mono across code blocks, metrics, file paths, and CLI output.",
    statusLoading: "Loading",
    statusError: "Load failed",
    ligaturesLabel: "Code Ligatures",
    ligaturesHint:
      "Enables programming ligatures on code surfaces only. Terminal surfaces always keep ligatures OFF to preserve literal CLI characters.",
    ligaturesOn: "On",
    ligaturesOff: "Off",
    previewsHeading: "Live Bilingual & CLI Previews",
    previewsDesc:
      "Rendered strictly with semantic font-sans and font-mono classes so every change reflects real application styling.",
    uiPreviewLabel: "Interface Preview",
    uiPreviewBody:
      "Maltor coordinates multi-host agent sessions, isolated Git worktrees, and approval gates. 在高密度多任务工作流中保持清晰的中文与英文混排节奏，同时确保动态指标数字不发生横向抖动。",
    metricContext: "Context Window",
    metricRuns: "Verified Runs",
    metricTimestamp: "Updated At",
    tabularCheckLabel: "tabular-nums width check:",
    codePreviewLabel: "Code & Terminal Preview",
    codeFilePathLabel: "File Path",
    codeBranchLabel: "Git Branch",
    codeCommandLabel: "CLI Command",
    codeStatsLabel: "Token / Cost Stats",
    disambiguationLabel: "Character Disambiguation & Code Ligatures",
    terminalSnippetLabel: "Terminal Surface (CJK System Fallback)",
    terminalLigaturesOff: "Terminal ligatures OFF",
    cliGlyphMatrixLabel: "CLI Glyph Alignment Matrix",
    cliGlyphMatrixHint:
      "Inspects box-drawing, arrow, check, warning, status dot, and braille spinner alignment against ASCII cells.",
    toastPairApplied: "Font pair applied",
    toastReset: "Restored default fonts",
  },
  appearance: {
    label: "Appearance",
    resolvedLabel: "Resolved",
    light: "Light",
    dark: "Dark",
    system: "System",
  },
  packs: {
    label: "Theme Packs",
    colorSchemeLight: "Light Only",
    colorSchemeDark: "Dark Only",
    tierBuiltin: "Built-in",
    tierCommunity: "Community",
    tierSponsor: "Sponsor",
    active: "Active",
    apply: "Apply",
    resetButton: "Reset to Neutral",
    importExportButton: "Import / Export JSON",
    removePack: "Remove custom theme pack",
    toastApplied: "Theme pack applied",
    toastReset: "Reset to Pure Neutral",
    toastRemoved: "Custom theme pack removed",
    toastCopied: "Theme pack JSON copied",
    toastCopyError: "Could not copy JSON to clipboard",
    toastImported: "Custom theme pack imported",
    toastContrast: "{{name}} applied · Contrast warnings: {{count}}",
    contrastPair:
      "{{appearance}} · {{foreground}} / {{background}}: {{ratio}}:1 < {{minimum}}:1",
    decorationsReserved: "Optional decoration slot reserved",
  },
  packDialog: {
    title: "Theme Pack JSON",
    description:
      "Export the active pack or paste a custom MaltorThemePack JSON. Only whitelisted semantic keys and pure oklch(...) values are accepted.",
    jsonLabel: "Theme Pack JSON Payload",
    jsonHint:
      "Syntax and security errors block import. Contrast warnings let you apply the theme and review the affected colors.",
    loadSample: "Load Sponsor Sample",
    copyJson: "Copy Current JSON",
    importApply: "Validate & Import",
    cancel: "Close",
  },
  deletePackDialog: {
    title: "Delete Theme Pack",
    description:
      'Permanently delete custom theme pack "{{name}}"? If it is currently active, the workbench will revert to Pure Neutral. This action cannot be undone.',
    cancel: "Cancel",
    confirm: "Delete Theme Pack",
  },
  surfaceCards: {
    recessedTitle: "S0 Recessed Tray",
    recessedToken: "bg-muted / bg-sidebar",
    canvasTitle: "S1 Canvas & Elevated Well",
    canvasToken: "bg-card border-hairline",
    interactiveTitle: "S2 Interactive Overlay",
    interactiveToken: "bg-accent text-accent-foreground",
  },
  statusCards: {
    infoTitle: "In Progress",
    infoLabel: "Info",
    infoDesc: "Background agent run streaming events normally.",
    successTitle: "Verified",
    successLabel: "Success",
    successDesc: "Machine checks passed and awaiting human sign-off.",
    warningTitle: "Pending Approval",
    warningLabel: "Warning",
    warningDesc: "Command execution paused until you approve or deny.",
    dangerTitle: "Action Failed",
    dangerLabel: "Danger",
    dangerDesc: "Daemon rejected the request or dropped the connection.",
  },
  typeSpecimen: {
    proseTitle: "Prose & Markdown",
    summary: "Build summary",
    result: "All checks passed.",
    details: "Verification details",
    command: "Local command",
    output: "Output",
    duration: "Duration",
    note: "Environment",
    emphasis: "Local run · 本地运行",
    h1Sample: "Heading 1 · Workspace Overview",
    h2Sample: "Heading 2 · Semantic Foundations",
    h3Sample: "Heading 3 · Card Section Header",
    bodySample:
      "UI body copy stays crisp at 14px with unitless line-height and neutral weights (400 / 500 / 600).",
    proseSample:
      "Prose reading flow caps line measure around 65 characters so long engineering decisions, architecture notes, and agent summaries remain effortless to scan across desktop and mobile viewports.",
    labelSample: "UI Label · Active Host Scope",
    monoLabel: "Live Context Usage (tabular-nums)",
    simulateTick: "Simulate +17%",
    resetCounter: "Reset Metrics",
    elapsedLabel: "Elapsed",
    tokensLabel: "Tokens",
  },
  badgeSpecimen: {
    metadataLabel: "Metadata & Status Pairings",
    verified: "Verified",
    worktree: "worktree/feat-01",
  },
  dialogSpecimen: {
    openStandard: "Open Standard Dialog",
    standardTitle: "Host Connection Summary",
    standardDesc:
      "Loopback daemon is connected and streaming session snapshots without dropped frames.",
    openDestructive: "Open Destructive Confirmation",
    destructiveTitle: "Disconnect Remote Host",
    destructiveDesc:
      'Disconnect "{{name}}" and clear cached session state? Long identifiers wrap safely on narrow 390px viewports.',
    confirmAction: "Disconnect Host",
    confirmedToast: "Host disconnected (demo)",
    note: "Press Escape or click outside to dismiss. Destructive descriptions enforce break-all wrapping for long identifiers.",
  },
  toastSpecimen: {
    note: "Trigger notifications to verify stacking, icons, contrast, and swipe/button dismissal inside the isolated viewport.",
  },
  appShellSpecimen: {
    brand: "Maltor",
    workspaceTitle: "Active Sessions",
    localHost: "Local Daemon",
    remoteHost: "Staging Host",
    canvasHeading: "Responsive Workspace Canvas",
    canvasBody:
      "Switch the stage pill between Desktop, Tablet, and Mobile to inspect sidebar collapse, header wrapping, and content scrolling inside AppShell.",
  },
  primitivesMatrix: {
    statesSummaryLabel: "8 Micro Interaction States",
    states: {
      default: "Default",
      hover: "Hover",
      active: "Active / Pressed",
      focusVisible: "Focus-Visible",
      selected: "Selected",
      loading: "Loading (Width-Locked)",
      disabled: "Disabled",
      error: "Error / Invalid",
    },
    buttonsLabel: "Button Variants",
    sizesLabel: "Sizes & Interactive States",
    selectedButton: "Selected Filter",
    loadingButton: "Syncing Host",
    disabledButton: "Disabled Action",
    toggleLoading: "Toggle Loading",
    badgesLabel: "Badge Variants",
    inputLabel: "Mobile-Safe Input (16px on mobile)",
    inputPlaceholder: "Type a host label...",
    inputHint: "Uses text-base md:text-sm to prevent iOS Safari auto-zoom.",
    invalidInputLabel: "Error / Invalid State (aria-describedby)",
    invalidInputValue: "ftp://invalid-host",
    invalidInputError: "Base URL must begin with http:// or https://.",
    triggerInfoToast: "Info Toast",
    triggerSuccessToast: "Success Toast",
    triggerErrorToast: "Error Toast",
    toastSampleInfo: "Snapshot synchronized",
    toastSampleSuccess: "Verification checks passed",
    toastSampleError: "Host refused connection",
  },
  composerScenarios: {
    placeholder: "Describe a task… (Enter to send, Shift+Enter for newline)",
    textareaAriaLabel: "Task prompt",
    attachLabel: "Attach files",
    modeLabel: "Agent",
    modelLabel: "Claude Sonnet",
    sendLabel: "Send prompt",
    stopLabel: "Stop generation",
    hostBadgeLabel: "Local",
    contextLabel: "Context",
    approvalBanner: "Tool execution is waiting for approval.",
    errorBanner: "The request failed. Review your prompt and try again.",
    streamingBanner: "The agent is generating a response…",
    longPrompt:
      "Review keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\nReview keyboard navigation, responsive layout, and semantic tokens. 检查中英文长文本换行、输入法与移动端布局。\n",
    imeHint: "IME-safe Enter guard active, including WebKit keyCode 229.",
    attachToast: "Files attached (demo)",
    submittedToast: "Prompt submitted (demo)",
    stoppedToast: "Generation stopped (demo)",
    states: {
      ready: "Ready",
      streaming: "Streaming",
      approval: "Approval",
      longPrompt: "Long Prompt",
      error: "Error",
    },
  },
} as const;

export type TranslationResource = typeof en;
