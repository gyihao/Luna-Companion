// SPDX-License-Identifier: MPL-2.0
import { useState } from 'react';
import { choiceSources, memoryAccess, memorySources, normalizeMemoryPolicy, mayShareMemory, type MemorySource } from '../../shared/memory-policy';
import { canCollect, daysFor, memoryPlan, plans, type Plan } from '../../shared/memory-plans';
import { backgroundPaused, sharingPaused, writingPaused } from '../../shared/pauses';
import { modelPermission } from './model-permission';
import { mediaScope, sourceNames, useNames } from './PhaseThreeSettings';
import type { GuideProps } from './Overview';

export function MemoryOptions({draft:s,saved,change,go}:GuideProps) {
  const model=modelPermission(saved,s);
  const [pick,select]=useState<Plan>();
  const [use,setUse]=useState<'chat'|'remarks'|'diary'>();
  const mediaChanged=mediaScope(s)!==mediaScope(saved);
  const policy=normalizeMemoryPolicy(s.memoryPolicy);
  const enabled=memorySources.filter(id=>policy[id].remember);
  const usable=enabled.filter(id=>memoryAccess(s,id).remember);
  const collecting=usable.filter(id=>canCollect(s,id));
  const available=usable.filter(id=>!mediaChanged || (id!=='music'&&id!=='game'&&id!=='video'));
  const diary=available.filter(id=>mayShareMemory(s,id,'diary','primary'));
  const routine=available.filter(id=>id!=='workBrief'&&id!=='agyBrief'&&id!=='schedule'&&
    (use!=='remarks'||choiceSources.some(k=>k===id)&&(id!=='activity'||s.watchers.focusEnabled)));
  const preview=pick&&memoryPlan(s,pick);
  const sources=preview&&memorySources.filter(id=>preview.memoryPolicy![id].remember);
  const label=(ids:MemorySource[])=>ids.map(k=>sourceNames[k]).join('、')||'无';
  const journal=s.journal;
  return <>
    <section className="guide-box">
      <strong>留在本机 · {writingPaused(s)?'新增已暂停':collecting.length+' 类来源可用'}</strong>
      <div className="guide-choices">{plans.map(k=><button key={k} aria-pressed={pick===k} onClick={()=>select(k)}>{k}</button>)}</div>
      {preview&&sources ? <><span>将记录　{label(sources)}</span>
        <small>停止新增并撤销分享　{label(enabled.filter(id=>!sources.includes(id)))}。不自动开启识别或向模型分享。
        {pick==='本机留存'?'同时清除所有记忆分享。':'保留入选来源原有的有效用途，新增分享需另选。'}已有期限沿用，新来源采用标准期限。</small>
        <div className="guide-choices"><button data-memory-apply onClick={()=>{change(preview);select(undefined);}}>应用到草稿</button><button onClick={()=>select(undefined)}>取消</button></div>
      </> : <small>已选择　{label(enabled)}。{collecting.length!==enabled.length?'部分来源尚缺识别、番茄钟或游戏名单，详见高级设置。':''}更改保存范围不自动开启联网。</small>}
      {!!enabled.length&&<><div className="guide-choices">保留
        {['短期','标准','长久'].map((name,i)=><button key={name} aria-pressed={enabled.every(id=>policy[id].days===daysFor(id,i))}
          onClick={()=>{for(const id of enabled) policy[id].days=daysFor(id,i);change({...s,memoryPolicy:policy});}}>{name}</button>)}
      </div>
      <small>{enabled.map(id=>sourceNames[id]+' '+policy[id].days+' 天').join(' · ')}</small></>}
    </section>
    <section className="guide-box" id="guide-journal">
      <strong>交给模型的摘记与手账</strong>
      <small>{model.label?'接收者 · '+model.label+'。下方高级设置可逐项选择聊天、主动陪伴和日记。':model.reason}</small>
      {model.label&&available.length>0&&<>
        <div className="guide-choices">按用途授权
          {(['chat','remarks','diary'] as const).map(k=><button data-grant={k} key={k} aria-pressed={use===k} onClick={()=>setUse(k)}>{useNames[k]}</button>)}
        </div>
        {use&&<div className="guide-box">
          <span>允许「{model.label}」用于{useNames[use]}　{label(routine)}</span>
          <small>仅按需分享摘记。工作简述和日程需逐项选择。授权不自动启动调用。{use==='remarks'&&'还需在陪伴方式允许参考摘要。'}</small>
          <div className="guide-choices"><button data-confirm-use disabled={!routine.length} onClick={()=>{
            for(const id of routine)if(!policy[id].share.includes(use))policy[id].share.push(use);
            change({...s,memoryPolicy:policy});setUse(undefined);
          }}>同意以上用途</button><button onClick={()=>setUse(undefined)}>取消</button></div>
        </div>}
      </>}
      <div className="guide-choices"><button onClick={()=>go('privacy','#permission-table')}>查看所有分享</button>
        {!model.label&&<button onClick={()=>go('provider')}>前往智能引擎</button>}
        <button onClick={()=>{const p=normalizeMemoryPolicy(s.memoryPolicy);for(const id of memorySources)p[id].share=[];change({...s,memoryPolicy:p});}}>撤销全部记忆分享</button></div>
      <button onClick={()=>go('records','#memory-matrix')}>展开逐项授权</button>
      <span>{diary.length?'允许写日记 · '+label(diary):'尚未授权日记来源，请在下方选择。'}{backgroundPaused(s)&&'当前已暂停生成或分享。'}</span>
      <div className="guide-choices">{['手动落笔','日常日记','日记与随笔'].map((name,i)=>
        <button key={name} disabled={i>0&&(!model.label||!diary.length)} aria-pressed={journal.diary===(i>0)&&journal.essay===(i===2)}
        onClick={()=>change({...s,journal:{...journal,diary:i>0,essay:i===2}})}>{name}</button>)}</div>
      <small>自动落笔会调用获准的模型并计入预算，与手账共用设置。素材不足时可留白。</small>
    </section>
  </>;
}

