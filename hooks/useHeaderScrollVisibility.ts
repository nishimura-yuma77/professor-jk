"use client"

import { useEffect, useRef, useState } from "react"
import { recordScrollDiagnostic } from "@/lib/scrollDiagnostics"
import { getScrollComparison } from "@/lib/scrollComparison"

const SHOW_AT = 64
const HIDE_AT = 16

export default function useHeaderScrollVisibility(enabled: boolean, isMenuOpen: boolean) {
  const [isPastTop, setIsPastTop] = useState(false)
  const lastVisibilityRef = useRef(false)

  useEffect(() => {
    if (!enabled || isMenuOpen) return

    const updateVisibility = (event?: Event) => {
      if (getScrollComparison().directStart) return
      recordScrollDiagnostic("header-scroll", event?.type ?? "initial-frame", {
        windowY: window.scrollY, bodyFixed: document.body.style.position === "fixed", previous: lastVisibilityRef.current,
      })
      // メニューやページ遷移のスクロールロック中は、仮のscrollYを使わない。
      if (document.body.style.position === "fixed") return

      const next = window.scrollY >= SHOW_AT
        ? true
        : window.scrollY <= HIDE_AT ? false : lastVisibilityRef.current
      // 閾値を越えた時だけReactを更新し、全scrollイベントを更新キューへ積まない。
      if (next !== lastVisibilityRef.current) {
        recordScrollDiagnostic("header-scroll", "visibility-change", { next, windowY: window.scrollY, trigger: event?.type ?? "initial-frame" })
        lastVisibilityRef.current = next
        setIsPastTop(next)
      }
    }

    const initialFrame = requestAnimationFrame(() => updateVisibility())
    window.addEventListener("scroll", updateVisibility, { passive: true })
    window.addEventListener("pageshow", updateVisibility)

    return () => {
      cancelAnimationFrame(initialFrame)
      window.removeEventListener("scroll", updateVisibility)
      window.removeEventListener("pageshow", updateVisibility)
    }
  }, [enabled, isMenuOpen])

  return !enabled || isMenuOpen || isPastTop
}
