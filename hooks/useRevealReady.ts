"use client"

import { useEffect, useState } from "react"

export default function useRevealReady(requested: boolean, exitDuration = 0) {
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    let secondFrame = 0
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    // 透明な初期状態の描画機会を挟んでから、フェードを開始する。
    const firstFrame = requestAnimationFrame(() => {
      if (requested) {
        secondFrame = requestAnimationFrame(() => setIsReady(true))
      } else {
        // 退出途中の反転では、準備状態へ戻さず現在の透明度から引き返す。
        resetTimer = setTimeout(() => setIsReady(false), exitDuration)
      }
    })

    return () => {
      cancelAnimationFrame(firstFrame)
      cancelAnimationFrame(secondFrame)
      clearTimeout(resetTimer)
    }
  }, [requested, exitDuration])

  return requested && isReady
}
