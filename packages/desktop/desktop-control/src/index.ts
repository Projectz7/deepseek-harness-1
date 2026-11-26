/**
 * Service Definition for the desktop input control seam (`ctx.desktopControl`):
 * owner-scoped leases over replaceable drivers. A lease is the unit of consent —
 * acquisition, per-action dispatch, inactivity auto-release, owner disposal, and
 * service teardown all end the same driver exactly once. The confirmation ask and
 * the model-facing tool live in `@deepseek-ai/dsh-tool-desktop-control`; platform
 * drivers live in provider packages such as `@deepseek-ai/dsh-desktop-control-win`.
 * @module @deepseek-ai/dsh-desktop-control
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {
  DesktopControlAction,
  DesktopControlDriver,
  DesktopControlDriverProvider,
  DesktopActionResult,
  DesktopLeaseId,
  DesktopLeaseSnapshot,
} from './types.ts'

export type {
  DesktopControlAction,
  DesktopControlButton,
  DesktopControlDriver,
  DesktopControlDriverProvider,
  DesktopActionResult,
  DesktopLeaseSnapshot,
} from './types.ts'

/** Opaque identity minted by {@link DesktopControlService} for one live lease. */
export type DesktopLeaseIdValue = DesktopLeaseId

declare module '@deepseek-ai/cordis' {
  interface Context {
    desktopControl: DesktopControlService
  }
}

/** Machine-routable desktop control service failures. */
export type DesktopControlErrorCode =
  | 'DUPLICATE_DRIVER'
  | 'LEASE_EXISTS'
  | 'NO_LEASE'
  | 'EXPIRED_LEASE'
  | 'NO_DRIVER'
  | 'OWNER_NOT_LIVE'
  | 'SERVICE_DISPOSING'

/** Error carrying a stable {@link DesktopControlErrorCode}. */
export class DesktopControlError extends Error {
  constructor(message: string, readonly code: DesktopControlErrorCode) {
    super(message)
    this.name = 'DesktopControlError'
  }
}

/** Default inactivity window before a live lease auto-releases, in milliseconds. */
export const DEFAULT_IDLE_RELEASE_MS = 180_000

/** Options for one lease acquisition. */
export interface DesktopLeaseOptions {
  /** Registered driver type; defaults to the first registered provider. */
  driver?: string
  /** Inactivity auto-release window for this lease; defaults to {@link DEFAULT_IDLE_RELEASE_MS}. */
  idleReleaseMs?: number
}

interface LeaseRecord {
  readonly id: DesktopLeaseId
  readonly owner: Agent
  readonly driver: DesktopControlDriver
  readonly acquiredAt: number
  readonly idleReleaseMs: number
  actionCount: number
  lastActivityAt: number
  idleTimer: ReturnType<typeof setTimeout> | undefined
  endedReason: DesktopLeaseSnapshot['endedReason']
}

/**
 * Brand one registry-issued string as a {@link DesktopLeaseId}.
 * @param value - raw registry-issued id.
 * @returns same string with the lease brand.
 */
export function DesktopLeaseId(value: string): DesktopLeaseId {
  return value as DesktopLeaseId
}

/** In-process registry for replaceable drivers and exact-Agent leases. */
export class DesktopControlService extends Service {
  private readonly providers = new Map<string, DesktopControlDriverProvider>()
  private readonly leases = new Map<DesktopLeaseId, LeaseRecord>()
  private readonly leasesByOwner = new Map<Agent, LeaseRecord>()
  private readonly ownerCleanups = new Map<Agent, () => Promise<void> | void>()
  private readonly disposedOwners = new WeakSet<Agent>()
  private nextId = 0
  private disposing = false

  constructor(ctx: Context) {
    super(ctx, 'desktopControl')
    ctx.effect(() => () => this.disposeAll(), 'desktop-control teardown')
  }

