import type {
  FileContents,
  FileOptions,
  SupportedLanguages,
} from "@pierre/diffs/react";
import { File } from "@pierre/diffs/react";
import { useMemo } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import {
  DEFAULT_CODE_THEME_ID,
  resolveShikiThemePair,
} from "../../theme/code-themes";

export type PierreFileLanguage = SupportedLanguages;

export interface PierreFileProps {
  readonly name: string;
  readonly contents: string;
  readonly lang?: PierreFileLanguage | undefined;
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly appearance: "light" | "dark";
  readonly disableFileHeader?: boolean | undefined;
  readonly disableLineNumbers?: boolean | undefined;
  readonly overflow?: "scroll" | "wrap" | undefined;
}

/**
 * Pure option builder mapping Maltor's `(codeThemeId, appearance)` props to
 * explicit `@pierre/diffs` Shiki options so Shadow DOM never falls back to
 * `pierre-light`/`pierre-dark` or OS `system` appearance.
 */
export const buildPierreFileOptions = ({
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  disableFileHeader = false,
  disableLineNumbers = false,
  overflow = "scroll",
}: Pick<
  PierreFileProps,
  | "codeThemeId"
  | "appearance"
  | "disableFileHeader"
  | "disableLineNumbers"
  | "overflow"
>): FileOptions<undefined, undefined> => {
  const pair = resolveShikiThemePair(codeThemeId);
  return {
    theme: { light: pair.light, dark: pair.dark },
    themeType: appearance,
    disableFileHeader,
    disableLineNumbers,
    overflow,
  };
};

/** Lazy-loaded `@pierre/diffs` `<File>` renderer powered by Shiki built-in themes. */
export const PierreFile = ({
  name,
  contents,
  lang,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  disableFileHeader = false,
  disableLineNumbers = false,
  overflow = "scroll",
}: PierreFileProps) => {
  const file = useMemo<FileContents>(
    () => (lang === undefined ? { name, contents } : { name, contents, lang }),
    [name, contents, lang]
  );

  const options = useMemo(
    () =>
      buildPierreFileOptions({
        codeThemeId,
        appearance,
        disableFileHeader,
        disableLineNumbers,
        overflow,
      }),
    [codeThemeId, appearance, disableFileHeader, disableLineNumbers, overflow]
  );

  return <File file={file} options={options} />;
};
