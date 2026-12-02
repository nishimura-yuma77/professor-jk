"use client"

import { useEffect, useState } from "react"

const SHOW_AT = 64
const HIDE_AT = 16

export default function useHeaderScrollVisibility(enabled: boolean, isMenuOpen: boolean) {
  const [isPastTop, setIsPastTop] = useState(false)

  useEffect(() => {
    if (!enabled || isMenuOpen) return

    const updateVisibility = () => {
      // メニューやページ遷移のスクロールロック中は、仮のscrollYを使わない。
      if (document.body.style.position === "fixed") return

      setIsPastTop((current) => {
        if (window.scrollY >= SHOW_AT) return true
        if (window.scrollY <= HIDE_AT) return false
        return current
      })
    }

    const initialFrame = requestAnimationFrame(updateVisibility)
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
