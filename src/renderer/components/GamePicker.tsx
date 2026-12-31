// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import type { GameChoiceSource, GameEntry } from '../../shared/entertainment';
import { quietAppLimit } from '../../shared/quiet-apps';

const labels = { recent: '学习刚才的程序', running: '从运行中添加', steam: '从 Steam 添加' };

export function GamePicker({ games, excluded, add }: {
  games: GameEntry[]; excluded: string[]; add: (entry: GameEntry) => void;
}) {
  const [entries, setEntries] = useState<GameEntry[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const full = games.length >= quietAppLimit;
  const current = useRef({ games, excluded, add });
  current.current = { games, excluded, add };
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);
  function allowed(entry: GameEntry) {
    const { games, excluded } = current.current;
    const key = entry.exe.toUpperCase();
    return !excluded.some(exe => exe.toUpperCase() === key) &&
      !games.some(item => item.exe.trim().toUpperCase() === key);
  }
  function choose(entry: GameEntry) {
    if (!allowed(entry) || current.current.games.length >= quietAppLimit) return;
    current.current.add(entry);
    setStatus('已填入 ' + entry.exe + '，核对后保存即可。');
    setEntries([]);
  }
  async function load(source: GameChoiceSource) {
    const id = ++request.current;
    setQuery('');
    setStatus(source === 'steam' ? '正在查找本机安装的 Steam 游戏…' : '正在查看可选窗口…');
    setEntries([]);
    setLoading(true);
    try {
      const results = (await window.luna.gameChoices(source)).filter(allowed);
      if (id !== request.current) return;
      if (!results.length) setStatus('没有可添加的程序。已添加、隐私排除和免打扰名单中的程序不会显示。');
      else if (source === 'recent') choose(results[0]);
      else {
        setEntries(results);
        setStatus('选择游戏本体。若只找到启动器，请在游戏启动后从运行中添加。');
      }
    } catch {
      if (id === request.current) setStatus('暂时无法读取。可以手动填写游戏文件名。');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }
  const filtered = entries.filter(entry => allowed(entry) &&
    (entry.name + ' ' + entry.exe).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {(Object.keys(labels) as GameChoiceSource[]).map(source =>
        <button key={source} type="button" className="luna-mini-link-btn" disabled={loading || full}
          id={'luna-games-' + source} onClick={() => void load(source)}>{labels[source]}</button>)}
    </div>
    <span className="luna-hint">从游戏切回设置后，点「学习刚才的程序」填入最近的窗口程序。仅在点击时查询，不读窗口标题。Steam 只查本机已安装游戏，保存后才生效。</span>
    {status && <span className="luna-hint" role="status">{status}</span>}
    {!!entries.length && <>
      <input className="luna-input" aria-label="搜索游戏" placeholder="搜索游戏名或 .exe" value={query}
        autoComplete="off" onChange={e => setQuery(e.currentTarget.value)} />
      <select aria-label="选择游戏本体" className="luna-input" value="" disabled={full || !filtered.length}
        onChange={e => { const match = filtered.find(item => item.exe === e.currentTarget.value); if (match) choose(match); }}>
        <option value="" disabled>{filtered.length ? '选择程序（' + filtered.length + '）' : '没有匹配的游戏'}</option>
        {filtered.map(item => <option key={item.exe} value={item.exe}>
          {item.name ? item.name + ' · ' : ''}{item.exe}
        </option>)}
      </select>
    </>}
  </>;
}
