"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { isScrollDiagnosticsEnabled, readScrollDiagnostics, recordScrollDiagnostic, startScrollTimingProbe } from "@/lib/scrollDiagnostics"
import { formatScrollDiagnosticSummary } from "@/lib/scrollDiagnosticSummary"
import { getScrollComparison } from "@/lib/scrollComparison"
import style from "@/styles/feature/ScrollDiagnostics.module.scss"

function inspect(element: HTMLElement | null) {
  if (!element) return null
  const css = getComputedStyle(element)
  const bounds = element.getBoundingClientRect()
  return {
    opacity: css.opacity, visibility: css.visibility, display: css.display,
    transform: css.transform, position: css.position, inert: element.inert,
    top: Math.round(bounds.top), bottom: Math.round(bounds.bottom), height: Math.round(bounds.height),
    animations: element.getAnimations().map((animation) => ({
      state: animation.playState, pending: animation.pending, time: animation.currentTime,
      duration: animation.effect?.getTiming().duration, progress: animation.effect?.getComputedTiming().progress,
    })),
  }
}

function snapshot() {
  const header = document.querySelector<HTMLElement>("header[data-visible]")
  const works = document.querySelector<HTMLElement>('[data-scroll-diagnostic="works"]')
  const viewport = window.visualViewport
  const ancestors = []
  for (let parent = works?.parentElement; parent; parent = parent.parentElement) {
    const css = getComputedStyle(parent)
    ancestors.push({ tag: parent.tagName, scrollTop: parent.scrollTop, clientHeight: parent.clientHeight,
      scrollHeight: parent.scrollHeight, overflow: css.overflow, transform: css.transform,
      opacity: css.opacity, visibility: css.visibility, display: css.display, clipPath: css.clipPath })
  }
  return {
    version: getScrollComparison().isolation !== "off" ? "scroll-diagnostics-v5" : getScrollComparison().directStart ? "scroll-diagnostics-v4" : "scroll-diagnostics-v3",
    time: Math.round(performance.now()), hidden: document.hidden,
    scroll: { x: window.scrollX, y: window.scrollY, documentTop: document.scrollingElement?.scrollTop,
      viewportTop: viewport?.pageTop, viewportOffset: viewport?.offsetTop, viewportHeight: viewport?.height },
    body: { position: document.body.style.position, top: document.body.style.top, overflow: getComputedStyle(document.body).overflow },
    transition: document.querySelector<HTMLElement>("[data-page-transition-phase]")?.dataset.pageTransitionPhase,
    header: { visible: header?.dataset.visible, inert: header?.inert, container: inspect(header),
      visual: inspect(document.querySelector<HTMLElement>('[data-scroll-diagnostic="header"]')) },
    works: { title: works?.closest("section")?.querySelector('[class*="__rendered"] > span')?.textContent,
      visual: inspect(works), ancestors },
    ...readScrollDiagnostics(),
  }
}

