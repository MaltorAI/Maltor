import type { z } from "zod";

import type { zDomainErrorEnvelope } from "./generated/zod.gen";
import { zErrorCode } from "./generated/zod.gen";

export const ERROR_CODES = zErrorCode.options;

export {
  zDomainErrorEnvelope as DomainErrorEnvelopeSchema,
  zErrorCode as ErrorCodeSchema,
} from "./generated/zod.gen";

export type ErrorCode = z.infer<typeof zErrorCode>;
export type DomainErrorEnvelope = z.infer<typeof zDomainErrorEnvelope>;
