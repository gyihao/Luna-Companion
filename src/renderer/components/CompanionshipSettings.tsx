// SPDX-License-Identifier: MPL-2.0
import { useState } from 'react'
import { AutonomySettings, type AutonomyProps } from './AutonomySettings'
import { Feather, Leaf, Flower2, Heart, SlidersHorizontal, Eye,
  PersonStanding, MousePointerClick, RotateCcw, ChevronDown } from 'lucide-react'
import { motionPreset } from '../../shared/guide'
import { companionModes, defaultCompanionship,
  type CompanionshipPreferences as Preferences, type CompanionMode, type Rhythm } from '../../shared/companionship'

const modes = { quiet: Feather, natural: Leaf, lively: Flower2, clingy: Heart, custom: SlidersHorizontal }
const rates = {
  expression: ['神态变化', Eye],
  action: ['完整动作', PersonStanding],
} as const

function Count({ name, unit, value, min = 0, max, change }: {
  name: string; unit: string; value: number; min?: number; max: number; change(value: number): void
}) {
  const [editing, edit] = useState<string>()
  return <><input type="number" min={min} max={max} step={1} className="company-count"
    aria-label={name} aria-description={unit} value={editing ?? value}
    onChange={e => {
      const { value, valueAsNumber: n } = e.currentTarget
      edit(value)
      if (Number.isInteger(n) && n >= min && n <= max) change(n)
    }}
    onBlur={e => {
      const n = e.currentTarget.valueAsNumber
      if (Number.isFinite(n)) change(Math.max(min, Math.min(max, Math.round(n))))
      edit(undefined)
    }} /><span>{unit}</span></>
}

// A logarithmic scale leaves room for second-level adjustment near the
// left edge. The number fields also accept exact values up to one day.
const position = (seconds: number) => Math.round(1000 * Math.log(seconds) / Math.log(86400))
function Range({ name, range, change }: { name: string; range: Rhythm; change(value: Rhythm): void }) {
  const lo = position(range.min), hi = position(range.max)
  const nameFor = (key: 'min' | 'max') => name + (key === 'min' ? '最短间隔' : '最长间隔')
  function set(key: 'min' | 'max', n: number) {
    change(key === 'min' ? { ...range, min: n, max: Math.max(n, range.max) }
      : { ...range, max: n, min: Math.min(n, range.min) })
  }
  return <>
    <div className="company-range">
      <i style={{ left: lo / 10 + '%', right: (1000 - hi) / 10 + '%' }} />
      {(['min', 'max'] as const).map(key =>
        <input key={key} type="range" min={0} max={1000} value={key === 'min' ? lo : hi}
          aria-label={nameFor(key)} aria-valuetext={range[key] + ' 秒'}
          onChange={e => set(key, Math.round(86400 ** (e.currentTarget.valueAsNumber / 1000)))} />)}
    </div>
    <div className="company-values">
      <Count name={nameFor('min')} unit="秒" value={range.min} min={1} max={86400} change={n => set('min', n)} />
      <span>～</span>
      <Count name={nameFor('max')} unit="秒" value={range.max} min={1} max={86400} change={n => set('max', n)} />
    </div>
  </>
}

export function CompanionshipSettings({ value = defaultCompanionship, onChange, onApplySceneRates, ...autonomy }: AutonomyProps & {
  value: Preferences
  onChange(next: Preferences): void
  onApplySceneRates?(rates: { expressionSeconds: number; actionSeconds: number }): void
}) {
  const [copied, setCopied] = useState(false)
  function update(patch: Partial<Preferences>) {
    onChange({ ...value, mode: 'custom', ...patch })
    setCopied(false)
  }
  const mean = (r: Rhythm) => r.chance ? Math.round((r.min + r.max) / 2) : 0
  const keys = Object.keys(rates) as (keyof typeof rates)[]
  return <section className="company-panel" aria-label="相处与节奏">
    <AutonomySettings {...autonomy} />
    <div className="company-tempo"><strong>陪伴节奏</strong><span className="luna-hint">只调整动作和邀请，搭话频率在「主动说话」单独设置。</span></div>
    <div className="company-modes" role="group" aria-label="陪伴节奏">
      {(Object.keys(modes) as CompanionMode[]).map(key => {
        const Icon = modes[key]
        return <button type="button" key={key} aria-pressed={value.mode === key}
          onClick={() => update(key === 'custom' ? {} : motionPreset(key))}>
          <Icon />{companionModes[key]}
        </button>
      })}
    </div>
    <details><summary>高级设置 · 动作间隔与配词 <ChevronDown /></summary>
    {keys.map(key => {
      const [name, Icon] = rates[key]
      return <div className="company-row" key={key}>
        <span><Icon />{name}</span>
        <Range name={name} range={value[key]} change={range => update({ [key]: range })} />
      </div>
    })}
    <div className="company-options">
      <label>动作配词<Count name="动作配词" unit="%" value={value.actionLineChance} max={100} change={actionLineChance=>update({actionLineChance})}/></label>
      <label>换姿配词<Count name="换姿配词" unit="%" value={value.postureChance} max={100} change={postureChance=>update({postureChance})}/></label>
    </div></details>
    <div className="company-row">
      <span><MousePointerClick />主动邀请互动</span>
      <button type="button" role="switch" aria-label="主动邀请互动" aria-checked={value.invitations}
        onClick={() => update({ invitations: !value.invitations })}><i /></button>
    </div>
    <details>
      <summary>触发概率与联动 <ChevronDown /></summary>
      <p>神态是笑眼、侧眸等细微变化，完整动作包括侧耳倾听、掩嘴笑等。间隔是两次尝试之间的秒数，填相同数字可固定间隔。忙时跳过。</p>
      <p>概率填 0 可关闭该项，填 100 表示有机会就触发。邀请可以直接回应，也可以不理会。</p>
      <div className="company-options">
        {keys.map(key => <label key={key}>{rates[key][0]}
          <Count name={rates[key][0] + '概率'} unit="%" value={value[key].chance} max={100}
            change={chance => update({ [key]: { ...value[key], chance } })} /></label>)}
        <label>邀请概率<Count name="邀请概率" unit="%" value={value.inviteChance} max={100}
          change={inviteChance => update({ inviteChance })} /></label>
      </div>
      {onApplySceneRates && <>
        <p>听歌、观影和游戏单独计时。可把神态和动作间隔的中间值同步到三种场景，保留各自开关。</p>
        <button type="button" onClick={() => {
          onApplySceneRates({ expressionSeconds: mean(value.expression), actionSeconds: mean(value.action) })
          setCopied(true)
        }}>{copied ? '已同步到娱乐陪伴' : '同步到娱乐陪伴'}</button>
      </>}
    </details>
    <p className="luna-hint">这里调整神态、动作和邀请。「主动说话」还可按场景自动放慢。</p>
    <button type="button" className="company-reset" onClick={() => update(motionPreset("natural"))}>
      <RotateCcw />恢复默认节奏
    </button>
  </section>
}
