// SPDX-License-Identifier: MPL-2.0
import { useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import { remarkTabs, type StoragePreferences } from '../../shared/remark-storage';

function Retention({ label, max, value, change }: {
  label: string; max: number; value: number; change: (value: number) => void;
}) {
  const [draft, edit] = useState<string>();
  return <input type="number" className="luna-input" min={1} max={max} step={1} aria-label={label}
    value={draft ?? value} onChange={event => {
      const { value: raw, valueAsNumber: n } = event.currentTarget;
      edit(raw);
      if (Number.isInteger(n) && n >= 1 && n <= max) change(n);
    }}
    onBlur={event => {
      const n = event.currentTarget.valueAsNumber;
      if (Number.isFinite(n)) change(Math.min(max, Math.max(1, Math.round(n))));
      edit(undefined);
    }} />;
}

export function RemarkStorage({ value, change }: {
  value: StoragePreferences; change: (next: StoragePreferences) => void;
}) {
  const update = (patch: Partial<StoragePreferences>) => change({ ...value, ...patch });
  return <section className="luna-remark-storage" aria-label="吐槽记录">
    <strong className="luna-label">吐槽记录</strong>
    <span className="luna-hint">每栏可在本机保留 1～1000 条、1～365 天，超限时删除最早的记录。关闭保存会停止新增，仍可在聊天窗查看或清空旧记录。</span>
    <div className="luna-storage-cards">
      {(['ai', 'local'] as const).map(scope => {
        const ai = scope === 'ai';
        const title = remarkTabs[scope];
        const Icon = ai ? Sparkles : BookOpen;
        const save = ai ? 'saveAI' : 'save', media = ai ? 'saveMediaAI' : 'saveMedia';
        const limit = ai ? 'limitAI' : 'limit', days = ai ? 'daysAI' : 'days';
        return <section key={scope} className="luna-subcard" data-storage={scope} aria-label={title}>
          <label className="luna-label">
            <Icon size={16} />保存{ai ? ' ' : ''}{title}
            <input type="checkbox" checked={value[save]} onChange={e => update({ [save]: e.currentTarget.checked })} />
          </label>
          <div className="luna-storage-retention">
            <label>最多<Retention label={title + '条数上限'} max={1000} value={value[limit]}
              change={n => update({ [limit]: n })} />条</label>
            <label>最长<Retention label={title + '保留天数'} max={365} value={value[days]}
              change={n => update({ [days]: n })} />天</label>
          </div>
          <label>
            <input type="checkbox" disabled={!value[save]} checked={value[media]}
              onChange={e => update({ [media]: e.currentTarget.checked })} />
            {ai ? '也保存根据歌曲、视频或游戏名生成的吐槽' : '也保存含歌名、歌手、视频标题或游戏名的台词'}
          </label>
          {ai && <label>
            <input type="checkbox" disabled={!value.saveAI} checked={value.saveWorkAI}
              onChange={e => update({ saveWorkAI: e.currentTarget.checked })} />
            也保存 AI 对工作任务的吐槽
          </label>}
        </section>;
      })}
    </div>
  </section>;
}
