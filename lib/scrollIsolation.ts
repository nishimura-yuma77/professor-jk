const modes = ["off", "full", "minimal", "upper", "lower", "plain", "paint-lite", "no-filter", "no-svg", "no-background", "no-clip", "no-effects", "no-animation", "full-no-filter", "full-paint-lite"] as const
export type IsolationMode = typeof modes[number]
export function isIsolationMode(value: string | null): value is IsolationMode { return modes.some((mode) => mode === value) }
export type IsolationGeometry = {
  width: number; height: number; scrollY: number; documentHeight: number
  worksTop: number; worksHeight: number; contentTop: number; contentWidth: number
  heroHeight: number; lowerHeight: number; footerHeight: number
}
type IsolationState = {
  mode: IsolationMode; status: "idle" | "preparing" | "ready" | "mismatch" | "error"
  before?: IsolationGeometry; after?: IsolationGeometry; maxDelta?: number; error?: string
}
let state: IsolationState = { mode: "off", status: "idle" }

export const isolationLabels: Record<IsolationMode, string> = {
  off: "通常", full: "全体版", minimal: "最小版", upper: "上部あり", lower: "下部あり", plain: "要素装飾簡略",
  "no-filter": "要素filterなし", "no-svg": "SVG非表示", "no-background": "要素背景影なし", "no-clip": "要素clipなし", "full-no-filter": "全体要素filterなし",
  "no-effects": "SVG効果なし", "no-animation": "子CSS演出なし",
  "paint-lite": "描画簡略", "full-paint-lite": "全体描画簡略",
}
export function retainedRegions(mode: IsolationMode) {
  const minimal = !["off", "full", "upper", "lower", "full-no-filter", "full-paint-lite"].includes(mode)
  return { hero: !minimal && mode !== "lower", lower: !minimal && mode !== "upper",
    footer: !minimal && mode !== "upper", decoration: !minimal && mode !== "lower" }
}
export function geometryDelta(before: IsolationGeometry, after: IsolationGeometry) {
  return Math.max(...(Object.keys(before) as (keyof IsolationGeometry)[]).map((key) => Math.abs(before[key] - after[key])))
}
export function writeScrollIsolation(next: IsolationState) { state = next }
export function readScrollIsolation() {
  return { ...state, before: state.before ? { ...state.before } : undefined, after: state.after ? { ...state.after } : undefined }
}
