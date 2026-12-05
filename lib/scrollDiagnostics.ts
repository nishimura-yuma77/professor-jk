import { getScrollComparison } from "./scrollComparison.ts"
import { readScrollIsolation } from "./scrollIsolation.ts"

type DiagnosticData = Record<string, unknown>
type DiagnosticEntry = { time: number; target: string; event: string; data: DiagnosticData }

const LIMIT = 300
const entries: DiagnosticEntry[] = []
const states: Record<string, DiagnosticData> = {}
let enabled: boolean | undefined
let droppedEntries = 0
let menuCommits = 0
let analyticsStatus: "not-requested" | "loading" | "loaded" | "error" | "disabled" = "not-requested"
type RevealMilestone = { requestedAt?: number; startedAt?: number }
const milestones: { header: RevealMilestone; works: RevealMilestone } = { header: {}, works: {} }
type RevealTarget = "header" | "works"
export type RevealAttempt = {
  id: number; target: RevealTarget
  source: "scroll" | "controller" | "conditions" | "intersection" | "effect-only" | "callback-only"
  trigger?: string
  entryKind?: "effect" | "callback"
  status: "requested" | "entered" | "setting" | "ready" | "finished" | "withdrawn" | "cancelled" | "superseded" | "rejected"
  requestedAt?: number; enteredAt?: number; styleReadStartedAt?: number; styleReadEndedAt?: number
  apiRequestedAt?: number; opacityStartedAt?: number; opacityEndedAt?: number
  transformStartedAt?: number; transformEndedAt?: number; setupEndedAt?: number
  readyAt?: number; finishedAt?: number; cancelledAt?: number; rejectedAt?: number
}
type RevealStage = Exclude<keyof RevealAttempt, "id" | "target" | "source" | "status" | "requestedAt" | "entryKind" | "trigger">
const revealAttempts: Record<RevealTarget, RevealAttempt | null> = { header: null, works: null }
const recentAttempts: RevealAttempt[] = []
let nextAttemptId = 0
let worksConditions: {
  contentAt?: number; titleCompleteAt?: number; deadlineScheduledAt?: number
  deadlineDueAt?: number; deadlineFiredAt?: number; plannedWaitMs?: number
} = {}
type TimingProbe = {
  status: "running" | "finished" | "cancelled"
  endedAt?: number
  startedAt: number; durationMs: number; timerIntervalMs: number
  rafCallbacks: number; timerCallbacks: number; lastRafAt: number; lastTimerAt: number
  maxRafGapMs: number; maxTimerGapMs: number; longTasks: number; longTaskSupported: boolean
  menuCommitsAtStart: number; menuCommitsDuring?: number
}
let timingProbe: TimingProbe | null = null

// 明示的に指定した調査URLでのみ記録する。保存・外部送信は行わない。
export function isScrollDiagnosticsEnabled() {
  if (typeof window === "undefined" || !window.location) return false
  enabled ??= new URLSearchParams(window.location.search).get("scroll-debug") === "1"
  return enabled
}

export function recordScrollDiagnostic(target: string, event: string, data: DiagnosticData = {}) {
  if (!isScrollDiagnosticsEnabled()) return
  const time = performance.now()
  if (target === "header-menu" && event === "commit") menuCommits++
  if (target === "analytics") {
    if (event === "decision" && data.enabled === false) analyticsStatus = "disabled"
    if (event === "decision" && data.enabled === true && analyticsStatus === "not-requested") analyticsStatus = "loading"
    if (event === "loaded") analyticsStatus = "loaded"
    if (event === "error") analyticsStatus = "error"
  }
  // 詳細イベントが上限で省略されても、現在の表示要求から再生要求までの時刻は保持する。
  if (target === "header-scroll" && event === "visibility-change") {
    milestones.header = data.next === true ? { requestedAt: time } : {}
  }
  if (target === "header" && event === "state") {
    if (data.visible === false) milestones.header = {}
    else if (data.visible === true && milestones.header.requestedAt === undefined) milestones.header = { requestedAt: time }
  }
  if (target === "works-content" && event === "intersection" && data.intersecting === true) {
    milestones.works.requestedAt ??= time
  }
  if ((target === "header" || target === "works") && event === "native-start") {
    // この時刻はElement.animateへの再生要求。pending解除や最初の描画の時刻ではない。
    const to = data.to as { opacity?: unknown } | undefined
    if (to?.opacity === 1) milestones[target].startedAt = time
  }
  if (event === "state") states[target] = data
  entries.push({ time, target, event, data })
  if (entries.length > LIMIT) { entries.shift(); droppedEntries++ }
  trackRevealSources(target, event, data, time)
}

function requestReveal(target: RevealTarget, source: RevealAttempt["source"], requestedAt?: number) {
  const previous = revealAttempts[target]
  if (previous && !["finished", "cancelled", "rejected"].includes(previous.status)) previous.status = "superseded"
  const attempt: RevealAttempt = { id: ++nextAttemptId, target, source, status: "requested", requestedAt }
  revealAttempts[target] = attempt
  recentAttempts.push(attempt)
  if (recentAttempts.length > 12) recentAttempts.shift()
  recordScrollDiagnostic(target, "reveal-request", { attemptId: attempt.id, source, requestedAt })
  return attempt
}