  /**
   * Register one driver provider for this effect scope.
   *
   * @param provider - platform driver factory with a non-empty unique type.
   * @returns disposer that removes exactly this contribution.
   */
  registerDriver(provider: DesktopControlDriverProvider): () => void {
    if (provider.type.length === 0) throw new Error('desktop driver type must be non-empty')
    if (this.providers.has(provider.type)) {
      throw new DesktopControlError(`a desktop driver named "${provider.type}" is already registered`, 'DUPLICATE_DRIVER')
    }
    const dispose = this.ctx.effect(() => {
      this.providers.set(provider.type, provider)
      return () => {
        if (this.providers.get(provider.type) === provider) this.providers.delete(provider.type)
      }
    }, 'desktopControl.registerDriver()')
    return () => void dispose()
  }

  /**
   * List registered driver types in registration order.
   *
   * @returns fresh driver type names.
   */
  listDrivers(): string[] {
    return [...this.providers.keys()]
  }

  /**
   * Create one owner-scoped lease after driver setup succeeds. One live lease
   * exists per owner; re-acquiring requires releasing first (an ended lease
   * does not block a fresh acquisition).
   *
   * @param owner - exact registered Agent that owns consent and cleanup.
   * @param options - driver type and idle-release window.
   * @returns published lease snapshot.
   */
  async acquire(owner: Agent, options: DesktopLeaseOptions = {}): Promise<DesktopLeaseSnapshot> {
    this.assertActive()
    this.ensureOwnerCleanup(owner)
    const existing = this.leasesByOwner.get(owner)
    if (existing !== undefined && existing.endedReason === undefined) {
      throw new DesktopControlError(
        `a desktop control lease is already active for agent "${owner.id}"; release it before acquiring another`,
        'LEASE_EXISTS',
      )
    }
    const provider = options.driver === undefined
      ? this.providers.values().next().value
      : this.providers.get(options.driver)
    if (provider === undefined) {
      throw new DesktopControlError(
        options.driver === undefined
          ? 'no desktop driver is registered'
          : `no desktop driver registered for "${options.driver}"`,
        'NO_DRIVER',
      )
    }
    const idleReleaseMs = options.idleReleaseMs ?? DEFAULT_IDLE_RELEASE_MS
    if (!Number.isSafeInteger(idleReleaseMs) || idleReleaseMs < 1) {
      throw new Error('idleReleaseMs must be a safe positive integer of milliseconds')
    }
    const driver = await provider.create()
    const record: LeaseRecord = {
      id: DesktopLeaseId(`desktop-${++this.nextId}`),
      owner,
      driver,
      acquiredAt: Date.now(),
      idleReleaseMs,
      actionCount: 0,
      lastActivityAt: Date.now(),
      idleTimer: undefined,
      endedReason: undefined,
    }
    this.leases.set(record.id, record)
    this.leasesByOwner.set(owner, record)
    this.armIdleTimer(record)
    return this.snapshot(record)
  }

  /**
   * Dispatch one action under the owner's live lease. Every attempt counts as
   * activity and re-arms the inactivity window.
   *
   * @param owner - exact lease owner.
   * @param action - validated input action.
   * @param signal - cancellation forwarded to the driver.
   * @returns the driver's action result.
   */
  async dispatch(owner: Agent, action: DesktopControlAction, signal?: AbortSignal): Promise<DesktopActionResult> {
    this.assertActive()
    signal?.throwIfAborted()
    const record = this.expectLiveLease(owner)
    const result = await record.driver.dispatch(action, signal)
    record.actionCount += 1
    record.lastActivityAt = Date.now()
    this.armIdleTimer(record)
    return result
  }

  /**
   * End the owner's lease and await driver cleanup.
   *
   * @param owner - exact lease owner.
   */
  async release(owner: Agent): Promise<void> {
    const record = this.leasesByOwner.get(owner)
    if (record === undefined) return
    if (record.endedReason !== undefined) return
    await this.endLease(record, 'released')
  }

