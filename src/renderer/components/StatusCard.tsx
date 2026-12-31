// SPDX-License-Identifier: MPL-2.0
import { Fragment, useState } from 'react';
import { WorkReportCard } from './WorkReportCard';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import {
  type AgyUsageSummary,
  type LunaSettings,
  type PlatformStatusSnapshot,
  type ProviderKind,
  type WatcherEvent,
  type WindowMoveDelta,
} from '../../shared/types';
import { getAsahiUiAssets } from '../asahi-ui';
import { usePanelDrag } from './usePanelDrag';
import { quotaBand } from '../../shared/work-signals';
import type { FocusPreferences } from '../../shared/focus-timer';
import { FocusTimerCard } from './FocusTimerCard';
import { ScheduleCard } from './ScheduleCard';

function remainingLabel(text: string, fraction?: number) {
  const band = quotaBand(fraction);
  return band ? text + ' · ' + ({ ample: '充足', falling: '留意', low: '偏低', empty: '用尽' })[band] : text;
}

function StatusTaskHint({ id }: { id: string }) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');

  async function submit(clear: boolean) {
    if (pending || (!clear && !text.trim())) return;
    setPending(true);
    try {
      const accepted = await window.luna.shareTaskHint(clear ? '' : text.trim(), id);
      if (accepted) {
        setText('');
        setNotice(clear ? '已清除本轮简述。' : '已交给露娜，本轮最多暂存两分钟。');
      } else {
        setNotice('未能提交，请确认任务仍在进行并去掉路径或敏感内容。');
      }
    } catch {
      setNotice('暂时无法提交，请稍后重试。');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="luna-status-hint-row">
      <div className="luna-status-hint-controls">
        <input
          type="text"
          className="luna-input"
          aria-label="Antigravity 本轮简述"
          maxLength={96}
          autoComplete="off"
          spellCheck={false}
          disabled={pending}
          value={text}
          placeholder="Antigravity 本轮简述（选填）"
          onChange={(e) => { setText(e.currentTarget.value); setNotice(''); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit(false);
            }
          }}
        />
        <button
          type="button"
          className="luna-mini-link-btn"
          disabled={pending || !text.trim()}
          onClick={() => void submit(false)}
        >
          交给露娜
        </button>
        <button
          type="button"
          className="luna-mini-link-btn"
          disabled={pending}
          onClick={() => void submit(true)}
          title="清除本轮简述"
        >
          清除
        </button>
      </div>
      {notice && <span className="luna-status-hint-notice" role="status">{notice}</span>}
    </div>
  );
}

interface StatusCardProps {
  open: boolean;
  side: 'left' | 'right';
  standalone?: boolean;
  activeProvider: ProviderKind;
  platformStatus: PlatformStatusSnapshot | null;
  settings?: LunaSettings;
  focus?: FocusPreferences;
  scheduleEnabled?: boolean;
  motionState?: 'loading' | 'idle' | 'working' | 'ending' | 'fallback';
  recentEvents: WatcherEvent[];
  onSwitchProvider: (kind: ProviderKind) => void;
  onOpenSettings: () => void;
  onClose: () => void;
  onDragMove?: (delta: WindowMoveDelta) => void;
  onDragEnd?: () => void;
}

const PROVIDER_SHORT: Array<{ kind: ProviderKind; label: string }> = [
  { kind: 'offline', label: '离线陪伴' },
  { kind: 'gemini-api', label: 'Gemini' },
  { kind: 'agy-cli', label: 'Antigravity' },
  { kind: 'openai-compat', label: '兼容接口' },
];

