import type { Contract } from "@maltor/contract";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";

export type HostRpcClient = ContractRouterClient<Contract>;

const normalizeBaseUrl = (baseUrl: string): string =>
  baseUrl.replace(/\/+$/u, "");

export interface CreateHostRpcClientOptions {
  baseUrl: string;
  getToken: () => string;
  fetch?: typeof globalThis.fetch;
}

export const createHostRpcClient = (
  options: CreateHostRpcClientOptions
): HostRpcClient => {
  const rpcUrl = `${normalizeBaseUrl(options.baseUrl)}/rpc`;
  const link = new RPCLink({
    url: rpcUrl,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    headers: () => {
      const token = options.getToken();
      return token.length > 0 ? { authorization: `Bearer ${token}` } : {};
    },
  });

  return createORPCClient(link);
};
