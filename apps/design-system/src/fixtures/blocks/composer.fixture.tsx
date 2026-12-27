import {
  CheckListIcon,
  CloudIcon,
  FlashIcon,
  Folder01Icon,
  FolderOpenIcon,
  GitBranchIcon,
  LaptopIcon,
  Message01Icon,
  Search01Icon,
  Shield01Icon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SourceCodeIcon,
  TestTube01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  ComposerEffortLevel,
  ComposerFile,
  ComposerMention,
  ComposerMenuItem,
  ComposerMessage,
  ComposerModelOption,
  ComposerOption,
  ComposerQueuedMessage,
  ComposerStatus,
  ComposerSubmitMeta,
  ComposerTokenPricing,
  ComposerUpload,
} from "@maltor/ui/blocks/composer/composer";
import {
  Composer,
  ComposerActions,
  ComposerAddMenu,
  ComposerBody,
  ComposerContextUsage,
  ComposerDictation,
  ComposerEditor,
  ComposerFooter,
  ComposerInset,
  ComposerMenu,
  ComposerMeter,
  ComposerModel,
  ComposerQueue,
  ComposerSelect,
  ComposerSubmit,
  ComposerTools,
  releaseComposerFiles,
  UploadError,
} from "@maltor/ui/blocks/composer/composer";
import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import { useEffect, useMemo, useRef, useState } from "react";

