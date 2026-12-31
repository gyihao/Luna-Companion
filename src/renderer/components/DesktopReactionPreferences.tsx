// SPDX-License-Identifier: MPL-2.0
import { AWAY_MINUTES, type LunaSettings } from '../../shared/types';

type Preferences = Pick<LunaSettings['watchers'], 'awayEnabled' | 'awayMinutes' | 'mediaEnabled'>;

export function DesktopReactionPreferences({ settings, change }: {
  settings: Preferences;
  change: (patch: Partial<Preferences>) => void;
}) {
  return (
    <>
      <section className="luna-subcard" aria-label="离开与回来">
        <div className="luna-two-col">
          <label className="luna-switch-row">
            <strong className="luna-label">离开与回来</strong>
            <input id="luna-away-enabled" type="checkbox" checked={settings.awayEnabled}
              aria-describedby="luna-away-privacy"
              onChange={e => change({ awayEnabled: e.currentTarget.checked })} />
          </label>
          <select id="luna-away-minutes" className="luna-input" aria-label="连续多久无操作视为离开"
            disabled={!settings.awayEnabled} value={settings.awayMinutes} aria-describedby="luna-away-hint"
            onChange={e => change({ awayMinutes: Number(e.currentTarget.value) })}>
            {AWAY_MINUTES.map(minutes => (
              <option key={minutes} value={minutes}>连续 {minutes} 分钟无操作</option>
            ))}
          </select>
        </div>
        <span className="luna-hint" id="luna-away-hint">
          {!settings.awayEnabled && '先开启「离开与回来」，才能选择无操作时长。'}
          离开时露娜会安静陪伴。回来时，若她正空闲，会抬眸浅笑。离开较久才可能问候一句。工作或免打扰时不会打断你。
        </span>
        <span className="luna-hint" id="luna-away-privacy">
          仅在本机判断无操作时长，不读输入内容，不存历史。关闭后停止这项回应。「娱乐陪伴」的自动识别和标题权限单独设置。
        </span>
      </section>

      <section className="luna-subcard" aria-label="媒体播放">
        <label className="luna-switch-row">
          <strong className="luna-label">媒体播放</strong>
          <input id="luna-media-enabled" type="checkbox" checked={settings.mediaEnabled === true}
            aria-describedby="luna-media-reaction luna-media-privacy"
            onChange={e => change({ mediaEnabled: e.currentTarget.checked })} />
        </label>
        <span className="luna-hint" id="luna-media-reaction">
          未由「娱乐陪伴」接管时，音乐或视频开始播放几秒后，空闲的露娜会托腮倾听片刻，半小时内最多一次。开启时已经在播放、短暂停顿后继续，或她当时正忙，都会略过。
        </span>
        <span className="luna-hint" id="luna-media-privacy">
          此开关仅在本机查看 Windows 系统媒体控件的播放状态，部分播放器可能不支持。不读标题、歌手或程序名，不采集声音，不存历史，不调用模型。关闭后停止检测和回应。
        </span>
      </section>
    </>
  );
}
