import type { Context } from '@deepseek-ai/cordis'
import {
  CallId,
  LlmAdapter,
  type GenerateOptions,
  type LlmResolvedModelInfo,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'

/** Drawing instructions the mock requests; the stubbed endpoint and the tool result both carry them. */
export const GENERATION_MOCK_PROMPT = 'a tiny proof raster'

/**
 * Keyless image-capable adapter: one `generate_image` call, then a final
 * answer echoing the model-facing envelope the tool returned.
 */
class GenerationMockAdapter extends LlmAdapter {
  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return {
      provider,
      id: model,
      name: model,
      inputModalities: ['text', 'image'],
    }
  }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const toolResult = options.messages.at(-1)?.content.find(block => block.type === 'tool-result')
    if (toolResult === undefined) {
      const args = JSON.stringify({
        prompt: GENERATION_MOCK_PROMPT,
        width: 64,
        height: 64,
      })
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id: CallId('generation-smoke-call'), name: 'generate_image', argumentsDelta: args }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: CallId('generation-smoke-call'), name: 'generate_image', arguments: args } }
      yield { type: 'usage', usage: { inputTokens: 9, outputTokens: 4 } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }

    const toolText = toolResult.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('')
    const reply = `GENERATION_COMPOSITION_ROUND_TRIP ${toolText.trim()}`
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: reply }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: reply } }
    yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 6 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const name = 'generation-mock-llm'
export const inject = ['llm']

/** Register the image-capable `generation-mock` adapter. */
export function apply(ctx: Context): void {
  ctx.llm.registerAdapter(['generation-mock'], new GenerationMockAdapter())
}
