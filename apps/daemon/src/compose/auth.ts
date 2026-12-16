import type { OriginHostPolicy } from "#infrastructure/auth/origin-host";
import { createOriginHostPolicy } from "#infrastructure/auth/origin-host";
import type { TokenStore } from "#infrastructure/auth/token";
import { createTokenStore } from "#infrastructure/auth/token";
import type { ResolvedDaemonConfig } from "#runtime/env";

export interface ComposedAuth {
  tokenStore: TokenStore;
  originHostPolicy: OriginHostPolicy;
}

export const composeAuth = (config: ResolvedDaemonConfig): ComposedAuth => {
  const tokenStore = createTokenStore([config.sessionToken]);
  const originHostPolicy = createOriginHostPolicy({
    host: config.host,
    port: config.port,
    extraAllowedHosts: config.extraAllowedHosts,
    extraAllowedOrigins: config.extraAllowedOrigins,
  });

  return {
    tokenStore,
    originHostPolicy,
  };
};
