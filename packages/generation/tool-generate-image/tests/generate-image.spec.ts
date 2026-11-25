/** generate_image tool: composition gate, route gate, dispatch, admission, and render. */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import GenerationRuntime from '@deepseek-ai/dsh-generation'
import type { GenerationProvider, ImageGenerationSpec, ProviderImage } from '@deepseek-ai/dsh-generation'
import { CallId, LlmAdapter, LlmRuntime } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import { AttachmentError, AttachmentId, AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentLimits, ImageAttachmentRef, SaveImageAttachment, StoredImageAttachment } from '@deepseek-ai/dsh-attachment'
import * as ToolGenerateImage from '@deepseek-ai/dsh-tool-generate-image'
import {
  applyGenerateImageTool,
  composeGenerationPrompt,
  formatGenerateImageOutput,
  generatedImageFileName,
  imageRefFromValue,
} from '../src/generate-image.ts'

/** 1x1 red PNG (valid signature, IHDR, IDAT). */
const PNG_1X1 = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64'))
/** 3x3 red PNG used to trip tiny configured admission limits. */
const PNG_3X3 = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAEElEQVR4nGP4z8AAQQxYWACPjgj4kWPEuQAAAABJRU5ErkJggg==', 'base64'))

const testToolSignal = new AbortController().signal

/** Scripted provider double; `nextImage` is re-pointed per test and the dispatch records every spec. */
let nextImage: ProviderImage = { data: PNG_1X1, mediaType: 'image/png', width: 1, height: 1 }
const seenSpecs: ImageGenerationSpec[] = []
const scriptedProvider: GenerationProvider = {
  name: 'fake-images',
  generateImage: (spec) => {
    seenSpecs.push(spec)
    return Promise.resolve(nextImage)
  },
}

/** Storage fault the FaultyStore test re-points between calls. */
let saveFault: unknown

/** Exact-route fake adapter; `stream` is unreachable in these tests. */
class CatalogAdapter extends LlmAdapter {
  constructor(
    private readonly models: LlmModelInfo[],
    private readonly resolvedModels: LlmModelInfo[] = models,
  ) {
    super()
  }

  override listModels(_provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(this.models)
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    const resolved = this.resolvedModels.find(candidate => candidate.id === model)
    return Promise.resolve({
      provider,
      id: model,
      name: resolved?.name ?? model,
      ...resolved?.inputModalities === undefined ? {} : { inputModalities: [...resolved.inputModalities] },
    })
  }

  override stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    throw new Error('generate_image tests never stream')
  }
}

let home: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-generate-image-home-'))
  nextImage = { data: PNG_1X1, mediaType: 'image/png', width: 1, height: 1 }
  seenSpecs.length = 0
  saveFault = undefined
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

interface SetupOptions {
  models?: LlmModelInfo[]
  resolvedModels?: LlmModelInfo[]
  attachments?: boolean
  llm?: boolean
  provider?: boolean
  storeConfig?: { maxImageBytes?: number; maxImagePixels?: number; maxImageDimension?: number }
}

async function setup(options: SetupOptions = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime, { mode: 'native' })
  if (options.attachments !== false) {
    await ctx.plugin(LocalAttachmentStore, { dshHome: home, ...options.storeConfig })
  }
  if (options.llm !== false) {
    await ctx.plugin(LlmRuntime)
    ctx.llm.registerAdapter(['visual'], new CatalogAdapter(options.models ?? [
      { provider: 'visual', id: 'vision-model', name: 'Vision', inputModalities: ['text', 'image'] },
      { provider: 'visual', id: 'text-model', name: 'Text', inputModalities: ['text'] },
      { provider: 'visual', id: 'legacy-model', name: 'Legacy' },
    ], options.resolvedModels))
  }
  await ctx.plugin(GenerationRuntime, { provider: 'fake-images' })
  if (options.provider !== false) {
    ctx.generation.register(scriptedProvider)
  }
  await ctx.plugin(ToolGenerateImage)
  return ctx
}

/** A fake calling agent pinned to one routed provider/model. */
function agentOn(model: string | undefined, provider = 'visual'): object {
  return {
    options: {},
    session: {
      header: { cwd: home },
      requestHeader: () => (model === undefined ? undefined : { config: { provider, model } }),
    },
  }
}

/** A fake calling agent whose route lives in agent options, optionally overridden by a request header. */
function agentWithOptions(provider: string, model: string, header?: { provider: string; model: string }): object {
  return {
    options: { provider, model },
    session: {
      header: { cwd: home },
      requestHeader: () => (header === undefined ? undefined : { config: header }),
    },
  }
}

