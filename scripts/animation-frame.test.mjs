import assert from "node:assert/strict"
import test from "node:test"
import { playNativeVisual, playPreparedNativeVisual, prepareNativeVisual, runFrameStep, subscribeToAnimationFrames } from "../lib/animationFrame.ts"
import { runElapsedTypewriter } from "../lib/elapsedTypewriter.ts"

function environment(reducedMotion = false) {
  const original = Object.fromEntries(["window", "document", "requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "performance"].map(key => [key, globalThis[key]]))
  const document = new EventTarget()
  document.hidden = false
  const frames = new Map()
  let id = 0
  globalThis.document = document
  const motion = new EventTarget()
  motion.matches = reducedMotion
  globalThis.window = { matchMedia: () => motion }
  globalThis.getComputedStyle = element => element.style
  globalThis.requestAnimationFrame = callback => { frames.set(++id, callback); return id }
  globalThis.cancelAnimationFrame = frame => frames.delete(frame)

  return {
    frames,
    motion,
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

test("実時間の文字送りはrAFが1.5秒遅れても、32msの共有時計や一文字制限に拘束されない", () => {
  const env = environment()
  let now = 0
  globalThis.performance = { now: () => now }
  const output = []
  let completed = 0
  const stop = runElapsedTypewriter("001_WORKS", 30, 0, value => output.push(value), () => completed++)
  try {
    env.frame(0)
    assert.deepEqual(output, ["0"])
    now = 1500
    env.frame(1500)
    assert.deepEqual(output, ["0", "001_WORKS"])
    assert.equal(completed, 1)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("実時間の文字送りは開始遅延を守り、キャンセル後に完了通知を残さない", () => {
  const env = environment()
  let now = 0
  globalThis.performance = { now: () => now }
  const output = []
  let completed = 0
  const stop = runElapsedTypewriter("😀B", 30, 100, value => output.push(value), () => completed++)
  try {
    env.frame(0)
    now = 100
    env.frame(100)
    assert.deepEqual(output, ["", "😀"])
    stop()
    now = 1500
    env.frame(1500)
    assert.equal(completed, 0)
    assert.deepEqual(output, ["", "😀"])
  } finally { stop(); env.restore() }
})

function nativeElement() {
  const records = []
  const element = {
    style: { opacity: "0.35", transform: "translateY(3px)" },
    animate(keyframes, options) {
      let resolve, reject
      const record = { keyframes, options, pauses: 0, seeks: 0, cancels: 0, finishes: 0 }
      const animation = {
        finished: new Promise((done, fail) => { resolve = done; reject = fail }),
        pause() { record.pauses++ },
        set currentTime(value) { record.seeks++; record.time = value },
        finish() { record.finishes++; resolve() },
        cancel() { record.cancels++; reject(new DOMException("Cancelled", "AbortError")) },
      }
      records.push({ ...record, animation, record })
      return animation
    },
  }
  return { element, records }
}

const settle = () => new Promise(resolve => setImmediate(resolve))
const from = { opacity: 0, transform: "translateY(16px)" }
const to = { opacity: 1, transform: "translateY(0)" }

test("描画準備後は待機フレームを残さず、明示的な再生要求で一度だけ開始する", async () => {
  const env = environment()
  const { element, records } = nativeElement()
  let completed = 0
  const prepared = prepareNativeVisual(element, from, to, 400, () => completed++)
  try {
    env.frame(0)
    env.frame(16)
    assert.equal(env.frames.size, 0)
    assert.equal(records.length, 0)
    prepared.play()
    prepared.play()
    assert.equal(records.length, 2)
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 1)
  } finally { prepared.cancel(); env.restore() }
})

test("準備完了前の再生要求は描画機会を待ち、キャンセル後の要求は再生しない", () => {
  const env = environment()
  const { element, records } = nativeElement()
  const prepared = prepareNativeVisual(element, from, to, 400)
  try {
    prepared.play()
    assert.equal(records.length, 0)
    env.frame(0)
    assert.equal(records.length, 0)
    prepared.cancel()
    prepared.play()
    env.frame(16)
    assert.equal(records.length, 0)
    assert.equal(env.frames.size, 0)
  } finally { prepared.cancel(); env.restore() }
})

test("描画準備中は開始姿勢を保ち、描画機会を挟んで550msの通常再生を始める", async () => {
  const env = environment()
  const { element, records } = nativeElement()
  let completed = 0
  const preparedFrom = { ...from, opacity: 0.001 }
  const stop = playPreparedNativeVisual(element, preparedFrom, to, 550, () => completed++)
  try {
    assert.deepEqual(element.style, { opacity: "0.001", transform: from.transform })
    assert.equal(records.length, 0)
    env.frame(0)
    assert.equal(records.length, 0)
    env.frame(1000)
    assert.equal(records.length, 2)
    assert(records.every(({ record, options }) => record.pauses === 0 && record.seeks === 0 && options.duration === 550))
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 1)
    assert.equal(element.style.opacity, "1")
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("描画準備のどちらのフレームで中断しても再生や完了通知を残さない", () => {
  for (const afterFirstFrame of [false, true]) {
    const env = environment()
    const { element, records } = nativeElement()
    let completed = 0
    const stop = playPreparedNativeVisual(element, from, to, 550, () => completed++)
    try {
      if (afterFirstFrame) env.frame(0)
      stop()
      env.frame(16)
      env.frame(32)
      assert.equal(records.length, 0)
      assert.equal(completed, 0)
      assert.equal(env.frames.size, 0)
    } finally { stop(); env.restore() }
  }
})

test("Reduced Motionでは描画準備の待機を挟まない", async () => {
  const env = environment(true)
  const { element, records } = nativeElement()
  let completed = 0
  const stop = playPreparedNativeVisual(element, from, to, 550, () => completed++)
  try {
    assert.equal(env.frames.size, 0)
    assert.equal(records.length, 2)
    assert(records.every(({ options }) => options.duration === 1))
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 1)
  } finally { stop(); env.restore() }
})

test("描画準備後もカバーが開くまで時計を始めず、開いた時点から550msを再生する", async () => {
  const env = environment()
  const { element, records } = nativeElement()
  let revealed = false
  let completed = 0
  const stop = playPreparedNativeVisual(element, from, to, 550, () => completed++, () => revealed)
  try {
    env.frame(0)
    env.frame(16)
    env.frame(2000)
    assert.equal(records.length, 0)
    assert.equal(completed, 0)
    revealed = true
    env.frame(2016)
    assert.equal(records.length, 2)
    assert(records.every(({ options }) => options.duration === 550))
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 1)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("Reduced Motionでも見出し完了などの開始条件は待ち、条件成立後は短時間で再生する", async () => {
  const env = environment(true)
  const { element, records } = nativeElement()
  let ready = false
  let completed = 0
  const stop = playPreparedNativeVisual(element, from, to, 400, () => completed++, () => ready)
  try {
    assert.equal(records.length, 0)
    env.frame(0)
    assert.equal(records.length, 0)
    assert.equal(completed, 0)
    ready = true
    env.frame(16)
    assert.equal(records.length, 2)
    assert(records.every(({ options }) => options.duration === 1))
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 1)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("カバーの退場待ちでキャンセルした演出は、後でカバーが開いても再生しない", () => {
  const env = environment()
  const { element, records } = nativeElement()
  let revealed = false
  let completed = 0
  const stop = playPreparedNativeVisual(element, from, to, 550, () => completed++, () => revealed)
  try {
    env.frame(0)
    env.frame(16)
    stop()
    revealed = true
    env.frame(1000)
    assert.equal(records.length, 0)
    assert.equal(completed, 0)
    assert.equal(env.frames.size, 0)
  } finally { stop(); env.restore() }
})

test("通常再生はpauseや時刻書き込みをせず、両アニメーションの完了を一度だけ通知する", async () => {
  const env = environment()
  const { element, records } = nativeElement()
  let completed = 0
  const stop = playNativeVisual(element, from, to, 550, () => completed++)
  try {
    assert.equal(env.frames.size, 0)
    assert(records.every(({ record }) => record.pauses === 0 && record.seeks === 0))
    records[0].animation.finish()
    await settle()
    assert.equal(completed, 0)
    records[1].animation.finish()
    await settle()
    assert.equal(completed, 1)
    assert.deepEqual(element.style, { opacity: "1", transform: to.transform })
    stop()
    assert.equal(completed, 1)
    assert(records.every(({ record }) => record.cancels === 1))
  } finally { stop(); env.restore() }
})

test("通常再生を中断した後に古い完了通知が次の演出を進めない", async () => {
  const env = environment()
  const { element, records } = nativeElement()
  let completed = 0
  const stop = playNativeVisual(element, from, to, 550, () => completed++)
  try {
    stop()
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 0)
    assert.equal(element.style.opacity, "0.35")
  } finally { stop(); env.restore() }
})

test("通常再生もReduced Motionの設定では短い時間に抑える", async () => {
  const env = environment(true)
  const { element, records } = nativeElement()
  let completed = 0
  const stop = playNativeVisual(element, from, to, 550, () => completed++)
  try {
    assert(records.every(({ options }) => options.duration <= 16))
    records.forEach(({ animation }) => animation.finish())
    await settle()
    assert.equal(completed, 1)
  } finally { stop(); env.restore() }
})

test("片方の通常再生が中断されたら残りも止め、listenerと完了通知を残さない", async () => {
  const env = environment()
  const { element, records } = nativeElement()
  let completed = 0
  const stop = playNativeVisual(element, from, to, 550, () => completed++)
  try {
    records[0].animation.cancel()
    await settle()
    assert.equal(records[1].record.cancels, 1)
    stop()
    env.motion.matches = true
    env.motion.dispatchEvent(new Event("change"))
    await settle()
    assert.equal(records[1].record.cancels, 1)
    assert(records.every(({ record }) => record.finishes === 0))
    assert.equal(completed, 0)
  } finally { stop(); env.restore() }
})

test("通常再生の途中でReduced Motionを有効にすると最終状態へ進む", async () => {
  const env = environment()
  const { element } = nativeElement()
  let completed = 0
  const stop = playNativeVisual(element, from, to, 550, () => completed++)
  try {
    env.motion.matches = true
    env.motion.dispatchEvent(new Event("change"))
    await settle()
    assert.equal(completed, 1)
    assert.equal(element.style.opacity, "1")
  } finally { stop(); env.restore() }
})
