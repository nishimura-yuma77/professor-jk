import assert from "node:assert/strict"
import test from "node:test"
import { formatScrollDiagnosticSummary } from "../lib/scrollDiagnosticSummary.ts"
import { recordScrollDiagnostic, readScrollDiagnostics } from "../lib/scrollDiagnostics.ts"

const visual = { opacity: "1", visibility: "visible", display: "block", top: 0, bottom: 56, animations: [] }
function report() {
  return {
    version: "scroll-diagnostics-v2", time: 8000, scroll: { y: 516, viewportHeight: 739 },
    header: { visual }, works: { title: "001_WORKS", visual: { ...visual, top: 275, bottom: 775 } },
    droppedEntries: 0, milestones: { header: { requestedAt: 1000, startedAt: 2500 }, works: { requestedAt: 1100, startedAt: 1400 } },
    timingProbe: { status: "finished", startedAt: 100, endedAt: 6100, durationMs: 6000, timerIntervalMs: 200,
      rafCallbacks: 4, timerCallbacks: 30, lastRafAt: 6100, lastTimerAt: 6100, maxRafGapMs: 1500, maxTimerGapMs: 200,
      longTasks: 0, longTaskSupported: false, sinceLastRafMs: 0, sinceLastTimerMs: 0 },
  }
}

test("完了サマリーはSlack向け500文字以内で、観測値と開始までの遅れを保持する", () => {
  const text = formatScrollDiagnosticSummary(report())
  assert(text.length <= 500)
  assert.match(text, /計測：完了（6000ms）/)
  assert.match(text, /rAF：観測最大1500ms／4回/)
  assert.match(text, /タイマー：観測最大200ms／30回/)
  assert.match(text, /長時間タスク：非対応/)
  assert.match(text, /ヘッダー：表示状態／表示要求→再生要求：1500ms/)
  assert.match(text, /WORKS：表示状態／進入検知→再生要求：300ms/)
  assert.match(text, /計算値であり描画完了の保証ではありません/)
})

test("計測中でコールバック未到達の場合、最大0msと表示せず待機時間を添える", () => {
  const data = report()
  data.time = 2100
  data.timingProbe = { ...data.timingProbe, status: "running", endedAt: undefined, rafCallbacks: 0, timerCallbacks: 0,
    maxRafGapMs: 0, maxTimerGapMs: 0, sinceLastRafMs: 2000, sinceLastTimerMs: 2000 }
  data.milestones = { header: { requestedAt: 1000 }, works: {} }
  data.header.visual = { ...visual, opacity: "0.001", animations: [{ state: "running", pending: true }] }
  const text = formatScrollDiagnosticSummary(data)
  assert(text.length <= 500)
  assert.match(text, /計測：計測中（2000ms）/)
  assert.match(text, /rAF：未到達（0回）/)
  assert.match(text, /タイマー：未到達（0回）/)
  assert.match(text, /前回から：rAF 2000ms／タイマー 2000ms/)
  assert.match(text, /開始待ち／表示要求→再生要求：再生要求未記録/)
  assert.match(text, /進入検知→再生要求：要求記録なし/)
  assert.doesNotMatch(text, /最大0ms/)
})

test("未開始と中断、非表示と画面外を区別する", () => {
  const data = report()
  data.timingProbe = null
  data.header.visual = { ...visual, opacity: "0", visibility: "hidden" }
  data.works.visual = { ...visual, top: 800, bottom: 900 }
  let text = formatScrollDiagnosticSummary(data)
  assert.match(text, /計測：未開始/)
  assert.match(text, /rAF：未開始/)
  assert.match(text, /ヘッダー：非表示/)
  assert.match(text, /WORKS：表示状態（画面外）/)
  data.timingProbe = { ...report().timingProbe, status: "cancelled" }
  text = formatScrollDiagnosticSummary(data)
  assert.match(text, /計測：中断/)
})

test("コールバックが一度来てから途絶えた場合も、観測間隔と終了までの待ちを分けて表示する", () => {
  const data = report()
  data.timingProbe = { ...data.timingProbe, rafCallbacks: 1, maxRafGapMs: 16, sinceLastRafMs: 5984 }
  const text = formatScrollDiagnosticSummary(data)
  assert(text.length <= 500)
  assert.match(text, /rAF：観測最大16ms／1回/)
  assert.match(text, /終了時の待ち：rAF 5984ms／タイマー 0ms/)
})

test("詳細イベントが省略されても時刻を保持し、ヘッダーの次の要求では古い開始時刻を使わない", () => {
  const originalWindow = globalThis.window, originalPerformance = globalThis.performance
  let now = 1000
  globalThis.window = { location: { search: "?scroll-debug=1" } }
  globalThis.performance = { now: () => now }
  try {
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    now = 2500
    recordScrollDiagnostic("header", "native-start", { to: { opacity: 1 } })
    recordScrollDiagnostic("works-content", "intersection", { intersecting: true })
    now = 2800
    recordScrollDiagnostic("works", "native-start", { to: { opacity: 1 } })
    for (let i = 0; i < 350; i++) recordScrollDiagnostic("timing", "timer", { gapMs: 200 })
    let data = readScrollDiagnostics()
    assert.equal(data.entries.length, 300)
    assert(data.droppedEntries > 0)
    assert.deepEqual(data.milestones.header, { requestedAt: 1000, startedAt: 2500 })
    assert.deepEqual(data.milestones.works, { requestedAt: 2500, startedAt: 2800 })
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: false })
    now = 3000
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    data = readScrollDiagnostics()
    assert.deepEqual(data.milestones.header, { requestedAt: 3000 })
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
    globalThis.performance = originalPerformance
  }
})
