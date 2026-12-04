"use client"

import { useEffect, useState } from "react"
import { isScrollDiagnosticsEnabled, readScrollDiagnostics, recordScrollDiagnostic, startScrollTimingProbe } from "@/lib/scrollDiagnostics"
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
    version: "scroll-diagnostics-v2",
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

  if (!available) return null
  const capture = () => { setReport(snapshot()); setCopyState("idle") }
  const text = report ? JSON.stringify(report, null, 2) : ""

  return (
    <aside className={style.diagnostics} aria-label="スクロール診断" data-scroll-diagnostic-panel>
      <button type="button" aria-expanded={report !== null} aria-controls="scroll-diagnostic-report" onClick={report ? () => setReport(null) : capture}>
        {report ? "診断を閉じる" : "スクロール診断を記録"}
      </button>
      <section id="scroll-diagnostic-report" hidden={!report}>
        {report && <>
          <h2>スクロール診断 v2</h2>
          <p>最初のスクロールから6秒間、タイマーと描画フレームの間隔を計測します。数値は計算上の状態で、描画完了は示しません。</p>
          <dl>
            <dt>スクロール位置</dt><dd>{Math.round(report.scroll.y)}px / body固定: {String(report.body.position === "fixed")}</dd>
            <dt>ヘッダー</dt><dd>表示要求: {report.header.visible ?? "なし"} / 不透明度: {report.header.visual?.opacity ?? "対象なし"}</dd>
            <dt>WORKS</dt><dd>見出し: {report.works.title || "未開始"} / 不透明度: {report.works.visual?.opacity ?? "対象なし"}</dd>
            <dt>イベント記録</dt><dd>{report.entries.length}件 / 古い記録の省略: {report.droppedEntries}件</dd>
          </dl>
          <div className={style.actions}>
            <button type="button" onClick={capture}>再記録</button>
            <button type="button" onClick={async () => {
              try { await navigator.clipboard.writeText(text); setCopyState("copied") }
              catch {
                setCopyState("failed")
                const field = document.querySelector<HTMLTextAreaElement>("#scroll-diagnostic-log")
                field?.focus()
                field?.select()
              }
            }}>{copyState === "copied" ? "コピー済み" : "結果をコピー"}</button>
          </div>
          <textarea id="scroll-diagnostic-log" aria-label="診断ログ" readOnly value={text} rows={8} />
          <p role="status">{copyState === "copied" ? "診断ログをコピーしました。" : copyState === "failed"
            ? "自動コピーに失敗しました。選択されたログを長押ししてコピーしてください。"
            : "コピーできない場合はログ欄を選択してコピーできます。"}</p>
        </>}
      </section>
    </aside>
  )
}