let callCounter = 0
function call(ctx: Context, name: string, args: unknown, agent?: object) {
  return ctx.tools.execute({
    signal: testToolSignal,
    callId: CallId(`gen-call-${++callCounter}`),
    name,
    arguments: args,
    ...agent ? { agent: agent as never } : {},
  })
}

function generateImage(ctx: Context, args: unknown, agent?: object) {
  return call(ctx, 'generate_image', args, agent)
}

function text(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(b => b.type === 'text').map(b => b.text).join('')
}

describe('composeGenerationPrompt', () => {
  it('appends a trimmed style and leaves a blank style out', () => {
    expect(composeGenerationPrompt('a cat', undefined)).toBe('a cat')
    expect(composeGenerationPrompt('a cat', '   ')).toBe('a cat')
    expect(composeGenerationPrompt('a cat', ' watercolor ')).toBe('a cat, watercolor')
  })
})

describe('generatedImageFileName', () => {
  it('names the attachment after the seed and media type', () => {
    expect(generatedImageFileName(7, 'image/png')).toBe('generated-7.png')
    expect(generatedImageFileName(8, 'image/jpeg')).toBe('generated-8.jpeg')
    expect(generatedImageFileName(9, 'image/webp')).toBe('generated-9.webp')
    expect(generatedImageFileName(10, 'image/gif')).toBe('generated-10.gif')
  })
})

describe('imageRefFromValue', () => {
  it('re-brands with and without the optional display name', () => {
    const base = { attachmentId: 'sha256:00', mediaType: 'image/png' as const, bytes: 1, width: 1, height: 1 }
    expect(imageRefFromValue(base)).toEqual(base)
    expect(imageRefFromValue({ ...base, name: 'generated-7.png' })).toEqual({ ...base, name: 'generated-7.png' })
    expect(imageRefFromValue({ ...base, originalDimensions: { width: 4, height: 2 } }))
      .toEqual({ ...base, originalDimensions: { width: 4, height: 2 } })
  })
})

describe('formatGenerateImageOutput', () => {
  it('renders the envelope with and without model provenance and downscale facts', () => {
    const base = {
      image: { attachmentId: 'sha256:00', mediaType: 'image/png' as const, bytes: 70, width: 512, height: 384 },
      generation: { prompt: 'a cat, watercolor', provider: 'fake-images', seed: 7 },
    }
    expect(formatGenerateImageOutput(base)).toBe(`<prompt>a cat, watercolor</prompt>
<image>
image/png image, 512x384 px, 70 bytes
</image>
<generation>
provider fake-images, seed 7
</generation>`)
    expect(formatGenerateImageOutput({
      image: { ...base.image, originalDimensions: { width: 1024, height: 768 } },
      generation: { ...base.generation, model: 'flux' },
    })).toBe(`<prompt>a cat, watercolor</prompt>
<image>
image/png image, 512x384 px, 70 bytes (stored downscaled from 1024x768 px)
</image>
<generation>
provider fake-images, model flux, seed 7
</generation>`)
  })
})

