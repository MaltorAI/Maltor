import { setTimeout as delay } from "node:timers/promises";

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

const CRITICAL_OR_SERIOUS_IMPACTS = new Set(["critical", "serious"]);
const ANIMATION_SETTLE_TIMEOUT_MS = 1000;

/**
 * Waits briefly for active finite CSS transitions/animations (such as modal fade-in)
 * to finish so axe-core evaluates settled colors instead of mid-fade opacity, while
 * ignoring infinite animations (`animate-spin`, shimmer) and bounding total wait time.
 */
const waitForSettledAnimations = async (page: Page): Promise<void> => {
  const controller = new AbortController();
  try {
    await Promise.race([
      page.evaluate(async () => {
        const finiteRunning = document.getAnimations().filter((animation) => {
          if (animation.playState !== "running") {
            return false;
          }
          const timing = animation.effect?.getComputedTiming();
          return (
            timing !== undefined &&
            Number.isFinite(timing.iterations) &&
            Number.isFinite(timing.endTime)
          );
        });
        await Promise.all(
          finiteRunning.map(async (animation) => {
            try {
              await animation.finished;
            } catch {
              // Ignore cancelled animations during navigation or state transitions.
            }
          })
        );
      }),
      delay(ANIMATION_SETTLE_TIMEOUT_MS, null, {
        signal: controller.signal,
      }).catch(() => null),
    ]);
  } finally {
    controller.abort();
  }
};

/**
 * Runs an `@axe-core/playwright` accessibility audit on the current page and
 * fails on any `critical` or `serious` violations with actionable selector output.
 */
export const assertNoSeriousA11yViolations = async (
  page: Page,
  contextLabel: string
): Promise<void> => {
  await waitForSettledAnimations(page);
  const results = await new AxeBuilder({ page }).analyze();
  const severe = results.violations.filter(
    (violation) =>
      violation.impact !== undefined &&
      violation.impact !== null &&
      CRITICAL_OR_SERIOUS_IMPACTS.has(violation.impact)
  );

  const formatted = severe.map((violation) => {
    const details = violation.nodes
      .slice(0, 3)
      .map((node) => `${node.target.join(" ")} :: ${node.html.slice(0, 180)}`)
      .join(" | ");
    return `${violation.id} (${violation.impact ?? "unknown"}): ${violation.help} -> ${details}`;
  });

  expect(
    formatted,
    `Critical/serious a11y violations in ${contextLabel}:\n${formatted.join("\n")}`
  ).toEqual([]);
};