export function StatusCard({
  open,
  side,
  standalone = false,
  activeProvider,
  platformStatus,
  settings,
  focus,
  scheduleEnabled,
  motionState,
  recentEvents,
  onSwitchProvider,
  onOpenSettings,
  onClose,
  onDragMove,
  onDragEnd,
}: StatusCardProps) {
  const [agyUsage, setAgyUsage] = useState<AgyUsageSummary | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const { dragging, dragHandlers } = usePanelDrag(open, onDragMove, onDragEnd);

  const refreshUsage = async () => {
    setLoadingUsage(true);
    try {
      const info = await window.luna.getAgyUsage();
      setAgyUsage(info);
    } catch {
      setAgyUsage({ available: false, summaryText: '查询失败，可手动刷新', updatedAt: Date.now() });
    } finally {
      setLoadingUsage(false);
    }
  };

  if (!open) return null;
  const Body = standalone && scheduleEnabled ? ScheduleCard : Fragment;

  const asahiFull = getAsahiUiAssets().full;
  const agyTasks = platformStatus?.antigravity.tasks?.filter(
    (t) => t.state === 'running' || t.state === 'waiting',
  );
  const activeAgyTaskId =
    settings?.watchers.antigravityEnabled &&
    settings.remarks?.readAntigravity === true &&
    platformStatus?.antigravity.connected &&
    platformStatus.antigravity.state === 'running' &&
    agyTasks?.length === 1 &&
    agyTasks[0].state === 'running'
      ? agyTasks[0].id
      : undefined;

  return (
    <section
      data-interactive="true"
      className={`luna-glass-panel luna-status-card side-${side} ${standalone ? 'is-standalone' : ''}`}
      aria-label="露娜状态面板"
    >
      <header
        className={`luna-panel-header compact ${onDragMove ? 'luna-modal-drag-handle' : ''} ${dragging ? 'is-dragging' : ''}`}
        title={onDragMove ? '按住标题栏可拖动状态窗口' : undefined}
        {...dragHandlers}
      >
        <div className="luna-panel-title-group">
          <Sparkles size={14} className="luna-accent-icon" />
          <span className="luna-panel-title">露娜状态概览</span>
        </div>
        <button type="button" className="luna-icon-btn" onClick={onClose} title="收起状态卡">
          <X size={14} />
        </button>
      </header>

      <div className="luna-status-body">
        <Body>
        <div className="luna-status-section is-work-overview">
          {asahiFull && (
            <img
              src={asahiFull}
              alt=""
              aria-hidden="true"
              className="luna-status-asahi"
              draggable={false}
            />
          )}
          <div className="luna-status-label">双平台实时进度</div>
          <div className="luna-platform-grid">
            <div className={`luna-platform-card state-${platformStatus?.antigravity.state ?? 'offline'}`}>
              <div className="luna-platform-top">
                <span className="luna-platform-dot" />
                <span className="luna-platform-name">Antigravity</span>
                <span className="luna-platform-badge">
                  {platformStatus?.antigravity.title ?? '等待同步'}
                </span>
              </div>
              <div className="luna-platform-detail" title={platformStatus?.antigravity.detail}>
                {platformStatus?.antigravity.detail ?? '启用桥接插件后实时联动'}
              </div>
            </div>

            <div className={`luna-platform-card state-${platformStatus?.codex.state ?? 'offline'}`}>
              <div className="luna-platform-top">
                <span className="luna-platform-dot" />
                <span className="luna-platform-name">Codex</span>
                <span className="luna-platform-badge">
                  {platformStatus?.codex.title ?? '未检测'}
                </span>
              </div>
              <div className="luna-platform-detail" title={platformStatus?.codex.detail}>
                {platformStatus?.codex.detail ?? '等待本地会话活动'}
              </div>
            </div>
          </div>
          {activeAgyTaskId && <StatusTaskHint key={activeAgyTaskId} id={activeAgyTaskId} />}
        </div>

        {standalone && <WorkReportCard revision={platformStatus?.revision} />}
        <div className="luna-status-section">
          <div className="luna-status-label">快速切换对话引擎</div>
          <span className="luna-hint">切换后，原有资料分享和后台 AI 暂停。可在「资料权限」核对并恢复。</span>
          <div className="luna-pill-grid">
            {PROVIDER_SHORT.map((item) => (
              <button
                key={item.kind}
                type="button"
                className={`luna-pill-option ${activeProvider === item.kind ? 'is-active' : ''}`}
                onClick={() => onSwitchProvider(item.kind)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="luna-status-section">
          <div className="luna-status-row">
            <span className="luna-status-label">Antigravity 额度 · agy CLI</span>
            <button
              type="button"
              className="luna-icon-btn subtle"
              onClick={refreshUsage}
              disabled={loadingUsage}
              title="刷新额度状态"
            >
              <RefreshCw size={12} className={loadingUsage ? 'spin' : ''} />
            </button>
          </div>
          <div className="luna-status-card-box" role="status">
            {loadingUsage ? '正在查询…' : agyUsage?.limits?.length ? (
              <table className="luna-quota">
                <thead>
                  <tr><th>模型组</th><th>周期</th><th>剩余</th></tr>
                </thead>
                <tbody>
                  {agyUsage.limits.map((limit, index) => (
                    <tr key={index} title={limit.resetAt ? '重置时间 ' + new Date(limit.resetAt).toLocaleString('zh-CN') : undefined}>
                      <td>{limit.group}</td><td>{limit.window || '—'}</td><td>{remainingLabel(limit.remaining, limit.remainingFraction)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : agyUsage ? remainingLabel(agyUsage.summaryText, agyUsage.remainingFraction) : '手动刷新额度，任务桥接可独立使用'}
          </div>
        </div>

        <div className="luna-status-section">
          <div className="luna-status-row">
            <span className="luna-status-label">桌面陪伴</span>
            <span className="luna-status-metric">
              {motionState && motionState !== 'fallback'
                ? ({ loading: '正在准备', idle: '静静相伴', working: '持本思考', ending: '收尾中' })[motionState]
                : '静态陪伴'}
            </span>
          </div>
          {focus?.focusEnabled
            ? <FocusTimerCard preferences={focus} />
            : <span className="luna-status-label">可在「时间与日程」开启番茄钟</span>}
          <div className="luna-status-footer-btns">
            <button type="button" className="luna-mini-link-btn" onClick={onOpenSettings}>
              详细设置
            </button>
          </div>
        </div>

        {recentEvents.length > 0 && (
          <div className="luna-status-section">
            <div className="luna-status-label">近期关怀动态</div>
            <div className="luna-event-list">
              {recentEvents.slice(0, 3).map((evt, index) => (
                <div key={`${evt.source}-${evt.timestamp}-${index}`} className="luna-event-item">
                  <span className="luna-event-title">{evt.title}</span>
                  <span className="luna-event-time">
                    {new Date(evt.timestamp).toLocaleTimeString('zh-CN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        </Body>
      </div>
    </section>
  );
}
