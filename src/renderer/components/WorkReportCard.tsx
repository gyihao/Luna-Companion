// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react'
import type { WorkReport } from '../../shared/types'

export function WorkReportCard({ revision }: { revision?: number }) {
  const [open, setOpen] = useState(false)
  const [report, setReport] = useState<WorkReport | null>()
  const sequence = useRef(0)
  const load = (preview = false) => {
    const id = ++sequence.current
    setReport(undefined)
    void window.luna.getWorkReport(preview).then(value => {
      if (id === sequence.current) setReport(value)
    }, () => { if (id === sequence.current) setReport(null) })
  }
  useEffect(() => {
    if (!open) { setReport(undefined); return }
    load()
    const detach = window.luna.onSettingsChanged(() => load())
    const hide = () => { sequence.current++; setReport(value => value && { ...value, preview: undefined }) }
    window.addEventListener('blur', hide)
    return () => { sequence.current++; detach(); window.removeEventListener('blur', hide) }
  }, [open, revision])
  useEffect(() => {
    if (!report?.preview) return
    const timer = window.setTimeout(() => load(), 15_000)
    return () => window.clearTimeout(timer)
  }, [report])

  return <div className="luna-status-section">
    <button type="button" className="luna-pill-option" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? '收起工作点评诊断' : '工作点评诊断'} {open ? '▴' : '▾'}
    </button>
    {open && <div className="luna-status-card-box" style={{ lineHeight: 1.7, overflowWrap: 'anywhere' }}>
      {report ? <>
        <div>本次运行 · 事件 {report.received}　尝试 {report.attempted}　生成 {report.generated}　显示 {report.displayed}</div>
        <div>状态卡打开时暂停新点评。收起后，30 秒内仍有效的工作事件可继续。</div>
        <div>{report.trigger} · {report.reason}</div>
        <div>{report.model || '跟随工作模型'}{report.latencyMs !== undefined && ' · ' + (report.latencyMs / 1000).toFixed(1) + ' 秒'}</div>
        {report.coverage && <div>本次请求 · {report.coverage}</div>}
        {report.preview && <div style={{ marginTop: 5 }}>
          <strong>本机当前摘要 · 15 秒后收起</strong>
          <div>目标　{report.preview.goal || '无可用摘要'}</div>
          <div>进展　{report.preview.step || '无可用摘要'}</div>
        </div>}
        <button type="button" className="luna-pill-option" onClick={() => load(!report.preview)}>
          {report.preview ? '隐藏摘要' : '查看 Codex 摘要'}
        </button>
      </> : report === null ? '暂时无法读取诊断' : '读取中…'}
    </div>}
  </div>
}