describe('generate_image happy path', () => {
  it('generates through the active provider and renders the image beside provenance', async () => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat', style: ' watercolor ' }, agentOn('vision-model'))

    expect(result.isError).toBe(false)
    expect(result.content).toHaveLength(2)
    const image = result.content[1] as { type: string; attachment: ImageAttachmentRef }
    expect(image.type).toBe('image')
    expect(image.attachment.mediaType).toBe('image/png')
    expect(image.attachment.width).toBe(1)
    expect(image.attachment.height).toBe(1)
    expect(image.attachment.name).toMatch(/^generated-\d+\.png$/)
    expect(image.attachment.attachmentId).toMatch(/^sha256:[0-9a-f]{64}$/)

    const spec = seenSpecs[0]
    if (spec === undefined) throw new Error('expected one dispatched spec')
    expect(spec.prompt).toBe('a cat, watercolor')
    // Omitted sides fall back to the deployment defaults.
    expect(spec.width).toBe(1024)
    expect(spec.height).toBe(1024)

    const name = image.attachment.name
    if (name === undefined) throw new Error('expected a display name on the stored reference')

    expect(text(result)).toBe(formatGenerateImageOutput({
      image: {
        attachmentId: image.attachment.attachmentId,
        mediaType: 'image/png',
        bytes: image.attachment.bytes,
        width: 1,
        height: 1,
        name,
      },
      generation: { prompt: 'a cat, watercolor', provider: 'fake-images', seed: spec.seed },
    }))

    // The committed object must read back verbatim through the store.
    const attachments = ctx.get('attachments')
    if (attachments === undefined) throw new Error('expected the attachment service')
    const stored = await attachments.readImage(image.attachment)
    expect(Buffer.from(stored.data)).toEqual(Buffer.from(PNG_1X1))
  })

  it('forwards explicit width and height to the provider', async () => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat', width: 512, height: 384 }, agentOn('vision-model'))
    expect(result.isError).toBe(false)
    const spec = seenSpecs[0]
    if (spec === undefined) throw new Error('expected one dispatched spec')
    expect(spec.width).toBe(512)
    expect(spec.height).toBe(384)
  })

  it('ignores a blank style at the tool boundary', async () => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat', style: '   ' }, agentOn('vision-model'))
    expect(result.isError).toBe(false)
    const spec = seenSpecs[0]
    if (spec === undefined) throw new Error('expected one dispatched spec')
    expect(spec.prompt).toBe('a cat')
  })

  it('falls back to agent options when no request header exists yet', async () => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentWithOptions('visual', 'vision-model'))
    expect(result.isError).toBe(false)
  })

  it('prefers the request header over agent options', async () => {
    const ctx = await setup()
    const agent = agentWithOptions('visual', 'text-model', { provider: 'visual', model: 'vision-model' })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agent)
    expect(result.isError).toBe(false)
  })

  it('accepts an exact visual route even when the advisory model catalog omits it', async () => {
    const ctx = await setup({
      models: [],
      resolvedModels: [
        { provider: 'visual', id: 'hidden-vision', name: 'Hidden Vision', inputModalities: ['text', 'image'] },
      ],
    })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('hidden-vision'))
    expect(result.isError).toBe(false)
  })
})

describe('provider-side generation works on any model route', () => {
  it.each([
    ['a text-only model', 'text-model'],
    ['a model without declared modalities', 'legacy-model'],
    ['a model absent from the catalog', 'unknown-model'],
  ])('generates on %s without a vision gate', async (_label, model) => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn(model))
    expect(result.isError).toBe(false)
    expect(text(result)).toContain('<image>')
  })

  it('generates without an llm service mounted', async () => {
    const ctx = await setup({ llm: false })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(false)
    expect(text(result)).toContain('<image>')
  })
})

describe('argument and service preconditions', () => {
  it('rejects a blank prompt', async () => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: '   ' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('prompt must be a non-empty string')
  })

  it.each([
    ['width', 0], ['width', -1], ['width', 1.5],
    ['height', 0], ['height', -3], ['height', 2.5],
  ])('rejects a non-positive-integer %s %s', async (name, value) => {
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat', ...{ [name]: value } }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain(`${name} must be a positive integer`)
  })

  it('refuses when no attachment service is mounted', async () => {
    const ctx = await setup({ attachments: false })
    expect(ctx.tools.get('generate_image')).toBeUndefined()
    expect(ctx.tools.schemas().map(schema => schema.name)).not.toContain('generate_image')
    const prompt = await ctx.systemPrompt.assemble()
    expect(prompt.sections.map(section => section.text).join('\n')).not.toContain('generate_image')
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('unknown tool "generate_image"')
  })

  it('defensively refuses execution without an attachment service', async () => {
    const ctx = await setup({ attachments: false })
    applyGenerateImageTool(ctx, { timeoutMs: 1_000 })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('no attachment service is mounted')
  })

  it('refuses a media type the deployment does not accept', async () => {
    /** Store whose deployment accepts JPEG only. */
    class JpegOnlyStore extends AttachmentStore {
      readonly imageLimits: ImageAttachmentLimits = Object.freeze({
        maxImageBytes: 1024,
        maxImagesPerMessage: 1,
        maxMessageImageBytes: 1024,
        maxImagePixels: 100,
        maxImageDimension: 2000,
        mediaTypes: Object.freeze(['image/jpeg'] as const),
      })

      validateImage(_input: SaveImageAttachment): Promise<void> {
        throw new Error('unreachable: admission refuses before validation')
      }

      saveImage(_input: SaveImageAttachment): Promise<ImageAttachmentRef> {
        throw new Error('unreachable: admission refuses before save')
      }

      readImage(_ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
        throw new Error('unreachable in this test')
      }
    }
    const ctx = await setup({ attachments: false })
    await ctx.plugin(JpegOnlyStore)
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('image/png images are not accepted by this deployment')
  })
})

