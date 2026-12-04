import assert from "node:assert/strict"
import test from "node:test"
import { enterRevealEffect, markRevealStage, readScrollDiagnostics, recordScrollDiagnostic, resetRevealDiagnostics } from "../lib/scrollDiagnostics.ts"
import { formatScrollDiagnosticSummary } from "../lib/scrollDiagnosticSummary.ts"

function environment() {
  const originalWindow = globalThis.window, originalPerformance = globalThis.performance
  let now = 0
  globalThis.window = { location: { search: "?scroll-debug=1" } }
  globalThis.performance = { now: () => now }
  resetRevealDiagnostics("header")
  resetRevealDiagnostics("works")
  return {
    time(value) { now = value },
    restore() {
      if (originalWindow === undefined) delete globalThis.window
      else globalThis.window = originalWindow
      globalThis.performance = originalPerformance
    },
  }
}

test("入口待ち、スタイル読取、各設定、設定後readyの時刻を独立して保持する", () => {
  const env = environment()
  try {
    env.time(100)
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    env.time(1500)
    const id = enterRevealEffect("header", true)
    markRevealStage(id, "styleReadStartedAt")
    env.time(3000)
    markRevealStage(id, "styleReadEndedAt")
    markRevealStage(id, "apiRequestedAt")
    markRevealStage(id, "opacityStartedAt")
    env.time(4500)
    markRevealStage(id, "opacityEndedAt")
    markRevealStage(id, "transformStartedAt")
    env.time(4504)
    markRevealStage(id, "transformEndedAt")
    markRevealStage(id, "setupEndedAt")
    env.time(6004)
    markRevealStage(id, "readyAt")
    env.time(6304)
    markRevealStage(id, "finishedAt")
    const data = readScrollDiagnostics()
    const attempt = data.revealAttempts.header
    assert.equal(attempt.enteredAt - attempt.requestedAt, 1400)
    assert.equal(attempt.styleReadEndedAt - attempt.styleReadStartedAt, 1500)
    assert.equal(attempt.opacityEndedAt - attempt.opacityStartedAt, 1500)
    assert.equal(attempt.transformEndedAt - attempt.transformStartedAt, 4)
    assert.equal(attempt.readyAt - attempt.setupEndedAt, 1500)
    const visual = { opacity: "1", visibility: "visible", display: "block", top: 0, bottom: 56, animations: [] }
    const summary = formatScrollDiagnosticSummary({ ...data, version: "scroll-diagnostics-v3", time: 6304,
      scroll: { y: 500, viewportHeight: 739 }, header: { visual }, works: { title: "001_WORKS", visual } })
    assert(summary.length <= 500)
    assert.match(summary, /診断v3/)
    assert.match(summary, /待ち1400 読取1500 α設定1500 移動設定4 設定後ready1500/)
  } finally { env.restore() }
})

test("WORKSの予定240msと期限通知遅れ、条件成立後の入口待ちを分離する", () => {
  const env = environment()
  try {
    env.time(100)
    recordScrollDiagnostic("works-title", "deadline-scheduled", { duration: 240 })
    env.time(300)
    recordScrollDiagnostic("works-content", "intersection", { intersecting: true })
    assert.equal(readScrollDiagnostics().revealAttempts.works, null)
    env.time(1840)
    recordScrollDiagnostic("works-title", "deadline-passed")
    env.time(3240)
    const id = enterRevealEffect("works", true)
    const data = readScrollDiagnostics()
    assert.equal(data.worksConditions.plannedWaitMs, 240)
    assert.equal(data.worksConditions.deadlineDelayMs, 1500)
    assert.equal(data.revealAttempts.works.enteredAt - data.revealAttempts.works.requestedAt, 1400)
    env.time(5000)
    recordScrollDiagnostic("works-title", "complete-callback")
    assert.equal(readScrollDiagnostics().revealAttempts.works.id, id)
    assert.equal(readScrollDiagnostics().revealAttempts.works.requestedAt, 1840)
  } finally { env.restore() }
})

test("古い要求のready・完了通知は新しい要求を更新しない", () => {
  const env = environment()
  try {
    env.time(100)
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    const first = enterRevealEffect("header", true)
    env.time(200)
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: false })
    markRevealStage(first, "cancelledAt")
    env.time(300)
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    const second = enterRevealEffect("header", true)
    assert.notEqual(first, second)
    env.time(1800)
    markRevealStage(first, "readyAt")
    markRevealStage(first, "finishedAt")
    const data = readScrollDiagnostics()
    assert.equal(data.revealAttempts.header.id, second)
    assert.equal(data.revealAttempts.header.readyAt, undefined)
    assert.equal(data.revealAttempts.header.finishedAt, undefined)
    assert(data.entries.some((entry) => entry.data.attemptId === first && entry.data.stage === "readyAt" && entry.data.stale === true))
  } finally { env.restore() }
})

