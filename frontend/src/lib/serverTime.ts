let sample: { time: number; received: number } | undefined

export function syncServerTime(value: unknown): void {
  if (typeof value !== "string") return
  const time = Date.parse(value)
  if (sample && time < sample.time + performance.now() - sample.received) return
  if (Number.isFinite(time)) sample = { time, received: performance.now() }
}

export function serverNow(): number {
  return sample ? sample.time + performance.now() - sample.received : Date.now()
}