export default function ScrollDiagnostics() {
  const [available, setAvailable] = useState(false)
  const [report, setReport] = useState<ReturnType<typeof snapshot> | null>(null)
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle")
  const [copyTarget, setCopyTarget] = useState<"summary" | "details">("summary")
  const summaryRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!isScrollDiagnosticsEnabled()) return
    const frame = requestAnimationFrame(() => setAvailable(true))
    recordScrollDiagnostic("diagnostics", "attached")
    let probed = false
    let stopProbe = () => {}
    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Element && target.closest("[data-scroll-diagnostic-panel]")) return
      if (!probed && event.type === "scroll") {
        probed = true
        stopProbe = startScrollTimingProbe()
      }
      recordScrollDiagnostic("scroll-source", event.type, {
        element: target instanceof Element ? `${target.tagName}.${target.className}` : "document",
        targetTop: target instanceof Element ? target.scrollTop : document.scrollingElement?.scrollTop,
        windowY: window.scrollY, bodyFixed: document.body.style.position === "fixed",
      })
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-scroll-diagnostic-panel]")) return
      recordScrollDiagnostic("scroll-source", "touchend", { windowY: window.scrollY })
    }
    const onError = (event: ErrorEvent) => recordScrollDiagnostic("error", "window-error", { message: event.message, line: event.lineno })
    const onReject = (event: PromiseRejectionEvent) => recordScrollDiagnostic("error", "unhandled-rejection", { reason: String(event.reason) })
    const title = document.querySelector('[data-scroll-diagnostic="works"]')?.closest("section")?.querySelector("h2")
    const observer = new MutationObserver(() => recordScrollDiagnostic("works-title", "text", {
      text: title?.querySelector('[class*="__rendered"] > span')?.textContent,
    }))
    if (title) observer.observe(title, { childList: true, characterData: true, subtree: true })
    document.addEventListener("scroll", onScroll, { capture: true, passive: true })
    document.addEventListener("scrollend", onScroll, { capture: true, passive: true })
    document.addEventListener("touchend", onTouchEnd, { passive: true })
    window.addEventListener("error", onError)
    window.addEventListener("unhandledrejection", onReject)
    return () => {
      cancelAnimationFrame(frame)
      stopProbe()
      observer.disconnect()
      document.removeEventListener("scroll", onScroll, true)
      document.removeEventListener("scrollend", onScroll, true)
      document.removeEventListener("touchend", onTouchEnd)
      window.removeEventListener("error", onError)
      window.removeEventListener("unhandledrejection", onReject)
    }
  }, [])

  const text = report ? JSON.stringify(report, null, 2) : ""
  const summary = report ? formatScrollDiagnosticSummary(report) : ""
  const comparison = available ? getScrollComparison() : null
  useLayoutEffect(() => {
    const field = summaryRef.current
    if (!field) return
    field.style.height = "auto"
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`
  }, [summary])

  if (!available) return null
  const capture = () => { setReport(snapshot()); setCopyState("idle") }
  const copy = async (target: "summary" | "details") => {
    setCopyTarget(target)
    try {
      await navigator.clipboard.writeText(target === "summary" ? summary : text)
      setCopyState("copied")
    } catch {
      setCopyState("failed")
      const field = document.querySelector<HTMLTextAreaElement>(target === "summary" ? "#scroll-diagnostic-summary" : "#scroll-diagnostic-log")
      field?.focus()
      field?.select()
    }
  }

  return (
    <aside className={style.diagnostics} aria-label="スクロール診断" data-scroll-diagnostic-panel>
      <button type="button" aria-expanded={report !== null} aria-controls="scroll-diagnostic-report" onClick={report ? () => setReport(null) : capture}>
        {report ? "診断を閉じる" : "スクロール診断を記録"}
      </button>
      <section id="scroll-diagnostic-report" hidden={!report}>
        {report && <>
          <h2>スクロール診断 {comparison?.isolation !== "off" ? "v5" : comparison?.directStart ? "v4" : "v3"}</h2>
          <p>比較条件{comparison?.caseId}：{comparison?.label}（変更は再読み込みで反映）</p>
          <nav className={style.caseLinks} aria-label="比較条件の切替">
            {/* _topはサイト内SPA遷移の捕捉対象外。条件切替は必ずdocumentを再読み込みする。 */}
            {([["A", "共通対照"], ["B", "メニュー"], ["C", "inert"], ["D", "GAなし"], ["E", "直接起動"]] as const).map(([id, label]) => (
              <a key={id} href={`?scroll-debug=1&scroll-case=${id}`} target="_top" aria-current={comparison?.caseId === id ? "page" : undefined}>{id} {label}</a>
            ))}
          </nav>
          {comparison?.directStart && <nav className={style.caseLinks} aria-label="描画構成の比較">
            <a href="?scroll-debug=1&scroll-case=E&scroll-isolation=full" target="_top" aria-current={comparison.isolation === "full" ? "page" : undefined}>全体版</a>
            <a href="?scroll-debug=1&scroll-case=E&scroll-isolation=minimal" target="_top" aria-current={comparison.isolation === "minimal" ? "page" : undefined}>最小版</a>
          </nav>}
          <p>最初のスクロールから6秒間計測します。「待ち」は更新・DOM処理等を含み、readyは設定後の通知待ちです。描画完了は示しません。</p>
          <p>Slackには短い診断サマリーを貼ってください。</p>
          <div className={style.actions}>
            <button type="button" onClick={capture}>再記録</button>
            <button type="button" className={style.primary} onClick={() => copy("summary")}>
              {copyState === "copied" && copyTarget === "summary" ? "サマリーをコピー済み" : "診断サマリーをコピー"}
            </button>
          </div>
          <textarea ref={summaryRef} id="scroll-diagnostic-summary" aria-label="診断サマリー" readOnly value={summary} rows={8} />
          <p role="status">{copyState === "copied" ? `${copyTarget === "summary" ? "診断サマリー" : "詳細ログ"}をコピーしました。` : copyState === "failed"
            ? "自動コピーに失敗しました。選択された欄を長押ししてコピーしてください。"
            : "コピーできない場合はサマリー欄を選択してコピーできます。"}</p>
          <details className={style.details}>
            <summary>詳細ログ（JSON）</summary>
            <button type="button" onClick={() => copy("details")}>
              {copyState === "copied" && copyTarget === "details" ? "詳細ログをコピー済み" : "詳細ログをコピー"}
            </button>
            <textarea id="scroll-diagnostic-log" aria-label="診断ログ" readOnly value={text} rows={8} />
          </details>
        </>}
      </section>
    </aside>
  )
}
