import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const GATES =
  "rust:check contract:check build build:design fmt:check lint knip test:unit spec:check";
const DEP_KEYS = ["dependencies", "optionalDependencies", "peerDependencies"];
const JS_PATS = ["packages/*/package.json", "apps/*/package.json"];
const RS_PATS = ["crates/*/Cargo.toml", "apps/*/Cargo.toml"];
const LINK = /\[[^\]]*\]\((?<target>[^)\s]+)(?:\s+"[^"]*")?\)/gu;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/iu;
const SPDX_RE = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/u;
const MATRIX_RE =
  /^\|\s*Path\s*\|\s*SPDX identifier\s*\|[^\n]*\r?\n\|\s*:?-+:?\s*\|[^\n]*\r?\n(?<body>(?:\|[^\n]*\r?\n?)*)/imu;
const TOML_LIC_RE = /^\s*license\s*=\s*"(?<val>[^"]+)"\s*(?:#.*)?$/mu;
const TOML_WS_RE =
  /^\s*(?:license\.workspace\s*=\s*true|license\s*=\s*\{\s*workspace\s*=\s*true\s*\})\s*(?:#.*)?$/mu;
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/** @param {string} f @returns {string | null} */
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf-8") : null);
/** @param {string} f @returns {Record<string, unknown> | null} */
const readJson = (f) => {
  try {
    /** @type {unknown} */
    const v = JSON.parse(fs.readFileSync(f, "utf-8"));
    return isRec(v) ? v : null;
  } catch {
    return null;
  }
};
/** @param {string} cwd @param {string[]} p @returns {string[]} */
const glob = (cwd, p) =>
  fs
    .globSync(p, { cwd })
    .toSorted()
    .map((f) => f.replaceAll("\\", "/"));
/** @param {string} text @param {string} sec @returns {string | null} */
const tomlLic = (text, sec) => {
  const head = sec.replaceAll(".", "\\.");
  const re = new RegExp(`^\\[${head}\\]\\s*(?:#.*)?$`, "mu");
  const b = text
    .split(/^(?=\[)/mu)
    .find((s) => re.test(s.split("\n", 1)[0] ?? ""));
  if (b === undefined) {
    return null;
  }
  const val = TOML_LIC_RE.exec(b)?.groups?.val;
  return val ?? (TOML_WS_RE.test(b) ? "@workspace" : null);
};
/** @param {string} doc @returns {{ map: Map<string, string>; errors: string[] }} */
const parseMatrix = (doc) => {
  const body = MATRIX_RE.exec(doc)?.groups?.body;
  /** @type {Map<string, string>} */
  const map = new Map();
  if (body === undefined) {
    return { map, errors: ["LICENSE missing SPDX matrix table."] };
  }
  /** @type {string[]} */
  const errors = [];
  for (const raw of body.split(/\r?\n/u).map((l) => l.trim())) {
    if (!raw.startsWith("|")) {
      continue;
    }
    const [, a = "", b = ""] = raw
      .split("|")
      .map((s) => s.trim().replaceAll(/^`|`$/gu, ""));
    if (a === "" || a.includes("..") || !SPDX_RE.test(b)) {
      errors.push(`Invalid LICENSE row: ${raw}`);
    } else {
      map.set(a, b);
    }
  }
  const empty = map.size === 0 && errors.length === 0;
  return { map, errors: empty ? ["LICENSE matrix table is empty."] : errors };
};
/** @param {Map<string, string>} map @param {string} dir @returns {string | undefined} */
const expectedFor = (map, dir) =>
  map.get(dir) ?? map.get(`${dir.split("/")[0] ?? ""}/*`);
/** @param {string} root @param {Map<string, string>} map @returns {string[]} */
const checkJsLicenses = (root, map) => {
  /** @type {string[]} */
  const errors = [];
  /** @type {Array<{ file: string; name: string; lic: string; deps: string[] }>} */
  const pkgs = [];
  for (const file of glob(root, JS_PATS)) {
    const dir = path.posix.dirname(file);
    const data = readJson(path.join(root, file));
    if (data === null) {
      errors.push(`Invalid JSON in ${file}.`);
      continue;
    }
    const exp = expectedFor(map, dir);
    const lic = typeof data.license === "string" ? data.license : "";
    if (exp === undefined) {
      errors.push(`Unmapped package: ${dir}`);
    } else if (lic !== exp) {
      errors.push(`${file} license "${lic || "(missing)"}" != "${exp}".`);
    }
    const deps = DEP_KEYS.flatMap((k) =>
      isRec(data[k]) ? Object.keys(data[k]) : []
    );
    const name = typeof data.name === "string" ? data.name : dir;
    pkgs.push({ file, name, lic: lic === "" ? (exp ?? "") : lic, deps });
  }
  const byName = new Map(pkgs.map((p) => [p.name, p.lic]));
  for (const p of pkgs.filter((x) => x.lic === "Apache-2.0")) {
    for (const d of p.deps.filter((x) => byName.get(x) === "AGPL-3.0-only")) {
      errors.push(`Apache-2.0 ${p.name} (${p.file}) -> AGPL-3.0-only ${d}`);
    }
  }
  return errors;
};
/** @param {string} [root] @returns {string[]} */
export const checkLicenses = (root = ROOT) => {
  const files = ["LICENSE", "LICENSE-APACHE", "LICENSE-AGPL-3.0"];
  const docs = files.map((f) => read(path.join(root, f)));
  const errs = files.flatMap((f, i) =>
    (docs[i]?.trim() ?? "") === "" ? [`Missing or empty ${f}.`] : []
  );
  const doc = docs[0] ?? "";
  if (doc.trim() === "") {
    return errs;
  }
  const { map, errors } = parseMatrix(doc);
  if (map.size === 0) {
    return [...errs, ...errors];
  }
  const cargo = read(path.join(root, "Cargo.toml"));
  const ws = cargo === null ? null : tomlLic(cargo, "workspace.package");
  const wsLic = ws === "@workspace" ? null : ws;
  const rs = glob(root, RS_PATS).flatMap((file) => {
    const dir = path.posix.dirname(file);
    const exp = expectedFor(map, dir);
    if (exp === undefined) {
      return [`Unmapped crate: ${dir}`];
    }
    const raw = tomlLic(read(path.join(root, file)) ?? "", "package");
    const lic = raw === "@workspace" ? wsLic : raw;
    return lic === exp
      ? []
      : [`${file} license "${lic ?? "(missing)"}" != "${exp}".`];
  });
  return [...errs, ...errors, ...checkJsLicenses(root, map), ...rs];
};
/** @param {unknown} json @returns {string[]} */
export const checkGateScripts = (json) => {
  const s = isRec(json) && isRec(json.scripts) ? json.scripts : {};
  const check = typeof s.check === "string" ? s.check : "";
  /** @type {Set<string>} */
  const gates = new Set();
  for (const seg of check.split("&&")) {
    const [cmd, ...rest] = seg.trim().split(/\s+/u).filter(Boolean);
    const par =
      cmd === "run-p" || (cmd === "npm-run-all" && rest.includes("--parallel"));
    if (cmd === "pnpm" && rest.length === 1 && rest[0] !== undefined) {
      gates.add(rest[0]);
    } else if (par) {
      for (const t of rest.filter((x) => !x.startsWith("-"))) {
        gates.add(t);
      }
    }
  }
  return GATES.split(" ").flatMap((n) => {
    const ok = typeof s[n] === "string" && s[n].trim() !== "";
    return [
      ...(ok ? [] : [`Missing gate script "${n}".`]),
      ...(gates.has(n) ? [] : [`skips "pnpm ${n}".`]),
    ];
  });
};
/** @param {string} src @returns {string[]} */
export const checkPackageBoundaries = (src) => [
  ...(src.includes('"no-restricted-imports"')
    ? []
    : ["oxlint.config.ts missing no-restricted-imports."]),
  ...["contract", "ui"]
    .filter((p) => !src.includes(`name: "@maltor/${p}"`))
    .map((p) => `Missing package boundary for @maltor/${p}.`),
];
/** @param {string} content @param {string} [root] @returns {string[]} */
export const checkLedgerLinks = (content, root = ROOT) =>
  [...content.matchAll(LINK)].flatMap((m) => {
    const target = m.groups?.target?.replaceAll(/^<|>$/gu, "");
    if (target === undefined || target === "" || EXTERNAL.test(target)) {
      return [];
    }
    const file = target.split(/[#?]/u)[0] ?? "";
    const ok = file === "" || fs.existsSync(path.resolve(root, "specs", file));
    return ok ? [] : [`Broken local link: ${target}`];
  });
/** @param {string} [root] @returns {{ ok: boolean; errors: string[] }} */
export const runVerifySpec = (root = ROOT) => {
  const p = path.join(root, "package.json");
  const pkg = readJson(p);
  const ox = read(path.join(root, "oxlint.config.ts"));
  const ld = read(path.join(root, "specs", "LEDGER.md"));
  const e1 =
    pkg === null ? [`Failed to read or parse ${p}.`] : checkGateScripts(pkg);
  const e2 =
    ox === null ? ["Missing oxlint.config.ts."] : checkPackageBoundaries(ox);
  const e3 =
    ld === null ? ["Missing specs/LEDGER.md."] : checkLedgerLinks(ld, root);
  const errors = [...e1, ...e2, ...e3, ...checkLicenses(root)];
  return { ok: errors.length === 0, errors };
};
if (import.meta.main) {
  const { ok, errors } = runVerifySpec();
  const out = ok ? "spec:check passed\n" : `${errors.join("\n")}\n`;
  process[ok ? "stdout" : "stderr"].write(out);
  process.exitCode = ok ? 0 : 1;
}