function trackRevealSources(target: string, event: string, data: DiagnosticData, time: number) {
  if (target === "header-scroll" && event === "visibility-change") {
    if (data.next === true) {
      const trigger = typeof data.trigger === "string" ? data.trigger : typeof data.reason === "string" ? data.reason : "scroll"
      const attempt = requestReveal("header", trigger === "scroll" ? "scroll" : "controller", time)
      attempt.trigger = trigger
    } else {
      const attempt = revealAttempts.header
      if (attempt && !["finished", "cancelled", "rejected"].includes(attempt.status)) attempt.status = "withdrawn"
    }
  }
  if (target === "works-content" && event === "intersection" && data.intersecting === true) {
    worksConditions.contentAt ??= time
    if (getScrollComparison().directStart && !revealAttempts.works) requestReveal("works", "intersection", time)
  }
  if (target === "works-title" && event === "complete-callback") worksConditions.titleCompleteAt ??= time
  if (target === "works-title" && event === "deadline-scheduled" && typeof data.duration === "number") {
    worksConditions.deadlineScheduledAt = time
    worksConditions.plannedWaitMs = data.duration
    worksConditions.deadlineDueAt = time + data.duration
  }
  if (target === "works-title" && event === "deadline-passed") worksConditions.deadlineFiredAt ??= time
  if (!revealAttempts.works && worksConditions.contentAt !== undefined) {
    const titleReadyAt = Math.min(worksConditions.titleCompleteAt ?? Infinity, worksConditions.deadlineFiredAt ?? Infinity)
    if (Number.isFinite(titleReadyAt)) requestReveal("works", "conditions", Math.max(worksConditions.contentAt, titleReadyAt))
  }
}

export function resetRevealDiagnostics(target: RevealTarget) {
  if (!isScrollDiagnosticsEnabled()) return
  const previous = revealAttempts[target]
  if (previous && !["finished", "cancelled", "rejected"].includes(previous.status)) previous.status = "superseded"
  revealAttempts[target] = null
  milestones[target] = {}
  if (target === "works") worksConditions = {}
  recordScrollDiagnostic(target, "reveal-reset")
}

// 入口までの時間には更新待ち・DOM更新・先行cleanupなどを含む。React単体の時間ではない。
function enterReveal(target: RevealTarget, visible: boolean, entryKind: "effect" | "callback") {
  if (!isScrollDiagnosticsEnabled()) return undefined
  if (!visible) {
    const previous = revealAttempts[target]
    if (previous && !["finished", "cancelled", "rejected"].includes(previous.status)) previous.status = "withdrawn"
    return undefined
  }
  let attempt = revealAttempts[target]
  if (!attempt || attempt.enteredAt !== undefined || attempt.status !== "requested") attempt = requestReveal(target, entryKind === "effect" ? "effect-only" : "callback-only")
  attempt.entryKind = entryKind
  markRevealStage(attempt.id, "enteredAt")
  return attempt.id
}

export function enterRevealEffect(target: RevealTarget, visible: boolean) { return enterReveal(target, visible, "effect") }
export function enterRevealCallback(target: RevealTarget, visible: boolean) { return enterReveal(target, visible, "callback") }

export function markRevealStage(id: number | undefined, stage: RevealStage, data: DiagnosticData = {}) {
  if (id === undefined || !isScrollDiagnosticsEnabled()) return
  const time = performance.now()
  // もう一方の対象の要求が増えて履歴から押し出されても、現在の要求は追跡し続ける。
  const current = Object.values(revealAttempts).find((candidate) => candidate?.id === id)
  const attempt = current ?? recentAttempts.find((candidate) => candidate.id === id)
  const terminal = attempt && (["cancelled", "superseded", "rejected"].includes(attempt.status)
    || (attempt.status === "finished" && stage !== "readyAt"))
  const stale = !attempt || current?.id !== id || terminal || (attempt.status === "withdrawn" && stage !== "cancelledAt")
  recordScrollDiagnostic(attempt?.target ?? "reveal", "reveal-stage", { attemptId: id, stage, stageAt: time, stale, ...data })
  if (stale || !attempt) return
  attempt[stage] = time
  if (stage === "enteredAt") attempt.status = "entered"
  if (stage === "apiRequestedAt") attempt.status = "setting"
  if (stage === "readyAt" && attempt.status !== "finished") attempt.status = "ready"
  if (stage === "finishedAt") attempt.status = "finished"
  if (stage === "cancelledAt") attempt.status = "cancelled"
  if (stage === "rejectedAt") attempt.status = "rejected"
}

export function traceVisual(element: HTMLElement, event: string, data: DiagnosticData = {}) {
  if (!isScrollDiagnosticsEnabled()) return
  const target = element.dataset.scrollDiagnostic
  if (target) recordScrollDiagnostic(target, event, data)
}