const toSvgDataUrl = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// Crisp 2x Retina inline SVG mock screenshots so thumbnails and ComposerImageLightbox
// render sharply in offline/headless runs without external network requests.
const COMPOSER_AUDIT_PREVIEW = toSvgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <rect width="960" height="600" fill="#111318"/>
    <rect x="32" y="28" width="896" height="544" rx="18" fill="#181b22" stroke="#2a303c" stroke-width="2"/>
    <rect x="32" y="28" width="896" height="48" rx="18" fill="#1f2430"/>
    <rect x="32" y="58" width="896" height="18" fill="#1f2430"/>
    <circle cx="64" cy="52" r="6" fill="#ff5f57"/>
    <circle cx="84" cy="52" r="6" fill="#febc2e"/>
    <circle cx="104" cy="52" r="6" fill="#28c840"/>
    <text x="136" y="57" fill="#c7d0e0" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14">composer-audit-2x.png — Tray Alignment &amp; Focus Ring</text>
    <rect x="64" y="106" width="832" height="168" rx="16" fill="#12151c" stroke="#3b82f6" stroke-width="2"/>
    <rect x="92" y="132" width="176" height="30" rx="8" fill="#1e2d48" stroke="#3b82f6" stroke-opacity="0.45"/>
    <text x="108" y="152" fill="#93c5fd" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14">composer.tsx</text>
    <rect x="282" y="132" width="112" height="30" rx="8" fill="#1e2d48" stroke="#3b82f6" stroke-opacity="0.45"/>
    <text x="300" y="152" fill="#93c5fd" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14">ws.ts</text>
    <rect x="92" y="182" width="520" height="12" rx="6" fill="#2a3140"/>
    <rect x="92" y="210" width="380" height="12" rx="6" fill="#232936"/>
    <circle cx="852" cy="232" r="18" fill="#3b82f6"/>
    <path d="M852 240v-16m0 0-6 6m6-6 6 6" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <rect x="64" y="308" width="402" height="226" rx="14" fill="#131720" stroke="#252c38"/>
    <text x="88" y="344" fill="#e2e8f0" font-family="ui-sans-serif,system-ui,sans-serif" font-size="15" font-weight="600">Geometry Checks</text>
    <rect x="88" y="366" width="14" height="14" rx="4" fill="#22c55e"/>
    <text x="114" y="378" fill="#a8b3c6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">inset-gap: 8px (0px drift)</text>
    <rect x="88" y="400" width="14" height="14" rx="4" fill="#22c55e"/>
    <text x="114" y="412" fill="#a8b3c6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">thumbnail-box: 56x56 @2x</text>
    <rect x="88" y="434" width="14" height="14" rx="4" fill="#22c55e"/>
    <text x="114" y="446" fill="#a8b3c6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">nested-focusables: 0</text>
    <rect x="88" y="468" width="14" height="14" rx="4" fill="#22c55e"/>
    <text x="114" y="480" fill="#a8b3c6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">axe-violations: 0</text>
    <rect x="494" y="308" width="402" height="226" rx="14" fill="#131720" stroke="#252c38"/>
    <text x="518" y="344" fill="#e2e8f0" font-family="ui-sans-serif,system-ui,sans-serif" font-size="15" font-weight="600">Action Morph States</text>
    <circle cx="546" cy="398" r="18" fill="#ef4444"/>
    <rect x="539" y="391" width="14" height="14" rx="3" fill="#ffffff"/>
    <text x="580" y="403" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">busy + empty → stop</text>
    <circle cx="546" cy="448" r="18" fill="#3b82f6"/>
    <path d="M546 456v-16m0 0-6 6m6-6 6 6" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <text x="580" y="453" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">busy + draft → queue / steer</text>
    <rect x="526" y="488" width="340" height="24" rx="6" fill="#1d2432"/>
    <text x="540" y="505" fill="#93c5fd" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">Hold Cmd/Ctrl to preview immediate action</text>
  </svg>`
);

const WS_TIMELINE_PREVIEW = toSvgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <rect width="960" height="600" fill="#0d1117"/>
    <rect x="32" y="28" width="896" height="544" rx="18" fill="#141923" stroke="#283142" stroke-width="2"/>
    <text x="64" y="76" fill="#e6edf3" font-family="ui-sans-serif,system-ui,sans-serif" font-size="20" font-weight="600">WebSocket Frame Timeline</text>
    <text x="64" y="102" fill="#8b949e" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">apps/daemon/src/transport/ws.ts — replay cursor burst (12ms window)</text>
    <line x1="210" y1="138" x2="896" y2="138" stroke="#242c3b"/>
    <line x1="210" y1="138" x2="210" y2="516" stroke="#242c3b"/>
    <line x1="382" y1="138" x2="382" y2="516" stroke="#1e2533" stroke-dasharray="4 6"/>
    <line x1="554" y1="138" x2="554" y2="516" stroke="#1e2533" stroke-dasharray="4 6"/>
    <line x1="726" y1="138" x2="726" y2="516" stroke="#1e2533" stroke-dasharray="4 6"/>
    <text x="206" y="130" fill="#6e7681" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">0ms</text>
    <text x="372" y="130" fill="#6e7681" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">3ms</text>
    <text x="544" y="130" fill="#6e7681" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">6ms</text>
    <text x="716" y="130" fill="#6e7681" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">9ms</text>
    <text x="866" y="130" fill="#6e7681" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">12ms</text>
    <text x="64" y="186" fill="#c9d1d9" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">seq 39 delta</text>
    <rect x="220" y="168" width="118" height="26" rx="6" fill="#2563eb"/>
    <text x="64" y="242" fill="#c9d1d9" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">seq 40 delta</text>
    <rect x="294" y="224" width="142" height="26" rx="6" fill="#3b82f6"/>
    <text x="64" y="298" fill="#c9d1d9" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">socket drop</text>
    <rect x="444" y="280" width="96" height="26" rx="6" fill="#ef4444"/>
    <text x="458" y="298" fill="#ffffff" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11">EOF</text>
    <text x="64" y="354" fill="#c9d1d9" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">replay request</text>
    <rect x="548" y="336" width="108" height="26" rx="6" fill="#f59e0b"/>
    <text x="562" y="354" fill="#111318" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11">after=40</text>
    <text x="64" y="410" fill="#c9d1d9" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">seq 41 replay</text>
    <rect x="664" y="392" width="114" height="26" rx="6" fill="#10b981"/>
    <text x="64" y="466" fill="#c9d1d9" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">seq 42 live</text>
    <rect x="782" y="448" width="98" height="26" rx="6" fill="#22c55e"/>
    <rect x="64" y="514" width="832" height="32" rx="8" fill="#1b2230"/>
    <text x="80" y="535" fill="#93c5fd" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">Cursor verified contiguous: 39 → 40 → [replay: 41] → 42 · zero duplicate deltas</text>
  </svg>`
);

