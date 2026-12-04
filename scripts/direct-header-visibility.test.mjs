import assert from "node:assert/strict"
import test from "node:test"
import { createDirectHeaderVisibility } from "../lib/directHeaderVisibility.ts"
import { readScrollDiagnostics, resetRevealDiagnostics } from "../lib/scrollDiagnostics.ts"

function environment() {
  const keys = ["window", "document", "Node", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]
  const originals = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  class FakeNode extends EventTarget {}
  const root = new FakeNode()
  const classes = new Set()
  root.classList = { toggle(name, value) { if (value) classes.add(name); else classes.delete(name) } }
  root.dataset = {}
  const child = new FakeNode()
  root.contains = value => value === root || value === child
  const records = []
  const bar = { dataset: { scrollDiagnostic: "header" }, style: { opacity: "0", transform: "translateY(-100%)", visibility: "hidden",
    removeProperty(key) { delete this[key] } },
    animate(keyframes, options) {
      let resolve, reject
      const animation = { ready: Promise.resolve(), playState: "running", currentTime: 0,
        finished: new Promise((done, fail) => { resolve = done; reject = fail }),
        finish() { resolve() }, cancel() { reject(new DOMException("Cancelled", "AbortError")) } }
      records.push({ keyframes, options, animation })
      return animation
    } }
  const window = new EventTarget()
  window.scrollY = 0
  window.location = { search: "?scroll-debug=1&scroll-case=E" }
  const media = new EventTarget(); media.matches = false
  window.matchMedia = () => media
  globalThis.window = window
  globalThis.document = { activeElement: null, body: { style: { position: "" } } }
  globalThis.Node = FakeNode
  globalThis.getComputedStyle = element => element.style
  let rafCount = 0
  globalThis.requestAnimationFrame = () => { rafCount++; return 1 }
  globalThis.cancelAnimationFrame = () => {}
  resetRevealDiagnostics("header")
  resetRevealDiagnostics("works")
  return { root, bar, child, window, records, classes,
    scroll(y) { window.scrollY = y; window.dispatchEvent(new Event("scroll")) },
    rafCount: () => rafCount,
    restore() { for (const [key, value] of Object.entries(originals)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value } },
  }
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test("閾値到達のscroll通知内で属性と再生要求を更新し、ReactやrAFを待たない", async () => {
  const env = environment()
  const controller = createDirectHeaderVisibility(env.root, env.bar, { visible: "visible", hidden: "hidden" })
  try {
    assert.equal(env.root.inert, true)
    env.scroll(80)
    assert.equal(env.records.length, 2)
    assert.equal(env.root.inert, false)
    assert.equal(env.root.dataset.visible, "true")
    assert(env.classes.has("visible")); assert(!env.classes.has("hidden"))
    assert.equal(env.bar.style.visibility, "visible")
    assert.equal(env.rafCount(), 0)
    assert(env.records.every(record => record.options.duration === 300))
    assert.equal(readScrollDiagnostics().revealAttempts.header.entryKind, "callback")
    env.scroll(40)
    assert.equal(env.records.length, 2)
  } finally { controller.dispose(); await settle(); env.restore() }
})

test("途中反転は現在値から再生し、キャンセルされた完了通知で再び隠れない", async () => {
  const env = environment()
  const controller = createDirectHeaderVisibility(env.root, env.bar, { visible: "visible", hidden: "hidden" })
  try {
    env.scroll(80)
    env.bar.style.opacity = "0.4"; env.bar.style.transform = "matrix(1, 0, 0, 1, 0, -20)"
    env.scroll(0)
    assert.equal(env.records[2].keyframes[0].opacity, "0.4")
    assert.equal(env.records[3].keyframes[0].transform, "matrix(1, 0, 0, 1, 0, -20)")
    env.bar.style.opacity = "0.3"; env.bar.style.transform = "matrix(1, 0, 0, 1, 0, -25)"
    env.scroll(80)
    assert.equal(env.records[4].keyframes[0].opacity, "0.3")
    env.records.slice(0, 4).forEach(record => record.animation.finish())
    await settle()
    assert.equal(env.root.dataset.visible, "true")
    assert.equal(env.bar.style.visibility, "visible")
  } finally { controller.dispose(); await settle(); env.restore() }
})

test("フォーカス復帰による起動はscrollと誤分類せず、理由を要求へ保持する", async () => {
  const env = environment()
  const controller = createDirectHeaderVisibility(env.root, env.bar, { visible: "visible", hidden: "hidden" })
  try {
    controller.holdFocusRestore(true)
    const attempt = readScrollDiagnostics().revealAttempts.header
    assert.equal(attempt.source, "controller")
    assert.equal(attempt.trigger, "focus-restore")
    assert.equal(attempt.entryKind, "callback")
  } finally { controller.dispose(); await settle(); env.restore() }
})

test("メニュー・フォーカス復帰中は上端でも維持し、解放・破棄後の状態を正しく扱う", async () => {
  const env = environment()
  const controller = createDirectHeaderVisibility(env.root, env.bar, { visible: "visible", hidden: "hidden" })
  try {
    env.scroll(150)
    controller.setMenuOpen(true)
    document.body.style.position = "fixed"
    env.scroll(0)
    controller.holdFocusRestore(true)
    controller.setMenuOpen(false)
    document.body.style.position = ""
    env.scroll(0)
    assert.equal(env.root.dataset.visible, "true")
    env.root.dispatchEvent(new Event("focusin"))
    controller.holdFocusRestore(false)
    assert.equal(env.root.dataset.visible, "true")
    env.root.dispatchEvent(Object.assign(new Event("focusout"), { relatedTarget: null }))
    assert.equal(env.root.dataset.visible, "false")
    assert.equal(env.root.inert, true)
    env.records.slice(-2).forEach(record => record.animation.finish())
    await settle()
    assert.equal(env.bar.style.visibility, "hidden")
    controller.dispose()
    const count = env.records.length
    env.scroll(150)
    assert.equal(env.records.length, count)
  } finally { controller.dispose(); await settle(); env.restore() }
})