  /**
   * Observe the owner's lease state. Ended leases keep their snapshot until
   * the same owner acquires a fresh one.
   *
   * @param owner - exact lease owner.
   * @returns latest lease snapshot, or undefined when the owner never held a lease.
   */
  status(owner: Agent): DesktopLeaseSnapshot | undefined {
    const record = this.leasesByOwner.get(owner)
    return record === undefined ? undefined : this.snapshot(record)
  }

  private assertActive(): void {
    if (this.disposing) throw new DesktopControlError('desktop control service is disposing', 'SERVICE_DISPOSING')
  }

  private expectLiveLease(owner: Agent): LeaseRecord {
    const record = this.leasesByOwner.get(owner)
    if (record === undefined) {
      throw new DesktopControlError(
        `agent "${owner.id}" holds no desktop control lease; acquire one with owner confirmation first`,
        'NO_LEASE',
      )
    }
    if (record.endedReason !== undefined) {
      throw new DesktopControlError(
        `desktop control lease ${record.id} ended (${record.endedReason}); acquire a new lease with owner confirmation`,
        'EXPIRED_LEASE',
      )
    }
    return record
  }

  private isLiveOwner(owner: Agent): boolean {
    return !this.disposedOwners.has(owner) && this.ctx.get('agents')?.get(owner.id) === owner
  }

  private ensureOwnerCleanup(owner: Agent): void {
    if (!this.isLiveOwner(owner)) {
      throw new DesktopControlError(`agent "${owner.id}" is not a registered live agent`, 'OWNER_NOT_LIVE')
    }
    if (this.ownerCleanups.has(owner)) return
    const detach = owner.ctx.effect(() => async () => {
      this.disposedOwners.add(owner)
      this.ownerCleanups.delete(owner)
      await this.disposeOwned(owner)
    }, 'desktopControl.ownerCleanup()')
    this.ownerCleanups.set(owner, detach)
  }

  private armIdleTimer(record: LeaseRecord): void {
    clearTimeout(record.idleTimer)
    record.idleTimer = setTimeout(() => {
      void this.endLease(record, 'inactivity')
    }, record.idleReleaseMs)
  }

  private async endLease(record: LeaseRecord, reason: NonNullable<DesktopLeaseSnapshot['endedReason']>): Promise<void> {
    if (record.endedReason !== undefined) return
    record.endedReason = reason
    if (record.idleTimer !== undefined) clearTimeout(record.idleTimer)
    this.leases.delete(record.id)
    // The owner map keeps the ended record: `status` reports why control ended
    // and `dispatch` says EXPIRED_LEASE instead of NO_LEASE, until a fresh
    // acquisition replaces it.
    try {
      await record.driver.close(`desktop lease ${record.id} ended: ${reason}`)
    } catch (error: unknown) {
      // Only driver cleanup can fail here; the lease and its registries are
      // already ended, so a close failure is reported without keeping the
      // consent grant alive.
      this.ctx.logger.warn(`desktop driver close failed for lease ${record.id}: ${String(error)}`)
    }
  }

  private async disposeOwned(owner: Agent): Promise<void> {
    const record = this.leasesByOwner.get(owner)
    if (record !== undefined && record.endedReason === undefined) {
      await this.endLease(record, 'owner-disposed')
    }
  }

  private async disposeAll(): Promise<void> {
    this.disposing = true
    try {
      await Promise.all([...this.leases.values()].map(record => this.endLease(record, 'service-disposed')))
    } finally {
      this.providers.clear()
      this.leases.clear()
      this.leasesByOwner.clear()
      const cleanups = [...this.ownerCleanups.values()]
      this.ownerCleanups.clear()
      await Promise.all(cleanups.map(cleanup => Promise.resolve(cleanup())))
    }
  }

  private snapshot(record: LeaseRecord): DesktopLeaseSnapshot {
    return {
      leaseId: record.id,
      acquiredAt: record.acquiredAt,
      lastActivityAt: record.lastActivityAt,
      actionCount: record.actionCount,
      idleReleaseMs: record.idleReleaseMs,
      ...record.endedReason !== undefined ? { endedReason: record.endedReason } : {},
    }
  }
}

export default DesktopControlService
