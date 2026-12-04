"use client"

import { useEffect, useSyncExternalStore } from "react"
import Script from "next/script"
import useScrollComparison from "@/hooks/useScrollComparison"
import { recordScrollDiagnostic } from "@/lib/scrollDiagnostics"

const subscribe = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false

export default function AnalyticsScripts({ measurementId }: { measurementId: string }) {
  const clientReady = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)
  const comparison = useScrollComparison()

  useEffect(() => {
    if (clientReady) recordScrollDiagnostic("analytics", "decision", { enabled: comparison.analyticsEnabled })
  }, [clientReady, comparison.analyticsEnabled])

  // SSR/初回hydrationは全条件で同じ。Dでは外部Scriptも初期化Scriptも一度も挿入しない。
  if (!clientReady || !comparison.analyticsEnabled) return null
  return <>
    <Script
      src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
      strategy="afterInteractive"
      onLoad={() => recordScrollDiagnostic("analytics", "loaded")}
      onError={() => recordScrollDiagnostic("analytics", "error")}
    />
    <Script id="google-analytics" strategy="afterInteractive">
      {`
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        gtag('js', new Date());
        gtag('config', ${JSON.stringify(measurementId)});
      `}
    </Script>
  </>
}
