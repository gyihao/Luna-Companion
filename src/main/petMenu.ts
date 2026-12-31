// SPDX-License-Identifier: MPL-2.0
import type { MenuItemConstructorOptions as Item } from 'electron'
import type { Framing, LunaSettings, Posture } from '../shared/types'
import { performances } from '../shared/pet-actions'
import { furnitureAction, furnitureNames, moments } from '../shared/furniture'
import { activeScale, scalePresets, standardHeight } from '../shared/stage'

type Appearance = LunaSettings['appearance']

// The quick panel shares the native menu's callbacks. Ignore arbitrary
// IPC values, including native-only actions such as hide and quit.
export function petShortcut(choice: unknown, busy: boolean, act: (id: string) => void,
  update: (patch: Partial<Appearance>) => void, select: (scene?: 'music' | 'video') => void,
  wear: (headphones: 'auto' | 'always' | 'off') => void) {
  if (typeof choice !== 'string') return
  if (furnitureAction(choice)) { if (!busy) act(choice); return }
  if (choice.startsWith('reaction:') && Object.hasOwn(performances, choice.slice('reaction:'.length))) {
    act(choice)
    return
  }
  switch (choice) {
    case 'tea': case 'stretch': case 'sleepy': if (!busy) act(choice); break
    case 'blink': case 'shy': case 'smile':
    case 'usage': case 'hide-hour': case 'toggle-lines': case 'toggle-ai':
    case 'journal': case 'toggle-quiet':
    case 'talk': case 'chat': case 'settings': case 'schedule': act(choice); break
    case 'asahi:off': update({ asahiMode: 'off', asahiEnabled: false }); break
    case 'asahi:smart':
    case 'asahi:work':
    case 'asahi:always': update({ asahiMode: 'smart', asahiEnabled: true }); break
    case 'headset:auto': wear('auto'); break
    case 'headset:always': wear('always'); break
    case 'headset:off': wear('off'); break
    case 'music': case 'video': select(choice); break
    case 'auto': select(); break
    case 'close': update({ framing: 'close' }); break
    case 'stand': case 'sit': case 'cross': update({ framing: 'full', posture: choice })
  }
}

interface MenuExtras { settings: LunaSettings }

// Offer only operations which work without an animation director.
export function fallbackMenu(act: (id: string) => void, settings: LunaSettings): Item[] {
  const item = (label: string, id: string): Item => ({ label, click: () => act(id) })
  return [
    item('打开或收起对话', 'chat'), item('露娜的手账', 'journal'),
    item('用量与预算', 'budget'), item('偏好设置', 'settings'),
    ...(settings.watchers.scheduleEnabled ? [item('轻量日程', 'schedule')] : []),
    { label: '安静陪伴（免打扰）', type: 'checkbox', checked: !!settings.watchers.quietMode,
      click: () => act('toggle-quiet') },
    { type: 'separator' }, item('暂时收起到托盘', 'hide'), item('退出露娜桌宠', 'quit'),
  ]
}

