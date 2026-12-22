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
      shadcnRhea: "shadcn base-rhea (Base UI)",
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
    nonModalOverlayToggle:
      "Adds showOverlay?: boolean on SheetContent so desktop modal={false} drawers can keep the left canvas interactive without a dim backdrop.",
    slidingTabsIndicator:
      "Renders Base UI native Tabs.Indicator inside TabsList so active pill and underline tabs slide smoothly on GPU translate/size transitions.",
    semanticStatusToastIcons:
      "Maps info, success, warning, and error toast icons to Maltor semantic status foreground tokens (--status-*-foreground).",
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
          "Pure presentational foundations, shadcn base-rhea primitives, Maltor composites, product blocks, and spatial layouts shared 1:1 with apps/web.",
      },
      colors: {
        nav: "Colors",
        title: "Colors & Surfaces",
        description:
          "Pure OKLCH three-step neutral surface hierarchy, soft-filled base-rhea controls, semantic roles, and WCAG contrast guardrails.",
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
          "Clear 7-level type scale, full GFM Markdown prose synced to --app-prose-size, and cleanly separated Mono telemetry, ligatures, and CLI probes.",
      },
      sizing: {
        nav: "Sizing & Space",
        title: "Sizing & Space",
        description:
          "4px spacing grid, compact 32px desktop heights from shadcn base-rhea, mobile 44px touch guidance, and concentric border radius.",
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
          "Soft-filled single-line text input paired with accessible Field layout, descriptions, labels, and inline error messaging.",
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
          "Soft-filled pill single-option dropdown selector supporting grouped items and compact sizes.",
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
      toast: {
        nav: "Toast",
        title: "Toast",
        description:
          "Transient non-blocking status feedback anchored at the viewport edge.",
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
          "Integrated soft-filled OKLCH color pill combining an inline native color swatch picker with base-rhea Input.",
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
        "Three-step OKLCH neutral surfaces, soft-filled input pills, and WCAG guardrails.",
      codeTerminalTitle: "Code & Terminal Themes",
      codeTerminalDesc:
        "Unified syntax, diff, and ANSI 16-color tokens across 4 palettes.",
      typographyTitle: "Typography & GFM Prose",
      typographyDesc:
        "Independent Sans/Mono presets, live Prose/Code sizes, GFM prose, and CLI probes.",
      motionTitle: "Motion & Choreography",
      motionDesc:
        "Zero-bounce springs, duration tokens, and 1-frame theme-switch suppression.",
      componentsTitle: "Components",
      componentsDesc:
        "18 shadcn base-rhea primitives plus SegmentedControl and ColorChip composites.",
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
      muted:
        "Recessed S0 tracks: sidebar chrome, tray wells, and segmented tracks.",
      input:
        "Soft-filled borderless pill background (bg-input/50) for base-rhea inputs and selects.",
      accent:
        "Hover and active selection highlight in lists, menus, and navigation.",
      secondary:
        "Secondary buttons and muted pill badges without primary emphasis.",
      primary:
        "Primary CTA buttons, active toggles, and terminal cursor accent.",
      destructive: "Irreversible delete/stop actions and invalid form states.",
      ring: "Keyboard focus outline (>= 3:1 contrast against background, card, and accent).",
    },
    contrastTitle: "WCAG Guardrails",
    contrastDesc:
      "Automated OKLCH contrast verification protects readable text, soft inputs, and focus rings.",
    table: {
      pair: "Token Pair",
      minimum: "Minimum",
      rule: "Policy",
      textRule: "Body text and headings on primary and card surfaces",
      inputSoftRule:
        "Foreground and placeholder text over base-rhea bg-input/50 composited on background/card",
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
      "4px grid preserving shadcn base-rhea compact 32px (h-8) desktop defaults.",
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
      xxl: "Outer composer trays, sandbox frames, base-rhea soft inputs.",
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
      "Soft-filled base-rhea input keeps 16px (text-base) on mobile to prevent iOS auto-zoom, scaling to 14px on desktop.",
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
    interactiveTitle: "Soft-Filled Pill Selector",
    interactiveDesc:
      "Base-rhea borderless soft-filled trigger with keyboard typeahead and compact sizes. Always wrap SelectItem rows in SelectGroup inside SelectContent so upstream p-1 concentric padding applies.",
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
    previewTitle: "Geometry-Stable Scroll Container",
    previewDesc:
      "Scroll inside the framed file list to inspect custom thumb rendering without content width shift.",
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
      surfaceLabel: "Unified pill frame",
      surfaceValue:
        "Composes base-rhea soft-filled Input (bg-input/50) with left swatch inset via indent-6.",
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
    strikethrough: "Deprecated legacy inline script",
    bulletOne: "Unified OKLCH surfaces and code palettes",
    bulletNested: "Zero runtime CDN requests — fully bundled local fonts",
    bulletTwo: "Prose and code font sizes scale proportionally",
    orderedHeading: "Verification Steps",
    stepOne: "Run full typecheck, oxlint, and Vitest conformance suites",
    stepTwo: "Inspect Desktop 1280px and Mobile 390px in both Light and Dark",
    checklistHeading: "GFM Task Checklist",
    taskDone: "Migrate primitives to shadcn base-rhea with WCAG AA contrast",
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
