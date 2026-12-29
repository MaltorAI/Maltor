import { describe, expect, it } from "vitest";

import { redactWebLogText } from "./logger";

describe("webLogger redaction", () => {
  it("redacts bearer tokens, secret fields, and 256-bit hex tokens while preserving UUIDs", () => {
    const hexSecret = "b".repeat(64);
    const uuid = "550e8400-e29b-41d4-a716-446655440000";
    const text = `Authorization: Bearer tok_12345 token=${hexSecret} id=${uuid}`;
    const redacted = redactWebLogText(text);

    expect(redacted).not.toContain("tok_12345");
    expect(redacted).not.toContain(hexSecret);
    expect(redacted).toContain("Bearer [REDACTED]");
    expect(redacted).toContain(uuid);
  });
});