const BACKPRESSURE_PREVIEW = toSvgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <rect width="960" height="600" fill="#10141b"/>
    <rect x="32" y="28" width="896" height="544" rx="18" fill="#161c26" stroke="#293244" stroke-width="2"/>
    <text x="64" y="76" fill="#e5ecf6" font-family="ui-sans-serif,system-ui,sans-serif" font-size="20" font-weight="600">WS Backpressure Watermark</text>
    <text x="64" y="102" fill="#8b97ad" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13">bufferedAmount vs highWaterMark (64 KiB)</text>
    <line x1="64" y1="220" x2="896" y2="220" stroke="#f59e0b" stroke-width="2" stroke-dasharray="8 6"/>
    <text x="720" y="210" fill="#fbbf24" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">highWaterMark 64 KiB</text>
    <line x1="64" y1="480" x2="896" y2="480" stroke="#2b3548" stroke-width="2"/>
    <path d="M64 468 L170 442 L280 398 L390 290 L470 184 L540 162 L610 248 L700 356 L790 426 L896 452 L896 480 L64 480 Z" fill="#3b82f6" fill-opacity="0.24"/>
    <path d="M64 468 L170 442 L280 398 L390 290 L470 184 L540 162 L610 248 L700 356 L790 426 L896 452" fill="none" stroke="#60a5fa" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="540" cy="162" r="7" fill="#ef4444" stroke="#10141b" stroke-width="3"/>
    <text x="560" y="158" fill="#fca5a5" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">peak 78.4 KiB — pause read</text>
    <rect x="64" y="506" width="832" height="34" rx="8" fill="#1d2534"/>
    <text x="80" y="528" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">Drain resumed at 31.2 KiB · 0 dropped frames · p99 flush 4.1ms</text>
  </svg>`
);

const MODELS: readonly ComposerModelOption[] = [
  { value: "sonnet-4.6", label: "Claude Sonnet 4.6" },
  { value: "opus-4.6", label: "Claude Opus 4.6" },
  { value: "gemini-pro", label: "Gemini 2.5 Pro" },
];

const MODEL_SPECS: Readonly<
  Record<
    string,
    { readonly limit: number; readonly pricing: ComposerTokenPricing }
  >
> = {
  "sonnet-4.6": {
    limit: 200_000,
    pricing: { input: 3, cachedInput: 0.3, output: 15 },
  },
  "opus-4.6": {
    limit: 200_000,
    pricing: { input: 15, cachedInput: 1.5, output: 75 },
  },
  "gemini-pro": {
    limit: 1_000_000,
    pricing: { input: 1.25, cachedInput: 0.31, output: 10 },
  },
};

const DEFAULT_SPEC = {
  limit: 200_000,
  pricing: { input: 3, cachedInput: 0.3, output: 15 },
} as const;

const EFFORTS: readonly ComposerEffortLevel[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "extra", label: "Extra high" },
  { value: "max", label: "Max" },
];

const MODES: readonly ComposerOption[] = [
  {
    value: "code",
    label: "Code",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={SourceCodeIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Edits files and runs commands",
  },
  {
    value: "plan",
    label: "Plan",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={CheckListIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Reads the codebase and proposes steps",
  },
  {
    value: "ask",
    label: "Ask",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={Message01Icon}
        strokeWidth={1.8}
      />
    ),
    description: "Answers without modifying files",
  },
];

const MODE_PLACEHOLDERS: Readonly<Record<string, string>> = {
  code: "Ask @agent, reference #file, or type / for commands…",
  plan: "What feature or refactor should we plan?",
  ask: "Ask about architecture, protocols, or tests…",
};

const HOSTS: readonly ComposerOption[] = [
  {
    value: "local",
    label: "Local",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={LaptopIcon} strokeWidth={1.8} />
    ),
    description: "Runs on 127.0.0.1:14310",
  },
  {
    value: "cloud",
    label: "Remote Host",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={CloudIcon} strokeWidth={1.8} />
    ),
    description: "Runs in an isolated worktree sandbox",
  },
];

const FOLDERS: readonly ComposerOption[] = [
  {
    value: "~/Developer/MaltorAI/Maltor",
    label: "Maltor",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Folder01Icon} strokeWidth={1.8} />
    ),
    description: "~/Developer/MaltorAI/Maltor",
  },
  {
    value: "~/Developer/MaltorAI/Maltor/packages/ui",
    label: "packages/ui",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Folder01Icon} strokeWidth={1.8} />
    ),
    description: "Design system primitives and blocks",
  },
];

const BRANCHES: readonly ComposerOption[] = [
  {
    value: "feat/composer-v2",
    label: "feat/composer-v2",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={GitBranchIcon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "main",
    label: "main",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={GitBranchIcon}
        strokeWidth={1.8}
      />
    ),
  },
];

const PERMISSIONS: readonly ComposerOption[] = [
  {
    value: "ask",
    label: "Ask before edits",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Shield01Icon} strokeWidth={1.8} />
    ),
    description: "Prompts before editing files or running shell commands",
  },
  {
    value: "auto-edit",
    label: "Auto-accept edits",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={ShieldCheckIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Applies file edits automatically; asks before shell commands",
  },
  {
    value: "full-access",
    label: "Full access",
    tone: "warning",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={ShieldAlertIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Runs edits and shell commands without confirmation",
  },
];

// Scheme A trigger separation:
// `@` = Agents & Threads (participants), `#` = Code Context (files, folders, symbols),
// `/` = Commands, `$` = Skills.
const AGENT_THREAD_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "agent:reviewer",
    label: "reviewer",
    kind: "agent",
    description: "P0/P1 contract & safety audit",
    group: "Agents",
    keywords: ["audit", "review", "diff"],
  },
  {
    value: "agent:researcher",
    label: "researcher",
    kind: "agent",
    description: "Read-only codebase & protocol scout",
    group: "Agents",
    keywords: ["scout", "search", "explore"],
  },
  {
    value: "agent:architect",
    label: "architect",
    kind: "agent",
    description: "Boundaries, state machines & ADRs",
    group: "Agents",
    keywords: ["design", "plan", "adr"],
  },
  {
    value: "thread:acp-reconnect-race",
    label: "ACP reconnect race",
    kind: "thread",
    hint: "2h ago",
    group: "Threads",
    keywords: ["acp", "replay", "cursor"],
  },
  {
    value: "thread:theme-token-audit",
    label: "OKLCH theme token audit",
    kind: "thread",
    hint: "yesterday",
    group: "Threads",
    keywords: ["theme", "oklch", "contrast"],
  },
];