describe('provider output verification', () => {
  it('fails loud when the provider misclaims the format', async () => {
    nextImage = { data: PNG_1X1, mediaType: 'image/gif', width: 1, height: 1 }
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('provider "fake-images" declared image/gif but the bytes decode as image/png')
  })

  it('passes malformed provider bytes through as an admission failure', async () => {
    nextImage = { data: new Uint8Array([1, 2, 3]), mediaType: 'image/png', width: 1, height: 1 }
    const ctx = await setup()
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('Unsupported or malformed image data')
  })

  it('passes an unmounted active provider through unchanged', async () => {
    const ctx = await setup({ provider: false })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('generation provider "fake-images" is not registered')
  })
})

describe('image admission failures', () => {
  it('explains how to regenerate under the byte cap', async () => {
    nextImage = { data: PNG_3X3, mediaType: 'image/png', width: 3, height: 3 }
    const ctx = await setup({ storeConfig: { maxImageBytes: 10 } })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('the encoded bytes exceed the 10-byte limit; regenerate with smaller dimensions')
  })

  it('explains how to regenerate under the pixel cap', async () => {
    nextImage = { data: PNG_3X3, mediaType: 'image/png', width: 3, height: 3 }
    const ctx = await setup({ storeConfig: { maxImagePixels: 8 } })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('the decoded pixels exceed the 8px limit; regenerate with smaller width/height arguments')
  })

  it('explains how to regenerate under the per-side cap', async () => {
    nextImage = { data: PNG_3X3, mediaType: 'image/png', width: 3, height: 3 }
    const ctx = await setup({ storeConfig: { maxImageDimension: 2 } })
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('at least one image side exceeds the 2px limit; regenerate with smaller width/height arguments')
  })

  it('passes storage faults and non-attachment failures through unchanged', async () => {
    /** Store whose save rejects with a storage fault. */
    class FaultyStore extends AttachmentStore {
      readonly imageLimits: ImageAttachmentLimits = Object.freeze({
        maxImageBytes: 1024,
        maxImagesPerMessage: 1,
        maxMessageImageBytes: 1024,
        maxImagePixels: 100,
        maxImageDimension: 2000,
        mediaTypes: Object.freeze(['image/png'] as const),
      })

      validateImage(_input: SaveImageAttachment): Promise<void> {
        return Promise.resolve()
      }

      saveImage(_input: SaveImageAttachment): Promise<ImageAttachmentRef> {
        if (saveFault !== undefined) throw saveFault
        throw new Error('unreachable without a fault')
      }

      readImage(_ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
        throw new Error('unreachable in this test')
      }
    }
    const ctx = await setup({ attachments: false })
    await ctx.plugin(FaultyStore)

    saveFault = new AttachmentError('disk on fire', 'ATTACHMENT_WRITE_FAILED')
    const storage = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(storage.isError).toBe(true)
    expect(text(storage)).toContain('disk on fire')

    saveFault = new Error('disk fell off')
    const nonAttachment = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(nonAttachment.isError).toBe(true)
    expect(text(nonAttachment)).toContain('disk fell off')
  })

  it('omits the display name when the store returns a reference without one', async () => {
    /** Store echoing a fixed nameless reference; deployments may strip names entirely. */
    class NamelessStore extends AttachmentStore {
      readonly imageLimits: ImageAttachmentLimits = Object.freeze({
        maxImageBytes: 1024,
        maxImagesPerMessage: 1,
        maxMessageImageBytes: 1024,
        maxImagePixels: 100,
        maxImageDimension: 2000,
        mediaTypes: Object.freeze(['image/png'] as const),
      })

      validateImage(_input: SaveImageAttachment): Promise<void> {
        return Promise.resolve()
      }

      async saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef> {
        return { attachmentId: AttachmentId('sha256:feed'), mediaType: input.mediaType, bytes: input.data.length, width: 1, height: 1 }
      }

      readImage(_ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
        throw new Error('unreachable in this test')
      }
    }
    const ctx = await setup({ attachments: false })
    await ctx.plugin(NamelessStore)
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(false)
    const image = result.content[1] as { attachment: ImageAttachmentRef }
    expect(image.attachment.name).toBeUndefined()
  })

  it('names the stored dimensions when storage downscales', async () => {
    /** Store whose normalized image halves the input on both sides. */
    class DownscalingStore extends AttachmentStore {
      readonly imageLimits: ImageAttachmentLimits = Object.freeze({
        maxImageBytes: 1024,
        maxImagesPerMessage: 1,
        maxMessageImageBytes: 1024,
        maxImagePixels: 100,
        maxImageDimension: 2000,
        mediaTypes: Object.freeze(['image/png'] as const),
      })

      validateImage(_input: SaveImageAttachment): Promise<void> {
        return Promise.resolve()
      }

      async saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef> {
        return {
          attachmentId: AttachmentId('sha256:feed'),
          mediaType: input.mediaType,
          bytes: 7,
          width: 2,
          height: 1,
          originalDimensions: { width: 4, height: 2 },
        }
      }

      readImage(_ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
        throw new Error('unreachable in this test')
      }
    }
    const ctx = await setup({ attachments: false })
    await ctx.plugin(DownscalingStore)
    const result = await generateImage(ctx, { prompt: 'a cat' }, agentOn('vision-model'))
    expect(result.isError).toBe(false)
    expect(text(result)).toContain('image/png image, 2x1 px, 7 bytes (stored downscaled from 4x2 px)')
  })
})

