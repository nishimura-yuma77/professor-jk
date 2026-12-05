// Optional analysis dependencies: PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs
// PREVIEW_USERNAME/PREVIEW_PASSWORD are supplied by the caller, never written to artifacts.
import fs from "node:fs/promises"
import path from "node:path"
import assert from "node:assert/strict"
import sharp from "sharp"

const { webkit } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const base = process.env.PREVIEW_URL || "https://jkdv1.net/professor-jk"
const output = process.env.FRAME_OUTPUT || "/tmp/opencode/jk-frame-study"
const username = process.env.PREVIEW_USERNAME, password = process.env.PREVIEW_PASSWORD
assert(username && password, "PREVIEW_USERNAME/PREVIEW_PASSWORD required")
await fs.mkdir(output, { recursive: true })

const median = values => { const sorted = values.slice().sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] }
const luma = (raw, x, y) => { const i = (y * 390 + x) * 3; return raw[i] * .2126 + raw[i + 1] * .7152 + raw[i + 2] * .0722 }
function maskFor(raw, rect) {
  const mask = []
  for (let y = Math.max(1, Math.ceil(rect.y)); y < Math.min(739, Math.floor(rect.y + rect.height)); y++) {
    for (let x = Math.max(3, Math.ceil(rect.x)); x < Math.min(389, Math.floor(rect.x + rect.width)); x++) {
      const gradient = luma(raw, x, y) - luma(raw, x - 2, y)
      if (Math.abs(gradient) >= 30) mask.push({ x, y, gradient })
    }
  }
  assert(mask.length >= 30, "reference must contain identifiable glyph edges")
  return mask
}
function match(raw, mask, offset, shifts) {
  let best = { score: 0, cosine: 0 }
  for (const shift of shifts) {
    let dot = 0, refEnergy = 0, imageEnergy = 0, count = 0
    for (const point of mask) {
      const y = Math.round(point.y + offset + shift)
      if (y < 0 || y >= 740) continue
      const value = luma(raw, point.x, y) - luma(raw, point.x - 2, y)
      dot += value * point.gradient; refEnergy += point.gradient ** 2; imageEnergy += value ** 2; count++
    }
    if (count < mask.length * .6 || imageEnergy === 0) continue
    const score = dot / refEnergy, cosine = dot / Math.sqrt(refEnergy * imageEnergy)
    if (cosine >= .65 && score > best.score) best = { score, cosine }
  }
  return best
}
function markerY(raw) {
  for (let y = 0; y < 724; y++) {
    let correct = 0
    for (let part = 0; part < 4; part++) {
      const i = ((y + part * 4 + 2) * 390 + 4) * 3
      const [r, g, b] = raw.subarray(i, i + 3)
      if (b > 140 && (part % 2 === 0 ? g > r + 70 : r > g + 70)) correct++
    }
    if (correct === 4) return y
  }
  return null
}
async function rawFrame(buffer) { return sharp(buffer).resize(390, 740).removeAlpha().raw().toBuffer() }

