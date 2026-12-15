#!/usr/bin/env node
import { startDaemon } from "#compose/daemon";
import type { DaemonConfigInput, DaemonEnvMode } from "#runtime/env";

const isValidEnvMode = (value: string): value is DaemonEnvMode =>
  value === "development" || value === "production" || value === "test";

const requireFlagValue = (
  argv: readonly string[],
  index: number,
  flagName: string
): string => {
  const value = argv[index + 1];
  if (value === undefined || value.length === 0 || value.startsWith("--")) {
    throw new Error(`${flagName} requires a value`);
  }
  return value;
};

const parsePortValue = (raw: string): number => {
  const portNum = Number(raw);
  if (!Number.isInteger(portNum) || portNum < 0 || portNum > 65_535) {
    throw new Error(`Invalid --port value: ${raw}`);
  }
  return portNum;
};

const parseWebArg = (
  argv: readonly string[],
  index: number
): { web: string | true; consumedNext: boolean } => {
  const next = argv[index + 1];
  if (next !== undefined && next.length > 0 && !next.startsWith("--")) {
    return { web: next, consumedNext: true };
  }
  return { web: true, consumedNext: false };
};

export const parseCliArgs = (argv: readonly string[]): DaemonConfigInput => {
  const parsed: DaemonConfigInput = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined || arg === "start") {
      continue;
    }

    if (arg === "--host") {
      parsed.host = requireFlagValue(argv, i, "--host");
      i += 1;
      continue;
    }

    if (arg === "--port") {
      parsed.port = parsePortValue(requireFlagValue(argv, i, "--port"));
      i += 1;
      continue;
    }

    if (arg === "--data-dir") {
      parsed.dataDir = requireFlagValue(argv, i, "--data-dir");
      i += 1;
      continue;
    }

    if (arg === "--env") {
      const value = requireFlagValue(argv, i, "--env");
      if (!isValidEnvMode(value)) {
        throw new Error(
          `Invalid --env value: ${value}. Expected development, production, or test.`
        );
      }
      parsed.mode = value;
      i += 1;
      continue;
    }

    if (arg === "--web") {
      const result = parseWebArg(argv, i);
      parsed.web = result.web;
      if (result.consumedNext) {
        i += 1;
      }
      continue;
    }

    if (arg.startsWith("--web=")) {
      const value = arg.slice("--web=".length);
      parsed.web = value.length > 0 ? value : true;
      continue;
    }

    throw new Error(`Unknown CLI argument: ${arg}`);
  }

  return parsed;
};

const runCli = async (): Promise<void> => {
  try {
    const configInput = parseCliArgs(process.argv.slice(2));
    const daemon = await startDaemon(configInput);

    const handleSignal = (signal: NodeJS.Signals) => {
      void daemon.stop(signal).finally(() => {
        process.exitCode = 0;
      });
    };

    process.once("SIGINT", () => {
      handleSignal("SIGINT");
    });
    process.once("SIGTERM", () => {
      handleSignal("SIGTERM");
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`maltord failed to start: ${message}\n`);
    process.exitCode = 1;
  }
};

const isMainModule =
  typeof process.argv[1] === "string" &&
  (process.argv[1].endsWith("cli.ts") ||
    process.argv[1].endsWith("cli.mjs") ||
    process.argv[1].endsWith("maltord"));

if (isMainModule) {
  void runCli();
}
