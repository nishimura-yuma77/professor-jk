type DiagnosticData = Record<string, unknown>
type DiagnosticEntry = { time: number; target: string; event: string; data: DiagnosticData }

const LIMIT = 300
const entries: DiagnosticEntry[] = []
const states: Record<string, DiagnosticData> = {}
let enabled: boolean | undefined
let droppedEntries = 0
type RevealMilestone = { requestedAt?: number; startedAt?: number }
const milestones: { header: RevealMilestone; works: RevealMilestone } = { header: {}, works: {} }
type TimingProbe = {
  status: "running" | "finished" | "cancelled"
  endedAt?: number
  startedAt: number; durationMs: number; timerIntervalMs: number
  rafCallbacks: number; timerCallbacks: number; lastRafAt: number; lastTimerAt: number
  maxRafGapMs: number; maxTimerGapMs: number; longTasks: number; longTaskSupported: boolean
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
  const time = Math.round(performance.now())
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
}

export function traceVisual(element: HTMLElement, event: string, data: DiagnosticData = {}) {
  if (!isScrollDiagnosticsEnabled()) return
  const target = element.dataset.scrollDiagnostic
  if (target) recordScrollDiagnostic(target, event, data)
}

export function readScrollDiagnostics() {
  const now = performance.now()
  return { entries: [...entries], states: { ...states }, droppedEntries,
    milestones: { header: { ...milestones.header }, works: { ...milestones.works } },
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
