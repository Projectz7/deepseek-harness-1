/**
 * fabrica domain zod schemas. The Fábrica IA status has no wire
 * envelope: the request arrives as query parameters (all strings), so its
 * request schema parses the raw query-parameter object into the method's
 * exact request shape. Id brand cast points: sessions.schema (see the
 * note there).
 */

import { z } from 'zod'
import type { FabricaApi } from './fabrica.ts'
import { sessionIdSchema, workspaceIdSchema } from './sessions.schema.ts'

/** Fábrica IA query params → the status request. */
export const fabricaQuerySchema = z
  .object({
    workspaceId: workspaceIdSchema,
    sessionId: sessionIdSchema.optional(),
  }) satisfies z.ZodType<Parameters<FabricaApi['status']>[0]>
