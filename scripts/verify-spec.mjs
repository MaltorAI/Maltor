import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const GATES = ["fmt:check", "build", "lint", "db:check", "knip", "test:unit"];
const PACKAGES = ["contract", "process", "agents", "ui"];
const LINK = /\[[^\]]*\]\((?<target>[^)\s]+)(?:\s+"[^"]*")?\)/gu;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/iu;
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === "object" && value !== null;
/** @param {string} file @returns {string | null} */
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null;
/** @param {string} file @returns {unknown} */
const parseJson = (file) => JSON.parse(fs.readFileSync(file, "utf-8"));
/** @param {unknown} json @returns {string[]} */
export const checkGateScripts = (json) => {
  const scripts = isRecord(json) && isRecord(json.scripts) ? json.scripts : {};
  const check = typeof scripts.check === "string" ? scripts.check : "";
  const commands = new Set(check.split("&&").map((command) => command.trim()));
  return GATES.flatMap((name) => [
    ...(typeof scripts[name] === "string" && scripts[name].trim() !== ""
      ? []
      : [`Missing gate script "${name}".`]),
    ...(commands.has(`pnpm ${name}`) ? [] : [`skips "pnpm ${name}".`]),
  ]);
};
/** @param {string} source @returns {string[]} */
export const checkPackageBoundaries = (source) => [
  ...(source.includes('"no-restricted-imports"')
    ? []
    : ["oxlint.config.ts missing no-restricted-imports."]),
  ...PACKAGES.filter((pkg) => !source.includes(`name: "@maltor/${pkg}"`)).map(
    (pkg) => `Missing package boundary for @maltor/${pkg}.`
  ),
];
/** @param {string} content @param {string} [root] @returns {string[]} */
export const checkLedgerLinks = (content, root = ROOT) =>
  [...content.matchAll(LINK)].flatMap((match) => {
    const target = match.groups?.target?.replaceAll(/^<|>$/gu, "");
    if (target === undefined || target.length === 0 || EXTERNAL.test(target)) {
      return [];
    }
    const file = target.split("#")[0]?.split("?")[0] ?? "";
    return file.length > 0 && !fs.existsSync(path.resolve(root, "specs", file))
      ? [`Broken local link: ${target}`]
      : [];
  });
/** @param {string} [root] @returns {{ ok: boolean; errors: string[] }} */
export const runVerifySpec = (root = ROOT) => {
  const errors = [];
  const pkg = path.join(root, "package.json");
  try {
    errors.push(...checkGateScripts(parseJson(pkg)));
  } catch {
    errors.push(`Failed to read or parse ${pkg}.`);
  }
  const oxlint = read(path.join(root, "oxlint.config.ts"));
  const ledger = read(path.join(root, "specs", "LEDGER.md"));
  errors.push(
    ...(oxlint === null
      ? ["Missing oxlint.config.ts."]
      : checkPackageBoundaries(oxlint)),
    ...(ledger === null
      ? ["Missing specs/LEDGER.md."]
      : checkLedgerLinks(ledger, root))
  );
  return { ok: errors.length === 0, errors };
};
if (import.meta.main) {
  const { ok, errors } = runVerifySpec();
  if (ok) {
    process.stdout.write("spec:check passed\n");
  } else {
    process.stderr.write(`${errors.join("\n")}\n`);
  }
  process.exitCode = ok ? 0 : 1;
}
