import type { readScrollDiagnostics, RevealAttempt } from "./scrollDiagnostics.ts"

type Visual = {
  opacity: string; visibility: string; display: string; top: number; bottom: number
  animations: { state: string; pending: boolean }[]
}
type SummaryReport = Pick<ReturnType<typeof readScrollDiagnostics>, "timingProbe" | "milestones" | "droppedEntries"> & {
  revealAttempts?: ReturnType<typeof readScrollDiagnostics>["revealAttempts"]
  worksConditions?: ReturnType<typeof readScrollDiagnostics>["worksConditions"]
  comparison?: ReturnType<typeof readScrollDiagnostics>["comparison"]
  isolation?: ReturnType<typeof readScrollDiagnostics>["isolation"]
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

function interval(start: number | undefined, end: number | undefined, missing = "未到達") {
  if (start === undefined) return "未到達"
  if (end === undefined) return missing
  return end < start ? "不整合" : String(Math.round(end - start))
}

function attemptSummary(name: string, attempt: RevealAttempt | null, visual: Visual | null, viewportHeight?: number) {
  if (!attempt) return `${name}：${visualState(visual, viewportHeight)}／要求未記録`
  const labels: Record<RevealAttempt["status"], string> = {
    requested: "要求中", entered: "入口到達", setting: "設定中", ready: "ready通知", finished: "終了",
    withdrawn: "撤回", cancelled: "取消", superseded: "置換", rejected: "失敗",
  }
  const wait = attempt.requestedAt === undefined ? "元時刻なし" : interval(attempt.requestedAt, attempt.enteredAt)
  const read = attempt.target === "works" ? "なし" : interval(attempt.styleReadStartedAt, attempt.styleReadEndedAt)
  const total = attempt.requestedAt === undefined ? "元時刻なし" : interval(attempt.requestedAt, attempt.readyAt, "未通知")
  const duration = (start: number | undefined, end: number | undefined) => start !== undefined && end !== undefined ? end - start : undefined
  const parts = [duration(attempt.requestedAt, attempt.enteredAt),
    attempt.target === "works" ? 0 : duration(attempt.styleReadStartedAt, attempt.styleReadEndedAt),
    duration(attempt.opacityStartedAt, attempt.opacityEndedAt), duration(attempt.transformStartedAt, attempt.transformEndedAt),
    duration(attempt.setupEndedAt, attempt.readyAt)]
  const totalMs = duration(attempt.requestedAt, attempt.readyAt)
  const complete = totalMs !== undefined && parts.every((part) => part !== undefined && part >= 0)
  const residual = complete ? totalMs - parts.reduce<number>((sum, part) => sum + (part ?? 0), 0) : undefined
  const other = residual === undefined ? "未算出" : residual < -0.01 ? "不整合" : Math.max(0, Math.round(residual))
  const triggerLabels: Record<string, string> = { initial: "初期確認", "initial-frame": "初期確認", pageshow: "ページ復帰",
    menu: "メニュー", focus: "フォーカス", blur: "フォーカス外", "focus-restore": "フォーカス復帰" }
  const trigger = attempt.trigger && attempt.trigger !== "scroll" ? `/${triggerLabels[attempt.trigger] ?? attempt.trigger.slice(0, 12)}` : ""
  return `${name}#${attempt.id}(${labels[attempt.status]}/${visualState(visual, viewportHeight)}${attempt.entryKind === "callback" ? "/直結" : ""}${trigger})：待ち${wait} 読取${read} α設定${interval(attempt.opacityStartedAt, attempt.opacityEndedAt)} 移動設定${interval(attempt.transformStartedAt, attempt.transformEndedAt)} 設定後ready${interval(attempt.setupEndedAt, attempt.readyAt, "未通知")} 他${other} 計${total}(ms)`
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
    `診断${report.version.replace("scroll-diagnostics-", "").slice(0, 16)}${report.comparison?.enabled ? `／条件${report.comparison.caseId}(${report.comparison.label})` : ""}／計測：${phase}${elapsed}`,
    `rAF：${metric(probe?.rafCallbacks, probe?.maxRafGapMs)}`,
    `タイマー：${metric(probe?.timerCallbacks, probe?.maxTimerGapMs)}`,
  ]
  if (report.comparison?.enabled) lines.push(`GA：${report.comparison.analyticsStatus}／計測中メニュー更新：${report.comparison.menuCommitsDuringProbe ?? "未計測"}回`)
  if (report.isolation && report.isolation.mode !== "off") lines.push(`構成：${report.isolation.mode}／準備：${report.isolation.status}／位置差：${report.isolation.maxDelta === undefined ? "未計測" : `${report.isolation.maxDelta}px`}`)
  if (probe) lines.push(`${probe.status === "running" ? "前回から" : "終了時の待ち"}：rAF ${probe.sinceLastRafMs}ms／タイマー ${probe.sinceLastTimerMs}ms`)
  lines.push(`長時間タスク：${!probe ? "未計測" : probe.longTaskSupported ? `${probe.longTasks}件` : "非対応"}`)
  if (report.revealAttempts) {
    lines.push(
      attemptSummary("ヘッダー", report.revealAttempts.header, report.header.visual, report.scroll.viewportHeight),
      attemptSummary("WORKS", report.revealAttempts.works, report.works.visual, report.scroll.viewportHeight),
    )
    const conditions = report.worksConditions
    const first = conditions?.titleCompleteAt === undefined && conditions?.deadlineFiredAt === undefined ? "通知待ち"
      : (conditions?.titleCompleteAt ?? Infinity) < (conditions?.deadlineFiredAt ?? Infinity) ? "文字通知先行"
      : (conditions?.titleCompleteAt ?? Infinity) > (conditions?.deadlineFiredAt ?? Infinity) ? "期限通知先行" : "同時記録"
    lines.push(report.comparison?.directStart ? "WORKS開始：進入検知直結（見出し・期限待ちなし）"
      : `WORKS期限：予定${conditions?.plannedWaitMs === undefined ? "未設定" : `${conditions.plannedWaitMs}ms`}／通知遅れ${conditions?.deadlineDelayMs === undefined ? "未通知" : `${Math.round(conditions.deadlineDelayMs)}ms`}（${first}）`)
    lines.push("他=区間外、計=要求→ready通知")
  } else {
    // 保存済みのv2スナップショットも要約可能にしておく。
    lines.push(
      `ヘッダー：${visualState(report.header.visual, report.scroll.viewportHeight)}／表示要求→再生要求：${latency(report.milestones.header)}`,
      `WORKS：${visualState(report.works.visual, report.scroll.viewportHeight)}／進入検知→再生要求：${latency(report.milestones.works)}`,
    )
  }
  lines.push(
    `見出し：${(report.works.title || "未開始").slice(0, 24)}`,
    `位置：${Math.round(report.scroll.y)}px／ログ省略：${report.droppedEntries}件`,
    "※計算値であり描画完了の保証ではありません",
  )
  return lines.join("\n")
}