export function petMenu(appearance: Appearance, busy: boolean, act: (id:string) => void,
  update: (patch: Partial<Appearance>) => void, extras?: MenuExtras): Item[] {
  const local = (id: string, label: string, enabled = true): Item =>
    ({ label, enabled, click: () => { if (enabled) act(id) } })
  const full = appearance.framing === 'full'
  const speech: Item[] = [
    { label: '主动说话（本地与 AI）', type: 'checkbox', checked: appearance.motionLines !== false,
      click: () => act('toggle-lines') },
  ]
  if (extras) {
    const { activeProvider, remarks } = extras.settings
    const offline = activeProvider === 'offline'
    speech.push({
      label: offline ? 'AI 吐槽（当前离线）' : 'AI 吐槽（可能消耗额度）',
      type: 'checkbox', enabled: !offline, checked: remarks.online, click: () => act('toggle-ai'),
    }, local('usage', '今日 API 用量'))
  }
  const level = (activity: Appearance['activity'], label: string): Item => ({
    label, type: 'radio', checked: activity === (appearance.activity ?? 'natural'), click: () => update({activity}),
  })
  const framing = (value: Framing, label: string): Item => ({
    label, type: 'radio', checked: value === (appearance.framing ?? 'close'),
    click: () => update({framing: value}),
  })
  const posture = (value: Posture, label: string): Item => ({
    label, type: full ? 'radio' : 'normal',
    checked: full && value === (appearance.posture ?? 'stand'),
    click: () => update({framing: 'full', posture: value}),
  })
  const nominal = standardHeight(appearance.framing)
  const height = (scale: number, name: string): Item => ({
    label: name + ' · ' + Math.round(scale * nominal), type: 'checkbox',
    checked: Math.round(activeScale(appearance) * nominal) === Math.round(scale * nominal),
    click: () => update(full ? {fullScale: scale} : {petScale: scale}),
  })
  const asahiMode = appearance.asahiMode === 'off' || appearance.asahiEnabled === false ? 'off' : 'smart'
  return [
    local('chat', '打开或收起对话'),
    local('talk', extras?.settings.remarks.online ? '说句话（优先 AI，可能消耗额度）' : '说句话', appearance.motionLines !== false),
    local('journal', '露娜的手账'),
    { label: '神情与互动', submenu: [
      local('pat', '摸摸头'), local('poke', '轻点脸颊'), local('blink', '眨眼'),
      local('shy', '微恼（轻神态）'), local('smile', '浅笑（轻神态）'), local('sleepy', '小憩（轻神态）', !busy),
      local('stretch', '轻舒肩', !busy),
      local('tea', '红茶小歇', !busy),
      ...(full && extras ? [{ label: '座位与生活', submenu:
        Object.entries({ ...furnitureNames, ...moments }).map(([id, label]) =>
          local('life:' + id, label, !busy)) }] : []),
      { type: 'separator' },
      ...Object.entries(performances).map(([key, label], i) => local('reaction:' + key, '0' + (i + 1) + ' ' + label)),
    ] },
    ...speech,
    { label: '安静陪伴（免打扰）', type: 'checkbox', checked: extras?.settings.watchers.quietMode === true,
      click: () => act('toggle-quiet') },
    { label: '朝日小助手', submenu: [
      { label: '智能（推荐）', type: 'radio', checked: asahiMode === 'smart',
        click: () => update({ asahiMode: 'smart', asahiEnabled: true }) },
      { label: '关闭', type: 'radio', checked: asahiMode === 'off',
        click: () => update({ asahiMode: 'off', asahiEnabled: false }) },
    ] },
    { label: '樱屋敷轻特效', submenu: [
      { label: '表情动作联动特效', type: 'checkbox', checked: appearance.reactionEffects !== false,
        click: item => update({ reactionEffects: item.checked }) },
      { type: 'separator' },
      { label: '常驻樱花飘落', type: 'checkbox', checked: appearance.sakuraPetals === true,
        click: item => update({ sakuraPetals: item.checked }) },
      { label: '常驻柔和微光', type: 'checkbox', checked: appearance.softShimmer === true,
        click: item => update({ softShimmer: item.checked }) },
    ] },
    { label: '活跃度', submenu: [level('quiet', '安静'), level('natural', '自然'), level('lively', '活泼')] },
    { label: '构图', submenu: [framing('close', '膝上近景'), framing('full', '全身')] },
    { label: '姿势', submenu: [
      posture('stand', '站姿'), posture('sit', '坐姿'), posture('cross', '交叠腿'),
      { type: 'separator' },
      { label: '自动轻舒肩', type: 'checkbox', checked: appearance.autoStretch === true,
        click: item => update({ autoStretch: item.checked }) },
      { label: '自动红茶小歇', type: 'checkbox', checked: appearance.autoTea === true,
        click: item => update({ autoTea: item.checked }) },
    ] },
    { label: '画框高度', submenu: scalePresets(appearance.framing).map(item => height(item.scale, item.label)) },
    { label: '窗口置顶', type: 'checkbox', checked: appearance.alwaysOnTop,
      click: item => update({alwaysOnTop: item.checked}) },
    { type: 'separator' },
    local('settings', '偏好设置'),
    local('hide-hour', '隐藏 1 小时'),
    local('hide', '暂时收起到托盘'),
    local('quit', '退出樱小路露娜'),
  ]
}
