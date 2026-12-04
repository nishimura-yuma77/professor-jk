type DiagnosticData = Record<string, unknown>
type DiagnosticEntry = { time: number; target: string; event: string; data: DiagnosticData }

const LIMIT = 300
const entries: DiagnosticEntry[] = []
const states: Record<string, DiagnosticData> = {}
let enabled: boolean | undefined
let droppedEntries = 0

// 明示的に指定した調査URLでのみ記録する。保存・外部送信・継続的な描画計測は行わない。
export function isScrollDiagnosticsEnabled() {
  if (typeof window === "undefined" || !window.location) return false
  enabled ??= new URLSearchParams(window.location.search).get("scroll-debug") === "1"
  return enabled
}

export function recordScrollDiagnostic(target: string, event: string, data: DiagnosticData = {}) {
  if (!isScrollDiagnosticsEnabled()) return
  if (event === "state") states[target] = data
  entries.push({ time: Math.round(performance.now()), target, event, data })
  if (entries.length > LIMIT) { entries.shift(); droppedEntries++ }
}

export function traceVisual(element: HTMLElement, event: string, data: DiagnosticData = {}) {
  if (!isScrollDiagnosticsEnabled()) return
  const target = element.dataset.scrollDiagnostic
  if (target) recordScrollDiagnostic(target, event, data)
}

export function readScrollDiagnostics() {
  return { entries: [...entries], states: { ...states }, droppedEntries }
}
