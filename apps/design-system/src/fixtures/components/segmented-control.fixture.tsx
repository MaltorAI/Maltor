import {
  ComputerIcon,
  MonitorIcon,
  Moon02Icon,
  SmartPhone01Icon,
  Sun03Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Button } from "@maltor/ui/components/ui/button";
import { ScrollArea, ScrollBar } from "@maltor/ui/components/ui/scroll-area";
import { useState } from "react";

const DefaultAndDisabledCase = () => {
  const [value, setValue] = useState("all");
  return (
    <SegmentedControl
      ariaLabel="Filter mode"
      layoutId="fixture-segmented-default"
      onValueChange={setValue}
      options={[
        { value: "all", label: "All" },
        { value: "active", label: "Active" },
        { value: "archived", label: "Archived", disabled: true },
      ]}
      size="sm"
      value={value}
    />
  );
};

const IconsAndIconOnlyCase = () => {
  const [viewport, setViewport] = useState("desktop");
  const [appearance, setAppearance] = useState("system");

  return (
    <div className="flex flex-wrap items-center gap-4">
      <SegmentedControl
        ariaLabel="Viewport"
        layoutId="fixture-segmented-icon-text"
        onValueChange={setViewport}
        options={[
          {
            value: "desktop",
            label: "Desktop",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                icon={ComputerIcon}
                strokeWidth={1.75}
              />
            ),
          },
          {
            value: "tablet",
            label: "Tablet",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                icon={Tablet01Icon}
                strokeWidth={1.75}
              />
            ),
          },
          {
            value: "mobile",
            label: "Mobile",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                icon={SmartPhone01Icon}
                strokeWidth={1.75}
              />
            ),
          },
        ]}
        size="sm"
        value={viewport}
      />

      <SegmentedControl
        ariaLabel="Appearance"
        iconOnly
        layoutId="fixture-segmented-icon-only"
        onValueChange={setAppearance}
        options={[
          {
            value: "system",
            label: "System",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                icon={MonitorIcon}
                strokeWidth={1.75}
              />
            ),
          },
          {
            value: "light",
            label: "Light",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                icon={Sun03Icon}
                strokeWidth={1.75}
              />
            ),
          },
          {
            value: "dark",
            label: "Dark",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                icon={Moon02Icon}
                strokeWidth={1.75}
              />
            ),
          },
        ]}
        size="sm"
        value={appearance}
      />
    </div>
  );
};

const HeightParityCase = () => {
  const [smValue, setSmValue] = useState("all");
  const [defaultValue, setDefaultValue] = useState("code");

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex items-center gap-2">
        <SegmentedControl
          ariaLabel="Small parity"
          layoutId="fixture-segmented-parity-sm"
          onValueChange={setSmValue}
          options={[
            { value: "all", label: "sm (28px)" },
            { value: "active", label: "Active" },
          ]}
          size="sm"
          value={smValue}
        />
        <Button size="sm" type="button" variant="outline">
          Button sm
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <SegmentedControl
          ariaLabel="Default parity"
          layoutId="fixture-segmented-parity-default"
          onValueChange={setDefaultValue}
          options={[
            { value: "code", label: "default (32px)" },
            { value: "plan", label: "Plan" },
          ]}
          size="default"
          value={defaultValue}
        />
        <Button size="default" type="button" variant="outline">
          Button default
        </Button>
      </div>
    </div>
  );
};

const LongLabelsCase = () => {
  const [value, setValue] = useState("multi-host");
  return (
    <ScrollArea className="max-w-full" viewportClassName="overscroll-y-auto">
      <div className="w-max pb-2">
        <SegmentedControl
          ariaLabel="Execution mode"
          layoutId="fixture-segmented-long"
          onValueChange={setValue}
          options={[
            { value: "multi-host", label: "Multi-Host Concurrent Pool" },
            { value: "worktree", label: "Isolated Worktree Session" },
            { value: "local", label: "Local" },
          ]}
          size="sm"
          value={value}
        />
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );
};

export default {
  "Default & Disabled": () => <DefaultAndDisabledCase />,
  "Icons & Icon-Only": () => <IconsAndIconOnlyCase />,
  "Height Parity": () => <HeightParityCase />,
  "Long Labels": () => <LongLabelsCase />,
};
