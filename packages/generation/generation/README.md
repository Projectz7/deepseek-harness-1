# @deepseek-ai/dsh-generation

English | [中文](README.zh.md)

Media generation capability seam: a settings-driven provider registry with
retrying, timeout-bounded image dispatch and completed-generation records.

## Contract

- `ctx.generation.register(provider)` mounts one `GenerationProvider` under a
  unique, non-empty registry id; the returned disposer unmounts it with the
  calling plugin fiber, and duplicate or empty names fail loud.
- `ctx.generation.resolve(request)` turns a caller-side request into a
  fully-concrete spec: the prompt is trimmed, sides are clamped into
  `[16, maxImageDimension]`, and a missing seed is derived per call so a
  conversation can refine one generation with the same seed.
- `ctx.generation.generateImage(request, signal?)` dispatches the spec to the
  active provider, applies the retry policy to rate-limit and transient
  failures, bounds each attempt with the wall-clock budget, and returns the
  image with provenance (provider, seed, model) attached.
- Every completed generation is announced on `generation/completed` after its
  output passed the deployment caps; listeners are synchronous recorders.
- Misconfiguration fails loud: an unknown or missing active provider and
  cross-field config violations throw at the earliest resolvable point.

Providers reject with `GenerationRateLimitedError` (the advisory
`retryAfterMs` is honored) or `GenerationTransientError` for failures the
policy may retry; `GenerationTimeoutError` marks an exhausted per-attempt
budget; every other error propagates on the first attempt. Caller
cancellation aborts the provider attempt and any backoff wait.

## Config

| key | default | description |
| --- | --- | --- |
| `provider` | `pollinations` | Registry id of the active provider. |
| `imageWidth` | `1024` | Raster width applied when a request omits its own. |
| `imageHeight` | `1024` | Raster height applied when a request omits its own. |
| `maxImageDimension` | `2048` | Inclusive cap on each resolved side; equals the attachment store's normalized dimension limit, so an in-cap image always passes normalized admission. |
| `maxImageBytes` | `4194304` | Inclusive cap on one generated image's encoded bytes; equals the attachment store's normalized byte budget. |
| `retryMaxAttempts` | `3` | Provider attempts one dispatch may take. |
| `retryInitialDelayMs` | `1000` | Base backoff delay between attempts; doubles per failure. |
| `retryMaxDelayMs` | `8000` | Inclusive ceiling on one backoff delay. |
| `requestTimeoutMs` | `120000` | Wall-clock budget for one provider attempt. |

`imageWidth`/`imageHeight` must not exceed `maxImageDimension`, and
`retryInitialDelayMs` must not exceed `retryMaxDelayMs`; violations fail at
load, through the constructor or the settings validate hook. The section is
user-overridable through the `generation` settings namespace.

## Events

- `generation/completed(record)` — synchronous recorder fed after every
  successful dispatch; the record carries the prompt, provider, model, seed,
  and output facts. Throws fail the generating call.

## Extension points

- Register a `GenerationProvider` (`name` plus `generateImage(spec, signal)`)
  to add a backend; dispatch targets it when `generation.provider` names it.
- Listen on `generation/completed` for durable generation logging.

## Model Experience

None. The runtime joins no model request; the tool Consumer built on it
documents its own schema and attachment effects.

## Known Limitations and Deferred Work

- Video generation (storyboard keyframes plus host ffmpeg assembly) joins the
  seam as a `generateVideo` spec and record variant in a later phase.
- The premium Summer Engine MCP provider mounts behind the `summer` server and
  stays off by default until its login is done by hand.
