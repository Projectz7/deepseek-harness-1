/**
 * Windows SendInput driver for `ctx.desktopControl`. Every action becomes one
 * standalone PowerShell script run in a child process; the driver holds no
 * persistent handle between actions, so its close is a no-op.
 * @module @deepseek-ai/dsh-desktop-control-win
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import type { DesktopControlDriver, DesktopControlDriverProvider } from '@deepseek-ai/dsh-desktop-control'
import { ADD_TYPE_SOURCE, buildActionScript, describeAction, parseCursorOutput } from './send-input-command.js'

/** Stable prefix of every driver failure the runner produces. */
export const WIN_DRIVER_ERROR = 'DSH_DESKTOP_WIN_ERROR:'

/** Machine-routable driver failure kinds. */
export type WinDriverErrorCode = 'RUN_FAILED' | 'BOUNDS_FAILED'

/** Driver failure carrying a stable code. */
export class WinDriverError extends Error {
  /** Stable machine-routable failure kind. */
  readonly code: WinDriverErrorCode

  /**
   * @param code - stable machine-routable failure kind.
   * @param message - what failed and the child-process evidence.
   */
  constructor(code: WinDriverErrorCode, message: string) {
    super(message)
    this.name = 'WinDriverError'
    this.code = code
  }
}

/** One script run; injectable so tests drive the driver without PowerShell. */
export type WinRunner = (script: string, signal: AbortSignal | undefined) => Promise<{ stdout: string; stderr: string }>

const executeFile = promisify(execFile)

/**
 * Production runner: one `powershell.exe` child process per script.
 * @param script - complete PowerShell script text.
 * @param signal - cancellation forwarded to the child process.
 */
async function runPowershell(script: string, signal: AbortSignal | undefined): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await executeFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { signal, windowsHide: true })
  return { stdout, stderr }
}

/** Virtual-screen probe: GetSystemMetrics(0) and (1) on one `width,height` line. */
const BOUNDS_SCRIPT = `${ADD_TYPE_SOURCE}
$width = [DshDesktop+Native]::GetSystemMetrics(0)
$height = [DshDesktop+Native]::GetSystemMetrics(1)
Write-Output "$width,$height"
`

/**
 * Build a SendInput driver bound to one script runner and screen size.
 *
 * @param run - script execution seam.
 * @param bounds - virtual-screen size used to clamp coordinates.
 * @returns driver for `ctx.desktopControl` registration.
 */
export function createWinDriver(run: WinRunner, bounds: { width: number; height: number }): DesktopControlDriver {
  return {
    type: 'win-send-input',
    bounds,
    async dispatch(action, signal) {
      const script = buildActionScript(action, bounds)
      let stdout: string
      let stderr: string
      try {
        ;({ stdout, stderr } = await run(script, signal))
      } catch (error: unknown) {
        if (error !== null && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
          throw new WinDriverError('RUN_FAILED', `${WIN_DRIVER_ERROR} powershell.exe is not available: ${JSON.stringify(error)}`)
        }
        throw error
      }
      if (action.kind === 'cursor') {
        let cursor: { x: number; y: number }
        try {
          cursor = parseCursorOutput(stdout)
        } catch {
          throw new WinDriverError('RUN_FAILED', `${WIN_DRIVER_ERROR} cursor read produced no "x,y": ${JSON.stringify(stdout)}${stderr === '' ? '' : `; ${stderr}`}`)
        }
        return { detail: describeAction(action), cursor }
      }
      return { detail: describeAction(action) }
    },
    /**
     * No persistent handle exists to release; each action already ran and
     * waited for its own child process.
     */
    async close() {},
  }
}

/**
 * Read the virtual-screen size.
 * @param run - script execution seam.
 * @returns screen size in pixels.
 */
async function readBounds(run: WinRunner): Promise<{ width: number; height: number }> {
  const { stdout, stderr } = await run(BOUNDS_SCRIPT, undefined)
  const match = /^(\d+),(\d+)$/.exec(stdout.trim())
  if (match === null) {
    throw new WinDriverError('BOUNDS_FAILED', `${WIN_DRIVER_ERROR} screen metrics probe returned ${JSON.stringify(stdout)}${stderr === '' ? '' : `; ${stderr}`}`)
  }
  return { width: Number(match[1]), height: Number(match[2]) }
}

/**
 * Driver provider factory for tests and the plugin wiring.
 *
 * @param run - script execution seam.
 * @returns provider registering the `win-send-input` driver type.
 */
export function createWinDriverProvider(run: WinRunner): DesktopControlDriverProvider {
  return {
    type: 'win-send-input',
    async create() {
      return createWinDriver(run, await readBounds(run))
    },
  }
}

/** Plugin entry name. */
export const name = 'desktop-control-win'
/** Required service injection. */
export const inject = ['desktopControl']

/**
 * Registers the `win-send-input` driver on the desktop-control service.
 * @param ctx - plugin context with `ctx.desktopControl` injected.
 */
export function apply(ctx: Context): void {
  ctx.desktopControl.registerDriver(createWinDriverProvider(runPowershell))
}
