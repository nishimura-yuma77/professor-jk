import { isIsolationMode, type IsolationMode } from "./scrollIsolation.ts"

export type ScrollComparisonCase = "A" | "B" | "C" | "D" | "E"

const labels: Record<ScrollComparisonCase, string> = {
  A: "共通対照", B: "閉じたメニューをメモ化", C: "inert範囲を縮小", D: "Analyticsなし", E: "直接起動",
}

export function parseScrollComparison(search: string) {
  const params = new URLSearchParams(search)
  const enabled = params.get("scroll-debug") === "1"
  const requested = params.get("scroll-case")
  const caseId: ScrollComparisonCase = enabled && (requested === "B" || requested === "C" || requested === "D" || requested === "E") ? requested : "A"
  const requestedIsolation = params.get("scroll-isolation")
  const isolation: IsolationMode = enabled && caseId === "E" && isIsolationMode(requestedIsolation)
    ? requestedIsolation : "off"
  return { enabled, caseId, label: labels[caseId], memoizeClosedMenu: caseId === "B",
    scopedInert: caseId === "C", analyticsEnabled: caseId !== "D", directStart: caseId === "E", isolation }
}

const serverComparison = parseScrollComparison("")
let clientComparison: ReturnType<typeof parseScrollComparison> | undefined

// 条件は初回ロード時に固定。Analyticsの読み込み後に切り替えた比較にしない。
export function getScrollComparison() {
  if (typeof window === "undefined") return serverComparison
  clientComparison ??= parseScrollComparison(window.location.search)
  return clientComparison.enabled ? clientComparison : serverComparison
}

export function getServerScrollComparison() { return serverComparison }
