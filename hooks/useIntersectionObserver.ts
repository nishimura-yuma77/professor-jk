import { useEffect, useRef, useState } from "react";
import { recordScrollDiagnostic } from "@/lib/scrollDiagnostics"

type UseIntersectionObserverProps<T extends HTMLElement> = {
  threshold?: number
  once?: boolean
  diagnosticLabel?: string
  onEnter?: (element: T) => void
}
export default function useIntersectionObserver<T extends HTMLElement>({
  threshold = 0.3,
  once = false,
  diagnosticLabel,
  onEnter,
}: UseIntersectionObserverProps<T>) {
  const ref = useRef<T>(null)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (diagnosticLabel) recordScrollDiagnostic(diagnosticLabel, "observer-attached", { threshold })
    const observer = new IntersectionObserver(([entry])=> {
      if (diagnosticLabel) recordScrollDiagnostic(diagnosticLabel, "intersection", {
        observedAt: Math.round(entry.time), intersecting: entry.isIntersecting, ratio: entry.intersectionRatio,
        top: entry.boundingClientRect.top, bottom: entry.boundingClientRect.bottom,
        rootTop: entry.rootBounds?.top, rootBottom: entry.rootBounds?.bottom,
      })
      if (entry.isIntersecting) {
        onEnter?.(element)
        setIsVisible(true)
        if (once) {
          observer.disconnect()
        }
      } else {
        setIsVisible(false)
      }
    }, {threshold})
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [once, threshold, diagnosticLabel, onEnter])

  return {
    ref,
    isVisible
  }
}
