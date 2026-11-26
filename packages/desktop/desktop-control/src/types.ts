/**
 * Wire-safe desktop control types, free of cordis/service imports so any
 * consumer can reference actions and driver faces without loading this
 * package's Context augmentation.
 * @module @deepseek-ai/dsh-desktop-control/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque lease identity minted by {@link DesktopControlService} for one live control grant. */
export type DesktopLeaseId = Branded<'desktop-lease'>

/** One synthetic input action. Input only: this seam never reads the screen. */
export type DesktopControlAction =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'click'; button: 'left' | 'right'; x?: number; y?: number }
  | { kind: 'double-click'; x?: number; y?: number }
  | { kind: 'scroll'; deltaY: number; x?: number; y?: number }
  | { kind: 'type'; text: string }
  | { kind: 'key'; combo: string }
  | { kind: 'cursor' }

/** Mouse button accepted by click actions. */
export type DesktopControlButton = 'left' | 'right'

/** Driver-reported result of one dispatched action. */
export interface DesktopActionResult {
  /** Human-readable summary of what the driver did, in Brazilian Portuguese. */
  detail: string
  /** Cursor position after the action, when the driver can report it. */
  cursor?: { x: number; y: number }
}

/** One registered driver implementation's capabilities. */
export interface DesktopControlDriver {
  /** Driver type name matching its registered provider. */
  readonly type: string
  /** Virtual-screen bounds used to clamp coordinates. */
  readonly bounds: { width: number; height: number }
  /**
   * Execute one input action.
   *
   * @param action - validated action to synthesize.
   * @param signal - cancellation; a driver aborts its input pipeline and rethrows the abort.
   * @returns what the driver did and where the cursor ended up.
   */
  dispatch(action: DesktopControlAction, signal?: AbortSignal): Promise<DesktopActionResult>
  /**
   * Release every driver-owned resource.
   *
   * @param reason - why the driver is closing, recorded in close failures.
   */
  close(reason: string): Promise<void>
}

/** Provider that creates stateful driver instances for one platform. */
export interface DesktopControlDriverProvider {
  /** Unique driver type name, non-empty. */
  readonly type: string
  /**
   * Create one driver instance for a fresh lease.
   *
   * @returns a driver whose `close()` is called exactly once per created instance.
   */
  create(): Promise<DesktopControlDriver>
}

/** Observable state of one live or expired lease. */
export interface DesktopLeaseSnapshot {
  /** Registry-minted lease identity. */
  leaseId: DesktopLeaseId
  /** Unix epoch milliseconds at lease acquisition. */
  acquiredAt: number
  /** Unix epoch milliseconds at the most recent accepted action or acquisition. */
  lastActivityAt: number
  /** Count of actions dispatched under this lease. */
  actionCount: number
  /** Inactivity window this lease re-arms on every accepted action. */
  idleReleaseMs: number
  /** How the lease ended, once it has ended; absent while live. */
  endedReason?: 'released' | 'inactivity' | 'owner-disposed' | 'service-disposed'
}
