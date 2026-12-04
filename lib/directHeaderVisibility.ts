import { playNativeVisual } from "./animationFrame.ts"
import { enterRevealCallback, markRevealStage, recordScrollDiagnostic } from "./scrollDiagnostics.ts"

// E専用。スクロール中の表示属性とアニメーションはこのcontrollerだけが所有し、
// Reactの描画/effect完了を再生開始条件にしない。
export function createDirectHeaderVisibility(root: HTMLElement, bar: HTMLElement,
  classes: { visible: string; hidden: string }, initialMenuOpen = false) {
  let pastTop = window.scrollY >= 64
  let menuOpen = initialMenuOpen
  let focusWithin = root.contains(document.activeElement)
  let restoringFocus = false
  let visible: boolean | undefined
  let stop = () => {}
  let disposed = false

  const update = (reason: string) => {
    if (disposed) return
    const next = pastTop || menuOpen || focusWithin || restoringFocus
    if (next === visible) return
    const initialHidden = visible === undefined && !next
    recordScrollDiagnostic("header-scroll", "visibility-change", { next, reason, windowY: window.scrollY, direct: true })
    stop()
    visible = next
    const attemptId = enterRevealCallback("header", next)
    let from = { opacity: "0", transform: "translateY(-100%)" }
    if (!initialHidden) {
      markRevealStage(attemptId, "styleReadStartedAt")
      const css = getComputedStyle(bar)
      from = { opacity: css.opacity, transform: css.transform }
      const visibility = css.visibility
      markRevealStage(attemptId, "styleReadEndedAt")
      recordScrollDiagnostic("header", "state", { visible: next, from, visibility, direct: true, attemptId })
    }
    // class変更による完成姿勢へのフラッシュを防ぐ。反転時も現在値を保存してから変える。
    bar.style.opacity = from.opacity
    bar.style.transform = from.transform
    root.classList.toggle(classes.visible, next)
    root.classList.toggle(classes.hidden, !next)
    root.inert = !next
    root.dataset.visible = String(next)
    root.dataset.revealState = next ? "visible" : "hidden"
    if (initialHidden || (!next && Number(from.opacity) === 0)) {
      bar.style.visibility = "hidden"
      return
    }
    bar.style.visibility = "visible"
    stop = playNativeVisual(bar, from,
      { opacity: next ? 1 : 0, transform: next ? "translateY(0)" : "translateY(-100%)" }, 300,
      () => { if (!visible && !disposed) bar.style.visibility = "hidden" }, attemptId)
  }
  const onScroll = (event?: Event) => {
    if (document.body.style.position === "fixed") return
    if (event?.type === "pageshow") focusWithin = root.contains(document.activeElement)
    const y = window.scrollY
    pastTop = y >= 64 ? true : y <= 16 ? false : pastTop
    recordScrollDiagnostic("header-scroll", event?.type ?? "initial-direct", { windowY: y, direct: true })
    update(event?.type === "scroll" ? "scroll" : event?.type === "pageshow" ? "pageshow" : "initial")
  }
  const onFocusIn = () => { focusWithin = true; update("focus") }
  const onFocusOut = (event: FocusEvent) => {
    focusWithin = event.relatedTarget instanceof Node && root.contains(event.relatedTarget)
    update("blur")
  }
  window.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("pageshow", onScroll)
  root.addEventListener("focusin", onFocusIn)
  root.addEventListener("focusout", onFocusOut)
  onScroll()
  return {
    setMenuOpen(value: boolean) { menuOpen = value; update("menu") },
    holdFocusRestore(value: boolean) { restoringFocus = value; update("focus-restore") },
    dispose() {
      disposed = true
      stop()
      bar.style.removeProperty("opacity")
      bar.style.removeProperty("transform")
      bar.style.removeProperty("visibility")
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("pageshow", onScroll)
      root.removeEventListener("focusin", onFocusIn)
      root.removeEventListener("focusout", onFocusOut)
    },
  }
}