describe('registration surface', () => {
  it('withdraws generate_image when the tool fiber or the attachment store is disposed (HMR safety)', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime, { mode: 'native' })
    const attachmentsFiber = await ctx.plugin(LocalAttachmentStore, { dshHome: home })
    await ctx.plugin(GenerationRuntime, { provider: 'fake-images' })
    const toolFiber = await ctx.plugin(ToolGenerateImage)
    const names = () => ctx.tools.schemas().map(schema => schema.name).sort()
    expect(names()).toEqual(['generate_image'])

    // Disposing only the attachment store tears down the scoped inject fiber.
    await attachmentsFiber.dispose()
    expect(names()).toEqual([])

    // Remounting the store restores the conditional registration.
    await ctx.plugin(LocalAttachmentStore, { dshHome: home })
    expect(names()).toEqual(['generate_image'])

    // Disposing the whole plugin withdraws the tool even with the store mounted.
    await toolFiber.dispose()
    expect(names()).toEqual([])
  })

  it('declares generate_image parallel-safe, budgets its timeout, and presents a generic card', async () => {
    const ctx = await setup()
    expect(ctx.tools.executionMode({
      signal: testToolSignal, callId: CallId('gen-parallel'), name: 'generate_image', arguments: { prompt: 'a cat' },
    })).toEqual({ kind: 'parallel' })
    expect(ctx.tools.get('generate_image')?.timeoutMs).toBe(ToolGenerateImage.DEFAULT_GENERATE_IMAGE_TOOL_TIMEOUT_MS)
    expect(ctx.tools.get('generate_image')?.presentCall?.({ prompt: 'a cat' })).toEqual({
      card: 'generic',
      title: 'Generate image: a cat',
      rawInput: 'a cat',
    })
    expect(ctx.tools.get('generate_image')?.presentCall?.({ prompt: 'a cat', width: 512, height: 384 })).toEqual({
      card: 'generic',
      title: 'Generate image 512x384: a cat',
      rawInput: 'a cat',
    })
    const schema = ctx.tools.schemas().find(s => s.name === 'generate_image')
    expect(schema).toBeDefined()
    // The cooperative budget is harness-side policy, invisible to the model.
    expect(JSON.stringify(schema)).not.toContain('timeoutMs')
  })

  it('keeps name/inject through the real Loader unwrap and contributes its prompt section', async () => {
    expect('default' in ToolGenerateImage).toBe(false)
    const loader = Object.create(Loader.prototype) as Loader
    const unwrapped = loader.unwrapExports(ToolGenerateImage) as Record<string, unknown>
    expect(unwrapped).toBe(ToolGenerateImage)
    expect(unwrapped.name).toBe('tool-generate-image')
    expect(unwrapped.inject).toEqual(['tools', 'generation', 'systemPrompt'])

    const ctx = await setup()
    const prompt = await ctx.systemPrompt.assemble()
    expect(prompt.sections.map(section => section.text).join('\n')).toContain('Use the generate_image tool to create an image')
  })

  it('refuses a non-positive-integer configured timeout at load', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime, { mode: 'native' })
    await ctx.plugin(LocalAttachmentStore, { dshHome: home })
    await ctx.plugin(GenerationRuntime, { provider: 'fake-images' })
    await expect(ctx.plugin(ToolGenerateImage, { timeoutMs: 0 })).rejects.toThrow(/timeoutMs must be a positive integer/)
  })
})
