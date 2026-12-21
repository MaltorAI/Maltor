export const en = {
  shell: {
    brand: "Maltor Design System",
    tagline: "Single source of truth shared with apps/web via @maltor/ui.",
    catalogNav: "Design system sections",
    openMenu: "Open navigation menu",
    collapseSidebar: "Collapse sidebar",
    expandSidebar: "Expand sidebar",
  },
  appearance: {
    label: "Appearance",
    system: "System",
    light: "Light",
    dark: "Dark",
  },
  doc: {
    exportPathLabel: "Import",
    paginationLabel: "Adjacent entries",
    previousLabel: "Previous",
    nextLabel: "Next",
  },
  fonts: {
    triggerLabel: "Global font settings",
    title: "Fonts",
    description:
      "Independent font channels applied globally across the workbench and apps/web.",
    sansLabel: "Interface & Prose (Sans)",
    sansHint:
      "Applies to UI controls, headings, conversation copy, and Markdown prose.",
    monoLabel: "Code & Terminal (Mono)",
    monoHint:
      "Applies to code blocks, diffs, lightweight editors, terminals, and metrics.",
    ligaturesLabel: "Code ligatures",
    ligaturesHint:
      "Terminals always disable ligatures via data-terminal-surface.",
    restoreDefaults: "Restore defaults",
    statusLoading: "Loading",
    statusError: "Load failed",
    toastReset: "Restored default fonts (Inter + JetBrains Mono)",
  },
  themeControls: {
    triggerLabel: "Global theme settings",
    buttonText: "Theme",
    title: "Theme & Code Palette",
    description:
      "Interface surfaces and code/terminal palettes switch independently in place.",
    uiPackLabel: "Interface Theme Pack",
    draftBadge: "Live draft",
    codeThemeLabel: "Code & Terminal Palette",
    codeThemeHint:
      "Drives syntax tokens, diff highlights, and xterm ANSI 16 colors while inheriting UI surfaces.",
    customizeAction: "Customize Theme…",
  },
  customizer: {
    title: "Theme Customizer",
    description:
      "Adjust OKLCH tokens live without leaving the current page. Drafts stay transient until saved.",
    tabs: {
      visual: "Visual",
      json: "JSON & Packs",
    },
    nameLabel: "Pack name",
    idLabel: "Pack ID",
    radiusLabel: "Base radius",
    tokensHeading: "Core OKLCH tokens ({{mode}})",
    contrastHeading: "WCAG contrast check",
    contrastPass: "All core text (4.5:1) and focus (3:1) checks pass.",
    cancelDraft: "Cancel draft",
    savePack: "Save custom pack",
    savedToast: "Saved and activated custom theme pack",
    saveFailed: "Unable to save theme pack",
  },
  packs: {
    customHeading: "Saved custom packs",
    noCustomPacks:
      "No custom packs saved yet. Save a visual draft or import JSON below.",
    active: "Active",
    apply: "Apply",
    removePack: "Remove custom theme pack",
    resetDefault: "Reset to Neutral",
    jsonLabel: "ThemePack JSON",
    jsonPlaceholder:
      "Paste a MaltorThemePack JSON payload with oklch(...) tokens…",
    jsonHint:
      "Only whitelisted keys and single-line oklch(...) colors are accepted.",
    loadSponsorSample: "Load sample",
    copyCurrentJson: "Copy active JSON",
    validateAndImport: "Validate & import",
    copiedToast: "Copied ThemePack JSON to clipboard",
    importedToast: "Imported and activated custom theme pack",
    removedToast: "Removed custom theme pack",
    contrastWarningDescription:
      "{{count}} contrast warning(s) detected (non-blocking).",
  },
  deletePackDialog: {
    title: "Delete custom theme pack",
    description:
      'Permanently delete "{{name}}"? If active, appearance falls back to Pure Neutral.',
    cancel: "Cancel",
    confirm: "Delete theme pack",
  },
  catalog: {
    layers: {
      foundations: "Foundations",
      components: "Components",
      blocks: "Blocks",
      layouts: "Layouts",
      scenarios: "Scenarios",
    },
    categories: {
      primitive: "Primitive",
      composite: "Composite",
    },
    items: {
      introduction: {
        nav: "Introduction",
        title: "Maltor Design System",
        description:
          "Pure presentational foundations, Base UI components, product blocks, and spatial layouts shared 1:1 with apps/web.",
      },
      colors: {
        nav: "Colors",
        title: "Colors & Surfaces",
        description:
          "Pure OKLCH three-step neutral surface hierarchy, semantic interactive roles, and WCAG contrast guardrails.",
      },
      codeTerminal: {
        nav: "Code & Terminal",
        title: "Code, Diff & Terminal Themes",
        description:
          "Unified OKLCH syntax, diff, and ANSI 16-color tokens bridging xterm.js, Shiki v4, and CodeMirror 6.",
      },
      typography: {
        nav: "Typography",
        title: "Typography",
        description:
          "Interface & Prose Sans track, Code & Terminal Mono track, bilingual CJK rendering, tabular numerals, and CLI glyph alignment.",
      },
      sizing: {
        nav: "Sizing & Space",
        title: "Sizing & Space",
        description:
          "4px spacing grid, desktop 32px control heights, mobile 44px touch guidance, and concentric border radius.",
      },
      materials: {
        nav: "Materials",
        title: "Materials & Radius",
        description:
          "Translucent hairline borders, surface contrast steps, and proportional radius tokens.",
      },
      statuses: {
        nav: "Statuses",
        title: "Status Semantics",
        description:
          "Four semantic status families (Info, Success, Warning, Danger) with solid, subtle, border, and foreground slots.",
      },
      button: {
        nav: "Button",
        title: "Button",
        description:
          "Primary action trigger with six visual variants, four height sizes (24–36px), icon buttons, and full interaction states.",
      },
      badge: {
        nav: "Badge",
        title: "Badge",
        description:
          "Compact metadata and status pill indicators built on semantic surface tokens.",
      },
      card: {
        nav: "Card",
        title: "Card",
        description:
          "Elevated S1 surface container with structured header, action, content, and footer slots.",
      },
      input: {
        nav: "Input & Field",
        title: "Input, Field & Label",
        description:
          "Single-line text input paired with accessible Field layout, descriptions, labels, and inline error messaging.",
      },
      dialog: {
        nav: "Dialog",
        title: "Dialog",
        description:
          "Modal dialog primitive for structured confirmations and irreversible destructive actions.",
      },
      popover: {
        nav: "Popover",
        title: "Popover",
        description:
          "Anchored floating panel for lightweight inline settings and contextual controls.",
      },
      select: {
        nav: "Select",
        title: "Select",
        description:
          "Accessible single-option dropdown selector supporting grouped items and compact sizes.",
      },
      sheet: {
        nav: "Sheet",
        title: "Sheet",
        description:
          "Edge-anchored side drawer supporting both modal mobile panels and non-modal desktop inspectors.",
      },
      switch: {
        nav: "Switch",
        title: "Switch",
        description:
          "Binary toggle control for instant boolean settings with default and compact sizes.",
      },
      tabs: {
        nav: "Tabs",
        title: "Tabs",
        description:
          "Segmented pill and underline tab panels for switching related views in place.",
      },
      toggle: {
        nav: "Toggle",
        title: "Toggle",
        description:
          "Two-state pressable toolbar button supporting ghost and outlined surfaces.",
      },
      toggleGroup: {
        nav: "Toggle Group",
        title: "Toggle Group",
        description:
          "Single or multi-select segmented toggle bar used for appearance and viewport switchers.",
      },
      tooltip: {
        nav: "Tooltip",
        title: "Tooltip",
        description:
          "Directional hover and focus hint for icon buttons and compact toolbar controls.",
      },
      separator: {
        nav: "Separator",
        title: "Separator",
        description:
          "1px horizontal and vertical hairline dividers separating structural groups.",
      },
      scrollArea: {
        nav: "Scroll Area",
        title: "Scroll Area",
        description:
          "Custom scrollbar container preserving layout geometry inside sidebars and drawers.",
      },
      toast: {
        nav: "Toast",
        title: "Toast",
        description:
          "Transient non-blocking status feedback anchored at the viewport edge.",
      },
      composer: {
        nav: "Composer",
        title: "TrayWell Composer",
        description:
          "Two-tier pure-Props agent prompt composer verified across desktop, tablet, and mobile viewports.",
      },
      appShell: {
        nav: "App Shell",
        title: "App Shell",
        description:
          "Responsive desktop and mobile application frame with collapsible sidebar and inset workspace canvas.",
      },
    },
  },
  intro: {
    cards: {
      colorsTitle: "Colors & Surfaces",
      colorsDesc:
        "Three-step OKLCH neutral surfaces, hairlines, and status roles.",
      codeTerminalTitle: "Code & Terminal Themes",
      codeTerminalDesc:
        "Unified syntax, diff, and ANSI 16-color tokens across 4 palettes.",
      typographyTitle: "Typography",
      typographyDesc:
        "Independent Sans & Mono channels, Prose rhythm, and CLI glyph alignment.",
      componentsTitle: "Components",
      componentsDesc:
        "All 18 Base UI primitives tested live on active global theme and fonts.",
      blocksTitle: "Blocks",
      blocksDesc:
        "Multi-surface product blocks verified across Desktop, Tablet, and Mobile 390px.",
      layoutsTitle: "Layouts",
      layoutsDesc:
        "Edge-to-edge spatial shells tested inside real responsive viewport frames.",
    },
  },
  colorsDoc: {
    elevationTitle: "Surface Elevation",
    elevationDesc:
      "Three neutral lightness tiers establish hierarchy without heavy drop shadows.",
    semanticTitle: "Semantic Color Roles",
    semanticDesc:
      "All surfaces, actions, and focus rings respond immediately to active ThemePacks.",
    contrastTitle: "WCAG Guardrails",
    contrastDesc:
      "Automated OKLCH contrast verification protects readable text and focus rings.",
    table: {
      pair: "Token Pair",
      minimum: "Minimum",
      rule: "Policy",
      textRule: "Body text and headings on primary surfaces",
      mutedRule: "Secondary labels over interactive accent rows",
      focusRule: "Keyboard focus ring anchored by 1px core border",
      hairlineRule:
        "Structural framing exempt from 3:1 interactive boundary gate",
    },
  },
  codeTerminalDoc: {
    syntaxTitle: "Syntax Highlighting",
    syntaxDesc:
      "12 semantic --code-* roles adapt automatically while inheriting --card from the active UI ThemePack.",
    diffTitle: "Diff Surface",
    diffDesc:
      "6 --diff-* tokens highlight added and removed lines plus inline word-level changes.",
    terminalTitle: "Terminal ANSI 16 & Selection",
    terminalDesc:
      "Live output of resolveTerminalTheme() shared directly with apps/web @xterm/xterm (selection preserves alpha).",
    bridgesTitle: "Engine Integration Maps",
    bridgesDesc:
      "Zero-dependency variable contracts ready for Shiki v4 (streamdown / @pierre/diffs) and CodeMirror 6.",
  },
  typographyDoc: {
    scaleTitle: "Type Scale",
    scaleDesc:
      "Three weights (400 / 500 / 600) across UI Sans, Prose, and Mono tracks.",
    proseTitle: "Markdown Prose",
    proseDesc:
      "65ch reading measure, 1.65 line-height, CJK synthetic-italic prevention, and monospace inline code.",
    monoTitle: "Tabular Metrics & CLI Alignment",
    monoDesc:
      "Verify zero width jitter with tabular-nums and inspect box-drawing alignment with terminal ligatures disabled.",
    cliGlyphHeading:
      "Terminal surface (data-terminal-surface=true, ligatures off)",
  },
  sizingDoc: {
    controlsTitle: "Control Height Scale",
    controlsDesc:
      "4px grid with compact 32px desktop default heights from shadcn base-nova.",
    concentricTitle: "Concentric Border Radius",
    concentricDesc:
      "Nested rounded containers follow outerRadius = innerRadius + padding.",
    table: {
      variant: "Variant",
      utility: "Tailwind Utility",
      height: "Height",
      usage: "Typical Use",
      xsUsage: "Compact inline tags, dense toolbar chips",
      smUsage: "Secondary toolbar actions, table rows",
      defaultUsage: "Standard desktop buttons and text inputs",
      lgUsage:
        "Prominent dialog or hero actions (mobile touch >= 44px via padding/target)",
    },
  },
  materialsDoc: {
    hairlinesTitle: "Hairline Borders",
    hairlinesDesc:
      "Translucent OKLCH borders keep framing crisp across both light and dark surfaces.",
    hairlineNote:
      "7% light / 8% dark — subtle architectural dividers and card outlines.",
    hairlineStrongNote:
      "18% light / 20% dark — hover emphasis and focused composer border.",
    radiusTitle: "Radius Scale",
    radiusDesc:
      "All radii derive proportionally from --radius so ThemePack edits scale smoothly.",
  },
  statusesDoc: {
    familiesTitle: "Status Families",
    familiesDesc:
      "Each family pairs icon + label with solid, subtle, border, and foreground tokens.",
  },
  buttonDoc: {
    variantsTitle: "Variants",
    variantsDesc:
      "Six semantic button variants for primary, secondary, subtle, and destructive flows.",
    sizesTitle: "Sizes",
    sizesDesc:
      "Four height tiers (24px, 28px, 32px, 36px) plus matching square icon buttons.",
    statesTitle: "Micro Interaction States",
    statesDesc:
      "Toggle selected, loading, and disabled states directly on the live surface.",
  },
  inputDoc: {
    statesTitle: "Field & Validation States",
    statesDesc:
      "Mobile inputs use 16px (text-base) to prevent iOS auto-zoom, scaling to 14px on desktop.",
    labelTitle: "Disabled & Label Pairing",
    labelDesc: "Standalone Label and disabled Input presentation.",
  },
  componentsDoc: {
    variantsTitle: "Variants",
    variantsDesc: "Live component variants rendered directly from @maltor/ui.",
    compositionTitle: "Composition",
    compositionDesc: "Structured slot usage matching apps/web conventions.",
    interactiveTitle: "Interactive Preview",
    interactiveDesc:
      "Test keyboard navigation, focus rings, and floating alignment directly.",
  },
  composerDoc: {
    sandboxTitle: "Multi-Surface Viewport Sandbox",
    sandboxDesc:
      "Switch Desktop, Tablet, and Mobile 390px orthogonally with state branches and hostile break inputs.",
    surfacesTitle: "Desktop vs. Mobile Surface Contract",
    surfacesDesc:
      "Blocks may adopt distinct mobile layout and touch interaction models; verify both surfaces here.",
    table: {
      axis: "Dimension",
      desktop: "Desktop / Web",
      mobile: "Mobile (390×844)",
      inputAxis: "Input typography",
      toolbarAxis: "Controls & density",
      toolbarDesktop:
        "Full inline toolbar with hover feedback and compact 32px controls",
      toolbarMobile:
        "Touch-first targets, narrower action bar, non-critical controls fold cleanly",
      imeAxis: "Submission & IME",
    },
  },
  appShellDoc: {
    sandboxTitle: "Responsive Shell Sandbox",
    sandboxDesc:
      "Edge-to-edge iframe preview validating collapsible desktop sidebar and mobile header layout.",
  },
  preview: {
    viewportGroupLabel: "Preview viewport",
    viewports: {
      desktop: "Desktop",
      tablet: "Tablet",
      mobile: "Mobile",
    },
    reset: "Reset preview",
    openStandalone: "Open standalone preview",
    scenarioLabel: "State",
    breakModeLabel: "Break stress",
  },
  surfaceCards: {
    recessedTitle: "S0 Recessed",
    recessedToken: "bg-muted / bg-sidebar",
    canvasTitle: "S1 Canvas & Card",
    canvasToken: "bg-background / bg-card + border-hairline",
    interactiveTitle: "S2 Interactive",
    interactiveToken: "bg-accent + border-hairline-strong",
  },
  statusCards: {
    infoTitle: "Info",
    infoLabel: "Syncing",
    infoDesc: "Background stream or neutral system telemetry.",
    successTitle: "Success",
    successLabel: "Healthy",
    successDesc: "Verified gate pass or connected host state.",
    warningTitle: "Warning",
    warningLabel: "Approval",
    warningDesc: "Pending human decision or elevated permission.",
    dangerTitle: "Danger",
    dangerLabel: "Failed",
    dangerDesc: "Unreachable daemon, error, or destructive action.",
  },
  typeSpecimen: {
    h1Sample: "H1 Page Title · 页面主标题",
    h2Sample: "H2 Section Heading · 章节标题",
    h3Sample: "H3 Card Title · 卡片标题",
    bodySample: "Body SM · Standard workspace list row and form helper copy.",
    proseSample:
      "Prose · Designed for comfortable long-form bilingual reading at 65ch line length.",
    labelSample: "Label XS · METADATA & BADGE",
    proseTitle: "Verification Summary",
    summary: "Key Findings",
    result: "All automated checks passed.",
    details: "Inspect detailed evidence",
    command: "Executed Command",
    emphasis: "Italic emphasis stays upright for CJK glyphs",
    output: "Console Output",
    note: "Footnote",
    duration: "Elapsed",
    monoLabel: "Tabular Mono Telemetry",
    elapsedLabel: "Elapsed",
    tokensLabel: "Tokens",
    simulateTick: "Simulate tick",
    resetCounter: "Reset",
  },
  primitivesMatrix: {
    selectedButton: "Toggle selected",
    loadingButton: "Sync host",
    toggleLoading: "Toggle loading",
    disabledButton: "Disabled",
    states: {
      default: "Default",
      hover: "Hover",
      active: "Active",
      focusVisible: "Focus-Visible",
      selected: "Selected",
      loading: "Loading",
      disabled: "Disabled",
      error: "Error",
    },
    inputLabel: "Host endpoint",
    inputPlaceholder: "http://127.0.0.1:14310",
    inputHint: "Uses 16px font on mobile to prevent Safari zoom.",
    invalidInputLabel: "Invalid token",
    invalidInputValue: "not-a-valid-url",
    invalidInputError: "Must start with http://127.0.0.1 or https://.",
    toastSampleInfo: "Synchronizing host metadata",
    toastSampleSuccess: "Theme pack saved cleanly",
    toastSampleError: "Daemon unreachable on port 14310",
    triggerInfoToast: "Info toast",
    triggerSuccessToast: "Success toast",
    triggerErrorToast: "Error toast",
  },
  dialogSpecimen: {
    openStandard: "Open standard dialog",
    openDestructive: "Open destructive confirmation",
    standardTitle: "Workspace configuration",
    standardDesc:
      "Dialogs enforce focus trapping, Escape dismissal, and semantic surface elevation.",
    destructiveTitle: "Remove remote host",
    destructiveDesc:
      'Disconnect and delete "{{name}}"? Active agent sessions on that host will detach.',
    confirmAction: "Remove host",
    confirmedToast: "Confirmed destructive dialog action",
    note: "Irreversible actions always require explicit verb + object confirmation.",
  },
  toastSpecimen: {
    note: "Toasts mount once at the root Toaster boundary and respect reduced motion.",
  },
  composerScenarios: {
    states: {
      ready: "Ready",
      streaming: "Streaming",
      approval: "Approval",
      longPrompt: "Long prompt",
      error: "Error",
    },
    placeholder: "Ask Maltor to plan, inspect, or edit…",
    longPrompt:
      "请对比 packages/ui 与 apps/web 的主题令牌同步链路，确认暗色模式、Warm Parchment 主题包以及 xterm ANSI 16 色在 390px 移动端和 1280px 桌面端都能无抖动热切换。",
    textareaAriaLabel: "Agent prompt input",
    attachLabel: "Attach context",
    modeLabel: "Code",
    modelLabel: "Gemini Neon",
    sendLabel: "Send prompt",
    stopLabel: "Stop run",
    hostBadgeLabel: "Local",
    contextLabel: "Context",
    approvalBanner: "Pending approval: run pnpm check in worktree",
    errorBanner: "Last turn timed out; retry or inspect daemon logs",
    streamingBanner: "Streaming response from agent…",
    attachToast: "Attachment menu triggered",
    stoppedToast: "Stopped active run",
    submittedToast: "Prompt submitted",
    imeHint: "Supports Safari/WebKit CJK IME keyCode 229 composition guard.",
  },
  appShellSpecimen: {
    brand: "Maltor",
    workspaceTitle: "MaltorAI / Maltor",
    localHost: "Local Daemon",
    remoteHost: "Staging VPS",
    canvasHeading: "Inset Workspace Canvas",
    canvasBody:
      "Resize between Desktop, Tablet, and Mobile viewports above to verify sidebar collapse and mobile header ergonomics.",
  },
};

export type TranslationResource = typeof en;
