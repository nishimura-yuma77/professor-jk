"use client"

import { useSyncExternalStore } from "react"
import { getScrollComparison, getServerScrollComparison } from "@/lib/scrollComparison"

const subscribe = () => () => {}

export default function useScrollComparison() {
  return useSyncExternalStore(subscribe, getScrollComparison, getServerScrollComparison)
}
