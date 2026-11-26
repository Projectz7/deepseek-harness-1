/** Voice row stores: init shapes, snapshot mirrors, and the revision guard
 * shared by both preference rows. */
import { describe, expect, it } from 'vitest'
import { createNeuralRowStore, createSpeakRepliesRowStore } from '../src/client/settings-store.ts'

describe('createSpeakRepliesRowStore', () => {
  it('init shape: spoken replies on with revision at -1', () => {
    const store = createSpeakRepliesRowStore().create()
    expect(store.getSnapshot()).toEqual({ speakReplies: 'on', revision: -1 })
  })

  it('sync mirrors the value and advances the revision', () => {
    const store = createSpeakRepliesRowStore().create()
    store.actions.sync('off', 0)
    expect(store.getSnapshot()).toEqual({ speakReplies: 'off', revision: 0 })
    store.actions.sync('on', 2)
    expect(store.getSnapshot()).toEqual({ speakReplies: 'on', revision: 2 })
  })

  it('revision guard drops stale and duplicate writes', () => {
    const store = createSpeakRepliesRowStore().create()
    store.actions.sync('off', 3)
    store.actions.sync('on', 2)
    store.actions.sync('on', 3)
    expect(store.getSnapshot().speakReplies).toBe('off')
    expect(store.getSnapshot().revision).toBe(3)
  })
})

describe('createNeuralRowStore', () => {
  it('init shape: neural preference on with revision at -1', () => {
    const store = createNeuralRowStore().create()
    expect(store.getSnapshot()).toEqual({ neural: true, revision: -1 })
  })

  it('sync mirrors the value and the guard drops stale writes', () => {
    const store = createNeuralRowStore().create()
    store.actions.sync(false, 0)
    expect(store.getSnapshot()).toEqual({ neural: false, revision: 0 })
    store.actions.sync(true, 5)
    store.actions.sync(false, 4)
    expect(store.getSnapshot()).toEqual({ neural: true, revision: 5 })
  })
})
