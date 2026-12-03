import assert from "node:assert/strict"
import test from "node:test"
import { runFrameStep, subscribeToAnimationFrames } from "../lib/animationFrame.ts"

function environment(reducedMotion = false) {
  const original = Object.fromEntries(["window", "document", "requestAnimationFrame", "cancelAnimationFrame"].map(key => [key, globalThis[key]]))
  const document = new EventTarget()
  document.hidden = false
  const frames = new Map()
  let id = 0
  globalThis.document = document
  globalThis.window = { matchMedia: () => ({ matches: reducedMotion }) }
  globalThis.requestAnimationFrame = callback => { frames.set(++id, callback); return id }
  globalThis.cancelAnimationFrame = frame => frames.delete(frame)

  return {
    frames,
    frame(time) {
      const batch = [...frames.values()]
      frames.clear()
      batch.forEach(callback => callback(time))
    },
    hide(hidden) {
      document.hidden = hidden
      document.dispatchEvent(new Event("visibilitychange"))
    },
    restore() {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete globalThis[key]
        else globalThis[key] = value
      }
    },
  }
}

test("複数の演出を購読してもrequestAnimationFrameは一つだけ使う", () => {
  const env = environment()
  const first = [], second = []
  const stopFirst = subscribeToAnimationFrames(delta => first.push(delta))
  const stopSecond = subscribeToAnimationFrames(delta => second.push(delta))
  try {
    assert.equal(env.frames.size, 1)
    env.frame(0)
    env.frame(16)
    assert.deepEqual(first, [0, 16])
    assert.deepEqual(second, [0, 16])
    stopFirst()
    env.frame(32)
    assert.deepEqual(first, [0, 16])
    assert.deepEqual(second, [0, 16, 16])
    assert.equal(env.frames.size, 1)
  } finally {
    stopFirst(); stopSecond(); env.restore()
  }
})

test("1秒処理が詰まっても一度に進む時間は32msを超えない", () => {
  const env = environment()
  const values = []
  const stop = subscribeToAnimationFrames(delta => values.push(delta))
  try {
    env.frame(0)
    env.frame(1000)
    env.frame(1016)
    assert.deepEqual(values, [0, 32, 16])
  } finally { stop(); env.restore() }
})

test("非表示タブでは時計を止め、復帰時に経過分を取り戻さない", () => {
  const env = environment()
  const values = []
  const stop = subscribeToAnimationFrames(delta => values.push(delta))
  try {
    env.frame(0)
    env.frame(16)
    env.hide(true)
    assert.equal(env.frames.size, 0)
    env.hide(false)
    env.frame(10000)
    env.frame(10016)
    assert.deepEqual(values, [0, 16, 0, 16])
  } finally { stop(); env.restore() }
})

test("段階の完了は一度だけ通知し、完了後にフレームを残さない", () => {
  const env = environment()
  const values = []
  let completed = 0
  const stop = runFrameStep(64, time => values.push(time), () => completed++)
  try {
    env.frame(0)
    env.frame(1000)
    assert.equal(completed, 0)
    env.frame(2000)
    env.frame(3000)
    assert.deepEqual(values, [0, 0, 32, 64])
    assert.equal(completed, 1)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("キャンセルした段階から完了通知が届かない", () => {
  const env = environment()
  let completed = 0
  const stop = runFrameStep(100, () => {}, () => completed++)
  try {
    env.frame(0)
    stop()
    env.frame(1000)
    assert.equal(completed, 0)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("Reduced Motionでは最初のフレームで最終状態に進む", () => {
  const env = environment(true)
  const values = []
  let completed = 0
  const stop = runFrameStep(550, time => values.push(time), () => completed++)
  try {
    env.frame(0)
    assert.deepEqual(values, [0, 550])
    assert.equal(completed, 1)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})
