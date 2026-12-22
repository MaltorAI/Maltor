import type { ComponentType } from "react";

import type { CatalogEntry, CatalogSlug } from "../catalog/schema";
import type { PreviewQueryState } from "../routing/query";
import { ComposerEntry } from "./blocks/composer";
import { MarkdownEntry } from "./blocks/markdown";
import { AttachmentEntry } from "./components/attachment";
import { BadgeEntry } from "./components/badge";
import { BubbleEntry } from "./components/bubble";
import { ButtonEntry } from "./components/button";
import { CardEntry } from "./components/card";
import { CollapsibleEntry } from "./components/collapsible";
import { ColorChipEntry } from "./components/color-chip";
import { DialogEntry } from "./components/dialog";
import { InputEntry } from "./components/input";
import { MarkerEntry } from "./components/marker";
import { MessageEntry } from "./components/message";
import { MessageScrollerEntry } from "./components/message-scroller";
import { PopoverEntry } from "./components/popover";
import { ResizableEntry } from "./components/resizable";
import { ScrollAreaEntry } from "./components/scroll-area";
import { SegmentedControlEntry } from "./components/segmented-control";
import { SelectEntry } from "./components/select";
import { SeparatorEntry } from "./components/separator";
import { SheetEntry } from "./components/sheet";
import { SwitchEntry } from "./components/switch";
import { TabsEntry } from "./components/tabs";
import { ToastEntry } from "./components/toast";
import { ToggleEntry } from "./components/toggle";
import { ToggleGroupEntry } from "./components/toggle-group";
import { TooltipEntry } from "./components/tooltip";
import { TraceEntry } from "./components/trace";
import { CodeTerminalEntry } from "./foundations/code-terminal";
import { ColorsEntry } from "./foundations/colors";
import { IntroductionEntry } from "./foundations/introduction";
import { MaterialsEntry } from "./foundations/materials";
import { MotionEntry } from "./foundations/motion";
import { SizingEntry } from "./foundations/sizing";
import { StatusesEntry } from "./foundations/statuses";
import { TypographyEntry } from "./foundations/typography";
import { AppShellEntry } from "./layouts/app-shell";
import { SidebarRailEntry } from "./layouts/sidebar-rail";
import { WorkspacePanesEntry } from "./layouts/workspace-panes";

interface EntryRendererProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

type EntryComponent = ComponentType<{
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}>;

const ENTRY_COMPONENTS: Record<CatalogSlug, EntryComponent> = {
  introduction: IntroductionEntry,
  "foundations/colors": ColorsEntry,
  "foundations/code-terminal": CodeTerminalEntry,
  "foundations/typography": TypographyEntry,
  "foundations/sizing": SizingEntry,
  "foundations/materials": MaterialsEntry,
  "foundations/statuses": StatusesEntry,
  "foundations/motion": MotionEntry,
  "components/button": ButtonEntry,
  "components/badge": BadgeEntry,
  "components/card": CardEntry,
  "components/input": InputEntry,
  "components/dialog": DialogEntry,
  "components/popover": PopoverEntry,
  "components/select": SelectEntry,
  "components/sheet": SheetEntry,
  "components/switch": SwitchEntry,
  "components/tabs": TabsEntry,
  "components/toggle": ToggleEntry,
  "components/toggle-group": ToggleGroupEntry,
  "components/tooltip": TooltipEntry,
  "components/separator": SeparatorEntry,
  "components/scroll-area": ScrollAreaEntry,
  "components/resizable": ResizableEntry,
  "components/toast": ToastEntry,
  "components/message-scroller": MessageScrollerEntry,
  "components/message": MessageEntry,
  "components/bubble": BubbleEntry,
  "components/marker": MarkerEntry,
  "components/trace": TraceEntry,
  "components/attachment": AttachmentEntry,
  "components/collapsible": CollapsibleEntry,
  "components/segmented-control": SegmentedControlEntry,
  "components/color-chip": ColorChipEntry,
  "blocks/composer": ComposerEntry,
  "blocks/markdown": MarkdownEntry,
  "layouts/app-shell": AppShellEntry,
  "layouts/workspace-panes": WorkspacePanesEntry,
  "layouts/sidebar-rail": SidebarRailEntry,
};

/** Dispatches a resolved `CatalogEntry` to its declarative documentation view. */
export const EntryRenderer = ({ entry, query }: EntryRendererProps) => {
  const Component = ENTRY_COMPONENTS[entry.slug];
  return <Component entry={entry} query={query} />;
};