const CODE_CONTEXT_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "packages/ui/src/blocks/composer/composer.tsx",
    label: "composer.tsx",
    path: "packages/ui/src/blocks/composer/composer.tsx",
    kind: "file",
    hint: "packages/ui/src/blocks/composer",
    group: "Files",
  },
  {
    value: "apps/daemon/src/transport/ws.ts",
    label: "ws.ts",
    path: "apps/daemon/src/transport/ws.ts",
    kind: "file",
    hint: "apps/daemon/src/transport",
    group: "Files",
  },
  {
    value: "apps/daemon/src/infrastructure/worktree/reconcile-branch-state.ts",
    label: "reconcile-branch-state.ts",
    path: "apps/daemon/src/infrastructure/worktree/reconcile-branch-state.ts",
    kind: "file",
    hint: "apps/daemon/src/infrastructure/worktree",
    group: "Files",
  },
  {
    value: "../shared-protocol/src/envelope.ts",
    label: "envelope.ts",
    path: "src/envelope.ts",
    rootLabel: "shared-protocol",
    kind: "file",
    hint: "src/transport/frames",
    group: "Files",
  },
  {
    value: "tsconfig.json",
    label: "tsconfig.json",
    path: "tsconfig.json",
    kind: "file",
    hint: "root",
    group: "Files",
  },
  {
    value: "README.md",
    label: "README.md",
    path: "README.md",
    kind: "file",
    hint: "docs",
    group: "Files",
  },
  {
    value: "packages/ui",
    label: "packages/ui",
    path: "packages/ui",
    kind: "folder",
    hint: "directory",
    group: "Folders",
  },
  {
    value: "../shared-protocol/src",
    label: "shared-protocol/src",
    path: "src",
    rootLabel: "shared-protocol",
    kind: "folder",
    hint: "directory",
    group: "Folders",
  },
  {
    value: "symbol:HostConnectionPool",
    label: "HostConnectionPool",
    kind: "symbol",
    hint: "class",
    group: "Symbols",
    keywords: ["ws", "reconnect", "pool"],
  },
];

const SKILL_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "tdd",
    label: "tdd",
    description: "Red-green-refactor vertical slices",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={TestTube01Icon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "better-ui",
    label: "better-ui",
    description: "Optical alignment, shadows & radii",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={FlashIcon} strokeWidth={1.8} />
    ),
  },
];

const AdeComposerMenus = () => (
  <>
    <ComposerMenu
      items={AGENT_THREAD_ITEMS}
      label="Agents & Threads"
      mode="mention"
      trigger="@"
    />
    <ComposerMenu
      items={CODE_CONTEXT_ITEMS}
      label="Code Context"
      mode="mention"
      roots={WORKSPACE_ROOTS}
      trigger="#"
    />
    <ComposerMenu
      items={COMMAND_ITEMS}
      label="Commands"
      mode="text"
      trigger="/"
    />
    <ComposerMenu items={SKILL_ITEMS} label="Skills" mode="text" trigger="$" />
  </>
);

const COMMAND_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "plan",
    label: "plan",
    description: "Break work into parallel vertical slices",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={CheckListIcon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "review",
    label: "review",
    description: "Audit the current diff for contract and safety issues",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Search01Icon} strokeWidth={1.8} />
    ),
  },
  {
    value: "compact",
    label: "compact",
    description: "Summarize earlier turns to reclaim context budget",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={FlashIcon} strokeWidth={1.8} />
    ),
  },
  {
    value: "tdd",
    label: "tdd",
    description: "Write a failing test first, then implement the slice",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={TestTube01Icon}
        strokeWidth={1.8}
      />
    ),
  },
];

const ADE_DEFAULT_VALUE =
  "Ask @reviewer to compare [Image] against #composer.tsx:120-145, [Image ws-frame-timeline.png], and [daemon-trace.json]";

