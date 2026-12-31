// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef } from 'react'
import type { RemarkScene, RemarkPreferences } from '../shared/remarks'

type Opportunity = {
  prefs: RemarkPreferences
  scene?: RemarkScene
  key: string
  blocked: () => boolean
  serial: () => number
  display: (scene: RemarkScene, text: string | null) => void
}

// Independent of the local line/gesture clock. Timers are opportunities,
// not a queue. Changes of work, title or configuration invalidate replies.
export function useActiveRemarks(options: Opportunity) {
  const live = useRef(options)
  live.current = options
  const { prefs, scene, key } = options
  useEffect(() => {
    if (!prefs || !scene) return
    const online = prefs.online && prefs.chance > 0 && (scene !== 'work' || prefs.work)
    if (!online && scene !== 'work') return
    const target = scene
    let disposed = false
    let timer: number
    function schedule(follow: boolean, starting = false) {
      const seconds = prefs.minSeconds + (follow ? 0 : Math.random() * (prefs.maxSeconds - prefs.minSeconds))
      timer = window.setTimeout(async () => {
        const before = live.current
        if (disposed || before.key !== key) return
        let again = false
        if (!before.blocked()) {
          const serial = before.serial()
          const text = online ? await window.luna.generateRemark(target).catch(() => null) : null
          const after = live.current
          if (disposed || after.key !== key) return
          if (after.serial() === serial && !after.blocked()) {
            after.display(target, text)
            again = !follow && Math.random() * 100 < prefs.follow
          }
        }
        if (!disposed) schedule(again)
      }, starting && target === 'work' ? (online ? 5800 : 1100) :
        Math.max(seconds, follow ? prefs.duration + 1 : 0) * 1000)
    }
    schedule(false, true)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [prefs, scene, key])
}
