import type { Logger } from "pino";

import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import type { ResolvedDaemonConfig } from "#runtime/env";
import type { HttpHost } from "#transport/http";
import { createHttpHost } from "#transport/http";

export interface ComposedHttp {
  httpHost: HttpHost;
}

export const composeHttp = (options: {
  config: ResolvedDaemonConfig;
  originHostPolicy: OriginHostPolicy;
  tokenStore: TokenStore;
  isReady: () => boolean;
  logger: Logger;
}): ComposedHttp => {
  const httpHost = createHttpHost({
    daemonInstanceId: options.config.daemonInstanceId,
    version: options.config.version,
    dataDir: options.config.dataDir,
    web: options.config.web,
    originHostPolicy: options.originHostPolicy,
    tokenStore: options.tokenStore,
    isReady: options.isReady,
    logger: options.logger,
  });

  return { httpHost };
};
