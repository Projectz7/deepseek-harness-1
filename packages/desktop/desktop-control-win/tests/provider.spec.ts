import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import DesktopControlService from '@deepseek-ai/dsh-desktop-control'
import { createWinDriver, createWinDriverProvider, WinDriverError } from '@deepseek-ai/dsh-desktop-control-win'
import type { WinRunner } from '@deepseek-ai/dsh-desktop-control-win'
import * as winPlugin from '@deepseek-ai/dsh-desktop-control-win'

function fakeRunner(boundsOutput = '1920,1080'): WinRunner & { scripts: string[]; signals: (AbortSignal | undefined)[]; rejectWith: unknown } {
  const scripts: string[] = []
  const signals: (AbortSignal | undefined)[] = []
  const runner = Object.assign(
    async (script: string, signal: AbortSignal | undefined) => {
      scripts.push(script)
      signals.push(signal)
      if (runner.rejectWith !== undefined) throw runner.rejectWith
      if (script.includes('[DshDesktop+Native]::GetSystemMetrics(0)')) return { stdout: boundsOutput, stderr: '' }
      if (script.includes('GetCursorPos([ref]$point)')) return { stdout: '12,34', stderr: '' }
      return { stdout: '', stderr: '' }
    },
    { scripts, signals, rejectWith: undefined as unknown },
  )
  return runner
}

describe('win-send-input driver provider', () => {
  it('reads the virtual screen once per driver creation', async () => {
    const run = fakeRunner()
    const provider = createWinDriverProvider(run)
    const driver = await provider.create()
    expect(driver.type).toBe('win-send-input')
    expect(driver.bounds).toEqual({ width: 1920, height: 1080 })
    expect(run.scripts).toHaveLength(1)
    expect(run.scripts[0]).toContain('GetSystemMetrics(0)')
    expect(run.scripts[0]).toContain('GetSystemMetrics(1)')
  })

  it('fails loud when the screen metrics probe is malformed', async () => {
    const run = fakeRunner('nope')
    await expect(createWinDriverProvider(run).create()).rejects.toMatchObject({ code: 'BOUNDS_FAILED' })
  })

  it('dispatches one script per action and forwards the caller signal', async () => {
    const run = fakeRunner()
    const driver = createWinDriver(run, { width: 800, height: 600 })
    const signal = new AbortController().signal
    const moved = await driver.dispatch({ kind: 'move', x: 10, y: 20 }, signal)
    expect(moved).toEqual({ detail: 'moveu o cursor para (10, 20)' })
    expect(run.scripts[0]).toContain('SetCursorPos(10, 20)')
    expect(run.signals[0]).toBe(signal)
    await driver.close('lease ended')
  })

  it('returns the cursor position from the probe output', async () => {
    const run = fakeRunner()
    const driver = createWinDriver(run, { width: 800, height: 600 })
    const result = await driver.dispatch({ kind: 'cursor' })
    expect(result).toEqual({ detail: 'leu a posição do cursor', cursor: { x: 12, y: 34 } })
    expect(run.scripts[0]).toContain('GetCursorPos')
  })

  it('fails loud when the cursor read produces no x,y line', async () => {
    const driver = createWinDriver(async () => ({ stdout: 'garbage', stderr: 'boom' }), { width: 800, height: 600 })
    const attempt = () => driver.dispatch({ kind: 'cursor' })
    await expect(attempt()).rejects.toMatchObject({ code: 'RUN_FAILED' })
    await expect(attempt()).rejects.toThrow('cursor read produced no "x,y"')
  })

  it('maps a missing powershell.exe to a driver failure and rethrows everything else', async () => {
    const missing = fakeRunner()
    missing.rejectWith = Object.assign(new Error('spawn failed'), { code: 'ENOENT' })
    const missingDriver = createWinDriver(missing, { width: 800, height: 600 })
    await expect(missingDriver.dispatch({ kind: 'cursor' })).rejects.toMatchObject({ code: 'RUN_FAILED' })
    await expect(missingDriver.dispatch({ kind: 'cursor' })).rejects.toThrow('powershell.exe is not available')
    const aborting = fakeRunner()
    const abortReason = new Error('aborted by caller')
    aborting.rejectWith = abortReason
    const abortingDriver = createWinDriver(aborting, { width: 800, height: 600 })
    await expect(abortingDriver.dispatch({ kind: 'cursor' })).rejects.toBe(abortReason)
  })
})

describe('desktop-control-win plugin', () => {
  it('registers the win driver and removes it when the plugin fiber disposes', async () => {
    const ctx = new Context()
    const serviceFiber = await ctx.plugin(DesktopControlService)
    const pluginFiber = await ctx.plugin(winPlugin)
    expect(ctx.desktopControl.listDrivers()).toEqual(['win-send-input'])
    await pluginFiber.dispose()
    expect(ctx.desktopControl.listDrivers()).toEqual([])
    await serviceFiber.dispose()
  })
})

describe('WinDriverError', () => {
  it('carries a stable name and code', () => {
    const error = new WinDriverError('RUN_FAILED', 'boom')
    expect(error.name).toBe('WinDriverError')
    expect(error.code).toBe('RUN_FAILED')
    expect(error.message).toBe('boom')
  })
})
