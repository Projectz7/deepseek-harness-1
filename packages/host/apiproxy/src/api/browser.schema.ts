/**
 * Browser domain zod schemas (names derived from RpcMethodMap keys).
 */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'

/** browser.getTab request payload (empty object literal). */
export const browserGetTabRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'browser.getTab'>>>

/** browser.getTab response value: the attached tab, or null. */
export const browserGetTabValueSchema = z.object({
  targetId: z.string(),
  url: z.string(),
  title: z.string(),
}).nullable() satisfies z.ZodType<Wire<ResponseValue<'browser.getTab'>>>

/** browser.attachViaCdp request payload. */
export const browserAttachViaCdpRequestSchema = z.object({
  cdpUrl: z.string().trim().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'browser.attachViaCdp'>>>

/** browser.attachViaCdp response value: the attached tab handle. */
export const browserAttachViaCdpValueSchema = z.object({
  targetId: z.string(),
  url: z.string(),
  title: z.string(),
}) satisfies z.ZodType<Wire<ResponseValue<'browser.attachViaCdp'>>>

/** browser.detach request payload (empty object literal). */
export const browserDetachRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'browser.detach'>>>

/** browser.detach response value (empty object literal). */
export const browserDetachValueSchema = z.object({}) satisfies z.ZodType<Wire<ResponseValue<'browser.detach'>>>

/** browser.navigate request payload: absolute http(s) URL. */
export const browserNavigateRequestSchema = z.object({
  url: z.string().url().refine(u => u.startsWith('http://') || u.startsWith('https://'), 'only absolute http(s) URLs'),
}) satisfies z.ZodType<Wire<RequestPayload<'browser.navigate'>>>

/** browser.navigate response value: the resulting tab handle. */
export const browserNavigateValueSchema = z.object({
  targetId: z.string(),
  url: z.string(),
  title: z.string(),
}) satisfies z.ZodType<Wire<ResponseValue<'browser.navigate'>>>