const ADE_DEFAULT_MENTIONS: readonly ComposerMention[] = [
  {
    id: "agent:reviewer",
    label: "reviewer",
    kind: "agent",
  },
  {
    id: "ade-img-1",
    label: "Image",
    kind: "image",
  },
  {
    id: "packages/ui/src/blocks/composer/composer.tsx",
    label: "composer.tsx",
    path: "packages/ui/src/blocks/composer/composer.tsx",
    kind: "file",
    lineRange: { start: 120, end: 145 },
  },
  {
    id: "ade-img-2",
    label: "ws-frame-timeline.png",
    kind: "image",
  },
  {
    id: "ade-file-1",
    label: "daemon-trace.json",
    kind: "attachment",
  },
];

const WORKSPACE_ROOTS = [
  { id: "maltor", label: "Maltor", primary: true },
  { id: "shared-protocol", label: "shared-protocol" },
] as const;

const createAdeDefaultFiles = (): readonly ComposerFile[] => [
  {
    id: "ade-img-1",
    file: new File([COMPOSER_AUDIT_PREVIEW], "image.png", {
      type: "image/svg+xml",
    }),
    name: "image.png",
    size: 184_320,
    type: "image/svg+xml",
    preview: COMPOSER_AUDIT_PREVIEW,
    source: "pasted",
    state: "done",
  },
  {
    id: "ade-img-2",
    file: new File([WS_TIMELINE_PREVIEW], "ws-frame-timeline.png", {
      type: "image/svg+xml",
    }),
    name: "ws-frame-timeline.png",
    size: 142_860,
    type: "image/svg+xml",
    preview: WS_TIMELINE_PREVIEW,
    source: "uploaded",
    state: "done",
  },
  {
    id: "ade-file-1",
    file: new File(['{"frames":42,"gaps":0}'], "daemon-trace.json", {
      type: "application/json",
    }),
    name: "daemon-trace.json",
    size: 28_640,
    type: "application/json",
    state: "done",
  },
];

const createActiveStreamingFiles = (): readonly ComposerFile[] => [
  {
    id: "stream-img-1",
    file: new File([BACKPRESSURE_PREVIEW], "backpressure-watermark.png", {
      type: "image/svg+xml",
    }),
    name: "backpressure-watermark.png",
    size: 118_420,
    type: "image/svg+xml",
    preview: BACKPRESSURE_PREVIEW,
    source: "pasted",
    state: "done",
  },
];

const createPausedQueue = (): readonly ComposerQueuedMessage[] => [
  {
    id: "paused-queued-1",
    text: "Run pnpm --filter @maltor/ui test after updating the replay cursor",
    files: [],
    mentions: [],
    blocks: [
      {
        type: "text",
        text: "Run pnpm --filter @maltor/ui test after updating the replay cursor",
      },
    ],
  },
  {
    id: "paused-queued-2",
    text: "Summarize the transport diff and flag any remaining race windows",
    files: [],
    mentions: [],
    blocks: [
      {
        type: "text",
        text: "Summarize the transport diff and flag any remaining race windows",
      },
    ],
  },
];

const PRELOADED_PASTE = [
  "FAIL apps/daemon/src/transport/ws.test.ts > reconnect cursor replay",
  "Expected seq 42 after burst reconnect, received 41",
  "  at verifyReplayCursor (apps/daemon/src/transport/ws.ts:163:11)",
  "  at processTicksAndRejections (node:internal/process/task_queues:105:5)",
  ...Array.from(
    { length: 180 },
    (_, index) =>
      `frame ${index + 1} seq=${41 + index} buffered=${Math.min(65_536, 4096 + index * 320)}B ack=ok`
  ),
].join("\n");

const GATED_DEFAULT_VALUE =
  "Inspect [ws-replay.log], retry [trace-dump.ndjson], review [Pasted text.txt], check [Image] under text-only mode, and [0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip] 校验归档内容";

const GATED_DEFAULT_MENTIONS: readonly ComposerMention[] = [
  {
    id: "gated-uploading-1",
    label: "ws-replay.log",
    kind: "attachment",
  },
  {
    id: "gated-error-1",
    label: "trace-dump.ndjson",
    kind: "attachment",
  },
  {
    id: "gated-paste-1",
    label: "Pasted text.txt",
    kind: "attachment",
  },
  {
    id: "gated-img-1",
    label: "Image",
    kind: "image",
  },
  {
    id: "gated-long-zip-1",
    label: "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip",
    kind: "attachment",
  },
];

