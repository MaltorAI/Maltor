import { CodeBlock } from "@maltor/ui/blocks/code/code-block";
import { DiffView } from "@maltor/ui/blocks/code/diff-view";
import { themeStore } from "@maltor/ui/theme";
import { useSyncExternalStore } from "react";

import { CodeTypographyToolbar } from "../shared/code-toolbar";

const SAMPLE_CODE_CONTENTS = `import { loadShikiTheme, resolveShikiThemeName, resolveTerminalTheme } from "@maltor/ui/theme";

export async function syncTerminalPalette(
  codeThemeId: "github" | "vitesse" | "catppuccin" | "rose-pine",
  appearance: "light" | "dark"
) {
  const themeName = resolveShikiThemeName(codeThemeId, appearance);
  const shikiTheme = await loadShikiTheme(themeName);
  return resolveTerminalTheme({ appearance, codeThemeId, shikiTheme });
}
`;

const SAMPLE_DIFF_OLD = {
  name: "apps/daemon/src/transport/http.ts",
  contents: `const body = fs.readFileSync(realFilePath);
return new Response(body, {
  status: 200,
  headers: { "content-type": mimeType },
});
`,
} as const;

const SAMPLE_DIFF_NEW = {
  name: "apps/daemon/src/transport/http.ts",
  contents: `const stream = fs.createReadStream(realFilePath);
return new Response(Readable.toWeb(stream), {
  status: 200,
  headers: {
    "content-type": mimeType,
    "cache-control": "public, max-age=31536000, immutable",
  },
});
`,
} as const;

const CodeBlockCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="border-hairline overflow-hidden rounded-xl border">
      <CodeBlock
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        contents={SAMPLE_CODE_CONTENTS}
        name="packages/ui/src/theme/terminal.ts"
      />
    </div>
  );
};

const UnifiedDiffCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="border-hairline overflow-hidden rounded-xl border">
      <DiffView
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        diffStyle="unified"
        newFile={SAMPLE_DIFF_NEW}
        oldFile={SAMPLE_DIFF_OLD}
      />
    </div>
  );
};

const SplitDiffCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="border-hairline overflow-hidden rounded-xl border">
      <DiffView
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        diffStyle="split"
        newFile={SAMPLE_DIFF_NEW}
        oldFile={SAMPLE_DIFF_OLD}
      />
    </div>
  );
};

export const toolbar = () => <CodeTypographyToolbar />;

export default {
  "Code Block": () => <CodeBlockCase />,
  "Unified Diff": () => <UnifiedDiffCase />,
  "Split Diff": () => <SplitDiffCase />,
};
