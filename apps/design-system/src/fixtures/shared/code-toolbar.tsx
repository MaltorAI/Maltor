import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import {
  CODE_FONT_SIZE_OPTIONS,
  PROSE_FONT_SIZE_OPTIONS,
} from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import {
  CODE_THEME_PAIRS,
  isCodeThemeId,
  resolveShikiThemePair,
  themeStore,
} from "@maltor/ui/theme";
import { useSyncExternalStore } from "react";

interface CodeTypographyToolbarProps {
  readonly showProseSize?: boolean;
}

/** Local Shiki theme and font-size dropdowns mounted only inside `markdown` and `code-diff` fixtures. */
export const CodeTypographyToolbar = ({
  showProseSize = false,
}: CodeTypographyToolbarProps) => {
  const themeSnapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const fontSnapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );

  const activePair = resolveShikiThemePair(themeSnapshot.codeThemeId);
  const { proseFontSize, codeFontSize } = fontSnapshot.preferences;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        onValueChange={(nextValue) => {
          if (typeof nextValue === "string" && isCodeThemeId(nextValue)) {
            themeStore.setCodeTheme(nextValue);
          }
        }}
        value={themeSnapshot.codeThemeId}
      >
        <SelectTrigger
          aria-label="Shiki code theme"
          className="w-34"
          data-testid="local-shiki-theme-select"
          size="sm"
        >
          <SelectValue>{activePair.name}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {CODE_THEME_PAIRS.map((pair) => (
              <SelectItem key={pair.id} value={pair.id}>
                {pair.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      {showProseSize ? (
        <Select
          onValueChange={(nextValue) => {
            const parsed = Number(nextValue);
            if (Number.isFinite(parsed)) {
              fontStore.setProseFontSize(parsed);
            }
          }}
          value={String(proseFontSize)}
        >
          <SelectTrigger
            aria-label="Prose font size"
            className="w-32"
            data-testid="local-prose-size-select"
            size="sm"
          >
            <SelectValue>{`Prose ${proseFontSize}px`}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {PROSE_FONT_SIZE_OPTIONS.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {`Prose ${size}px`}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : null}

      <Select
        onValueChange={(nextValue) => {
          const parsed = Number(nextValue);
          if (Number.isFinite(parsed)) {
            fontStore.setCodeFontSize(parsed);
          }
        }}
        value={String(codeFontSize)}
      >
        <SelectTrigger
          aria-label="Code font size"
          className="w-32"
          data-testid="local-code-size-select"
          size="sm"
        >
          <SelectValue>{`Code ${codeFontSize}px`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {CODE_FONT_SIZE_OPTIONS.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {`Code ${size}px`}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
};