const createGatedUploadFiles = (): readonly ComposerFile[] => [
  {
    id: "gated-uploading-1",
    file: new File(["seq=41 replay=ok"], "ws-replay.log", {
      type: "text/plain",
    }),
    name: "ws-replay.log",
    size: 245_760,
    type: "text/plain",
    state: "uploading",
    progress: 65,
  },
  {
    id: "gated-error-1",
    file: new File(['{"seq":41}\n'], "trace-dump.ndjson", {
      type: "application/x-ndjson",
    }),
    name: "trace-dump.ndjson",
    size: 18_420,
    type: "application/x-ndjson",
    state: "error",
    error: "Upload timed out",
    retryable: true,
  },
  {
    id: "gated-paste-1",
    file: new File([PRELOADED_PASTE], "Pasted text.txt", {
      type: "text/plain",
    }),
    name: "Pasted text.txt",
    size: PRELOADED_PASTE.length,
    type: "text/plain",
    state: "done",
    pasted: { text: PRELOADED_PASTE, lines: 184 },
  },
  {
    id: "gated-img-1",
    file: new File([BACKPRESSURE_PREVIEW], "image.png", {
      type: "image/svg+xml",
    }),
    name: "image.png",
    size: 118_420,
    type: "image/svg+xml",
    preview: BACKPRESSURE_PREVIEW,
    source: "pasted",
    state: "done",
  },
  {
    id: "gated-long-zip-1",
    file: new File(
      ["archive-placeholder"],
      "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip",
      {
        type: "application/zip",
      }
    ),
    name: "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip",
    size: 4_812_940,
    type: "application/zip",
    state: "done",
  },
];

const mockUpload: ComposerUpload = async (file, { signal, onProgress }) =>
  // oxlint-disable-next-line promise/avoid-new -- Simulated progress timer for design-system workbench testing.
  await new Promise((resolve, reject) => {
    let progress = 0;
    const shouldFail = file.name.toLowerCase().includes("fail");
    const timer = setInterval(() => {
      progress += 25;
      if (shouldFail && progress >= 50) {
        clearInterval(timer);
        reject(new UploadError("Network interrupted. Retry upload."));
        return;
      }
      if (progress >= 100) {
        clearInterval(timer);
        resolve({ name: file.name });
        return;
      }
      onProgress(progress);
    }, 140);
    signal.addEventListener("abort", () => {
      clearInterval(timer);
    });
  });

const mockDictate = async (signal: AbortSignal): Promise<string> =>
  // oxlint-disable-next-line promise/avoid-new -- Simulated native dictation timer for workbench preview.
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve("Audit @composer.tsx focus tiers and verify tray alignment");
    }, 1800);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

const LocationSelect = ({
  host,
  folder,
  branch,
  onFolderChange,
  onBranchChange,
}: {
  readonly host: string;
  readonly folder: string;
  readonly branch: string;
  readonly onFolderChange: (next: string) => void;
  readonly onBranchChange: (next: string) => void;
}) =>
  host === "local" ? (
    <ComposerSelect
      heading="Recent workspaces"
      icon={
        <HugeiconsIcon
          aria-hidden="true"
          icon={FolderOpenIcon}
          strokeWidth={1.8}
        />
      }
      label="Workspace"
      onValueChange={onFolderChange}
      options={FOLDERS}
      value={folder}
    />
  ) : (
    <ComposerSelect
      icon={
        <HugeiconsIcon
          aria-hidden="true"
          icon={GitBranchIcon}
          strokeWidth={1.8}
        />
      }
      label="Worktree branch"
      onValueChange={onBranchChange}
      options={BRANCHES}
      value={branch}
    />
  );

const notifySteer = (message: ComposerMessage) => {
  toast.add({
    title: `Steered: ${message.text || `${message.files.length} file(s)`}`,
    type: "info",
  });
};

