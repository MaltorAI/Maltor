const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const TRAILING_ZERO_DECIMAL = /\.0$/u;

/**
 * Formats an elapsed millisecond duration into a compact human-readable token
 * (`420ms`, `2.4s`, `1m 12s`) suitable for `tabular-nums` metadata cells.
 */
export const formatChatDurationMs = (durationMs: number): string => {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return "0ms";
  }
  if (durationMs < MS_PER_SECOND) {
    return `${Math.round(durationMs)}ms`;
  }
  const totalSeconds = durationMs / MS_PER_SECOND;
  if (totalSeconds < SECONDS_PER_MINUTE) {
    const formatted = totalSeconds
      .toFixed(1)
      .replace(TRAILING_ZERO_DECIMAL, "");
    return `${formatted}s`;
  }
  const roundedSeconds = Math.round(totalSeconds);
  const minutes = Math.floor(roundedSeconds / SECONDS_PER_MINUTE);
  const seconds = roundedSeconds % SECONDS_PER_MINUTE;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
};