test("同じ要求のready通知が終了通知より遅く届いても、終了状態を戻さず通知時刻を残す", () => {
  const env = environment()
  try {
    const id = enterRevealEffect("header", true)
    env.time(300)
    markRevealStage(id, "finishedAt")
    env.time(1500)
    markRevealStage(id, "readyAt")
    const attempt = readScrollDiagnostics().revealAttempts.header
    assert.equal(attempt.status, "finished")
    assert.equal(attempt.readyAt, 1500)
    assert.equal(attempt.finishedAt, 300)
  } finally { env.restore() }
})

test("他の対象の要求で履歴が上限を超えても、現在のWORKS要求はreadyと終了を記録する", () => {
  const env = environment()
  try {
    const worksId = enterRevealEffect("works", true)
    for (let i = 0; i < 12; i++) {
      env.time(i + 1)
      recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    }
    assert(!readScrollDiagnostics().recentRevealAttempts.some((attempt) => attempt.id === worksId))
    env.time(1500)
    markRevealStage(worksId, "readyAt")
    env.time(1800)
    markRevealStage(worksId, "finishedAt")
    const attempt = readScrollDiagnostics().revealAttempts.works
    assert.equal(attempt.readyAt, 1500)
    assert.equal(attempt.finishedAt, 1800)
    assert.equal(attempt.status, "finished")
  } finally { env.restore() }
})

test("区間外の時間も残差と要求からreadyまでの合計に現れ、短い区間だけで速いと誤読させない", () => {
  const env = environment()
  try {
    env.time(100)
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    env.time(200)
    const id = enterRevealEffect("header", true)
    for (const [time, stage] of [[210, "styleReadStartedAt"], [220, "styleReadEndedAt"], [900, "opacityStartedAt"],
      [920, "opacityEndedAt"], [930, "transformStartedAt"], [960, "transformEndedAt"], [980, "setupEndedAt"], [1080, "readyAt"]]) {
      env.time(time)
      markRevealStage(id, stage)
    }
    const visual = { opacity: "1", visibility: "visible", display: "block", top: 0, bottom: 56, animations: [] }
    const summary = formatScrollDiagnosticSummary({ ...readScrollDiagnostics(), version: "scroll-diagnostics-v3", time: 1080,
      scroll: { y: 500 }, header: { visual }, works: { title: "001_WORKS", visual } })
    assert(summary.length <= 500)
    assert.match(summary, /待ち100 読取10 α設定20 移動設定30 設定後ready100 他720 計980/)
    assert.match(summary, /他=区間外、計=要求→ready通知/)
  } finally { env.restore() }
})

test("要求元が不明な入口や未到達区間を0msとせず、初期化で前のページの条件を消す", () => {
  const env = environment()
  try {
    env.time(1000)
    const id = enterRevealEffect("header", true)
    const data = readScrollDiagnostics()
    assert.equal(data.revealAttempts.header.id, id)
    assert.equal(data.revealAttempts.header.source, "effect-only")
    assert.equal(data.revealAttempts.header.requestedAt, undefined)
    const visual = { opacity: "0.001", visibility: "visible", display: "block", top: 0, bottom: 56, animations: [] }
    const summary = formatScrollDiagnosticSummary({ ...data, version: "scroll-diagnostics-v3", time: 1000,
      scroll: { y: 0 }, header: { visual }, works: { title: "", visual } })
    assert(summary.length <= 500)
    assert.match(summary, /待ち元時刻なし 読取未到達 α設定未到達/)
    resetRevealDiagnostics("header")
    resetRevealDiagnostics("works")
    const reset = readScrollDiagnostics()
    assert.equal(reset.revealAttempts.header, null)
    assert.deepEqual(Object.keys(reset.worksConditions).filter((key) => reset.worksConditions[key] !== undefined), [])
  } finally { env.restore() }
})

test("両対象が入口未到達・計測中でもサマリーを500文字以内に収める", () => {
  const env = environment()
  try {
    recordScrollDiagnostic("header-scroll", "visibility-change", { next: true })
    recordScrollDiagnostic("works-content", "intersection", { intersecting: true })
    recordScrollDiagnostic("works-title", "deadline-scheduled", { duration: 240 })
    env.time(1500)
    recordScrollDiagnostic("works-title", "deadline-passed")
    const data = readScrollDiagnostics()
    const visual = { opacity: "0.001", visibility: "visible", display: "block", top: 0, bottom: 56, animations: [] }
    const summary = formatScrollDiagnosticSummary({ ...data, version: "scroll-diagnostics-v3", time: 1500,
      scroll: { y: 500 }, header: { visual }, works: { title: "001", visual },
      timingProbe: { status: "running", startedAt: 0, durationMs: 6000, timerIntervalMs: 200,
        rafCallbacks: 0, timerCallbacks: 0, lastRafAt: 0, lastTimerAt: 0, maxRafGapMs: 0, maxTimerGapMs: 0,
        longTasks: 0, longTaskSupported: false, sinceLastRafMs: 1500, sinceLastTimerMs: 1500 } })
    assert(summary.length <= 500, `summary has ${summary.length} characters`)
    assert.match(summary, /待ち未到達/)
    assert.doesNotMatch(summary, /読取0/)
  } finally { env.restore() }
})
