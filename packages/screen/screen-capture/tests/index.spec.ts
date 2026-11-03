/** Screen-capture service: script text and JSON record parsing. The
 * PowerShell bridge is probed on a real Windows desktop session (the machine
 * probe); the tests pin the emitted script and record parsing. */
import { describe, expect, it } from 'vitest'
import { parsePowerShellJson, screenshotScript } from '../src/index.ts'

describe('screenshotScript', () => {
  it('captures the primary screen into the requested PNG path', () => {
    const script = screenshotScript('C:\\temp\\dsh-screen-x.png')
    expect(script).toContain('PrimaryScreen.Bounds')
    expect(script).toContain('CopyFromScreen')
    expect(script).toContain('C:\\temp\\dsh-screen-x.png')
    expect(script).not.toContain('-gt')
  })

  it('scales proportionally toward the bound when the screen exceeds maxSide', () => {
    const script = screenshotScript('C:\\temp\\x.png', 1568)
    expect(script).toContain('$outW = 1568')
    expect(script).toContain('$outH = 1568; $outW =')
    expect(script).toContain('HighQualityBicubic')
    expect(script).toContain('DrawImage($raw, 0, 0, $outW, $outH)')
  })
})

describe('parsePowerShellJson', () => {
  it('parses the single JSON record line', () => {
    expect(parsePowerShellJson('{"width":1920,"height":1080}')).toEqual({ width: 1920, height: 1080 })
  })

  it('tolerates noise lines and takes the last JSON record', () => {
    const stdout = 'some preamble\n{"width":800,"height":600}\nextra\n'
    expect(parsePowerShellJson(stdout)).toEqual({ width: 800, height: 600 })
  })

  it('fails loud when the stdout carries no JSON record', () => {
    expect(() => parsePowerShellJson('no record')).toThrow('no JSON record')
  })

  it('fails loud on malformed JSON', () => {
    expect(() => parsePowerShellJson('{"width":')).toThrow('not valid JSON')
  })
})
