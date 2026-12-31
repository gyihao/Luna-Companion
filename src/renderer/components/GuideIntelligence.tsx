// SPDX-License-Identifier: MPL-2.0
import { useState } from 'react';
import type { GuideProps } from './Overview';
import { modelPermission } from './model-permission';
import { normalizeAutonomy } from '../../shared/autonomy';
import { backgroundPaused } from '../../shared/pauses';
import { NumberField } from './RemarkSettings';
import { sceneKeys } from '../../shared/entertainment';
import type { WorkTrigger } from '../../shared/remarks';

const options = [
  ['离线陪伴',0,0,'暂停全部在线生成，保留模型和授权。'],
  ['轻量智能',30,6,'偶尔生成台词，暂停自主 AI 判断。'],
  ['自然智能',60,12,'生成台词，判断互动时机。经典模式切换为智能。'],
  ['深度智能',80,24,'启用自主陪伴，参与思考、互动和生活安排。'],
] as const;

export function Intelligence({draft:s,saved,change,go}:GuideProps) {
  const [choice,pick]=useState<number>();
  const m=modelPermission(saved,s);
  const a=s.autonomy, r=s.remarks;
  const active=s.guide?.pauseAI||s.activeProvider==='offline'?0:options.findIndex(([,chance,aiHourly],i)=>
    r.online&&r.mode==='mixed'&&r.chance===chance&&r.aiHourly===aiHourly&&a.think===(i===3)&&a.interact===(i>=2)&&a.routine===(i===3));
  const apply=(i:number)=>{
    const [,chance,aiHourly]=options[i];
    const guide={...s.guide,pauseAI:i===0};
    if (!i) change({...s,guide});
    else if (m.label) change({...s,guide,remarks:{...r,mode:'mixed',online:true,chance,aiHourly},
      autonomy:normalizeAutonomy({...a,mode:i===3?'autonomous':i===2&&a.mode==='classic'?'smart':a.mode,
        think:i===3,interact:i>=2,routine:i===3})});
    pick(undefined);
  };
  return <section className="guide-box">
    <strong>AI 参与 · {options[active]?.[0]??'自定义'}</strong>
    <div className="guide-choices">{options.map(([label],i)=><button key={label} aria-pressed={active===i} onClick={()=>pick(i)}>{label}</button>)}
      <button onClick={()=>go('speech')}>自定义</button></div>
    {choice!==undefined?<><span>{options[choice][3]}</span>
      {!!choice&&<small>{m.label?m.label+' · 普通搭话尝试比例 '+options[choice][1]+'%，判断和点评合计每小时最多 '+options[choice][2]+' 次，备用尝试也计次。将恢复在线生成及已授权的用途，可能产生费用。':m.reason}</small>}
      <div className="guide-choices">
        <button disabled={!!choice&&!m.label} onClick={()=>apply(choice)}>{choice?'同意并应用到草稿':'暂停在线 AI'}</button>
        <button onClick={()=>pick(undefined)}>取消</button></div></>:
      <small>保存主 API 后可选智能方案。后台调用按需计费，资料分享与每日预算单独管理。{backgroundPaused(s)&&'当前后台生成已暂停。'}</small>}
    <div className="guide-choices"><button onClick={()=>go('budget')}>每日预算</button>
      <button onClick={()=>go('companion')}>自主判断细调</button><button onClick={()=>go('privacy')}>资料权限</button></div>
  </section>;
}

export function SceneOptions({draft:s,change,go,kind}:GuideProps&{kind:'work'|'entertainment'|'time'}) {
  const w=s.watchers, r=s.remarks;
  const watch=(v:Partial<typeof w>)=>change({...s,watchers:{...w,...v}});
  if(kind==='time') return <section className="guide-box">
    <strong>时间关怀</strong><div className="guide-choices">
      {['关闭','轻度关怀','自然关怀','细致关怀'].map((name,i)=>{
        const minutes=[0,0,60,40][i], hour=i===3?22:23, start=i===3?'22:00':'23:00';
        return <button key={name} aria-pressed={!i?!w.clockCareEnabled:w.clockCareEnabled&&w.breakReminderMinutes===minutes&&w.lateNightHour===hour}
          onClick={()=>watch(i?{clockCareEnabled:true,breakReminderMinutes:minutes,lateNightHour:hour,lateNightStart:start}:{clockCareEnabled:false})}>{name}</button>;
      })}
    </div>
    <NumberField min={0} max={1440} name="久坐提醒" unit="分钟（0 关闭）" n={w.breakReminderMinutes} set={breakReminderMinutes=>watch({breakReminderMinutes})}/>
    <strong>番茄钟 · 专注与休息（分钟）</strong>
    <div className="guide-choices">{[[15,5],[25,5],[50,10],[90,15]].map(([focusMinutes,restMinutes])=>
      <button key={focusMinutes} aria-pressed={w.focusMinutes===focusMinutes&&w.restMinutes===restMinutes}
        onClick={()=>watch({focusMinutes,restMinutes})}>{focusMinutes} ＋ {restMinutes}</button>)}</div>
    <small>只预设时间，不启动计时。{!w.focusEnabled&&'番茄钟尚未开启。'}</small></section>;
  if(kind==='entertainment') return <section className="guide-box">
    <strong>娱乐表现</strong>
    <div className="guide-choices">{['基础陪伴','沉浸陪伴','深度陪伴'].map((name,i)=>
      <button key={name} onClick={()=>{
        if(i===2){go('privacy');return;}
        const entertainment={...s.entertainment};
        for(const k of sceneKeys) entertainment[k]={...entertainment[k],expressionSeconds:i?60:120,actionSeconds:i?120:300};
        change({...s,entertainment});
      }}>{name}</button>)}</div>
    <small>基础与沉浸只调整三类场景动作间隔，不开启识别。深度陪伴前往资料权限，另选标题与点评用途。</small></section>;
  const choices:WorkTrigger[][]=[['result'],['prompt','result'],['prompt','step','result'],['prompt','step','result']];
  return <section className="guide-box">
    <strong>工作点评 · 按工具选择时机</strong>
    <small>基础陪伴只需开启下方对应工具。互动陪伴需要任务提醒和 AI 工作点评。深度陪伴还需另行授权简述。</small>
    {(['codexEvents','antigravityEvents'] as const).map((key,n)=>
      <div className="guide-choices" key={key}>{n?'Antigravity':'Codex'}
        {['仅结果','开始与结束','适度进展','高频进展'].map((label,i)=>
          <button key={label} aria-pressed={choices[i].length===r[key].length&&choices[i].every(t=>r[key].includes(t))&&(i<2||!!s.guide?.adaptive&&(s.guide.workRate==='often')===(i===3))}
            onClick={()=>change({...s,remarks:{...r,[key]:choices[i]},guide:i>=2?{...s.guide,adaptive:true,workRate:i===3?'often':'normal'}:s.guide})}>{label}</button>)}
      </div>)}
    <small>进展档启用场景适应。两款工具共用工作上限，适度每小时 4 次，高频 8 次，同一工具进展至少间隔 5 或 1 分钟。仍受 AI 限额约束。</small>
    <div className="guide-choices"><button onClick={()=>go('speech')}>{r.online&&r.work?'细调点评':'前往开启 AI 工作点评'}</button>
      <button onClick={()=>go('privacy')}>简述授权</button></div>
  </section>;
}
