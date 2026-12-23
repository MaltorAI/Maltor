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
    tokensLabel: "Tokens",
    maltorExtensionsHeading: "Maltor Extensions over Upstream",
    paginationLabel: "Adjacent entries",
    previousLabel: "Previous",
    nextLabel: "Next",
    origins: {
      shadcnNova: "shadcn base-nova (Base UI)",
      maltorComposite: "Maltor Composite",
      maltorBlock: "Maltor Block",
      maltorLayout: "Maltor Layout",
    },
    tableHeaders: {
      example: "Example",
      token: "Token / Class",
      usage: "Usage",
      variant: "Variant",
    },
  },
  extensions: {
    sidebarItemVariant:
      "Adds variant='sidebar' (with unified focus-ring) and sidebar / sidebar-touch (32px / 44px) sizes on Button so SidebarRail items render borderless 8px-radius rows without violating layout-only className gates.",
    edgeFadeAndViewportRef:
      "Adds edgeFade='vertical' (driven by Base UI native --scroll-area-overflow-y-* variables with pure-OKLCH mask), viewportRef forwarding, and floating trackless hover/scroll scrollbar styling.",
    insetFocusRing:
      "Applies focus-ring with data-focus-ring='inset' on ScrollArea viewport so the 1px opaque --ring core and 3px halo stay completely unclipped inside the overflow-hidden root.",
    expandedHitTarget:
      "Expands the 1px ResizableHandle hairline hit target from 4px to 10px centered on both axes with semantic hover/active token feedback.",
    seamlessHandleAppearance:
      "Adds appearance='seamless' on ResizableHandle with transparent resting state and a 12px/18px inset hover/active indicator tailored to rounded Γ-frame workspace edges.",
    imperativeRefExports:
      "Re-exports usePanelRef, useGroupRef, and imperative handle/size types from L1 Resizable so L4 layouts never import react-resizable-panels directly.",
    nonModalOverlayToggle:
      "Adds showOverlay?: boolean on SheetContent so desktop modal={false} drawers can keep the left canvas interactive without a dim backdrop.",
    slidingTabsIndicator:
      "Renders Base UI native Tabs.Indicator inside TabsList so active pill and underline tabs slide smoothly on GPU translate/size transitions.",
    unifiedFocusRing:
      "Applies the unified focus-ring utility (1px opaque --ring core + 3px halo) to borderless default Toggle items (and ToggleGroup / SegmentedControl) without adding a resting border.",
    semanticStatusToastIcons:
      "Maps info, success, warning, and error toast icons to Maltor semantic status solid tokens (--status-*).",
    directHookReexports:
      "Re-exports useMessageScroller, useMessageScrollerScrollable, and useMessageScrollerVisibility directly from @shadcn/react/message-scroller to satisfy oxlint unicorn/prefer-export-from without changing the upstream API.",
  },
  fonts: {
    triggerLabel: "Global font settings",
    title: "Fonts",
    description:
      "Independent font families and content sizes applied live across the workbench and apps/web.",
    sansLabel: "Interface & Prose (Sans)",
    sansHint:
      "Applies to UI controls, headings, conversation copy, and Markdown prose.",
    monoLabel: "Code & Terminal (Mono)",
    monoHint:
      "Applies to code blocks, diffs, lightweight editors, terminals, and metrics.",
    proseSizeLabel: "Prose size",
    codeSizeLabel: "Code / Terminal size",
    ligaturesLabel: "Code ligatures",
    ligaturesHint:
      "Terminals always disable ligatures via data-terminal-surface.",
    restoreDefaults: "Restore defaults",
    statusLoading: "Loading",
    statusError: "Load failed",
    toastReset: "Restored default fonts and sizes (Inter + JetBrains Mono)",
  },
  themeControls: {
    triggerLabel: "Global theme settings",
    buttonText: "Theme",
    title: "Theme & Code Palette",
    description:
      "Interface surfaces and code/terminal palettes switch independently in place.",
    uiPackLabel: "Interface Theme Pack",
    draftBadge: "Live draft",
    codeThemeLabel: "Code & Terminal Theme",
    codeThemeHint:
      "Selects a curated Shiki light/dark theme pair shared across code blocks, @pierre/diffs, and @xterm/xterm.",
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
          "Pure presentational foundations, shadcn base-nova primitives, Maltor composites, product blocks, and spatial layouts shared 1:1 with apps/web.",
      },
      colors: {
        nav: "Colors",
        title: "Colors & Surfaces",
        description:
          "Pure OKLCH three-step neutral surface hierarchy, crisp base-nova controls, semantic roles, and WCAG contrast guardrails.",
      },
      codeTerminal: {
        nav: "Code & Terminal",
        title: "Code, Diff & Terminal Themes",
        description:
          "Curated Shiki built-in light/dark theme pairs shared across code blocks, @pierre/diffs, and @xterm/xterm.",
      },
      typography: {
        nav: "Typography",
        title: "Typography",
        description:
          "Clear 7-level type scale, full GFM Markdown prose synced to --app-prose-size, and cleanly separated Mono telemetry, ligatures, and CLI probes.",
      },
      sizing: {
        nav: "Sizing & Space",
        title: "Sizing & Space",
        description:
          "4px spacing grid, compact 32px desktop heights from shadcn base-nova, mobile 44px touch guidance, and concentric border radius.",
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
      motion: {
        nav: "Motion",
        title: "Motion & Choreography",
        description:
          "CSS duration/easing tokens paired with zero-bounce motion/react springs, reduced-motion compliance, and 1-frame theme-switch suppression.",
      },
      button: {
        nav: "Button",
        title: "Button",
        description:
          "Primary action trigger with six semantic variants, four height sizes (24–36px), square icon buttons, and interactive states.",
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
          "Bordered single-line text input paired with accessible Field layout, descriptions, labels, and inline error messaging.",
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
          "Bordered single-option dropdown selector supporting grouped items and compact sizes.",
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
          "Pill and underline tab panels with Base UI native sliding indicator for switching related content views.",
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
          "Single or multi-select grouped toggle bar; use SegmentedControl for pill single-select settings.",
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
      resizable: {
        nav: "Resizable",
        title: "Resizable",
        description:
          "Horizontal and vertical resizable panel groups with 1px hairlines, 10px hit targets, keyboard stepping, and imperative ref hooks.",
      },
      toast: {
        nav: "Toast",
        title: "Toast",
        description:
          "Transient non-blocking status feedback anchored at the viewport edge.",
      },
      messageScroller: {
        nav: "Message Scroller",
        title: "Message Scroller",
        description:
          "Chat transcript scroll container powered by @shadcn/react with auto-scroll following, turn anchoring, and jump-to-latest control.",
      },
      message: {
        nav: "Message",
        title: "Message",
        description:
          "Structured conversation turn row composing avatar, header, aligned content, footer, and sender grouping.",
      },
      bubble: {
        nav: "Bubble",
        title: "Bubble",
        description:
          "Semantic chat message surface across seven variants (default, secondary, muted, tinted, outline, ghost, destructive) with reaction clusters.",
      },
      marker: {
        nav: "Marker",
        title: "Marker",
        description:
          "Timeline notes, centered date/checkpoint separators, and bottom-bordered status markers between conversation turns.",
      },
      trace: {
        nav: "Trace",
        title: "Trace",
        description:
          "Compact assistant activity rows for reasoning, tool runs, nested sub-steps, shimmer running states, and errors.",
      },
      attachment: {
        nav: "Attachment",
        title: "Attachment",
        description:
          "File and image attachment cards carrying idle, uploading, processing, error, and done states across three sizes and two orientations.",
      },
      collapsible: {
        nav: "Collapsible",
        title: "Collapsible",
        description:
          "Base UI disclosure primitive for expandable file trees, nested trace panels, and progressive details.",
      },
      segmentedControl: {
        nav: "Segmented Control",
        title: "Segmented Control",
        description:
          "Pill-track single-select switcher with zero-bounce spring sliding thumb for settings like Appearance and Viewport.",
      },
      colorChip: {
        nav: "Color Chip",
        title: "Color Chip",
        description:
          "Integrated OKLCH color input combining an inline native color swatch picker with base-nova Input.",
      },
      composer: {
        nav: "Composer",
        title: "TrayWell Composer",
        description:
          "Two-tier pure-Props agent prompt composer verified across desktop, tablet, and mobile viewports.",
      },
      markdown: {
        nav: "Markdown",
        title: "Streamdown Markdown",
        description:
          "Lazy-loaded pure-Props Markdown block wiring Shiki 4 themes, Mermaid, KaTeX math, CJK support, Hugeicons, Base UI link safety, and strict rehype-harden defaults.",
      },
      appShell: {
        nav: "App Shell",
        title: "App Shell",
        description:
          "Zero-business responsive Γ-frame application shell with fused 38px titlebar, resizable S0 sidebar, inset S1 workspace, and stable z-50 global modal overlays.",
      },
      workspacePanes: {
        nav: "Workspace Panes",
        title: "Workspace Panes",
        description:
          "Dual-layer multi-pane stage [(Main / Terminal) | Side] preserving zero-unmount state, uncontrolled drafts, and scrollTop across Swap, Expand, and Terminal transitions.",
      },
      sidebarRail: {
        nav: "Sidebar Rail",
        title: "Sidebar Rail",
        description:
          "Three-zone pure-slot navigation rail with short-window top compaction, dynamic OKLCH scroll fades, borderless footer, and x=8/16/24/40/64 redline primitives.",
      },
    },
  },
  intro: {
    cards: {
      colorsTitle: "Colors & Surfaces",
      colorsDesc:
        "Three-step OKLCH neutral surfaces, crisp base-nova controls, and WCAG guardrails.",
      codeTerminalTitle: "Code & Terminal Themes",
      codeTerminalDesc:
        "Curated Shiki built-in light/dark pairs driving code blocks, @pierre/diffs, and xterm ANSI 16 colors.",
      typographyTitle: "Typography & GFM Prose",
      typographyDesc:
        "Independent Sans/Mono presets, live Prose/Code sizes, GFM prose, and CLI probes.",
      motionTitle: "Motion & Choreography",
      motionDesc:
        "Zero-bounce springs, duration tokens, and 1-frame theme-switch suppression.",
      componentsTitle: "Components",
      componentsDesc:
        "26 shadcn base-nova primitives plus SegmentedControl and ColorChip composites.",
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
      "Live swatch, exact token/utility class, and plain-language usage across active ThemePacks.",
    roles: {
      background: "Primary page canvas behind workspace panels and docs.",
      card: "Floating S1 cards, plus the unified backdrop inherited by code blocks and terminals.",
      popover: "Elevated menus, popovers, dialogs, and inspector sheets.",
      sidebar:
        "Recessed S0 Γ-frame chrome (0.9702 Light / 0.16 Dark): fused titlebar and docked sidebar rail.",
      muted:
        "Subtle control hover/pressed fill, tray wells, and segmented tracks (0.945 Light / 0.255 Dark, cleanly separated from --sidebar).",
      input:
        "Border token (border-input) and dark translucent surface (dark:bg-input/30, dark:hover:bg-input/50) for base-nova inputs and selects.",
      accent:
        "Hover and active selection highlight in lists, menus, and navigation.",
      secondary:
        "Secondary buttons and muted pill badges without primary emphasis.",
      primary:
        "Primary CTA buttons, active toggles, and terminal cursor accent.",
      destructive: "Irreversible delete/stop actions and invalid form states.",
      ring: "Keyboard focus outline (>= 3:1 contrast against background, card, popover, muted, accent, and sidebar).",
    },
    contrastTitle: "WCAG Guardrails",
    contrastDesc:
      "Automated OKLCH contrast verification protects readable text, dark translucent inputs, and focus rings.",
    table: {
      pair: "Token Pair",
      minimum: "Minimum",
      rule: "Policy",
      textRule: "Body text and headings on primary and card surfaces",
      inputSoftRule:
        "Foreground and placeholder text over base-nova dark:bg-input/30 and dark:hover:bg-input/50 on background/card",
      mutedRule: "Secondary labels over interactive accent rows",
      focusRule:
        "1px opaque --ring core + 3px 50% halo across all 6 bearing surfaces (bordered upstream + focus-ring for borderless controls)",
      hairlineRule:
        "Structural framing exempt from 3:1 interactive boundary gate",
    },
  },
  codeTerminalDoc: {
    syntaxTitle: "Shiki Code Block",
    syntaxDesc:
      "Rendered live by @maltor/ui CodeBlock with lazy-loaded Shiki built-in themes and grammars synced to appearance.",
    diffTitle: "Real Diff View (@pierre/diffs)",
    diffDesc:
      "Pure-presentational @pierre/diffs viewer driven by the active Shiki theme pair and appearance props.",
    diffStyleLabel: "Diff layout",
    diffUnified: "Unified",
    diffSplit: "Split",
    terminalTitle: "Terminal ANSI 16 & Selection",
    terminalDesc:
      "Extracted live by resolveTerminalTheme() from the active Shiki theme JSON with deterministic fallbacks (apps/web xterm enforces minimumContrastRatio: 4.5).",
    pairsTitle: "Curated Shiki Theme Pairs",
    pairsDesc:
      "Each selection automatically switches between its official Shiki light and dark theme JSON on demand.",
    pairTable: {
      theme: "Theme",
      light: "Light (Shiki)",
      dark: "Dark (Shiki)",
    },
  },
  typographyDoc: {
    scaleTitle: "Type Scale",
    scaleDesc:
      "Seven clear hierarchy levels capped at 400 / 500 / 600 weights. Adjust Prose and Code sizes live from the top Fonts menu.",
    scaleUsage: {
      h1: "Top page title in document headers and workspace views.",
      h2: "Major section headings dividing distinct documentation or settings blocks.",
      h3: "Card titles, modal titles, and inspector subsection headings.",
      body: "Standard UI rows, settings labels, helper copy, and short descriptions.",
      prose:
        "Long-form agent replies and Markdown documents; scales live with global Prose size.",
      label:
        "Metadata badges, timestamps, table headers, and compact captions.",
      code: "Inline code, code fences, diffs, and terminals; scales live with global Code size.",
    },
    proseTitle: "Full GFM Markdown Prose",
    proseDesc:
      "Covers headings H1–H6, lists, GFM task checklists, nested blockquotes, strikethrough, tables, rules, and fenced code inside .maltor-prose.",
    monoTitle: "Mono Track: Metrics, Ligatures & CLI",
    monoDesc:
      "Three separate verification probes so tabular numerals, optional code ligatures, and terminal box-drawing never get conflated.",
    tabularHint:
      "tabular-nums locks every digit to equal width so streaming counters never jitter horizontally.",
    ligaturesCardTitle: "Character Disambiguation & Code Ligatures",
    ligaturesCardHint:
      "Toggle Code ligatures in the top-right Fonts menu to see operators like => and !== merge or separate in place.",
    ligaturesActive: "Ligatures: ON",
    ligaturesInactive: "Ligatures: OFF",
    disambiguationLabel: "Look-alike glyphs (zero/O, one/I/l)",
    codeLigaturesSampleLabel: "Code operators (responds to Code ligatures)",
    cliCardTitle: "Terminal CLI Box-Drawing Alignment",
    cliGlyphHeading:
      "Terminal surfaces enforce data-terminal-surface=true so ligatures are always disabled and box-drawing columns stay aligned.",
  },
  sizingDoc: {
    controlsTitle: "Control Height Scale",
    controlsDesc:
      "4px grid preserving shadcn base-nova compact 32px (h-8) desktop defaults.",
    concentricTitle: "Concentric Border Radius",
    concentricDesc:
      "Nested rounded containers follow outerRadius = innerRadius + padding.",
    table: {
      variant: "Variant",
      utility: "Tailwind Utility",
      height: "Height",
      usage: "Typical Use",
      xsUsage: "Compact inline tags, dense toolbar chips",
      smUsage: "Secondary toolbar actions, table rows, compact selects",
      defaultUsage: "Standard desktop buttons, inputs, and select triggers",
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
      "18% light / 20% dark — hover emphasis, swatch rings, and focused composer borders.",
    radiusTitle: "Radius Scale",
    radiusDesc:
      "All radii derive proportionally from --radius (base 10px / 0.625rem) so ThemePack edits scale smoothly.",
    radiusUsage: {
      sm: "Inline code pills, diff word highlights, tiny status chips.",
      md: "Menu items, table frames, inner compact controls.",
      lg: "Standard cards, code blocks, form containers.",
      xl: "Doc canvases, banners, inner concentric tray panels.",
      xxl: "Outer composer trays, sandbox frames, and stacked Toast cards.",
      full: "Segmented controls, pill badges, color swatches, avatar badges.",
    },
  },
  statusesDoc: {
    familiesTitle: "Status Families",
    familiesDesc:
      "Each family pairs icon + text with solid, subtle, border, and foreground tokens (never color-only).",
  },
  motionDoc: {
    racerTitle: "Duration & Easing Racer",
    racerDesc:
      "Compare Maltor's four timing tiers running the shared cubic-bezier(0.2, 0, 0, 1) ease-out curve.",
    replayRace: "Replay race",
    reducedMotionOn: "prefers-reduced-motion: reduce",
    reducedMotionOff: "prefers-reduced-motion: full",
    springTitle: "Zero-Bounce Spring & Asymmetric Enter / Exit",
    springDesc:
      "Sliding indicators use bounce: 0 springs; tactile press uses scale 0.96; panels enter briskly (150ms) and exit faster (100ms).",
    slidingPillLabel: "Sliding pill (MOTION_SPRING_TAB)",
    slidingPillHint:
      "Interruptible layoutId spring glides between options with zero rubbery overshoot.",
    segmentOverview: "Overview",
    segmentDiff: "Diff",
    segmentLogs: "Logs",
    tactileLabel: "Tactile press & asymmetric disclosure",
    pressMeButton: "Press & hold",
    hideDisclosure: "Hide panel",
    showDisclosure: "Show panel",
    disclosureBody:
      "Enters at 150ms (y: 4 -> 0) and exits faster at 100ms (y: 0 -> -2) so dismissals never feel sluggish.",
    tokensTitle: "Motion Token Specification",
    tokensDesc:
      "CSS custom properties in globals.css stay 1:1 with TypeScript constants in @maltor/ui/motion/presets.",
    tokenUsage: {
      instant: "Micro-feedback, hover transitions, and fast exit dismissals.",
      fast: "Popovers, dropdown opens, tooltips, and lightweight disclosures.",
      base: "Dialogs, modals, and panel state shifts.",
      slow: "Edge drawers (Sheet) and spatial sidebar transitions.",
      springTab:
        "SegmentedControl sliding thumb and directional state switches.",
      springDrawer:
        "Large spring-driven inspector drawers and collapsible panes.",
      pressScale:
        "Opt-in tactile press feedback on primary interactive targets.",
    },
    antiPatternsTitle: "When NOT to Animate",
    antiPatternsDesc:
      "Restraint keeps Maltor fast and legible during high-throughput multi-agent work.",
    antiTable: {
      surface: "Surface / Event",
      policy: "Policy",
      rationale: "Why",
      themeSwitchSurface: "Light / Dark & ThemePack switch",
      themeSwitchReason:
        "themeStore sets a 1-frame suppression flag so all surfaces snap cleanly without mismatched color smear.",
      streamingSurface: "Agent text streaming & PTY terminal output",
      noTransition: "Zero animation",
      streamingReason:
        "High-frequency chunks must render immediately at 60fps without lag or motion fatigue.",
      layoutSurface: "Box geometry (width, height, top, left)",
      layoutReason:
        "Restrict transitions to GPU-composited transform, translate, and opacity to prevent layout thrash.",
      reducedSurface: "OS Reduced Motion preference",
      reducedReason:
        "Root MotionProvider globally honors reducedMotion='user' across every animated composite.",
    },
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
  badgeDoc: {
    variantsTitle: "Variants & Roles",
    variantsDesc:
      "Choose badge emphasis based on whether metadata is primary, neutral, bordered, or alerting.",
    usage: {
      default: "High-emphasis active status or primary count tag.",
      secondary: "Neutral technical metadata (e.g. preset name, origin tag).",
      outline: "Low-noise inline tag over cards and documentation headers.",
      destructive: "Error state, load failure, or blocked check alert.",
      ghost: "Subtle inline label inside dense lists or toolbars.",
    },
  },
  cardDoc: {
    compositionTitle: "Card Structure & Density",
    compositionDesc:
      "Floating S1 container offering default and compact (size='sm') spacing with structured header, content, and footer slots.",
    table: {
      slot: "Slot",
      role: "Purpose",
      headerRole:
        "Title, description, and top-right CardAction badge or button.",
      contentRole: "Primary body content inheriting card foreground contrast.",
      footerRole:
        "Bottom action bar or summary strip aligned with card padding.",
    },
  },
  inputDoc: {
    statesTitle: "Field & Validation States",
    statesDesc:
      "Base-nova input keeps 16px (text-base) on mobile to prevent iOS auto-zoom, scaling to 14px on desktop.",
    labelTitle: "Disabled & Label Pairing",
    labelDesc: "Standalone Label and disabled Input presentation.",
  },
  dialogDoc: {
    interactiveTitle: "Standard & Destructive Dialogs",
  },
  popoverDoc: {
    interactiveTitle: "Anchored Floating Panel",
    interactiveDesc:
      "Click the trigger to inspect focus handling, Escape dismissal, and viewport-aware positioning.",
  },
  selectDoc: {
    interactiveTitle: "Grouped Dropdown Selector",
    interactiveDesc:
      "Base-nova bordered trigger with keyboard typeahead and compact sizes. Always wrap SelectItem rows in SelectGroup inside SelectContent so upstream p-1 concentric padding applies.",
    table: {
      defaultUsage: "Standard forms and settings popovers (32px).",
      smUsage:
        "Compact toolbars, sandbox headers, and paired size dropdowns (28px).",
    },
  },
  sheetDoc: {
    interactiveTitle: "Modal & Non-Modal Edge Drawers",
    interactiveDesc:
      "Test modal edge drawers (right, left, bottom) alongside Maltor's non-modal inspector mode (modal=false, showOverlay=false).",
    openNonModal: "Open non-modal inspector",
    table: {
      mode: "Mode",
      props: "Key Props",
      usage: "When to Use",
      modalMode: "Modal Drawer",
      modalUsage:
        "Mobile navigation menus and focused forms needing backdrop dim.",
      nonModalMode: "Desktop Inspector",
      nonModalUsage:
        "Live side customizers (like Theme Customizer) where the main canvas remains clickable.",
    },
  },
  switchDoc: {
    interactiveTitle: "Instant Boolean Toggles",
    interactiveDesc:
      "Use Switch for settings that take effect immediately without a submit button.",
    table: {
      defaultUsage: "Standard settings rows and preference popovers.",
      smUsage:
        "Dense toolbars such as the Break stress switch inside sandboxes.",
    },
  },
  tabsDoc: {
    variantsTitle: "Pill & Underline Tabs with Native Indicator",
    variantsDesc:
      "Powered by Base UI native Tabs.Indicator for smooth sliding transitions. Use Tabs when switching content panels; use SegmentedControl for standalone value pickers.",
    table: {
      defaultUsage:
        "Contained pill track for drawer sub-views (e.g. Visual / JSON in Theme Customizer).",
      lineUsage:
        "Minimal underline tabs for editorial headers and full-width section bars.",
    },
  },
  toggleDoc: {
    variantsTitle: "Two-State Toolbar Toggle",
    variantsDesc:
      "Pressable single button for independent toolbar switches (e.g. word wrap, pin panel).",
  },
  toggleGroupDoc: {
    interactiveTitle: "Single & Multi-Select Toggle Bar",
    interactiveDesc:
      "Supports multi-select filter chips as well as connected single-select bars. For smooth pill setting switchers, prefer SegmentedControl.",
  },
  tooltipDoc: {
    interactiveTitle: "Four-Edge Hover & Focus Hints",
    interactiveDesc:
      "Hover or focus each trigger to inspect directional placement and delayed reveal.",
  },
  separatorDoc: {
    orientationTitle: "Horizontal & Vertical Hairlines",
    orientationDesc:
      "1px semantic dividers separating vertical sections and inline horizontal toolbar groups.",
  },
  scrollAreaDoc: {
    previewTitle: "Geometry-Stable Scroll Container with Native Edge Fade",
    previewDesc:
      "Scroll inside the framed file list to inspect Base UI's floating trackless thumb and smooth vertical OKLCH edge fade without content width shift.",
  },
  resizableDoc: {
    interactiveTitle: "Horizontal & Nested Vertical Splits",
    interactiveDesc:
      "Drag any 1px hairline (10px hit target), double-click a handle to reset, or focus with Tab and step with arrow keys.",
    handleStyleLabel: "Handle style",
    hairlineMode: "Hairline",
    gripMode: "With grip",
    resetSizes: "Reset sizes",
    primaryLabel: "Primary Panel",
    primaryHint:
      "Top-left workspace pane inside a nested vertical ResizablePanelGroup.",
    secondaryLabel: "Docked Bottom Panel",
    secondaryHint:
      "Vertical split sibling — double-click the horizontal separator to restore 64% / 36%.",
    inspectorLabel: "Companion Panel",
    inspectorHint:
      "Right column sharing a 10px expanded hit target over a 1px semantic border.",
    interactionHint:
      "Supports pointer drag, Tab + Arrow keys stepping, double-click handle reset, and imperative usePanelRef().resize() calls.",
    table: {
      part: "Export / Extension",
      behavior: "Contract",
      groupBehavior:
        "Wraps react-resizable-panels Group and Panel with flex size-full orientation styling.",
      handleBehavior:
        "1px visual hairline with centered 10px (w-2.5 / h-2.5) hit target and semantic hover/active tokens.",
      seamlessBehavior:
        "Transparent at rest along rounded Γ-frame edges, revealing an inset 1px indicator only on hover, drag, or focus.",
      refsBehavior:
        "Re-exports usePanelRef, useGroupRef, and handle/size types so L4 layouts stay strictly inside the L1 wrapper boundary.",
    },
  },
  toastDoc: {
    interactiveTitle: "Transient Status Notifications",
  },
  segmentedControlDoc: {
    variantsTitle: "Text, Icon + Text & Icon-Only Switchers",
    variantsDesc:
      "Composes Base UI ToggleGroup with a zero-bounce spring thumb. Outer track height matches Button sm (28px) and default (32px) exactly.",
    heightParityHint:
      "Outer track height aligns 1:1 with Button sm (28px) and default (32px) so mixed toolbars stay level.",
    comparisonTitle: "SegmentedControl vs. Tabs vs. ToggleGroup",
    comparisonDesc:
      "Pick the right primitive by semantics so keyboard behavior and ARIA roles stay accurate.",
    table: {
      component: "Component",
      semantics: "ARIA & Motion",
      whenToUse: "Use For",
      segmentedSemantics:
        "Single-select pill track + motion/react spring thumb (layoutId)",
      segmentedUse:
        "Global or toolbar setting values without tab panels (Appearance, Viewport, Density).",
      tabsSemantics:
        "WAI-ARIA tablist + tabpanel + Base UI native Tabs.Indicator",
      tabsUse:
        "Switching mounted/unmounted content panels directly below the tab strip.",
      toggleGroupSemantics: "Single or multi-select toggle buttons",
      toggleGroupUse:
        "Multi-select filter bars (e.g. Lint + Test + Build) or rich-text toolbar formatting.",
    },
  },
  colorChipDoc: {
    interactiveTitle: "Integrated OKLCH Color Pill",
    interactiveDesc:
      "Click the left swatch to open the native OS color picker or edit the OKLCH string directly.",
    contractTitle: "Accessibility & Touch Contract",
    contractDesc:
      "Designed for both desktop Theme Customizer precision and Safari/iOS touch reliability.",
    table: {
      aspect: "Aspect",
      implementation: "Guarantee",
      surfaceLabel: "Unified input frame",
      surfaceValue:
        "Composes base-nova Input (border-input, dark:bg-input/30) with left swatch inset via indent-6.",
      pickerLabel: "Native swatch focus & touch",
      pickerValue:
        "Visible native <input type='color'> renders hexValue directly as a clipped circle (zero inline styles) with has-focus-visible:ring-2.",
      mobileLabel: "iOS zoom protection",
      mobileValue:
        "Inherits Input mobile 16px (text-base md:text-sm) sizing to prevent Safari auto-zoom.",
    },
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
    sandboxTitle: "Integrated Γ-Frame Workbench Sandbox",
    sandboxDesc:
      "Composes AppShell + SidebarRail + WorkspacePanes + Global Settings Modal across Desktop, Tablet (768px), Medium (680px Sheet), and Mobile (390px) viewports.",
    states: {
      default: "Default",
      settingsModal: "Settings modal",
      collapsed: "Sidebar collapsed",
      immersive: "Mobile immersive",
    },
    platforms: {
      macDesktop: "macOS Desktop",
      winLinuxDesktop: "Win / Linux",
      web: "Web",
    },
    breakpointsTitle: "Responsive Tiers & Overlay Contract",
    breakpointsDesc:
      "Container-measured breakpoint tiers keep workspace children mounted while adapting navigation chrome across desktop, medium, and compact viewports.",
    table: {
      tier: "Tier / Layer",
      range: "Condition",
      behavior: "Layout Contract",
      wideTier: "Wide",
      wideRange: ">= 1200px",
      wideBehavior:
        "Docked resizable S0 sidebar (216–400px, default 240px) + inset 12px-radius S1 workspace frame with 6px outer gutter.",
      expandedTier: "Expanded",
      expandedRange: "768–1199px",
      expandedBehavior:
        "Docked resizable sidebar preserved with clamped maximum width protecting minimum workspace width.",
      mediumTier: "Medium",
      mediumRange: "600–767px",
      mediumBehavior:
        "Sidebar converts to a modal left Sheet drawer (test via Medium 680px viewport) while workspace retains full width.",
      compactTier: "Compact",
      compactRange: "< 600px",
      compactBehavior:
        "Edge-to-edge workspace with pure-slot mobileNav bottom bar (hidden when mobileImmersive=true), safe-area insets, and VisualViewport keyboard offset.",
      overlaysTier: "Global Overlays",
      overlaysRange: "z-50 sibling slot",
      overlaysBehavior:
        "Mounted outside the workspace frame so opening/closing the Global Settings Modal covers the entire Γ-frame without unmounting active workspace state.",
    },
  },
  workspacePanesDoc: {
    sandboxTitle: "Multi-Pane Zero-Unmount Stage",
    sandboxDesc:
      "Type into drafts and scroll any pane, then toggle Hidden / Split / Expanded, Swap, and Terminal (Plan A) to verify Mount #1, drafts, and scrollTop remain intact.",
    states: {
      split: "Split",
      swapped: "Swapped",
      expanded: "Side expanded",
      terminal: "Terminal open",
    },
    contractTitle: "Dual-Layer Zero-Unmount Architecture",
    contractDesc:
      "Separates persistent content mounts from interactive Resizable tracks so layout transitions never remount editors, drafts, or terminals.",
    table: {
      mechanism: "Mechanism",
      guarantee: "Runtime Guarantee",
      layerMechanism: "Fixed 3-slot Content Layer + Resizable Track Layer",
      layerGuarantee:
        "main, terminal, and side stay mounted at fixed DOM indices with non-zero CSS custom-property boxes; occluded panes use inert + bg-card.",
      sideMechanism: "Side 3-state machine (hidden / split / expanded) + Swap",
      sideGuarantee:
        "Default split 304px (min 260px); Swap moves Side to the wide left column and Main to the right while keeping LTR drag direction consistent.",
      terminalMechanism: "Terminal Plan A (docked desktop / narrow takeover)",
      terminalGuarantee:
        "On >= 768px containers, Terminal docks under the wide left column (default 234px); on < 768px containers, Terminal elevates to full stage takeover.",
    },
  },
  sidebarRailDoc: {
    sandboxTitle: "Three-Zone Rail & Redline Alignment Sandbox",
    sandboxDesc:
      "Inspect 3-zone scrolling with OKLCH edge fades, borderless 48px footer, desktop/touch density, short-window top compaction, and x=8/16/24/40/64 redline guides.",
    states: {
      default: "Default",
      redlines: "Redlines ON",
      shortWindow: "Short window (<=600px)",
    },
    densities: {
      desktop: "Desktop (32px)",
      touch: "Touch (44px)",
    },
    redlinesTitle: "Shared Horizontal Redline Coordinates",
    redlinesDesc:
      "Every SidebarGroup, SidebarItem, SidebarBranch, and SidebarChildItem locks to five deterministic horizontal rails.",
    table: {
      axis: "Element",
      coordinate: "X Coordinate",
      anchor: "Implementation Anchor",
      pillAxis: "Row pill left edge",
      pillAnchor: "-mx-2 outset inside px-4 group (16 - 8 = 8px).",
      iconAxis: "Group label & parent icon",
      iconAnchor: "SidebarGroup px-4 padding + size-4 (16px) icon slot.",
      trunkAxis: "Parent icon center & branch trunk",
      trunkAnchor:
        "left-2 inside px-4 group (16 + 8 = 24px) with 7px rounded elbow and midpoint isLast stop.",
      labelAxis: "Parent label & child icon",
      labelAnchor:
        "16px icon + 8px gap = 40px; child rows reserve a 16px leading spacer.",
      childLabelAxis: "Child item label",
      childLabelAnchor: "40px child icon + 16px icon + 8px gap = 64px.",
    },
  },
  preview: {
    viewportGroupLabel: "Preview viewport",
    viewports: {
      desktop: "Desktop",
      tablet: "Tablet",
      medium: "Medium",
      mobile: "Mobile",
    },
    reset: "Reset preview",
    openStandalone: "Open standalone preview",
    scenarioLabel: "State",
    platformLabel: "Platform",
    densityLabel: "Density",
    breakModeLabel: "Break stress",
  },
  surfaceCards: {
    recessedTitle: "S0 Recessed",
    recessedToken: "bg-sidebar",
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
    strikethrough: "Deprecated legacy inline script",
    bulletOne: "Unified OKLCH surfaces and code palettes",
    bulletNested: "Zero runtime CDN requests — fully bundled local fonts",
    bulletTwo: "Prose and code font sizes scale proportionally",
    orderedHeading: "Verification Steps",
    stepOne: "Run full typecheck, oxlint, and Vitest conformance suites",
    stepTwo: "Inspect Desktop 1280px and Mobile 390px in both Light and Dark",
    checklistHeading: "GFM Task Checklist",
    taskDone: "Migrate primitives to shadcn base-nova with WCAG AA contrast",
    taskTodo: "Complete independent read-only audit before merging",
    quotePrimary:
      "Design tokens form a single source of truth shared 1:1 between apps/web and apps/design-system.",
    quoteNested: "Nested quotes remain visually distinct with subtle 3px bars.",
    tableHeading: "Surface Latency Breakdown",
    tableColSurface: "Surface",
    tableColToken: "Size Token",
    tableColLatency: "Render",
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
    toastSampleWarning: "Pending approval on worktree task",
    toastSampleError: "Daemon unreachable on port 14310",
    toastSampleLoading: "Running workspace verification…",
    toastSampleUndoTitle: "Archived agent session",
    toastSampleUndoDesc: "You can restore it within 5 seconds.",
    toastUndoAction: "Undo",
    toastUndoneResult: "Session restored",
    triggerInfoToast: "Info toast",
    triggerSuccessToast: "Success toast",
    triggerWarningToast: "Warning toast",
    triggerErrorToast: "Error toast",
    triggerUndoToast: "Undo action",
    triggerAsyncToast: "Async promise",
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
    note: "Toasts mount once at the root Toaster boundary, map icon colors to semantic status tokens, and natively support Undo actions and toast.promise() async states.",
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
    brand: "Shell Frame",
    workspaceTitle: "Primary Stage · Layout Preview",
    breakWorkspaceTitle:
      "Primary Stage · Extended-Unbroken-Workspace-Title-Overflow-Verification-Token-0042",
    fullscreenToggle: "Fullscreen",
    immersiveToggle: "Immersive",
    overlayToggle: "Mobile Overlay",
    openSettings: "Settings Modal",
    sideToggle: "Toggle inspector pane",
    terminalToggle: "Toggle terminal pane",
    primaryStageTitle: "Primary Stage",
    primaryStageDesc:
      "Toggle platform chrome, fullscreen release, compact modes, or Global Settings Modal below.",
    secondaryInspectorTitle: "Secondary Inspector",
    secondaryInspectorDesc:
      "Zero-business companion slot mounted inside WorkspacePanes alongside the primary stage.",
    terminalBufferTitle: "Terminal Buffer",
    terminalBufferLine: "ready — zero-business terminal placeholder surface",
    mountBadge: "Mount #{{count}}",
    draftLabel: "Live Workspace Draft (Persistence Probe)",
    draftPlaceholder: "Type a draft, then open and close Settings Modal…",
    draftDefault:
      "Edit this text, open Global Settings Modal from the sidebar footer or titlebar gear, then close it — Mount #1 and your draft stay intact.",
    persistenceHint:
      "Opening the Global Settings Modal renders in AppShell's sibling overlays slot (z-50) without unmounting WorkspacePanes.",
    sidebarQuickGroup: "Quick Entry",
    sidebarQuickHome: "Overview",
    sidebarQuickInbox: "Activity",
    sidebarItemsGroup: "Workspace Items",
    sidebarItemPrefix: "Workspace Item",
    sidebarChildPrefix: "Nested Entry",
    sidebarLinkItem: "Linked Reference",
    sidebarMoreAction: "Item options",
    hostStatusPlaceholder: "Slot OK",
    settingsButtonLabel: "Settings",
    mobileNavWorkspace: "Stage",
    mobileNavInspector: "Inspector",
    mobileNavSettings: "Settings",
    overlayBannerTitle: "Compact Fullscreen Takeover Layer",
    overlayBannerDesc:
      "Marks the underlying <main> stage inert on compact viewports while keeping workspace state mounted.",
    closeOverlay: "Close overlay",
    settingsModal: {
      title: "Global Settings Modal Placeholder",
      description:
        "Zero-business responsive dialog mounted in AppShell's z-50 overlays slot over the entire Γ-frame.",
      categoriesLabel: "Settings categories",
      catAppearance: "Appearance",
      catWorkspace: "Workspace",
      catShortcuts: "Shortcuts",
      catNetwork: "Connection",
      placeholderPrefDesc:
        "Placeholder preference controls verifying responsive two-column desktop and full-height mobile modal ergonomics.",
      placeholderSwitchA: "Placeholder boolean toggle A",
      placeholderSwitchB: "Placeholder boolean toggle B",
      placeholderSelectLabel: "Placeholder density option",
      placeholderOptStandard: "Standard",
      placeholderOptCompact: "Compact",
      persistenceProofNote:
        "Close this dialog to confirm the underlying workspace stayed at Mount #1 with your typed draft preserved.",
      close: "Done",
    },
  },
  workspacePanesSpecimen: {
    sideGroupLabel: "Side pane mode",
    sideHidden: "Hidden",
    sideSplit: "Split",
    sideExpanded: "Expanded",
    swapButton: "Swap",
    terminalButton: "Terminal (Plan A)",
    resetButton: "Reset",
    mainTitle: "Primary Stage",
    mainSubtitle: "Always mounted at persistent slot 0",
    sideTitle: "Secondary Inspector",
    sideSubtitle: "Always mounted at persistent slot 2",
    terminalTitle: "Terminal Buffer",
    terminalSubtitle:
      "Docked under wide left column (Plan A) or narrow takeover",
    mountBadge: "Mount #{{count}}",
    scrollLabel: "scrollTop",
    draftLabel: "Uncontrolled Draft Probe",
    draftDefaultMain: "Primary draft — type here then Swap or Expand…",
    draftDefaultSide: "Secondary draft — stays alive when Hidden or Swapped…",
    draftDefaultTerminal: "echo 'terminal draft persists across toggle'",
    rowPrefix: "Scrollable placeholder row",
    terminalRowPrefix: "stream-line",
    probeHint:
      "Type in any draft box and scroll any list, then click Swap, Expanded, Hidden, Split, or Terminal — every pane keeps Mount #1, draft text, and scrollTop.",
    returnFromTerminal: "Close terminal",
    handleHorizontalLabel: "Resize main and side panes",
    handleVerticalLabel: "Resize main and terminal panes",
  },
  sidebarRailSpecimen: {
    densityDesktop: "Desktop 32px",
    densityTouch: "Touch 44px",
    shortWindowToggle: "Short Window (<=600px)",
    redlinesToggle: "Redlines",
    railWidthLabel: "Width",
    railHeightLabel: "Height",
    topGroupLabel: "Fixed Top Zone",
    quickOverview: "Overview",
    quickCommand: "Command Slot",
    quickActivity: "Recent Slot",
    primaryGroupLabel: "Redline Primitives",
    activeRowLabel: "Active Item",
    branchParentLabel: "Branch Parent",
    branchChildOne: "Child Branch 1",
    branchChildTwo: "Child Branch 2",
    branchChildThree: "Last Child (isLast)",
    linkRowLabel: "Anchor Link Item",
    trailingMeta: "2m",
    moreActionLabel: "More actions",
    overflowGroupLabel: "Scrollable Overflow (16+)",
    overflowItemPrefix: "Navigation Item",
    breakLongPrefix: "Extended Navigation Item",
    footerSettings: "Settings",
    footerHostStatus: "Healthy",
    legendTitle: "Redline Guide",
    legendHint:
      "Toggle Redlines to verify icon edges, branch trunk (x=24), and label columns against the 5 shared horizontal rails.",
    scrollFadeHint:
      "Scroll the middle list to observe dynamic 14px OKLCH top/bottom edge fades while the bottom footer stays divider-free.",
  },
  messageScrollerDoc: {
    interactiveTitle: "Auto-Scroll & Jump-to-Latest",
    interactiveDesc:
      "Scroll upward to pause auto-scroll and reveal the floating MessageScrollerButton, then click it or append a new turn.",
  },
  messageScrollerSpecimen: {
    hint: "Scroll up to reveal the jump-to-latest button, or append a turn to observe auto-scroll.",
    appendButton: "Append turn",
    resetButton: "Reset",
    userRole: "You",
    assistantRole: "Maltor Agent",
    appendedUser: "User follow-up turn #{{count}} anchored as scrollAnchor.",
    appendedAssistant:
      "Assistant reply #{{count}} streamed cleanly into the active viewport.",
  },
  messageDoc: {
    layoutTitle: "Turn Alignment & Grouping",
    layoutDesc:
      "Align current-user messages to the end and group consecutive assistant turns with MessageGroup.",
  },
  messageSpecimen: {
    you: "You",
    userPrompt:
      "Show the current worktree status and verify all quality gates.",
    assistantFirst:
      "All 26 shadcn base-nova primitives are synced with zero Radix or Lucide imports.",
    assistantGhost:
      "Ghost bubbles align flush with MessageHeader and MessageFooter for long-form assistant prose.",
  },
  bubbleDoc: {
    variantsTitle: "Surface Variants",
    variantsDesc:
      "All seven semantic Bubble variants adapt live to the active UI ThemePack and light/dark appearance.",
    reactionsTitle: "Alignment & Reactions",
    reactionsDesc:
      "BubbleReactions anchors compact reaction badges to the bubble edge without manual absolute positioning.",
  },
  bubbleSpecimen: {
    sampleText: "Semantic {{variant}} bubble surface.",
    reactionEnd: "Verified Shiki 4 theme switching and lazy chunk isolation.",
    reactionStart: "All 159 @maltor/ui tests passed.",
  },
  markerDoc: {
    variantsTitle: "Marker Variants",
    variantsDesc:
      "Use default for inline system notes, separator for date or checkpoint dividers, and border for section summaries.",
  },
  markerSpecimen: {
    defaultNote: "Connected to local maltord (127.0.0.1:14310)",
    separatorDate: "Today",
    checkpoint: "Checkpoint · feat/walking-skeleton",
    borderNote: "Verification gate passed (0 errors)",
  },
  traceDoc: {
    statesTitle: "Activity States & Collapsible Runs",
    statesDesc:
      "TraceLine models running (shimmer), completed, pending, and error steps; wrap expandable details in TraceCollapsible.",
  },
  traceSpecimen: {
    runningTitle: "Scanning Streamdown chunk boundaries",
    thoughtTitle: "Thought for 420ms",
    thoughtBody:
      "Verified rehype-harden throws if non-wildcard prefixes omit defaultOrigin; enforcing https://maltor.invalid fallback.",
    nestedTitle: "Updated Markdown prose and CSS gates",
    pendingTitle: "Awaiting final pnpm check verification",
    errorTitle: "Blocked external tracker image in streaming mode",
  },
  attachmentDoc: {
    statesTitle: "Lifecycle States",
    statesDesc:
      "AttachmentGroup lays out horizontally scrollable attachment cards across done, uploading, processing, error, and idle states.",
    sizesTitle: "Sizes & Orientation",
    sizesDesc:
      "Supports default, sm, and xs horizontal cards plus compact vertical thumbnails.",
  },
  attachmentSpecimen: {
    downloadLabel: "Download attachment",
    downloadToast: "Attachment download action triggered",
    uploading: "Uploading… 64%",
    processing: "Indexing tokens…",
    errorDesc: "Exceeds 25 MB limit",
    removeLabel: "Remove attachment",
    removeToast: "Attachment removed",
    idleDesc: "Queued for upload",
  },
  collapsibleDoc: {
    interactiveTitle: "Controlled Disclosure",
    interactiveDesc:
      "Base UI Collapsible composes with Button via the render prop for file trees and progressive sections.",
  },
  collapsibleSpecimen: {
    fileCount: "{{count}} files",
  },
  markdownDoc: {
    sandboxTitle: "Streaming & Static Viewport Sandbox",
    sandboxDesc:
      "Switch between streaming and static modes, replay or pause realistic token streaming, test fade/blur animation and caret props, inspect incomplete syntax handling, and verify controlled file:// badges plus 390px mobile overflow.",
    modeLabel: "Markdown mode",
    modes: {
      streaming: "Streaming",
      static: "Static",
    },
    securityTitle: "Security & Lazy-Loading Contract",
    securityDesc:
      "Default rehype-harden rules, controlled file:// badge boundaries, streaming motion isolation, and dynamic chunk splits.",
    table: {
      policy: "Boundary",
      streaming: "Streaming mode",
      static: "Static mode",
      imagesPolicy: "Images (rehype-harden)",
      imagesStreaming:
        "External, data:, blob:, and relative images blocked by default",
      imagesStatic:
        "Relative local images allowed only when allowRelativeImages=true; external & data: stay blocked",
      linksPolicy: "Links & Safety Dialog",
      linksBehavior:
        "Blocks javascript:/data: schemes; clicking safe external links opens Base UI Dialog confirmation",
      fileLinksPolicy: "Controlled file:// Badges",
      fileLinksBehavior:
        "Blocked unless onFileOpen is provided; local paths/lines render focusable <button> badges (never <a href='file://'>), blocking remote hosts and forged tags",
      motionPolicy: "Animated & Caret Props",
      motionStreaming:
        "Active only when isAnimating=true (fade/blur + circle/block caret), respecting prefers-reduced-motion",
      motionStatic: "Always disabled even if isAnimating=true is passed",
      chunksPolicy: "Bundle Splitting",
      chunksValue:
        "streamdown (+ styles.css), mermaid, katex (+ CSS), and Shiki grammars stay outside first-paint entry chunks",
    },
  },
  markdownSpecimen: {
    replayStream: "Replay stream",
    pauseStream: "Pause",
    resumeStream: "Resume",
    incompleteToggle: "Incomplete syntax",
    incompleteHint:
      "Toggle Streaming vs. Static above to compare live remend completion and Mermaid fence gating against raw unclosed Markdown.",
    incompleteSpecimens: {
      bold: "Unclosed bold (**)",
      link: "Unclosed link ([text](url)",
      math: "Unclosed math ($$)",
      mermaid: "Open Mermaid fence",
    },
    animatedLabel: "Animated",
    animated: {
      fade: "Fade",
      blur: "Blur",
      none: "None",
    },
    caretLabel: "Caret",
    caret: {
      none: "None",
      circle: "Circle",
      block: "Block",
    },
    linkConfirmedToast: "Link confirmed via Base UI Dialog",
    fileOpenedToast: "Controlled file:// callback triggered",
    labels: {
      copyCode: "Copy code",
      copied: "Copied",
      loading: "Loading markdown…",
      mermaidAriaLabel: "Mermaid diagram",
      mermaidError: "Failed to render diagram",
      linkSafetyTitle: "Open external link",
      linkSafetyDescription:
        "Confirm the destination URL before opening it outside Maltor.",
      linkSafetyCancel: "Cancel",
      linkSafetyConfirm: "Open link",
      copyLink: "Copy link",
      close: "Close",
    },
  },
};

export type TranslationResource = typeof en;
