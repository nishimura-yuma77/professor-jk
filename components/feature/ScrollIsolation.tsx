"use client"

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import useScrollComparison from "@/hooks/useScrollComparison"
import { geometryDelta, retainedRegions, writeScrollIsolation, type IsolationGeometry, type IsolationMode } from "@/lib/scrollIsolation"
import { recordScrollDiagnostic } from "@/lib/scrollDiagnostics"
import style from "@/styles/feature/ScrollIsolation.module.scss"

const IsolationContext = createContext<{ mode: IsolationMode; geometry: IsolationGeometry | null }>({ mode: "off", geometry: null })

function measureGeometry(): IsolationGeometry {
  const content = document.querySelector<HTMLElement>('[data-scroll-diagnostic="works"]')
  const works = content?.closest("section")?.parentElement
  const main = works?.closest("main")
  const hero = works?.previousElementSibling
  const lower = works?.nextElementSibling
  const footer = main?.nextElementSibling
  if (!content || !works || !main || !hero || !lower || !footer) throw new Error("Comparison geometry targets missing")
  const workBounds = works.getBoundingClientRect(), contentBounds = content.getBoundingClientRect()
  return { width: window.innerWidth, height: window.innerHeight, scrollY: window.scrollY,
    documentHeight: document.documentElement.scrollHeight,
    worksTop: workBounds.top + window.scrollY, worksHeight: workBounds.height,
    contentTop: contentBounds.top + window.scrollY, contentWidth: contentBounds.width,
    heroHeight: hero.getBoundingClientRect().height,
    lowerHeight: main.getBoundingClientRect().bottom - lower.getBoundingClientRect().top,
    footerHeight: footer.getBoundingClientRect().height }
}

export function ScrollIsolationProvider({ children }: { children: ReactNode }) {
  const { isolation: mode } = useScrollComparison()
  const [geometry, setGeometry] = useState<IsolationGeometry | null>(null)
  const [status, setStatus] = useState<"preparing" | "ready" | "mismatch" | "error">("preparing")
  const invalid = useRef(false)
  const ready = useRef(false)
  const context = useMemo(() => ({ mode, geometry }), [mode, geometry])

  useEffect(() => {
    if (mode === "off") { writeScrollIsolation({ mode, status: "idle" }); return }
    let active = true, scheduled = false
    let timer: number | undefined
    invalid.current = false
    ready.current = false
    const viewport = { width: window.innerWidth, height: window.innerHeight }
    writeScrollIsolation({ mode, status: "preparing" })
    const hero = document.querySelector('[data-scroll-diagnostic="works"]')?.closest("section")?.parentElement?.previousElementSibling
    const phase = hero?.querySelector<HTMLElement>("[data-phase]")
    const fail = (error: unknown) => {
      if (!active || invalid.current) return
      invalid.current = true
      if (timer !== undefined) window.clearTimeout(timer)
      writeScrollIsolation({ mode, status: "error", error: String(error) })
      setStatus("error")
    }
    const onScroll = (event: Event) => {
      if (!ready.current && (event.target === document || event.target === window)) {
        fail(new Error("Scrolled before preparation completed; reload from the top"))
      }
    }
    const onResize = () => {
      if (innerWidth !== viewport.width || innerHeight !== viewport.height) {
        fail(new Error("Viewport changed; comparison invalid until reload"))
      }
    }
    document.addEventListener("scroll", onScroll, { capture: true, passive: true })
    window.addEventListener("resize", onResize)
    const prepare = () => {
      if (!active || invalid.current || scheduled || phase?.dataset.phase !== "completed") return
      scheduled = true
      // 両版とも全体版の登場演出・リソースを落ち着かせてから同じ位置で計測準備する。
      void Promise.all([document.fonts.ready,
        ...[...document.querySelectorAll<HTMLImageElement>('img[loading="eager"]')].map((image) => image.decode().catch(() => {}))])
        .then(() => {
          if (!active || invalid.current) return
          timer = window.setTimeout(() => {
            if (!active || invalid.current) return
            try {
              const measured = measureGeometry()
              if (measured.scrollY !== 0) throw new Error("Preparation requires scrollY=0; reload from the top")
              setGeometry(measured)
            } catch (error) { fail(error) }
          }, 900)
        }, fail)
    }
    const observer = new MutationObserver(prepare)
    if (phase) { observer.observe(phase, { attributes: true, attributeFilter: ["data-phase"] }); prepare() }
    else queueMicrotask(() => fail(new Error("Hero phase target missing")))
    return () => {
      active = false
      observer.disconnect()
      document.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", onResize)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [mode])

  useLayoutEffect(() => {
    if (!geometry || mode === "off" || invalid.current) return
    const main = document.querySelector('[data-scroll-diagnostic="works"]')?.closest("main")
    if (!main) return
    main.dataset.scrollIsolationBackground = retainedRegions(mode).decoration ? "on" : "off"
    const content = main.querySelector<HTMLElement>('[data-scroll-diagnostic="works"]')
    const header = document.querySelector<HTMLElement>("header[data-visible]")
    if (["plain", "paint-lite", "no-filter", "no-svg", "no-background", "no-clip", "no-effects", "no-animation", "full-no-filter", "full-paint-lite"].includes(mode)) {
      const targetMode = mode === "full-no-filter" ? "no-filter" : mode === "full-paint-lite" ? "paint-lite" : mode
      if (content) content.dataset.scrollIsolationPlain = targetMode
      if (header) header.dataset.scrollIsolationPlain = targetMode
    }
    const frame = requestAnimationFrame(() => {
      if (invalid.current) return
      try {
        const after = measureGeometry()
        const maxDelta = geometryDelta(geometry, after)
        const next = maxDelta <= 1 ? "ready" : "mismatch"
        ready.current = next === "ready"
        writeScrollIsolation({ mode, status: next, before: geometry, after, maxDelta })
        recordScrollDiagnostic("isolation", "prepared", { mode, maxDelta })
        setStatus(next)
      } catch (error) {
        writeScrollIsolation({ mode, status: "error", before: geometry, error: String(error) })
        setStatus("error")
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      delete main.dataset.scrollIsolationBackground
      if (content) delete content.dataset.scrollIsolationPlain
      if (header) delete header.dataset.scrollIsolationPlain
    }
  }, [geometry, mode])

  return <IsolationContext value={context}>
    {children}
    {mode !== "off" && <div className={style.status} role="status" data-scroll-isolation-status={status} data-scroll-isolation-mode={mode}>
      描画比較：{status === "ready" ? "準備完了（位置一致）" : status === "preparing" ? "準備中・まだスクロールしないでください" : status === "mismatch" ? "位置不一致・比較不可" : "比較無効・トップから再読み込み"}
    </div>}
  </IsolationContext>
}

export function ScrollIsolationRegion({ name, children }: { name: "hero" | "lower" | "footer" | "decoration"; children: ReactNode }) {
  const { mode, geometry } = useContext(IsolationContext)
  if (!geometry || retainedRegions(mode)[name]) return children
  if (name === "decoration") return null
  const height = geometry[`${name}Height`]
  return <div aria-hidden="true" data-scroll-isolation-spacer={name} style={{ height, flexShrink: 0, background: "var(--color-background)" }} />
}
