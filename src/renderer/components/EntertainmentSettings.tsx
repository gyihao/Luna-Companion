// SPDX-License-Identifier: MPL-2.0
import { Headphones, Clapperboard, Gamepad2, Plus, Trash2 } from 'lucide-react';
import {
  intervals, maxInterval, sceneKeys, sceneNames,
  type EntertainmentPreferences as Preferences,
} from '../../shared/entertainment';
import { quietAppLimit } from '../../shared/quiet-apps';
import { GamePicker } from './GamePicker';

const rateKeys = ['expressionSeconds', 'actionSeconds'] as const;
const icons = { music: Headphones, video: Clapperboard, game: Gamepad2 };
const wearLabels = { auto: '随音乐', always: '一直佩戴', off: '不佩戴' } as const;

function seconds(id: string, name: string, value: number, change: (n: number) => void, max = maxInterval) {
  const valid = Number.isSafeInteger(value) && value >= 0 && value <= max;
  return <input id={'luna-ent-' + id} type="number" className="luna-input" min={0} max={max} step={1}
    aria-label={name} aria-invalid={!valid} value={Number.isFinite(value) ? value : ''}
    onChange={event => change(event.currentTarget.valueAsNumber)} />;
}

export function EntertainmentSettings({ value, change, excluded, speech }: {
  value: Preferences;
  change: (next: Preferences) => void;
  excluded: string[];
  speech: boolean;
}) {
  const { games } = value;
  const update = (patch: Partial<Preferences>) => change({ ...value, ...patch });
  return (
    <div className="luna-form-stack luna-entertainment">
      <section className="luna-subcard" aria-label="陪伴频率">
        <strong className="luna-label">自动陪伴与间隔</strong>
        <span className="luna-hint">勾选后自动识别。也可以右键露娜，在「娱乐陪伴」选「一起听歌」或「一起看视频」。Shift + 右键可打开全部菜单。间隔以秒计，填 0 关闭该项。神态指闭目、回望等细微变化，动作指扶耳罩、托腮等完整姿势。两者之间至少相隔约 4 秒。</span>
        <div className="luna-ent-rates">
          <span>自动识别</span>
          {rateKeys.map(key => <span key={key}>{intervals[key]}（秒）</span>)}
          {sceneKeys.map(key => {
            const entry = value[key], Icon = icons[key];
            return <div className="luna-ent-scene" key={key}>
              <label>
                <input type="checkbox" id={'luna-ent-' + key} checked={entry.enabled}
                  onChange={event => update({ [key]: { ...entry, enabled: event.currentTarget.checked } })} />
                <Icon size={14} aria-hidden />{sceneNames[key]}
              </label>
              {rateKeys.map(rate => <div key={rate}>
                {seconds(key + '-' + rate, sceneNames[key] + intervals[rate] + '间隔（秒）', entry[rate],
                  n => update({ [key]: { ...entry, [rate]: n } }))}
              </div>)}
            </div>;
          })}
        </div>
        <span className="luna-hint">{speech ? '说话频率在「主动说话」统一调整。授权标题后可回应换片或换曲。游戏优先于视频，听歌可同时进行。' : '「主动说话」总开关已关闭，娱乐陪伴也会保持安静。'}</span>
      </section>
      <details className="guide-more"><summary>高级设置 · 耳机、媒体标题和辅助识别</summary>
      <section className="luna-subcard" aria-label="听歌与观影">
        <div className="luna-two-col">
          <label className="luna-field"><strong className="luna-label">猫耳耳机</strong>
            <select className="luna-input" id="luna-ent-headphones" value={value.headphones}
              onChange={e => update({ headphones: e.currentTarget.value as Preferences['headphones'] })}>
              {Object.entries(wearLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="luna-field"><strong className="luna-label">听歌时音符间隔（秒）</strong>
            {seconds('notes', '音符间隔（秒）', value.noteSeconds, noteSeconds => update({ noteSeconds }))}
          </label>
        </div>
        <label className="luna-switch-row">
          <span>允许读取歌名、歌手和视频标题</span>
          <input id="luna-ent-metadata" type="checkbox" checked={value.metadata}
            onChange={e => update({ metadata: e.currentTarget.checked })} />
        </label>
        <span className="luna-hint">自动听歌和观影优先看 Windows 系统媒体信息。类型不明时可手选。不录音，不读网页或画面。含标题的台词默认不保存，如需交给 AI 点评，另在「资料权限」授权。</span>
        <label className="luna-switch-row">
          <span>AIMP 辅助识别</span>
          <input id="luna-ent-aimp" type="checkbox" checked={value.aimpEnabled}
            onChange={e => update({ aimpEnabled: e.currentTarget.checked })} />
        </label>
        <span className="luna-hint">需同时开启「听歌」。当系统没有明确类型时，核对 AIMP 的播放状态。若系统没有播放信息，再看默认输出设备上 AIMP 是否持续有声音。仅打开播放器不会触发。</span>
        <label className="luna-switch-row">
          <span>哔哩哔哩桌面客户端辅助识别</span>
          <input id="luna-ent-bili" type="checkbox" checked={value.biliEnabled}
            onChange={e => update({ biliEnabled: e.currentTarget.checked })} />
        </label>
        <span className="luna-hint">需同时开启「看视频」。在本机核对系统媒体来源，必要时检查客户端是否持续出声。确认播放后按观影陪伴，优先于听歌。无需授权标题，不适用于浏览器。</span>
      </section></details>
      <section className="luna-subcard" aria-label="指定游戏">
        <div className="luna-quiet-app-heading">
          <strong className="luna-label">指定游戏 · {games.length} / {quietAppLimit}</strong>
          <button id="luna-ent-add" type="button" className="luna-mini-link-btn" disabled={games.length >= quietAppLimit}
            onClick={() => update({ games: [...games, { exe: '', name: '' }] })}><Plus size={13} /> 添加游戏</button>
        </div>
        <span className="luna-hint">填写游戏本体的 .exe 文件名，不填完整路径。开启陪玩后，指定游戏在前台时保留露娜，仍可拖动、右键或双击聊天。建议使用窗口化或无边框全屏。</span>
        <GamePicker games={games} excluded={excluded} add={entry => update({ games: [...games, entry] })} />
        {value.game.enabled && !games.length && <span className="luna-hint">请先添加游戏，空名单不会触发陪伴。</span>}
        {games.map((game, index) => {
          const edit = (key: 'exe' | 'name', text: string) =>
            update({ games: games.map((entry, i) => i === index ? { ...entry, [key]: text } : entry) });
          return <div key={index}>
            <div className="luna-ent-game">
              <input className="luna-input" value={game.exe} maxLength={255} autoComplete="off" spellCheck={false}
                placeholder="例如 Game.exe" aria-label={'游戏文件名 ' + (index + 1)} onChange={e => edit('exe', e.currentTarget.value)} />
              <input className="luna-input" value={game.name} maxLength={40} placeholder="显示名（选填）" autoComplete="off"
                aria-label={'游戏显示名 ' + (index + 1)} onChange={e => edit('name', e.currentTarget.value)} />
              <button type="button" className="luna-icon-btn" aria-label={'移除游戏 ' + (index + 1)}
                onClick={() => update({ games: games.filter((_, i) => i !== index) })}><Trash2 size={14} /></button>
            </div>
            {excluded.some(exe => exe.toUpperCase() === game.exe.trim().toUpperCase()) &&
              <span className="luna-hint">此应用在隐私排除或免打扰名单中，露娜会优先遵守该设置。</span>}
          </div>;
        })}
      </section>
    </div>
  );
}