const AdeComposerCase = () => {
  const [status, setStatus] = useState<ComposerStatus>("ready");
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("sonnet-4.6");
  const [effort, setEffort] = useState("medium");
  const [thinking, setThinking] = useState(true);
  const [host, setHost] = useState("local");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/composer-v2");
  const [permission, setPermission] = useState("ask");
  const [turnTokens, setTurnTokens] = useState(28_400);
  const defaultFiles = useMemo(() => createAdeDefaultFiles(), []);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    },
    []
  );

  const spec = MODEL_SPECS[model] ?? DEFAULT_SPEC;
  const activeModel = MODELS.find((entry) => entry.value === model);

  const handleSubmit = (message: ComposerMessage, meta: ComposerSubmitMeta) => {
    releaseComposerFiles(message.files);
    setStatus("streaming");
    setTurnTokens((prev) => prev + Math.max(800, message.text.length * 14));
    toast.add({
      title: `${meta.mode} (${mode} · ${activeModel?.label ?? model})`,
      type: "success",
    });
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setStatus("ready");
      timerRef.current = null;
    }, 2400);
  };

  const handleStop = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setStatus("ready");
    toast.add({ title: "Streaming stopped", type: "info" });
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <Composer
        accept="image/*,.pdf,.txt,.md,.json,.ts,.tsx,.toml"
        capabilities={{ steer: true, image: true }}
        defaultFiles={defaultFiles}
        defaultMentions={ADE_DEFAULT_MENTIONS}
        defaultValue={ADE_DEFAULT_VALUE}
        followUpMode="queue"
        layout="expanded"
        maxFileSize={10 * 1024 * 1024}
        maxLength={4000}
        onSteer={notifySteer}
        onStop={handleStop}
        onSubmit={handleSubmit}
        status={status}
        upload={mockUpload}
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerEditor
              className="group-data-[layout=expanded]/composer:min-h-16"
              placeholder={
                MODE_PLACEHOLDERS[mode] ??
                "Describe a change, @mention a file, or type / for commands…"
              }
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                shortcut="alt+m"
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerMeter />
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                onThinkingChange={setThinking}
                recommended="medium"
                thinking={thinking}
              />
              <ComposerDictation onDictate={mockDictate} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            <LocationSelect
              branch={branch}
              folder={folder}
              host={host}
              onBranchChange={setBranch}
              onFolderChange={setFolder}
            />
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
            <ComposerContextUsage
              className="ms-auto"
              limit={spec.limit}
              limits={[
                {
                  label: "Session",
                  used: 0.42,
                  detail: "Resets in 1 hr 12 min",
                },
                {
                  label: "Weekly, all models",
                  used: 0.14,
                  detail: "Resets Tue 8:30 AM",
                },
              ]}
              model={activeModel?.label}
              onCompact={() => {
                setTurnTokens(12_400);
                toast.add({
                  title: "Earlier messages compacted",
                  type: "success",
                });
              }}
              pricing={spec.pricing}
              usage={{
                inputTokens: turnTokens,
                cachedInputTokens: 14_200,
                outputTokens: 4820,
                reasoningTokens: thinking ? 2150 : 0,
              }}
            />
          </ComposerFooter>
        </ComposerInset>
        <AdeComposerMenus />
      </Composer>
    </div>
  );
};

const IdleStreamingComposer = () => {
  const [status, setStatus] = useState<ComposerStatus>("streaming");
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("opus-4.6");
  const [effort, setEffort] = useState("high");
  const [host, setHost] = useState("local");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/composer-v2");
  const [permission, setPermission] = useState("auto-edit");
  const pausedQueue = useMemo(() => createPausedQueue(), []);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          Idle draft · Stop &amp; Paused Queue
        </span>
        <Button
          onClick={() => {
            setStatus((current) =>
              current === "streaming" ? "ready" : "streaming"
            );
          }}
          shape="pill"
          size="xs"
          type="button"
          variant="outline"
        >
          {status === "streaming" ? "Set Ready" : "Set Streaming"}
        </Button>
      </div>
      <Composer
        capabilities={{ steer: true, image: true }}
        defaultQueue={pausedQueue}
        defaultQueuePaused
        followUpMode="queue"
        layout="expanded"
        onSteer={(message) => {
          toast.add({
            title: `Steered queued item: ${message.text}`,
            type: "info",
          });
        }}
        onStop={() => {
          setStatus("ready");
          toast.add({ title: "Stopped current run", type: "info" });
        }}
        onSubmit={(message, meta) => {
          releaseComposerFiles(message.files);
          toast.add({
            title: `${meta.mode}: ${message.text || "Attachments"}`,
            type: "success",
          });
        }}
        status={status}
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerEditor
              className="group-data-[layout=expanded]/composer:min-h-14"
              placeholder="Queue a follow-up while streaming…"
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                recommended="medium"
              />
              <ComposerDictation onDictate={mockDictate} shortcut={false} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            <LocationSelect
              branch={branch}
              folder={folder}
              host={host}
              onBranchChange={setBranch}
              onFolderChange={setFolder}
            />
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
          </ComposerFooter>
        </ComposerInset>
        <AdeComposerMenus />
      </Composer>
    </section>
  );
};

const ACTIVE_STREAMING_MENTIONS: readonly ComposerMention[] = [
  {
    id: "stream-img-1",
    label: "backpressure-watermark.png",
    kind: "image",
  },
  {
    id: "apps/daemon/src/transport/ws.ts",
    label: "ws.ts",
    path: "apps/daemon/src/transport/ws.ts",
    kind: "file",
    lineRange: { start: 88, end: 112 },
  },
];