export function readScrollDiagnostics() {
  const now = performance.now()
  return { entries: [...entries], states: { ...states }, droppedEntries,
    isolation: readScrollIsolation(),
    comparison: { ...getScrollComparison(), analyticsStatus, menuCommits,
      menuCommitsDuringProbe: timingProbe ? timingProbe.menuCommitsDuring ?? menuCommits - timingProbe.menuCommitsAtStart : undefined },
    milestones: { header: { ...milestones.header }, works: { ...milestones.works } },
    revealAttempts: { header: revealAttempts.header ? { ...revealAttempts.header } : null, works: revealAttempts.works ? { ...revealAttempts.works } : null },
    recentRevealAttempts: recentAttempts.map((attempt) => ({ ...attempt })),
    worksConditions: { ...worksConditions,
      deadlineDelayMs: worksConditions.deadlineFiredAt !== undefined && worksConditions.deadlineDueAt !== undefined
        ? Math.max(0, worksConditions.deadlineFiredAt - worksConditions.deadlineDueAt) : undefined,
    },
    timingProbe: timingProbe ? { ...timingProbe,
      sinceLastRafMs: Math.round((timingProbe.endedAt ?? now) - timingProbe.lastRafAt),
      sinceLastTimerMs: Math.round((timingProbe.endedAt ?? now) - timingProbe.lastTimerAt),
    } : null }
}

// 最初のスクロールから6秒だけ計測する。通常のrAFを全件ログにせず、
// 大きな間隔と集計値だけ記録し、タイマーもrAFも期限・unmount時に必ず止める。
export function startScrollTimingProbe() {
  if (!isScrollDiagnosticsEnabled() || timingProbe?.status === "running") return () => {}
  const startedAt = performance.now()
  const probe: TimingProbe = {
    status: "running", startedAt, durationMs: 6000, timerIntervalMs: 200,
    rafCallbacks: 0, timerCallbacks: 0, lastRafAt: startedAt, lastTimerAt: startedAt,
    maxRafGapMs: 0, maxTimerGapMs: 0, longTasks: 0,
    menuCommitsAtStart: menuCommits,
    longTaskSupported: typeof PerformanceObserver !== "undefined" && (PerformanceObserver.supportedEntryTypes?.includes("longtask") ?? false),
  }
  timingProbe = probe
  let active = true
  let frame: number | undefined
  let timer: number | undefined
  let observer: PerformanceObserver | undefined
  const finish = (status: "finished" | "cancelled") => {
    if (!active) return
    active = false
    probe.status = status
    probe.endedAt = performance.now()
    probe.menuCommitsDuring = menuCommits - probe.menuCommitsAtStart
    if (frame !== undefined) cancelAnimationFrame(frame)
    if (timer !== undefined) window.clearTimeout(timer)
    window.clearTimeout(deadline)
    observer?.disconnect()
    recordScrollDiagnostic("timing", status, { ...probe })
  }
  const onFrame = (timestamp: number) => {
    if (!active) return
    const now = performance.now()
    const gap = now - probe.lastRafAt
    probe.lastRafAt = now
    probe.rafCallbacks++
    probe.maxRafGapMs = Math.max(probe.maxRafGapMs, Math.round(gap))
    if (gap >= 100 || probe.rafCallbacks === 1) recordScrollDiagnostic("timing", "raf", {
      gapMs: Math.round(gap), timestamp, hidden: document.hidden, focused: document.hasFocus(),
      timelineTime: document.timeline.currentTime,
    })
    if (now - startedAt >= probe.durationMs) finish("finished")
    else frame = requestAnimationFrame(onFrame)
  }
  const onTimer = () => {
    if (!active) return
    const now = performance.now()
    const gap = now - probe.lastTimerAt
    probe.lastTimerAt = now
    probe.timerCallbacks++
    probe.maxTimerGapMs = Math.max(probe.maxTimerGapMs, Math.round(gap))
    recordScrollDiagnostic("timing", "timer", { gapMs: Math.round(gap), overdueMs: Math.round(gap - probe.timerIntervalMs), hidden: document.hidden })
    if (now - startedAt >= probe.durationMs) finish("finished")
    else timer = window.setTimeout(onTimer, probe.timerIntervalMs)
  }
  if (probe.longTaskSupported) {
    observer = new PerformanceObserver((list) => {
      if (!active) return
      for (const entry of list.getEntries()) {
        probe.longTasks++
        recordScrollDiagnostic("timing", "longtask", { startedAt: entry.startTime, durationMs: entry.duration })
      }
    })
    observer.observe({ type: "longtask" })
  }
  recordScrollDiagnostic("timing", "started", { ...probe })
  frame = requestAnimationFrame(onFrame)
  timer = window.setTimeout(onTimer, probe.timerIntervalMs)
  const deadline = window.setTimeout(() => finish("finished"), probe.durationMs)
  return () => finish("cancelled")
}
