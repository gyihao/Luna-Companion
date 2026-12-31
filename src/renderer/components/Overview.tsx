// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { Armchair, BookHeart, Brain, ChevronRight, Coffee, Feather, Flower2, Gauge, Heart, Leaf,
  MessageCircle, Moon, ShieldCheck, Sparkles } from 'lucide-react';
import type { LunaSettings, WorkReport } from '../../shared/types';
import { budgetBlock, type ApiUsage } from '../../shared/api-budget';
import { names, styles, preset, restore, rhythm, styleName, frequencies, frequency, setFrequency, type Style } from '../../shared/guide';
import { memoryAccess, memorySources, mayShareMemory } from '../../shared/memory-policy';
import { canCollect } from '../../shared/memory-plans';
import { furnitureNames } from '../../shared/furniture';
import { modelPermission } from './model-permission';

export type Page = 'home'|'persona'|'companion'|'speech'|'appearance'|'furniture'|'work'|'entertainment'|'desktop'|'time'|'provider'|'budget'|'records'|'privacy'|'storage'|'manor'|'archive'|'about';
export interface GuideProps {
  draft:LunaSettings;
  saved:LunaSettings;
  change(s:LunaSettings):void;
  go(page:Page,target?:string):void;
  onOpenJournal?():void;
  skipGuide?():Promise<void>;
  saving?:boolean;
  journalUnread?:boolean;
}
const titles = { quiet:'偶尔问候', natural:'自在随行', lively:'经常交谈', clingy:'频繁互动' };
const marks = { quiet:Feather, natural:Leaf, lively:Flower2, clingy:Heart };
const modes = { classic:'经典', smart:'智能', autonomous:'自主' };
export function SpeechOptions({draft:s,change}:GuideProps) {
  const active = s.guide?.silent ? 'off' : frequency(s);
  return <section className="guide-box">
    <strong>普通主动交谈 · {active === 'off' ? '安静' : active ? frequencies[active] : '自定义'}</strong>
    <div className="guide-choices">{(['off',...styles] as const).map(k =>
      <button key={k} aria-pressed={active===k} onClick={()=>change(setFrequency(s,k))}>{k==='off'?'安静':frequencies[k]}</button>)}</div>
    <span>{!s.appearance.motionLines ? '主动说话总开关已关。' : active === 'off' ? '暂停普通搭话，保留手选互动、工作事件和必要提醒。' :
      s.remarks.minSeconds+'～'+s.remarks.maxSeconds+' 秒寻找一次机会，每小时'+(s.remarks.hourly<0?'不限次数':'最多 '+s.remarks.hourly+' 次')+'。忙时跳过。'}</span>
    <label><input type="checkbox" checked={!!s.guide?.adaptive} onChange={e=>change({...s,guide:{...s.guide,adaptive:e.target.checked}})}/> 跟随场景调整节奏</label>
    <small>{s.guide?.adaptive ? '工作、游戏、观影时放慢一倍，读书更安静。交谈后留白一分钟，专注时暂停。工作事件单独计数。' : '各场景沿用同一节奏和小时上限。'}</small>
  </section>;
}
export function LifeOptions({draft:s,change}:GuideProps) {
  const f=s.furniture;
  return <div className="guide-box"><strong>生活方式</strong><div className="guide-choices">
    {(['off','free','read','write','tea'] as const).map((mode,i)=>
      <button key={mode} onClick={()=>change({...s, furniture:{...f,enabled:mode!=='off',mode:mode==='off'?f.mode:mode,
        ...(mode==='free'?{reading:true,affection:true}:{})},
        appearance:{...s.appearance,...(mode==='free'?{autoTea:true,autoStretch:true}:{})}})}
        aria-pressed={mode==='off'?!f.enabled:f.enabled&&mode===f.mode&&(mode!=='free'||!!(f.reading&&f.affection&&s.appearance.autoTea&&s.appearance.autoStretch))}>
        {['简约桌面','自然生活','安静阅读','书桌陪伴','茶会时光'][i]}</button>)}
    </div>
    <small>自然生活开启自由活动、阅读表现、座椅互动、舒肩和喝茶。固定场景暂停自由换场。简约桌面只关家具。</small>
    {s.appearance.framing!=='full'&&<button className="luna-mini-link-btn" onClick={()=>change({...s,appearance:{...s.appearance,framing:'full'}})}>家具仅全身可见 · 切换到全身</button>}
  </div>;
}
function differences(s:LunaSettings,n:LunaSettings) {
  const a=rhythm(s),b=rhythm(n);
  const changes:[string,unknown,unknown][]=[
    ['陪伴方式',a.mode,b.mode],['神态',a.motion.expression,b.motion.expression],
    ['动作',a.motion.action,b.motion.action],['普通搭话',[a.silent,a.speech],[b.silent,b.speech]],
    ['邀请',[a.motion.invitations,a.motion.inviteChance],[b.motion.invitations,b.motion.inviteChance]],
    ['动作与换姿配词',[a.motion.postureChance,a.motion.actionLineChance],[b.motion.postureChance,b.motion.actionLineChance]],
    ['生活间隔',a.life,b.life],['场景适应',a.adaptive,b.adaptive],
  ];
  return changes.filter(([,a,b])=>JSON.stringify(a)!==JSON.stringify(b)).map(([k])=>k).join('、')||'节奏已匹配';
}
export function Overview({draft:s,saved,change,go,onOpenJournal,journalUnread,skipGuide,saving}:GuideProps) {
  const [choice,pick]=useState<Style|'saved'>();
  const [usage,setUsage]=useState<ApiUsage>();
  const [usageError,setUsageError]=useState('');
  const [report,setReport]=useState<WorkReport>();
  const [replace,ask]=useState(false);
  useEffect(()=>{
    let live=true;
    window.luna.getApiUsage?.().then(u=>{ if (live) { setUsage(u); setUsageError(u?.writeError ? '保存异常' : ''); } })
      .catch(err=>{ if (live) setUsageError(String(err).includes('损坏') ? '统计损坏' : '读取异常'); });
    window.luna.getWorkReport?.(false).then(r=>live&&setReport(r)).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  const g=s.guide, a=s.appearance, r=s.remarks, w=s.watchers;
  const model=modelPermission(saved,s);
  const next=choice==='saved' ? g?.saved && restore(s,g.saved) : choice && preset(s,choice);
  const label=styleName(s);
  const freq=frequency(s);
  const memory=memorySources.filter(id=>memoryAccess(s,id).remember);
  const collecting=memory.filter(id=>canCollect(s,id)).length;
  const diary=memory.filter(id=>mayShareMemory(s,id,'diary','primary')).length;
  const blocked=usage && budgetBlock(usage,s.apiBudget);
  const paused=g?.pauseShare || g?.temporary;
  const ai=paused?'分享暂停':g?.pauseAI?'在线已暂停':s.activeProvider==='offline'?'离线陪伴':s.activeProvider==='agy-cli'?'Antigravity':!model.label?'待保存或配置':
    s.autonomy.think || s.autonomy.interact || s.autonomy.routine ? '参与判断' : r.online && a.motionLines && r.chance ? '在线搭话' : '手动聊天';
  const talk=!a.motionLines?'总开关已关':g?.silent?'安静':freq?frequencies[freq]:'自定义';
  const journal=!s.journal.diary&&!s.journal.essay?'手动落笔':!diary||!model.label?'缺少授权':paused||g?.pauseAI||blocked?'已暂停':s.journal.essay?s.journal.diary?'日记与随笔':'随笔':'日常日记';
  const work=!w.codexEnabled&&!w.antigravityEnabled?'未接入':!w.announceTaskBubbles?'提醒已关':
    !a.motionLines||!r.work||!r.online||!r.chance||s.activeProvider==='offline'?'在线点评已关':paused||g?.pauseAI||blocked?'点评暂停':'已配置';
  const links:[Page,typeof Moon,string,string][]=[
    ['speech',MessageCircle,'主动交谈',talk],['furniture',Armchair,'生活场景',a.framing!=='full'?'近景':s.furniture.enabled?furnitureNames[s.furniture.mode]:'简约桌面'],
    ['provider',Sparkles,'智能引擎',ai],['budget',Gauge,'今日 API',usageError?usageError:usage?(usage.chat+usage.remarks+(usage.diary??0))+' 次':'查看用量'],
    ['records',Brain,'共同记忆',g?.pauseMemory||g?.temporary?'新增已暂停':collecting?collecting+' 类来源':memory.length?'等待感知':'未开启'],
    ['records',BookHeart,'露娜的手账',journal],['work',Coffee,'工作点评',work],['privacy',ShieldCheck,'资料与隐私',g?.temporary?'临时陪伴':paused?'分享已暂停':'查看用途']];
  return <div className="guide-home">
    {g?.welcome&&<div className="guide-box"><strong>初次见面，先一起坐一会儿吧。</strong>
      <span>现在就能离线陪伴。拖动露娜换个位置，右键选动作，双击打开聊天。</span>
      <small>不必登录或填密钥。记忆与在线模型都可以以后再选。</small>
      <div className="guide-choices">
        <button type="button" disabled={saving} onClick={()=>void skipGuide?.()}>跳过引导</button>
        <button onClick={()=>go('records')}>选择记忆范围</button>
        <button onClick={()=>go('provider')}>连接 AI</button>
      </div></div>}
    <div className="guide-head"><strong>{label}</strong><button onClick={()=>go('companion')}>{modes[s.autonomy.mode]}陪伴 · 调整 <ChevronRight size={14}/></button></div>
    <div className="guide-styles">{styles.map(k=>{
      const Icon=marks[k];
      return <button key={k} data-style={k} aria-pressed={choice?choice===k:label===names[k]} onClick={()=>pick(k)}>
        <Icon size={21}/><b>{names[k]}</b><small>{titles[k]}</small></button>;
    })}</div>
    {next ? <section className="guide-box" aria-label="覆盖预览">
      <strong>预览 · {choice==='saved'?'我的方案':names[choice!]}</strong>
      <span>{modes[next.autonomy.mode]}陪伴　{next.guide?.silent?'安静':next.remarks.minSeconds+'～'+next.remarks.maxSeconds+' 秒尝试搭话'}　动作 {next.companionship.action.min}～{next.companionship.action.max} 秒</span>
      <small>变动项　{differences(s,next)}。保留总开关、模型、预算、资料权限和生活动作开关。
        {s.autonomy.routine&&!next.autonomy.routine&&'切换后会关闭 AI 生活安排。'}
        {s.autonomy.mode!=='classic'&&next.autonomy.mode==='classic'&&'回到经典模式会关闭 AI 判断和本机习惯参考。'}</small>
      <div className="guide-choices"><button data-apply-style onClick={()=>{change(next);pick(undefined);}}>应用到草稿</button><button onClick={()=>pick(undefined)}>保留原方案</button></div>
    </section> : <p>{w.quietMode?'当前处于免打扰。':g?.silent||!a.motionLines?'我会安静地陪着你。':s.autonomy.mode==='autonomous'?(freq==='lively'||freq==='clingy'?'有空我会常来找你聊天，也会自己安静地待一会儿。':'空闲时我会自己找些事做，偶尔来和你说说话。'):'我会陪你坐一会儿，有空时来打个招呼。'}
      {g?.adaptive&&'工作和观影时，我会少打扰你。'}</p>}
    <div className="guide-list">{links.map(([page,Icon,title,text])=><button key={title} onClick={()=>{
      if(title==='露娜的手账'&&onOpenJournal){onOpenJournal();return;}
      go(page,title==='露娜的手账'?'#guide-journal':undefined);
    }}><Icon size={17}/>{title}{title==='露娜的手账'&&journalUnread&&<span className="luna-unread-dot" />}<span>{text}</span><ChevronRight size={14}/></button>)}</div>
    <details className="guide-more"><summary>查看详细状态与原因</summary>
      <p>当前已保存 · {styleName(saved)}。上方显示本页草稿，保存后生效。</p>
      <p>{!diary?'还没有可用于日记的来源。':diary+' 类来源允许日记使用。'}{journal==='手动落笔'?'自动落笔已关，需手动邀请。':'没有合适的素材时会留白。'}{blocked}</p>
      <p>工作点评 · {work}。{report?'本次运行尝试 '+report.attempted+' 次，显示 '+report.displayed+' 次。'+report.reason:'可在状态卡查看最近原因。'}</p>
      <p>{model.reason||'主模型 · '+model.label} {!r.online?'在线点评未开启。':!r.chance?'AI 占比为零。':'达到 AI 上限或请求失败时，仍可使用本地台词。'}</p>
      <p>{s.autonomy.mode!=='autonomous'?'自主安排阅读需要自主模式。':s.furniture.enabled&&s.furniture.mode!=='free'?'固定家具期间暂停自由换场。':'自主活动在有空时安排。'}</p>
    </details>
    <div className="guide-choices">
      <button data-save-style onClick={()=>{if(g?.saved&&!replace){ask(true);return;}change({...s,guide:{...g,saved:rhythm(s)}});ask(false);}}> {replace?'确认覆盖我的方案':'记为我的方案'}</button>
      {replace&&<button onClick={()=>ask(false)}>取消覆盖</button>}
      {g?.saved&&<button onClick={()=>pick('saved')}>恢复我的方案</button>}
      <button onClick={()=>pick('natural')}>恢复推荐节奏</button>
    </div>
    <small>个人方案只保存一套陪伴方式、动作和搭话节奏。点击底部「保存设置」后保留。</small>
  </div>;
}