const ActiveStreamingComposer = () => {
  const [driverMode, setDriverMode] = useState<"native-steer" | "acp-v1">(
    "native-steer"
  );
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("sonnet-4.6");
  const [effort, setEffort] = useState("medium");
  const [host, setHost] = useState("local");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/composer-v2");
  const [permission, setPermission] = useState("auto-edit");
  const activeFiles = useMemo(() => createActiveStreamingFiles(), []);
  const steerSupported = driverMode === "native-steer";

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          Active draft · Queue / {steerSupported ? "Steer" : "Interrupt & send"}
        </span>
        <fieldset
          aria-label="Streaming driver capability"
          className="bg-muted/70 border-border/70 inline-flex items-center gap-0.5 rounded-full border p-0.5"
        >
          <Button
            aria-pressed={driverMode === "native-steer"}
            onClick={() => {
              setDriverMode("native-steer");
            }}
            shape="pill"
            size="xs"
            type="button"
            variant={driverMode === "native-steer" ? "secondary" : "ghost"}
          >
            Native Steer
          </Button>
          <Button
            aria-pressed={driverMode === "acp-v1"}
            onClick={() => {
              setDriverMode("acp-v1");
            }}
            shape="pill"
            size="xs"
            type="button"
            variant={driverMode === "acp-v1" ? "secondary" : "ghost"}
          >
            ACP v1
          </Button>
        </fieldset>
      </div>
      <Composer
        capabilities={{ steer: steerSupported, image: true }}
        defaultFiles={activeFiles}
        defaultMentions={ACTIVE_STREAMING_MENTIONS}
        defaultValue="Check [Image backpressure-watermark.png] and #ws.ts:88-112 backpressure watermark before flushing"
        followUpMode="queue"
        layout="expanded"
        onSteer={(message) => {
          toast.add({
            title: `Steered live turn: ${message.text}`,
            type: "info",
          });
        }}
        onStop={() => {
          toast.add({ title: "Interrupted current turn", type: "info" });
        }}
        onSubmit={(message, meta) => {
          toast.add({
            title: `${meta.mode}: ${message.text || "Attachments"}`,
            type: "success",
          });
        }}
        status="streaming"
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerEditor
              className="group-data-[layout=expanded]/composer:min-h-14"
              placeholder="Send a follow-up while streaming…"
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                recommended="medium"
              />
              <ComposerDictation onDictate={mockDictate} shortcut={false} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            <LocationSelect
              branch={branch}
              folder={folder}
              host={host}
              onBranchChange={setBranch}
              onFolderChange={setFolder}
            />
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
          </ComposerFooter>
        </ComposerInset>
        <AdeComposerMenus />
      </Composer>
    </section>
  );
};

const StreamingStopQueueCase = () => (
  <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <IdleStreamingComposer />
    <ActiveStreamingComposer />
  </div>
);

const CapabilityGatingAndUploadStatesCase = () => {
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("sonnet-4.6");
  const [effort, setEffort] = useState("medium");
  const [host, setHost] = useState("cloud");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/composer-v2");
  const [permission, setPermission] = useState("full-access");
  const [usedTokens, setUsedTokens] = useState(168_000);
  const uploadFiles = useMemo(() => createGatedUploadFiles(), []);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <Composer
        capabilities={{ steer: false, image: false }}
        defaultFiles={uploadFiles}
        defaultMentions={GATED_DEFAULT_MENTIONS}
        defaultValue={GATED_DEFAULT_VALUE}
        followUpMode="queue"
        layout="expanded"
        onSubmit={(message, meta) => {
          releaseComposerFiles(message.files);
          toast.add({
            title: `${meta.mode} with ${message.files.length} file(s)`,
            type: "success",
          });
        }}
        upload={mockUpload}
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerEditor
              className="group-data-[layout=expanded]/composer:min-h-16"
              placeholder="Describe a change, @mention a file, or type / for commands…"
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                recommended="medium"
              />
              <ComposerDictation onDictate={mockDictate} shortcut={false} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            <LocationSelect
              branch={branch}
              folder={folder}
              host={host}
              onBranchChange={setBranch}
              onFolderChange={setFolder}
            />
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
            <ComposerContextUsage
              className="ms-auto"
              limit={200_000}
              model="Claude Sonnet 4.6"
              onCompact={() => {
                setUsedTokens(24_000);
                toast.add({
                  title: "Compacted context down to 12%",
                  type: "success",
                });
              }}
              pricing={DEFAULT_SPEC.pricing}
              usage={{
                inputTokens: usedTokens - 18_000,
                cachedInputTokens: 52_000,
                outputTokens: 18_000,
                reasoningTokens: 4000,
              }}
            />
          </ComposerFooter>
        </ComposerInset>
        <AdeComposerMenus />
      </Composer>
    </div>
  );
};

export default {
  "ADE Composer": () => <AdeComposerCase />,
  "Streaming, Stop & Queue": () => <StreamingStopQueueCase />,
  "Inline States & Capability Gating": () => (
    <CapabilityGatingAndUploadStatesCase />
  ),
};
