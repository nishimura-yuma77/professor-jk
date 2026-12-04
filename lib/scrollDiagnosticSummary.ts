import type { readScrollDiagnostics } from "./scrollDiagnostics.ts"

type Visual = {
  opacity: string; visibility: string; display: string; top: number; bottom: number
  animations: { state: string; pending: boolean }[]
}
type SummaryReport = Pick<ReturnType<typeof readScrollDiagnostics>, "timingProbe" | "milestones" | "droppedEntries"> & {
  version: string; time: number
  scroll: { y: number; viewportHeight?: number }
  header: { visual: Visual | null }
  works: { title?: string | null; visual: Visual | null }
}

function visualState(visual: Visual | null, viewportHeight?: number) {
  if (!visual) return "対象なし"
  if (visual.animations.some((animation) => animation.pending)) return "開始待ち"
  if (visual.animations.some((animation) => animation.state === "running")) return "再生中"
  if (visual.animations.some((animation) => animation.state === "paused")) return "一時停止"
  if (visual.display === "none" || visual.visibility !== "visible" || Number(visual.opacity) <= 0.001) return "非表示"
  if (Number(visual.opacity) < 0.999) return "途中状態"
  if (visual.bottom <= 0 || (viewportHeight !== undefined && visual.top >= viewportHeight)) return "表示状態（画面外）"
  return "表示状態"
}

function latency(milestone: SummaryReport["milestones"]["header"]) {
  if (milestone.requestedAt === undefined) return "要求記録なし"
  if (milestone.startedAt === undefined) return "再生要求未記録"
  const elapsed = milestone.startedAt - milestone.requestedAt
  return elapsed < 0 ? "時刻不整合" : `${Math.round(elapsed)}ms`
}

// JSON全文を貼れないチャット向け。未知・未開始・コールバック未到達を0msと混同しない。
export function formatScrollDiagnosticSummary(report: SummaryReport) {
  const probe = report.timingProbe
  const phase = !probe ? "未開始" : probe.status === "running" ? "計測中" : probe.status === "finished" ? "完了" : "中断"
  const elapsed = probe ? `（${Math.round(Math.max(0, (probe.endedAt ?? report.time) - probe.startedAt))}ms）` : ""
  const metric = (count: number | undefined, gap: number | undefined) => {
    if (count === undefined) return "未開始"
    return count === 0 ? "未到達（0回）" : `${gap === undefined ? "間隔不明" : `観測最大${Math.round(gap)}ms`}／${count}回`
  }
  const lines = [
    `診断${report.version.replace("scroll-diagnostics-", "").slice(0, 16)}／計測：${phase}${elapsed}`,
    `rAF：${metric(probe?.rafCallbacks, probe?.maxRafGapMs)}`,
    `タイマー：${metric(probe?.timerCallbacks, probe?.maxTimerGapMs)}`,
  ]
  if (probe) lines.push(`${probe.status === "running" ? "前回から" : "終了時の待ち"}：rAF ${probe.sinceLastRafMs}ms／タイマー ${probe.sinceLastTimerMs}ms`)
  lines.push(
    `長時間タスク：${!probe ? "未計測" : probe.longTaskSupported ? `${probe.longTasks}件` : "非対応"}`,
    `ヘッダー：${visualState(report.header.visual, report.scroll.viewportHeight)}／表示要求→再生要求：${latency(report.milestones.header)}`,
    `WORKS：${visualState(report.works.visual, report.scroll.viewportHeight)}／進入検知→再生要求：${latency(report.milestones.works)}`,
    `見出し：${(report.works.title || "未開始").slice(0, 24)}`,
    `位置：${Math.round(report.scroll.y)}px／ログ省略：${report.droppedEntries}件`,
    "※計算値であり描画完了の保証ではありません",
  )
  return lines.join("\n")
}