export function PrivacyOptions({draft:s,saved,change,go}:GuideProps) {
  const g=s.guide, r=s.remarks, w=s.watchers, c=s.chatContext, e=s.entertainment;
  const model=modelPermission(saved,s);
  const paused=backgroundPaused(s);
  const online=!paused && (model.label || (s.activeProvider==='agy-cli'&&saved.activeProvider==='agy-cli'&&
    s.agyCli.model===saved.agyCli.model&&s.agyCli.binaryPath===saved.agyCli.binaryPath));
  const mediaChanged=mediaScope(s)!==mediaScope(saved);
  const remarks=online && r.online && !!r.chance && s.appearance.motionLines;
  const work=remarks&&w.announceTaskBubbles&&r.work;
  const media=remarks&&r.scenes;
  const entries=[
    ['pauseAI','暂停在线 AI','停止模型生成，保留本地动作。'],
    ['pauseShare','暂停资料分享','暂停后台生成与额外情境、记忆分享。普通聊天仍发送输入、附件与会话上下文。'],
    ['pauseMemory','暂停新增记忆','不新增共同记忆，已有记忆仍可按授权使用。'],
    ['temporary','临时陪伴','暂停新增和分享，只用临时聊天。收窗清除临时谈话，原历史、用量与本地吐槽记录另管。'],
  ] as const;
  function row(id:MemorySource, sense:boolean, chat:boolean, comment:boolean, name=sourceNames[id]) {
    const access=memoryAccess(s,id);
    const retired=mediaChanged&&(id==='game'||id==='music'||id==='video');
    const shared=model.label&&!paused&&!retired&&access.remember ? normalizeMemoryPolicy(s.memoryPolicy)[id].share.filter(k=>
      k==='chat'||k==='diary'||(k==='remarks'&&s.autonomy.recall&&choiceSources.some(x=>x===id)&&
      (id!=='activity'||w.focusEnabled))).map(k=>useNames[k]).join('、'):'';
    return <tr key={id}><td><button onClick={()=>go('records','[data-source="'+id+'"]')}>{name}</button></td><td>{sense?'允许':'关'}</td>
      <td>{!access.remember?'关':writingPaused(s)?'暂停':!canCollect(s,id)?'待开启':access.days+' 天'}</td>
      <td>{online&&sense ? [chat&&'聊天',comment&&'点评'].filter(Boolean).join('、')||'—':'—'}</td>
      <td>{shared||'—'}</td></tr>;
  }
  return <>
    <section className="guide-box">
      <strong>资料与隐私 · {g?.temporary?'临时陪伴':sharingPaused(s)?'暂停分享':g?.pauseAI?'在线已停':'按下方授权'}</strong>
      {entries.map(([key,name,note])=><div key={key} className="guide-pause">
        <label><input type="checkbox" data-pause={key} checked={!!g?.[key]} disabled={key==='temporary'&&!g?.temporary&&s.activeProvider==='agy-cli'}
          onChange={ev=>change({...s,guide:{...g,[key]:ev.target.checked}})}/>{name}</label><small>{note}</small></div>)}
      <small>保存后生效，取消勾选并保存可恢复仍有效的授权。{s.activeProvider==='agy-cli'&&'Antigravity 暂不支持临时聊天。'}</small>
    </section>
    <div className="guide-box" id="permission-table">
      <strong>资料去向 · {model.label|| (s.activeProvider==='agy-cli'?'Antigravity':'无已确认 API')}</strong>
      <small>按当前草稿列出可用路径，实际发送还需事件匹配、未命中隐私排除且预算充足。实时分享与记忆分享分别控制。</small>
      <div style={{overflowX:'auto'}}><table className="guide-table"><thead><tr>{['来源','感知','新增保存','实时分享','记忆分享'].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>
          {row('work',w.codexEnabled,c.work,!!work)}
          {row('workBrief',w.codexEnabled&&r.readCodex,!!model.label&&c.work&&c.goal,!!model.label&&!!work&&r.shareWork)}
          <tr><td>Codex 公开进展</td><td>{w.codexEnabled&&r.readCodexSteps?'允许':'关'}</td><td>—</td>
            <td>{online&&model.label&&w.codexEnabled&&r.readCodexSteps?[c.work&&c.progress&&'聊天',work&&r.shareCodexSteps&&'点评'].filter(Boolean).join('、')||'—':'—'}</td><td>—</td></tr>
          {row('agyWork',w.antigravityEnabled,c.work,!!work)}
          {row('agyBrief',w.antigravityEnabled&&r.readAntigravity,!!model.label&&c.work&&c.goal,!!model.label&&!!work&&r.shareWork)}
          {(['music','video','game'] as const).map(id=>row(id,e[id].enabled&&(id==='game'||e.metadata),!!model.label&&c.entertainment&&c.titles,!!model.label&&!!media&&(id==='game'?r.shareGame:r.shareMedia),id==='music'?'音乐标题':id==='video'?'视频标题':'游戏名称'))}
          {row('schedule',w.scheduleEnabled,false,false)}
          {row('touch',true,c.touch,false,'触碰与习惯')}
          {row('time',true,c.time,false)}
          {row('activity',w.focusEnabled,c.time,false)}
          {row('chat',true,false,false)}
          {row('manual',true,false,false)}
        </tbody>
      </table></div>
      <small>点来源可查看条件与用途。感知列表示本机来源可用。普通聊天输入、会话历史和附件另计。姿势、娱乐状态、最近点评等即时情境见下方。</small>
      <div className="guide-choices"><button onClick={()=>go('records')}>调整记忆分享</button><button onClick={()=>go('desktop')}>隐私排除名单</button></div>
    </div>
  </>;
}
