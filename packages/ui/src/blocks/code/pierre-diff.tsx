import type {
  FileContents,
  FileDiffOptions,
  SupportedLanguages,
} from "@pierre/diffs/react";
import { MultiFileDiff } from "@pierre/diffs/react";
import { useMemo } from "react";

import type { CodeThemeId } from "../../theme/code-themes";
import {
  DEFAULT_CODE_THEME_ID,
  resolveShikiThemePair,
} from "../../theme/code-themes";

export type DiffStyleMode = "unified" | "split";

export interface DiffFileSnapshot {
  readonly name: string;
  readonly contents: string;
  readonly lang?: SupportedLanguages | undefined;
}

export interface PierreDiffProps {
  readonly oldFile: DiffFileSnapshot;
  readonly newFile: DiffFileSnapshot;
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly appearance: "light" | "dark";
  readonly diffStyle?: DiffStyleMode | undefined;
  readonly disableFileHeader?: boolean | undefined;
  readonly overflow?: "scroll" | "wrap" | undefined;
}

/**
 * Pure option builder mapping Maltor's `(codeThemeId, appearance, diffStyle)` props
 * to explicit `@pierre/diffs` Shiki diff options so Shadow DOM stays synchronized
 * with Maltor's active light/dark appearance and curated Shiki theme pair.
 */
export const buildPierreDiffOptions = ({
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  diffStyle = "unified",
  disableFileHeader = false,
  overflow = "scroll",
}: Pick<
  PierreDiffProps,
  "codeThemeId" | "appearance" | "diffStyle" | "disableFileHeader" | "overflow"
>): FileDiffOptions<undefined, undefined> => {
  const pair = resolveShikiThemePair(codeThemeId);
  return {
    theme: { light: pair.light, dark: pair.dark },
    themeType: appearance,
    diffStyle,
    disableFileHeader,
    overflow,
  };
};

const toFileContents = (snapshot: DiffFileSnapshot): FileContents =>
  snapshot.lang === undefined
    ? { name: snapshot.name, contents: snapshot.contents }
    : { name: snapshot.name, contents: snapshot.contents, lang: snapshot.lang };

/** Lazy-loaded `@pierre/diffs` `<MultiFileDiff>` renderer powered by Shiki built-in themes. */
export const PierreDiff = ({
  oldFile,
  newFile,
  codeThemeId = DEFAULT_CODE_THEME_ID,
  appearance,
  diffStyle = "unified",
  disableFileHeader = false,
  overflow = "scroll",
}: PierreDiffProps) => {
  const prevFile = useMemo(() => toFileContents(oldFile), [oldFile]);
  const nextFile = useMemo(() => toFileContents(newFile), [newFile]);

  const options = useMemo(
    () =>
      buildPierreDiffOptions({
        codeThemeId,
        appearance,
        diffStyle,
        disableFileHeader,
        overflow,
      }),
    [codeThemeId, appearance, diffStyle, disableFileHeader, overflow]
  );

  return (
    <MultiFileDiff newFile={nextFile} oldFile={prevFile} options={options} />
  );
};