let browser = await webkit.launch()
const results = []
const orders = process.env.FRAME_QUICK ? [["full", true], ["minimal", true]] : [
  ["full", false], ["minimal", false], ["full", true], ["minimal", true],
  ["minimal", true], ["full", true], ["minimal", false], ["full", false],
  ["full", true], ["minimal", false], ["minimal", true], ["full", false],
]
if (process.env.FRAME_MODES) {
  orders.splice(0, orders.length, ...process.env.FRAME_MODES.split(",").map(mode => [mode, !process.env.FRAME_CONTROL]))
}
try {
  for (let run = 0; run < orders.length; run++) {
    if (process.env.FRAME_FRESH_BROWSER && run > 0) { await browser.close(); browser = await webkit.launch() }
    const [mode, recording] = orders[run]
    const id = `${String(run + 1).padStart(2, "0")}-${mode}-${recording ? "recorded" : "control"}`
    const context = await browser.newContext({ viewport: { width: 390, height: 740 }, deviceScaleFactor: 1, httpCredentials: { username, password } })
    const page = await context.newPage()
    await page.route(base + "/**", route => route.continue({ headers: { ...route.request().headers(), authorization: "Basic " + Buffer.from(username + ":" + password).toString("base64") } }))
    const frames = [], errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(`${base}/?scroll-debug=1&scroll-case=E&scroll-isolation=${mode}`)
    await page.waitForSelector('[data-scroll-isolation-status="ready"]', { timeout: 60000 })
    await page.evaluate(async () => { await document.fonts.ready })
    await page.waitForTimeout(900)
    const geometry = await page.evaluate(() => {
      const content = document.querySelector('[data-scroll-diagnostic="works"]'), root = content.closest("section").parentElement
      const bounds = content.getBoundingClientRect(), css = getComputedStyle(content)
      const translateY = css.transform === "none" ? 0 : new DOMMatrixReadOnly(css.transform).m42
      const marker = document.createElement("div")
      marker.id = "frame-scroll-marker"; marker.setAttribute("aria-hidden", "true")
      marker.style.cssText = `position:absolute;left:0;top:${root.getBoundingClientRect().top + scrollY}px;width:8px;height:16px;z-index:2147483640;pointer-events:none;background:repeating-linear-gradient(to bottom,#0ff 0 4px,#f0f 4px 8px)`
      document.body.append(marker)
      const calibration = document.createElement("div"); calibration.id = "frame-calibration"
      calibration.style.cssText = "position:fixed;right:6px;top:10px;width:8px;height:8px;z-index:2147483640;background:#dc0000;pointer-events:none"
      document.body.append(calibration)
      return { contentDocTop: bounds.top + scrollY - translateY, worksDocTop: root.getBoundingClientRect().top + scrollY,
        documentHeight: document.documentElement.scrollHeight, width: innerWidth, height: innerHeight, timeOrigin: performance.timeOrigin }
    })
    assert.equal(geometry.width, 390); assert.equal(geometry.height, 740)
    if (recording) await page.screencast.start({ size: { width: 390, height: 740 }, quality: 90, fps: 60,
      onFrame: frame => { frames.push({ ...frame, receivedAt: Date.now() }) } })
    const calibration = []
    for (const [color, css] of [["red", "#dc0000"], ["green", "#00dc00"], ["blue", "#0000dc"]]) {
      calibration.push(await page.evaluate(({ color, css }) => {
        document.querySelector("#frame-calibration").style.background = css
        return { color, wall: Date.now(), perf: performance.now() }
      }, { color, css }))
      await page.waitForTimeout(180)
    }
    await page.evaluate(() => document.querySelector("#frame-calibration").remove())
    await page.waitForTimeout(900)
    const intendedScroll = Math.round(geometry.contentDocTop - 200)
    await page.mouse.move(389, 730)
    const inputWall = Date.now()
    await page.mouse.wheel(0, intendedScroll)
    await page.waitForTimeout(6600)
    const endWall = Date.now()
    if (recording) await page.screencast.stop()
    // 調査パネルの操作はフレーム記録終了後。ここでのstyle読取りや再描画をtrialに数えない。
    await page.getByRole("button", { name: "スクロール診断を記録" }).click()
    await page.getByText("詳細ログ（JSON）", { exact: true }).click()
    const report = JSON.parse(await page.getByRole("textbox", { name: "診断ログ" }).inputValue())
    const childAnimations = await page.locator('[data-scroll-diagnostic="works"]').evaluate(element => element.getAnimations({ subtree: true }).map(animation => ({
      name: animation.animationName, state: animation.playState, startedAt: animation.startTime, time: animation.currentTime, duration: animation.effect?.getTiming().duration,
    })))
    assert.equal(report.isolation.status, "ready"); assert(report.isolation.maxDelta <= 1)
    assert(Math.abs(report.scroll.y - intendedScroll) <= 1, "native wheel must reach the same scroll position")
    assert.equal(report.isolation.before.contentTop, report.isolation.after.contentTop)
    assert.equal(report.isolation.before.documentHeight, report.isolation.after.documentHeight)
    assert(report.timingProbe?.startedAt + geometry.timeOrigin >= inputWall - 50, "preparation must not trigger the measured first scroll")
    await fs.writeFile(path.join(output, `${id}-report.json`), JSON.stringify(report, null, 2))
    const header = report.revealAttempts.header, works = report.revealAttempts.works
    const trialTime = value => typeof value === "number" && value + geometry.timeOrigin <= endWall ? value + geometry.timeOrigin - inputWall : null
    const row = { id, mode, recording, browserMode: process.env.FRAME_FRESH_BROWSER ? "fresh" : "shared", geometry, intendedScroll, inputWall, endWall, childAnimations,
      headerRequest: trialTime(header?.apiRequestedAt), worksRequest: trialTime(works?.apiRequestedAt),
      headerReady: trialTime(header?.readyAt), worksReady: trialTime(works?.readyAt),
      maxRaf: report.timingProbe?.maxRafGapMs, maxTimer: report.timingProbe?.maxTimerGapMs, frameCount: frames.length,
      firstScrollFrame: null, firstWorksRegion: null, firstHeaderReadable: null, firstWorksReadable: null,
      firstFrameAfterHeaderReady: null, firstFrameAfterWorksReady: null, clockSpread: null }
    if (recording) {
      // 参照画像はtrial終了後に作る。参照のために完了姿勢を強制しても、先行するpaintの証拠にはしない。
      await page.getByRole("button", { name: "診断を閉じる" }).click()
      const referenceBoxes = await page.evaluate(() => {
        for (const selector of ['[data-scroll-diagnostic="header"]', '[data-scroll-diagnostic="works"]']) {
          const element = document.querySelector(selector)
          element.getAnimations().forEach(animation => { try { animation.finish() } catch {} })
          element.style.opacity = "1"; element.style.transform = "translateY(0)"; element.style.visibility = "visible"
        }
        const box = element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
        return { logo: box(document.querySelector('header a[aria-label="ホームへ戻る"]')),
          title: box(document.querySelector('[data-scroll-diagnostic="works"] h3')), scrollY }
      })
      const reference = await page.screenshot()
      const rawReference = await rawFrame(reference)
      const logoMask = maskFor(rawReference, referenceBoxes.logo), workMask = maskFor(rawReference, referenceBoxes.title)
      const decoded = []
      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i], raw = await rawFrame(frame.data)
        const p = (14 * 390 + 380) * 3
        const color = raw[p] > 150 && raw[p + 1] < 70 && raw[p + 2] < 70 ? "red"
          : raw[p + 1] > 150 && raw[p] < 70 && raw[p + 2] < 70 ? "green"
          : raw[p + 2] > 150 && raw[p] < 70 && raw[p + 1] < 70 ? "blue" : null
        decoded.push({ frame, raw, index: i, color })
      }
      const fresh = calibration.map(change => decoded.find(item => item.color === change.color && item.frame.receivedAt >= change.wall))
      assert(fresh.every(Boolean), "calibration colors must each appear in native frames")
      const offsets = fresh.map(item => item.frame.receivedAt - item.frame.timestamp)
      const correction = median(offsets)
      row.clockSpread = Math.max(...offsets) - Math.min(...offsets)
      row.clockCorrection = correction
      const samples = []
      for (const { frame, raw, index } of decoded) {
        const timestamp = frame.timestamp + correction
        const marker = markerY(raw)
        const scrollY = marker === null ? null : geometry.worksDocTop - marker
        const h = match(raw, logoMask, 0, Array.from({ length: 57 }, (_, i) => -i))
        const w = scrollY === null ? { score: 0, cosine: 0 } : match(raw, workMask, referenceBoxes.scrollY - scrollY, Array.from({ length: 13 }, (_, i) => i))
        const offset = scrollY === null ? null : referenceBoxes.scrollY - scrollY
        const worksRegionVisible = offset !== null && workMask.filter(point => point.y + offset >= 0 && point.y + offset < 740).length >= workMask.length * .6
        samples.push({ index, relativeMs: timestamp - inputWall, marker, scrollY, worksRegionVisible, headerScore: h.score, headerCosine: h.cosine, worksScore: w.score, worksCosine: w.cosine })
      }
      const inTrial = samples.filter(sample => sample.relativeMs >= 0 && sample.relativeMs <= endWall - inputWall)
      row.firstScrollFrame = inTrial.find(sample => sample.scrollY !== null && sample.scrollY > 1)?.relativeMs ?? null
      row.firstWorksRegion = inTrial.find(sample => sample.worksRegionVisible)?.relativeMs ?? null
      row.firstHeaderReadable = inTrial.find(sample => sample.headerScore >= .18)?.relativeMs ?? null
      row.firstWorksReadable = inTrial.find(sample => sample.worksScore >= .18)?.relativeMs ?? null
      row.firstFrameAfterHeaderReady = row.headerReady === null ? null : inTrial.find(sample => sample.relativeMs >= row.headerReady)?.relativeMs ?? null
      row.firstFrameAfterWorksReady = row.worksReady === null ? null : inTrial.find(sample => sample.relativeMs >= row.worksReady)?.relativeMs ?? null
      await fs.writeFile(path.join(output, `${id}-frames.json`), JSON.stringify({ calibration, correction, clockSpread: row.clockSpread, referenceBoxes, samples }, null, 2))
      const selected = [...new Set([inTrial[0]?.index, inTrial.find(s => s.scrollY > 1)?.index,
        inTrial.find(s => s.headerScore >= .18)?.index, inTrial.find(s => s.worksScore >= .18)?.index,
        ...inTrial.filter((_, index) => index % Math.max(1, Math.floor(inTrial.length / 8)) === 0).map(s => s.index), inTrial.at(-1)?.index].filter(index => index !== undefined))].sort((a, b) => a - b)
      const tiles = []
      for (let i = 0; i < selected.length; i++) {
        const sample = samples[selected[i]]
        const image = await sharp(frames[sample.index].data).resize(195, 370).extend({ bottom: 36, background: "#11100e" }).png().toBuffer()
        tiles.push({ input: image, left: (i % 4) * 195, top: Math.floor(i / 4) * 406 })
        tiles.push({ input: Buffer.from(`<svg width="195" height="36"><text x="4" y="13" fill="white" font-size="11">${Math.round(sample.relativeMs)}ms H=${sample.headerScore.toFixed(2)} W=${sample.worksScore.toFixed(2)}</text><text x="4" y="29" fill="white" font-size="11">scroll=${sample.scrollY ?? "?"}</text></svg>`), left: (i % 4) * 195, top: Math.floor(i / 4) * 406 + 370 })
      }
      await sharp({ create: { width: 780, height: Math.ceil(selected.length / 4) * 406, channels: 3, background: "#11100e" } }).composite(tiles).png().toFile(path.join(output, `${id}-contact.png`))
      await fs.writeFile(path.join(output, `${id}-reference.png`), reference)
    }
    assert.deepEqual(errors, [])
    results.push(row)
    await fs.writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2))
    console.log(JSON.stringify(row))
    await context.close()
  }
} finally { await browser.close() }
