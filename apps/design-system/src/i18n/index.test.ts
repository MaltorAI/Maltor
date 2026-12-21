import { describe, expect, it } from "vitest";

import { en } from "./resources/en";
import { zhCN } from "./resources/zh-CN";

const collectLeafKeys = (input: unknown, prefix = ""): Map<string, string> => {
  const result = new Map<string, string>();
  if (typeof input !== "object" || input === null) {
    return result;
  }
  for (const [key, value] of Object.entries(input)) {
    const fullKey = prefix.length > 0 ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      result.set(fullKey, value);
    } else if (typeof value === "object" && value !== null) {
      const nested = collectLeafKeys(value, fullKey);
      for (const [nestedKey, nestedValue] of nested.entries()) {
        result.set(nestedKey, nestedValue);
      }
    }
  }
  return result;
};

describe("design-system i18n EN and zh-CN resource parity", () => {
  it("maintains exact 1:1 key parity with non-empty values", () => {
    const enLeaves = collectLeafKeys(en);
    const zhLeaves = collectLeafKeys(zhCN);

    const enKeys = [...enLeaves.keys()].toSorted();
    const zhKeys = [...zhLeaves.keys()].toSorted();

    expect(zhKeys).toStrictEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(20);

    const emptyEnKeys = [...enLeaves.entries()].filter(
      ([, value]) => value.trim().length === 0
    );
    const emptyZhKeys = [...zhLeaves.entries()].filter(
      ([, value]) => value.trim().length === 0
    );

    expect(emptyEnKeys).toStrictEqual([]);
    expect(emptyZhKeys).toStrictEqual([]);
  });
});
