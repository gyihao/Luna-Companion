// SPDX-License-Identifier: MPL-2.0
import { useState } from 'react';
import type { Page } from './Overview';

// Search only the curated index, never the draft, user text or records.
const entries:[Page,string,string,string?][]=[
  ['home','陪伴总览','方案预设朝夕相伴安静自然日常形影不离自定义我的方案'],
  ['persona','称呼与语气','露娜朝日性格相处风格'],
  ['persona','补充人设','自定义提示词','.luna-textarea'],
  ['companion','陪伴方式','智能自主经典判断思考安排生活','.company-autonomy'],
  ['companion','动作活跃度','表情神态邀请搭话','.company-modes'],
  ['companion','动作间隔与配词','概率神态换姿','.company-values'],
  ['speech','主动说话','频率搭话聊天节奏场景适应'],
  ['speech','间隔与气泡停留','最短最长追话小时上限','[aria-label="最短间隔"]'],
  ['speech','AI 工作点评','事件触发开口吐槽娱乐吐槽篇幅舒展适中简短','.luna-online-options'],
  ['speech','AI 用量','上限调用概率节制充分','[aria-label="AI 用量"]'],
  ['appearance','立绘与尺寸','全身近景缩放810高度构图','#luna-scale'],
  ['appearance','全身姿势','姿势站姿坐姿交叠腿','#luna-posture'],
  ['appearance','喝茶与舒肩','红茶小憩放松','#luna-auto-tea'],
  ['appearance','樱花与微光','特效摸头小助手朝日小助手小朝日常伴抛掷头像','#luna-reaction-effects'],
  ['furniture','家具与生活','读书写字茶会书桌阅读自由活动'],
  ['furniture','等摸头与温柔陪伴','座椅出场','.life-settings fieldset'],
  ['work','工作陪伴','codex antigravity任务进展桥接提醒'],
  ['entertainment','音乐与观影','娱乐歌曲标题耳机视频哔哩哔哩aimp','#luna-ent-metadata'],
  ['entertainment','指定游戏','陪玩名单','#luna-ent-add'],
  ['desktop','免打扰','锁屏全屏静音定时免打扰安静时段','#luna-quiet-mode'],
  ['desktop','前台与隐私排除','窗口标题应用名单桌面感知','#luna-foreground-privacy'],
  ['time','时间与日程','休息久坐提醒深夜关怀催睡熬夜'],
  ['time','番茄钟','专注计时学习番茄钟小窗倒计时','#luna-focus-enabled'],
  ['time','轻量日程','约定提醒事项','#luna-schedule-enabled'],
  ['provider','智能引擎','模型离线api密钥gemini deepseek openai参与思考强度换模型'],
  ['provider','备用模型','接口备用引擎','.luna-engines'],
  ['budget','用量与预算','费用价格单价token次数上限账单api','.luna-api-budget'],
  ['records','共同记忆','来源保存期限长久记住本机'],
  ['records','手账与自动落笔','手账日记随笔写作里程碑','#guide-journal'],
  ['records','她记得的事','补充查看遗忘清空纠正静音','.luna-memory-notebook'],
  ['records','逐项授权','期限来源记忆分享高级','#memory-matrix'],
  ['privacy','暂停与临时陪伴','暂停记忆分享临时聊天隐私'],
  ['privacy','资料权限总览','感知分享接收模型工作简述聊天情境','#permission-table'],
  ['privacy','聊天情境','即时实时工作简述公开进展最近触碰','.luna-remark-settings'],
  ['storage','吐槽记录','保存清理本地台词'],
  ['manor','界面与系统','透明度主题日夜快捷键开机启动自启'],
  ['about','关于露娜桌宠','检查更新版本下载项目主页帮助反馈许可致谢诊断'],
  ['archive','档案迁移','导出导入备份恢复'],
];
export function SettingsSearch({go,standalone}:{go:(page:Page,target?:string)=>void;standalone:boolean}) {
  const [q,set]=useState('');
  const term=q.trim().toLowerCase();
  const hits=term?entries.filter(([page,title,keys])=>(standalone||page!=='archive')&&(title+keys).toLowerCase().includes(term)):[];
  const choose=([page,, ,target]:typeof entries[number])=>{set('');go(page,target);};
  return <div className="guide-search">
    <input className="luna-input" type="search" placeholder="搜索设置" aria-label="搜索设置" value={q} maxLength={40} autoComplete="off"
      onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&hits[0])choose(hits[0]);}}/>
    {term&&<div>{!hits.length&&<small>没有匹配的设置</small>}
      {hits.map(row=><button key={row[1]} onClick={()=>choose(row)}>{row[1]}</button>)}</div>}
  </div>;
}
