// SPDX-License-Identifier: MPL-2.0
import { About } from './About';
import { exampleBuild } from '../../shared/public-repository.mjs';
import { destinationChanged, shouldPauseSharing } from '../../shared/endpoint';
import { selectProvider, suggestModel } from '../../shared/engines';
import type { JournalPreferences } from '../../shared/journal';
import { SettingsSearch } from './SettingsSearch';
import { Intelligence, SceneOptions } from './GuideIntelligence';
import { PrivacyOptions, MemoryOptions } from './GuidePermissions';
import { reductions } from '../../shared/memory-plans';
import { sourceNames } from './PhaseThreeSettings';
import { Overview, SpeechOptions, LifeOptions } from './Overview';
import { ArchiveSettings } from './ArchiveSettings';
import { FurnitureSettings } from './FurnitureSettings';
import { ManorSettings, useManor } from './Manor';
import { ChatContextSettings } from './ChatContextSettings';
import { matchesJournalSave, refreshDraft, settingsEdits, type JournalSave } from '../../shared/settings-draft';
import { RemarkSettings } from './RemarkSettings';
import { CompanionshipSettings } from './CompanionshipSettings';
import { Sun, Moon, Clock, Settings, Feather, Shield, Monitor, MessageCircleMore, BookOpen, ChevronLeft,
  Archive, Armchair, BellOff, Gauge, LockKeyhole, MessagesSquare, PanelsTopLeft } from 'lucide-react';
import { Journal } from './journal/Journal';
import { EntertainmentSettings } from './EntertainmentSettings';
import { defaultEntertainment, entertainmentError } from '../../shared/entertainment';
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  Heart,
  Headphones,
  Image as ImageIcon,
  Save,
  Sparkles,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { EngineProfiles } from './EngineProfiles';
import { MemoryPermissions, UsagePreset } from './PhaseThreeSettings';
import { modelPermission } from './model-permission';
import { choiceSources, mayRecallForChoice, memorySources, mayShareMemory } from '../../shared/memory-policy';
import { MemoryNotebook } from './MemoryNotebook';
import { ModelPicker } from './ModelPicker';
import { PosturePreferences } from './PosturePreferences';
import { QuietPreferences } from './QuietPreferences';
import { DesktopReactionPreferences } from './DesktopReactionPreferences';
import { ForegroundPreferences } from './ForegroundPreferences';
import { FocusSettings, invalidFocusField } from './FocusSettings';
import { TaskHintPanel } from './TaskHintPanel';
import { usePanelDrag } from './usePanelDrag';
import { USER_TITLE_PRESETS } from '../../shared/persona';
import { pendingPrivateApp, pendingQuietApp } from '../../shared/quiet-apps';
import { activeScale, maxScale, minScale, normalizeScales, scalePresets, standardHeight } from '../../shared/stage';
import {
  DEFAULT_SETTINGS,
  OPENAI_PRESETS,
  type LunaSettings,
  type OpenAIPresetId,
  type PersonaTone,
  type ProviderKind,
  type QuietAppRule,
  type WindowMoveDelta,
} from '../../shared/types';

interface SettingsModalProps {
  open: boolean;
  settings: LunaSettings;
  standalone?: boolean;
  initialJournal?: boolean;
  initialBudget?: boolean;
  onOpenBudgetConsumed?: () => void;
  journalUnread?: boolean;
  onOpenJournalConsumed?: () => void;
  onSave: (next: Partial<LunaSettings>) => Promise<void>;
  onClose: () => void;
  onDragMove?: (delta: WindowMoveDelta) => void;
  onDragEnd?: () => void;
}

const pages = {
  home: [Sparkles, '陪伴总览', '今天也请多关照了。'],
  persona: [Moon, '露娜与朝日', '今天，想听我怎么称呼你？'],
  companion: [Heart, '相处与节奏', '今天多陪我一会儿吧。'],
  speech: [MessageCircleMore, '主动说话', '想让我多久陪你聊一会儿？'],
  appearance: [ImageIcon, '立绘与动作', '这里的风景，我很喜欢。'],
  furniture: [Armchair, '家具与生活', '窗边的位置，替我留着吧。'],
  work: [Feather, '工作陪伴', '这一页，就交给我来记。'],
  entertainment: [Headphones, '娱乐陪伴', '下一首，也让我挑一挑。'],
  desktop: [Monitor, '桌面感知', '需要安静的时候，我会轻一些。'],
  time: [Clock, '时间与日程', '忙里也别忘了歇一会儿。'],
  provider: [Wand2, '模型与备用', '有什么想对我说的吗？'],
  budget: [Gauge, '用量与预算', '今天的账本，一起看看？'],
  records: [BookOpen, '共同记忆', '有些话，留给我们两个人就好。'],
  privacy: [LockKeyhole, '资料权限', '愿意告诉我的事，由你决定。'],
  storage: [MessagesSquare, '吐槽记录', '说过的话，要留多久呢？'],
  manor: [Settings, '界面与系统', '你喜欢白昼，还是月色？'],
  about: [Moon, '关于露娜桌宠', '很高兴与你相遇。'],
  archive: [Archive, '档案迁移', '换一张书桌，也别忘了带上手账。'],
} as const;
type SettingsTab = keyof typeof pages;

// The first page is the landing page. A shortcut changes the same single
// selection, so header links and validation errors always reveal its group.
const groups = [
  [Sparkles, '陪伴总览', ['home', 'about']],
  [Moon, '露娜与朝日', ['persona']],
  [Heart, '陪伴方式', ['companion', 'speech']],
  [ImageIcon, '立绘与生活', ['appearance', 'furniture']],
  [PanelsTopLeft, '场景联动', ['work', 'entertainment', 'desktop']],
  [Clock, '时间与日程', ['time']],
  [Wand2, '智能引擎', ['provider', 'budget']],
  [Shield, '记忆、隐私与系统', ['records', 'privacy', 'storage', 'manor', 'archive']],
] as const satisfies readonly (readonly [typeof Moon, string, readonly SettingsTab[]])[];

const TONE_OPTIONS: Array<{ id: PersonaTone; title: string; desc: string }> = [
  {
    id: 'balanced-warm',
    title: '温柔偏多 · 毒舌傲娇',
    desc: '细腻体贴、护短温柔，同时保留露娜标志性的大小姐傲娇与轻巧毒舌。',
  },
  {
    id: 'classic-tsundere',
    title: '经典傲娇 · 毒舌锐评',
    desc: '口嫌体正直感更足，嘴上挑剔嫌弃，关键时刻依旧稳稳照顾你。',
  },
  {
    id: 'gentle-companion',
    title: '柔和优雅 · 轻柔陪伴',
    desc: '温润平和的深交陪伴感，保留清贵气度与恰到好处的小打趣。',
  },
];

const PROVIDER_CARDS: Array<{ kind: ProviderKind; title: string; desc: string }> = [
  {
    kind: 'offline',
    title: '离线陪伴',
    desc: '内置手写露娜台词库，零网络依赖、零额度消耗。',
  },
  {
    kind: 'gemini-api',
    title: 'Gemini API',
    desc: '直连 Google Gemini，响应迅捷且支持直接看截图。',
  },
  {
    kind: 'agy-cli',
    title: 'Antigravity 对话',
    desc: '通过官方 agy CLI 调用，消耗你的 Antigravity 账号额度。',
  },
  {
    kind: 'openai-compat',
    title: 'DeepSeek / OpenAI / 本地',
    desc: '支持 DeepSeek、OpenAI、按需本地 Ollama / LM Studio 或自定义接口。',
  },
];

export function SettingsModal({
  open,
  settings,
  standalone = false,
  initialJournal = false,
  initialBudget = false,
  onOpenBudgetConsumed,
  journalUnread = false,
  onOpenJournalConsumed,
  onSave,
  onClose,
  onDragMove,
  onDragEnd,
}: SettingsModalProps) {
  const [tab, selectTab] = useState<SettingsTab>('home');
  const body=useRef<HTMLDivElement>(null);
  const [back,remember]=useState<{tab:SettingsTab;top:number;opened:number[]}>();
  const [destination,locate]=useState<{target?:string;top?:number;opened?:number[]}>();
  function setTab(page:SettingsTab,target?:string) {
    if(page!==tab && body.current) {
      const opened=Array.from(body.current.querySelectorAll('details')).flatMap((d,i)=>d.open?[i]:[]);
      remember({tab,top:body.current.scrollTop,opened});
    }
    selectTab(page);
    locate({target});
  }
  useEffect(()=>{
    const panel=body.current;
    if(!panel||!destination)return;
    panel.querySelectorAll('details').forEach((d,i)=>{if(destination.opened?.includes(i))d.open=true;});
    const hit=destination.target&&panel.querySelector<HTMLElement>(destination.target);
    if(!hit){panel.scrollTop=destination.top??0;return;}
    for(let el:HTMLElement|null=hit;el&&el!==panel;el=el.parentElement)
      if(el instanceof HTMLDetailsElement)el.open=true;
    const timer=requestAnimationFrame(()=>{
      hit.scrollIntoView({block:'center'});
      hit.animate([{outline:'2px solid var(--manor-gold)'},{outline:'2px solid transparent'}],1200);
    });
    return ()=>cancelAnimationFrame(timer);
  },[destination,tab]);
  const [journal, showJournal] = useState(false);
  const [budgetRequest, requestBudget] = useState(false);
  function visitBudget() {
    requestBudget(false);
    showJournal(false);
    selectTab('budget');
    locate({});
  }
  useEffect(() => {
    if (!open || !initialBudget) return;
    if (journal) requestBudget(true);
    else visitBudget();
    onOpenBudgetConsumed?.();
  }, [open, initialBudget, onOpenBudgetConsumed, journal]);
  useEffect(() => {
    if (!open || !journal) { requestBudget(false); return; }
    const backToSettings = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      showJournal(false);
    };
    window.addEventListener('keydown', backToSettings, true);
    return () => window.removeEventListener('keydown', backToSettings, true);
  }, [open, journal]);
  useEffect(() => {
    if (open && standalone && initialJournal) {
      showJournal(true);
      onOpenJournalConsumed?.();
    }
  }, [open, standalone, initialJournal, onOpenJournalConsumed]);
  const [draft, setDraft] = useState<LunaSettings>(settings);
  const [quietInput, setQuietInput] = useState<QuietAppRule>({ exe: '', mode: 'quiet' });
  const [privateInput, setPrivateInput] = useState('');
  const [confirmed, confirmRisk] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [testing, setTesting] = useState(false);
  const [healthResult, setHealthResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [checkingCli, setCheckingCli] = useState(false);
  const [cliResult, setCliResult] = useState<{ path: string; ok: boolean; detail: string } | null>(null);
  const healthRequest = useRef(0);
  const cliRequest = useRef(0);
  useEffect(() => {
    setHealthResult(null);
    setTesting(false);
    return () => { healthRequest.current++; };
  }, [open, draft.activeProvider, draft.engines?.revision, draft.engines?.currentId,
    draft.openaiCompat.preset, draft.openaiCompat.model, draft.openaiCompat.baseUrl,
    draft.openaiCompat.apiKey, draft.openaiCompat.hasApiKey, draft.openaiCompat.apiKeyLocked,
    draft.gemini.apiKey, draft.gemini.hasApiKey, draft.gemini.apiKeyLocked, draft.gemini.model, draft.gemini.thinkingLevel]);
  useEffect(() => {
    setCliResult(null);
    setCheckingCli(false);
    return () => { cliRequest.current++; };
  }, [open, draft.activeProvider, draft.engines?.revision, draft.agyCli.binaryPath, draft.agyCli.model]);
  const { dragging, dragHandlers } = usePanelDrag(open, onDragMove, onDragEnd);
  const lastOpenSettings = useRef<LunaSettings | null>(null);
  const journalSave = useRef<(JournalSave & { confirmed: boolean }) | null>(null);
  const [receipt, settle] = useState(0);

  useEffect(() => {
    if (!open) {
      showJournal(false);
      selectTab('home');
      remember(undefined);
      locate(undefined);
      confirmRisk('');
    }
    const previous = lastOpenSettings.current;
    if (open && settings === previous) return;
    const local = previous && journalSave.current && matchesJournalSave(previous, settings, journalSave.current)
      ? journalSave.current : undefined;
    // The main process can broadcast before the IPC promise resolves. Don't
    // trust even a perfect public match until this window's save succeeds.
    if (open && local && !local.confirmed) return;
    if (!open || local || previous?.engines?.revision !== settings.engines?.revision) journalSave.current = null;
    lastOpenSettings.current = open ? settings : null;
    if (open) {
      if (previous && previous !== DEFAULT_SETTINGS) {
        setDraft(prev => refreshDraft(previous, prev, settings, local));
        return;
      }
      setDraft(structuredClone(settings));
      setSaveError('');
      setQuietInput({ exe: '', mode: 'quiet' });
      setPrivateInput('');
      setHealthResult(null);
      setCliResult(null);
    }
  }, [open, settings, receipt]);

  const manor = useManor(draft.manor);
  const night = manor['data-manor'] === 'night';
  if (!open) return null;

  const { framing } = draft.appearance;
  const scale = activeScale(draft.appearance);
  const setScale = (value: number) => setDraft(prev => ({
    ...prev,
    appearance: {
      ...prev.appearance,
      ...normalizeScales(prev.appearance),
      [prev.appearance.framing === 'full' ? 'fullScale' : 'petScale']: value,
    },
  }));

  const pendingApp = pendingQuietApp(draft.watchers.quietApps ?? [], quietInput);
  const pendingPrivate = pendingPrivateApp(draft.watchers.privateApps ?? [], privateInput);
  const invalidList = pendingApp.error ? '应用名单' : pendingPrivate.error ? '隐私排除名单' : '';
  const invalidFocus = invalidFocusField(draft.watchers);
  const entertainment = draft.entertainment ?? defaultEntertainment;
  const invalidEntertainment = entertainmentError(entertainment);
  const invalidDraft = !!invalidEntertainment || !!invalidList || !!invalidFocus;
  const changeWatchers = (patch: Partial<LunaSettings['watchers']>) =>
    setDraft(prev => ({ ...prev, watchers: { ...prev.watchers, ...patch } }));
  const applyOpenAIPreset = (preset: OpenAIPresetId) => {
    if (preset === 'custom') {
      setDraft((prev) => ({
        ...prev,
        openaiCompat: { ...prev.openaiCompat, preset },
      }));
      return;
    }
    const spec = OPENAI_PRESETS[preset];
    setDraft((prev) => {
      const sameUrl = spec.baseUrl === prev.openaiCompat.baseUrl;
      return selectProvider(prev, 'openai-compat', {
        ...prev.openaiCompat, preset, baseUrl: spec.baseUrl, model: spec.defaultModel,
        ...(!sameUrl && { apiKey: '', hasApiKey: false, apiKeyLocked: false }),
      });
    });
  };

  const handleTestConnection = async () => {
    const request = ++healthRequest.current;
    setTesting(true);
    setHealthResult(null);
    try {
      const res = await window.luna.checkProviderHealth(draft);
      if (healthRequest.current === request) setHealthResult(res);
    } catch {
      if (healthRequest.current === request) setHealthResult({ ok: false, detail: '连接测试未完成，设置未更改。' });
    } finally {
      if (healthRequest.current === request) setTesting(false);
    }
  };

  const changeAppearanceStart = (autoStart:boolean) =>
    setDraft(prev => ({...prev,appearance:{...prev.appearance,autoStart}}));
  const reduced = reductions(settings,draft);
  const changedModel = !destinationChanged(settings, draft) && (draft.activeProvider === 'openai-compat'
    ? draft.openaiCompat.model !== settings.openaiCompat.model
    : draft.activeProvider === 'gemini-api' && draft.gemini.model !== settings.gemini.model);
  const warnings = [
    settings.remarkRetentionPending && draft.remarkRetentionPending === false
      ? `将按当前上限整理旧吐槽。AI 吐槽 ${draft.remarks.limitAI} 条、${draft.remarks.daysAI} 天，本地吐槽 ${draft.remarks.limit} 条、${draft.remarks.days} 天。超出范围的记录将删除。` : '',
    shouldPauseSharing(settings,draft) ? '若实际更换服务、配置、地址或密钥，保存后会暂停资料分享和后台 AI。重填原密钥不会自动暂停。请在「资料权限」核对。' : '',
    reduced.length ? '减少记录或缩短期限（'+reduced.map(k=>sourceNames[k]).join('、')+'）会清除旧备份与回退点，相关记忆和手账可能提前到期。' : '',
    settings.autoBackup&&!draft.autoBackup?'关闭自动备份会清理本机自动备份。':'',
    (['dailyCalls','dailyTokens','dailyCost'] as const).some(k=>settings.apiBudget[k]>0&&(!draft.apiBudget[k]||draft.apiBudget[k]>settings.apiBudget[k]))||
      (settings.apiBudget.includeChat&&!draft.apiBudget.includeChat)?'将放宽每日预算保护，实际费用可能增加。':'',
  ].filter(Boolean).join(' ');
  const risk = warnings ? JSON.stringify([warnings,draft.apiBudget,draft.memoryPolicy]) : '';
  const handleSaveClick = async () => {
    if (invalidDraft) return;
    if (risk && risk!==confirmed) { confirmRisk(risk); return; }
    setSaving(true);
    setSaveError('');
    try {
      const watchers = { ...draft.watchers };
      if (pendingApp.rule) watchers.quietApps = [...(watchers.quietApps ?? []), pendingApp.rule];
      if (pendingPrivate.exe) watchers.privateApps = [...(watchers.privateApps ?? []), pendingPrivate.exe];
      await onSave(settingsEdits(settings, { ...draft, watchers, ...(draft.guide?.welcome?{guide:{...draft.guide,welcome:false}}:{}) }, true));
      onClose();
    } catch (error) {
      const message = String(error);
      setSaveError(message.includes('系统加密暂不可用') ? '系统加密不可用，未保存密钥。请恢复系统加密后重试。'
        : message.includes('快捷键不可用') ? '快捷键不可用，请换一个组合。'
        : message.includes('无法解密') ? '当前密钥无法解密，请先更换或清除。'
        : message.includes('模型或授权已更改') ? '模型或授权已更改，请重新打开偏好设置。'
        : message.includes('远程接口请使用 HTTPS') ? '远程接口请使用 HTTPS，仅本机模型可使用 HTTP。'
        : message.includes('接口地址请勿') ? '接口地址请勿包含账号、密钥或查询参数。请将密钥填入 API Key。'
        : '未能保存设置。草稿仍在，请检查后重试。');
    } finally {
      setSaving(false);
    }
  };

  const checkCli = async () => {
    const request = ++cliRequest.current;
    const path = draft.agyCli.binaryPath;
    setCheckingCli(true);
    setCliResult(null);
    try {
      const result = await window.luna.checkProviderHealth({ ...draft, activeProvider: 'agy-cli' });
      if (cliRequest.current === request) setCliResult({ ...result, path });
    } catch {
      if (cliRequest.current === request) setCliResult({ path, ok: false, detail: '未能完成 agy 检测，请重试' });
    } finally {
      if (cliRequest.current === request) setCheckingCli(false);
    }
  };

  const [, heading, items] = groups.find(([, , keys]) => keys.some(key => key === tab))!;
  const visible = items.filter(key => key !== 'archive' || standalone);
  const jump = (page: SettingsTab, label: string = pages[page][1]) =>
    <button type="button" className="luna-mini-link-btn" data-jump={page} onClick={() => setTab(page)}>{label}</button>;

  const model=modelPermission(settings,draft);
  const suggest = (model: string, profileId?: string) => setDraft(live => suggestModel(live, draft, model, profileId));
  const targetReady=!!model.label || draft.activeProvider==='agy-cli' && settings.activeProvider==='agy-cli' &&
    draft.agyCli.binaryPath===settings.agyCli.binaryPath && draft.agyCli.model===settings.agyCli.model;
  const skipGuide = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      // Submit only the welcome flag. Do not commit or discard other draft edits.
      if (!window.luna.skipGuide) throw Error();
      await window.luna.skipGuide();
      setDraft(prev => prev.guide ? { ...prev, guide: { ...prev.guide, welcome: false } } : prev);
    } catch {
      setSaveError('未能保存跳过引导的选择，请检查目录是否可写后再试。');
    } finally { setSaving(false); }
  };
  const saveJournal = async (prefs: JournalPreferences) => {
    if (!window.luna.saveJournalPreferences || journalSave.current) throw Error();
    const request = { revision: settings.engines?.revision ?? 0, prefs, confirmed: false };
    journalSave.current = request;
    setSaving(true);
    try {
      const result = await window.luna.saveJournalPreferences(prefs, request.revision);
      if (!matchesJournalSave(settings, result, request)) throw Error('模型或授权已更改');
      request.confirmed = true;
    } catch (error) {
      if (journalSave.current === request) journalSave.current = null;
      throw error;
    } finally {
      settle(value => value + 1);
      setSaving(false);
    }
  };
  const guide = { draft, saved: settings, skipGuide, saving, change: (next:LunaSettings)=>{
    if(next.memoryPolicy!==draft.memoryPolicy) {
      if(next.autonomy.recall&&!choiceSources.some(id=>mayRecallForChoice(next,id))) next={...next,autonomy:{...next.autonomy,recall:false}};
      if(!memorySources.some(id=>mayShareMemory(next,id,'diary','primary'))) next={...next,journal:{...next.journal,diary:false,essay:false}};
    }
    setDraft(next);
  }, go:setTab, onOpenJournal: standalone ? () => showJournal(true) : undefined, journalUnread };
  const dirty = Object.keys(settingsEdits(settings,draft)).length > 0 || pendingApp.rule || pendingPrivate.exe;
  const dialog = (
    <div
      data-interactive="true"
      className="luna-glass-panel luna-settings-modal"
      {...manor} data-section={journal ? 'journal' : tab} aria-label="露娜偏好设置"
      role="dialog"
      aria-modal="true"
    >
      <header
        className={`luna-panel-header ${onDragMove ? 'luna-modal-drag-handle' : ''} ${dragging ? 'is-dragging' : ''}`}
        title={onDragMove ? '按住标题栏可拖动设置窗口' : undefined}
        {...dragHandlers}
      >
          <div className="manor-title"><span>☾</span> 樱屋敷 <i>✧</i></div>
          {standalone && <button type="button" className="journal-launch" onClick={() => showJournal(!journal)}>
            {journal ? <><ChevronLeft size={16} />返回偏好</> : <><BookOpen size={16} />露娜的手账{journalUnread && <span className="luna-unread-dot" />}</>}
          </button>}
          {!journal &&
          <button type="button" className="manor-switch" onClick={() => setTab('manor')} title="更换主题与不透明度">
            {night ? <Moon size={18}/> : <Sun size={18}/>}{night ? '月下洋馆' : '樱花庭院'}
          </button>}
          <button type="button" className="luna-icon-btn" onClick={onClose} title="关闭设置"><X size={18} /></button>
        </header>
        {journal ? <Journal settings={settings} draft={draft} close={() => showJournal(false)}
          budgetRequest={budgetRequest} stay={() => requestBudget(false)} visitBudget={visitBudget}
          change={journal => setDraft(prev => ({ ...prev, journal }))}
          onSaveJournal={window.luna.saveJournalPreferences ? saveJournal : undefined}
          permissions={() => { showJournal(false); setTab('records'); }} /> : <>
        <nav className="luna-tabs manor-groups" aria-label="设置分类">
          <SettingsSearch standalone={standalone} go={setTab}/>
          {groups.map(([Icon, name, keys]) => {
            const active = keys === items;
            return <button type="button" key={keys[0]} data-section={keys[0]} aria-pressed={active}
              className={'luna-tab-btn' + (active ? ' is-active' : '')}
              onClick={() => setTab(keys[0])}><Icon size={18} />{name}</button>;
          })}
          <div className="manor-estate" aria-hidden />
        </nav>
        <div className="luna-settings-body" key={tab} ref={body}>
          <div className="manor-banner" aria-hidden>
            <div className="manor-portrait" />
            <h2>{tab === 'about' ? '关于露娜桌宠' : heading}</h2>
            <span>{tab === 'companion' || tab === 'home' ? (draft.persona.userTitle || '朝日') + '，' : ''}
              {night && tab === 'companion' ? '再陪我一会儿，好吗？' : pages[tab][2]}</span>
          </div>
          {visible.length > 1 && <nav className="manor-subnav" aria-label={heading + '分页'}>
            {visible.map(key => {
              const [Icon, label] = pages[key];
              return <button type="button" data-page={key} key={key} aria-pressed={key === tab}
                onClick={() => setTab(key)}><Icon size={16} />{label}</button>;
            })}
          </nav>}
          {tab === 'provider' && <Intelligence {...guide} />}
          {(tab==='time'||tab==='work'||tab==='entertainment') && <SceneOptions {...guide} kind={tab} />}
          {tab === 'privacy' && <PrivacyOptions {...guide} />}
          {tab === 'records' && <MemoryOptions {...guide} />}
          {tab === 'about' && <About go={setTab} />}
          {tab === 'home' && <Overview {...guide} />}
          {tab === 'speech' && <SpeechOptions {...guide} />}
          {tab==='speech'&&!targetReady&&draft.activeProvider!=='offline'&&<p className="luna-hint">{model.reason} 请先补全模型配置。权限在保存后生效。</p>}
          {tab === 'furniture' && <LifeOptions {...guide} />}
          {tab === 'archive' && standalone && <ArchiveSettings settings={settings} autoBackup={draft.autoBackup}
            change={autoBackup => setDraft(prev => ({ ...prev, autoBackup }))} />}
          {tab === 'furniture' && <FurnitureSettings draft={draft}
            change={furniture => setDraft(prev => ({ ...prev, furniture }))} />}
          {tab === 'manor' && <div className="luna-form-stack">
            <label className="luna-switch-row">登录 Windows 时启动露娜
              <input type="checkbox" disabled={exampleBuild} checked={!exampleBuild && draft.appearance.autoStart === true}
                onChange={e => changeAppearanceStart(e.currentTarget.checked)} />
            </label>
            <span className="luna-hint">仅便携成品生效。移动或删除文件夹前请先关闭并保存。</span>
            <label className="luna-label">唤起对话快捷键
              <input className="luna-input" placeholder="Alt+L" value={draft.appearance.globalHotkey}
                onChange={e => {
                  const globalHotkey = e.currentTarget.value;
                  setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, globalHotkey } }));
                }} />
            </label>
            <ManorSettings value={draft.manor} change={manor => setDraft(prev => ({ ...prev, manor }))} />
          </div>}
          {tab === 'privacy' && !targetReady && draft.activeProvider!=='offline' && <p className="luna-hint">请先补全模型配置。聊天情境和点评权限在保存后生效。</p>}
          {tab === 'privacy' && <ChatContextSettings value={draft.chatContext} provider={targetReady?draft.activeProvider:'offline'}
            change={chatContext => setDraft(prev => ({ ...prev, chatContext }))} />}
          {tab === 'records' && standalone && <MemoryNotebook settings={settings} draft={draft} />}
          {tab === 'records' && <details className="guide-more" id="memory-matrix"><summary>高级设置 · 13 类来源、期限与模型用途</summary><MemoryPermissions saved={settings} settings={draft}
            model={model} onNavigate={setTab}
            change={memoryPolicy => guide.change({...draft,memoryPolicy})} /></details>}

          {tab === 'storage' && settings.remarkRetentionPending && <section className="luna-subcard">
            <strong className="luna-label">已保护旧吐槽记录</strong>
            <p className="luna-hint">未找到原来的保存规则。请先核对下面两栏的天数和条数。暂不勾选时，旧记录保持原样，暂停新增和整理。</p>
            <label className="luna-switch-row">
              <span>保存时按下方规则恢复记录并删除超限内容</span>
              <input type="checkbox" id="luna-restore-remark-retention" checked={draft.remarkRetentionPending === false}
                onChange={e => {
                  const pending = !e.currentTarget.checked;
                  setDraft(prev => ({ ...prev, remarkRetentionPending: pending }));
                }} />
            </label>
          </section>}
          {(tab === 'privacy' || tab === 'speech' || tab === 'budget' || tab === 'storage') &&
            <RemarkSettings tab={tab} open={setTab}
            value={draft.remarks} provider={targetReady ? draft.activeProvider : 'offline'} speak={draft.appearance.motionLines !== false}
            setSpeak={motionLines => setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, motionLines } }))}
            budget={draft.apiBudget} changeBudget={apiBudget => setDraft(prev => ({ ...prev, apiBudget }))}
            change={remarks => setDraft(prev => ({ ...prev, remarks }))} />}
          {tab === 'speech' && <details className="guide-more"><summary>高级设置 · AI 每小时上限与尝试比例</summary>
            <UsagePreset settings={draft} change={remarks => setDraft(prev => ({ ...prev, remarks }))} /></details>}
          {(tab === 'work' || tab === 'entertainment' || tab === 'desktop') &&
            <div className="manor-links"><span>分别管理</span>{jump('privacy', '聊天与点评权限')}{jump('records')}{jump('speech')}</div>}
          {tab === 'entertainment' && (
            <EntertainmentSettings value={entertainment} speech={draft.appearance.motionLines !== false}
              excluded={[...(draft.watchers.privateApps ?? []), ...(draft.watchers.appQuietEnabled
                ? draft.watchers.quietApps.map(rule => rule.exe) : [])]}
              change={next => setDraft(prev => ({ ...prev, entertainment: next }))} />
          )}
          {tab === 'persona' && (
            <div className="luna-form-stack">
              <div className="luna-field">
                <label className="luna-label">露娜对你的称呼</label>
                <div className="luna-preset-row">
                  {USER_TITLE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`luna-pill-option ${
                        draft.persona.userTitle === preset ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          persona: { ...prev.persona, userTitle: preset },
                        }))
                      }
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  className="luna-input"
                  value={draft.persona.userTitle}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      persona: { ...prev.persona, userTitle: e.target.value },
                    }))
                  }
                  placeholder="也可以输入任何你喜欢的昵称…"
                  maxLength={24}
                />
                <span className="luna-hint">
                  预览：「早安，{draft.persona.userTitle.trim() || '你'}。今天也由我来陪着你哦。」
                </span>
              </div>

              <div className="luna-field">
                <label className="luna-label">露娜的语气倾向</label>
                <div className="luna-card-list">
                  {TONE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`luna-choice-card ${
                        draft.persona.tone === opt.id ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          persona: { ...prev.persona, tone: opt.id },
                        }))
                      }
                    >
                      <div className="luna-choice-title">{opt.title}</div>
                      <div className="luna-choice-desc">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <details className="guide-more"><summary>高级设置 · 自定义补充提示词</summary>
              <div className="luna-field">
                <textarea
                  rows={4}
                  className="luna-textarea bordered"
                  value={draft.persona.customPrompt}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      persona: { ...prev.persona, customPrompt: e.target.value },
                    }))
                  }
                  placeholder="例如：我最近在赶项目，希望你在我熬夜时更温柔地提醒我；平时聊轻松话题可以多开点小玩笑。"
                />
                <span className="luna-hint">
                  写在这里的内容会自动融入露娜的对话设定里，不会影响她正常的表情切换。
                </span>
              </div></details>
            </div>
          )}

          {tab === 'provider' && (
            <div className="luna-form-stack">
              <div className="luna-field">
                <label className="luna-label">当前模型 · 聊天、日常、工作与娱乐</label>
                <div className="luna-provider-grid">
                  {PROVIDER_CARDS.map((card) => (
                    <button
                      key={card.kind}
                      type="button"
                      className={`luna-choice-card ${
                        draft.activeProvider === card.kind ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        setDraft(prev => selectProvider(prev, card.kind));
                        setHealthResult(null);
                      }}
                    >
                      <div className="luna-choice-title">{card.title}</div>
                      <div className="luna-choice-desc">{card.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <span className="luna-hint">实际更换引擎、配置、地址或密钥会暂停原有资料分享和后台 AI。只重填原密钥不会自动暂停。保存后请到「资料权限」核对。聊天记录和单价按配置区分。</span>
              {changedModel && <span role="status" className="luna-hint">同一服务和账号下只换模型会沿用授权和单价。请核对新模型的资料处理方式和{jump('budget', '用量与预算')}中的单价。</span>}
              {draft.activeProvider === 'gemini-api' && (
                <div className="luna-subcard">
                  <div className="luna-field">
                    <div className="luna-status-row">
                      <label className="luna-label">Gemini API Key</label>
                      {(draft.gemini.hasApiKey || draft.gemini.apiKey) && (
                        <button
                          type="button"
                          className="luna-mini-link-btn"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              gemini: { ...prev.gemini, apiKey: '', hasApiKey: false, apiKeyLocked: false },
                            }))
                          }
                        >
                          清除密钥
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      className="luna-input"
                      value={draft.gemini.apiKey}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          gemini: { ...prev.gemini, apiKey: e.target.value, apiKeyLocked: false },
                        }))
                      }
                      placeholder={
                        draft.gemini.apiKeyLocked
                          ? '旧密文当前无法解密，请重新输入新密钥或点击清除'
                          : draft.gemini.hasApiKey
                            ? '已加密保存（留空保持不变，输入新密钥可替换）'
                            : '粘贴你的 Google AI Studio API Key'
                      }
                    />
                    {draft.gemini.apiKeyLocked && (
                      <span className="luna-hint">
                        已保存的加密密钥当前无法解密，原密文已保留；重新粘贴密钥并保存即可恢复。
                      </span>
                    )}
                  </div>
                </div>
              )}

              {draft.activeProvider === 'openai-compat' && (
                <div className="luna-subcard">
                  <div className="luna-field">
                    <label className="luna-label">快捷服务预设</label>
                    <div className="luna-preset-row">
                      {(['deepseek', 'openai', 'ollama', 'lmstudio', 'custom'] as OpenAIPresetId[]).map(
                        (preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`luna-pill-option ${
                              draft.openaiCompat.preset === preset ? 'is-active' : ''
                            }`}
                            onClick={() => applyOpenAIPreset(preset)}
                          >
                            {preset === 'custom' ? '自定义' : OPENAI_PRESETS[preset].label}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                  <div className="luna-field">
                    <label className="luna-label">接口地址 (Base URL)</label>
                    <input
                      type="text"
                      className="luna-input"
                      value={draft.openaiCompat.baseUrl}
                      onChange={(e) => {
                        const nextUrl = e.target.value;
                        setDraft(prev => selectProvider(prev, 'openai-compat', {
                          ...prev.openaiCompat, baseUrl: nextUrl,
                          ...(prev.openaiCompat.baseUrl !== nextUrl && { apiKey: '', hasApiKey: false, apiKeyLocked: false }),
                        }));
                      }}
                    />
                  </div>
                  <div className="luna-field">
                    <div className="luna-status-row">
                      <label className="luna-label">API Key（本地 Ollama / LM Studio 可留空）</label>
                      {(draft.openaiCompat.hasApiKey || draft.openaiCompat.apiKey) && (
                        <button
                          type="button"
                          className="luna-mini-link-btn"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              openaiCompat: { ...prev.openaiCompat, apiKey: '', hasApiKey: false, apiKeyLocked: false },
                            }))
                          }
                        >
                          清除密钥
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      className="luna-input"
                      value={draft.openaiCompat.apiKey}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          openaiCompat: { ...prev.openaiCompat, apiKey: e.target.value, apiKeyLocked: false },
                        }))
                      }
                      placeholder={
                        draft.openaiCompat.apiKeyLocked
                          ? '旧密文当前无法解密，请重新输入新密钥或点击清除'
                          : draft.openaiCompat.hasApiKey
                            ? '已加密保存（留空保持不变，更换地址后需重填）'
                            : '填写对应服务的 API Key（本地服务可留空）'
                      }
                    />
                    {draft.openaiCompat.apiKeyLocked && (
                      <span className="luna-hint">
                        已保存的加密密钥当前无法解密，原密文已保留；重新粘贴密钥并保存即可恢复。
                      </span>
                    )}
                  </div>
                </div>
              )}

              {draft.activeProvider !== 'offline' && (
                <ModelPicker key={draft.activeProvider} draft={draft} suggest={suggest} onChange={patch => {
                  setHealthResult(null);
                  setDraft(prev => ({ ...prev, ...patch }));
                }} />
              )}

              <details className="guide-more"><summary>高级设置 · 备用模型、分项授权与单价</summary>
              <EngineProfiles saved={settings} draft={draft} suggest={suggest} change={next => {
                setHealthResult(null);
                setDraft(next);
              }} /></details>

              <label className="luna-switch-row">
                <span>模型均未响应时，本轮改用离线台词</span>
                <input
                  type="checkbox"
                  checked={draft.fallbackToOffline}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, fallbackToOffline: e.target.checked }))
                  }
                />
              </label>

              {draft.activeProvider !== 'agy-cli' && <div className="luna-health-bar">
                <button
                  type="button"
                  className="luna-secondary-btn"
                  onClick={handleTestConnection}
                  disabled={testing}
                >
                  <Sparkles size={14} />
                  {testing ? '检测中…' : '仅测试连接'}
                </button>
                {healthResult && (
                  <div className={`luna-health-result ${healthResult.ok ? 'is-ok' : 'is-fail'}`}>
                    {healthResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                    <span>{healthResult.detail}</span>
                  </div>
                )}
              </div>}

              <details className="guide-more"><summary>高级设置 · Antigravity 路径与检测</summary>
              <div className="luna-subcard">
                <div className="luna-status-row">
                  <label className="luna-label" htmlFor="agy-path">Antigravity CLI 路径（可选）</label>
                  <button type="button" className="luna-mini-link-btn" title="仅检测 agy CLI"
                    disabled={checkingCli} onClick={checkCli}>
                    {checkingCli ? '检测中…' : '仅检测 agy CLI'}
                  </button>
                </div>
                <input id="agy-path" type="text" className="luna-input"
                  value={draft.agyCli.binaryPath}
                  onChange={(e) => {
                    const binaryPath = e.target.value;
                    setCliResult(null);
                    setDraft(prev => ({ ...prev, agyCli: { ...prev.agyCli, binaryPath } }));
                  }}
                  placeholder="agy.exe 或它所在的文件夹，留空自动查找"
                />
                <span className="luna-hint">
                  {draft.agyCli.binaryPath !== settings.agyCli.binaryPath
                    ? '路径尚未保存。检测使用当前输入，点「保存设置」后再去状态卡手动刷新额度。'
                    : '可填 agy.exe 的完整路径或所在目录。检测只读版本号，不会查询额度或切换对话引擎。'}
                </span>
                {cliResult && cliResult.path === draft.agyCli.binaryPath && (
                  <div role="status" className={`luna-health-result ${cliResult.ok ? 'is-ok' : 'is-fail'}`}>
                    {cliResult.detail}
                  </div>
                )}
              </div></details>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="luna-form-stack">
              <div className="luna-field">
                <label className="luna-label" htmlFor="luna-framing">桌面构图</label>
                <select id="luna-framing" className="luna-input" value={draft.appearance.framing ?? 'close'}
                  onChange={e => {
                    const framing = e.target.value === 'full' ? 'full' : 'close';
                    setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, framing } }));
                  }}>
                  <option value="close">膝上近景</option>
                  <option value="full">全身</option>
                </select>
                <span className="luna-hint">也可以右键露娜，直接切换近景或全身姿势。读手账时会继续当前动作。</span>
              </div>
              <PosturePreferences appearance={draft.appearance}
                change={patch => setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, ...patch } }))} />
              <div className="luna-field">
                <div className="luna-status-row">
                  <label className="luna-label" htmlFor="luna-scale">{framing === 'full' ? '全身' : '近景'}画框高度</label>
                  <span className="luna-status-metric">
                    {Math.round(standardHeight(framing) * scale)} 像素 · {Math.round(scale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  id="luna-scale"
                  aria-valuetext={Math.round(standardHeight(framing) * scale) + ' 像素'}
                  min={minScale}
                  max={maxScale(framing)}
                  step={0.05}
                  value={scale}
                  onChange={e => setScale(e.currentTarget.valueAsNumber)}
                  className="luna-range"
                />
                <div className="luna-scale-presets">
                  {scalePresets(framing).map(({label, scale: target}) => (
                    <button type="button" key={label} className="luna-chip-btn"
                      aria-pressed={Math.abs(scale - target) < .0001} onClick={() => setScale(target)}>
                      {label} · {Math.round(standardHeight(framing) * target)} 像素
                    </button>
                  ))}
                </div>
                <span className="luna-hint">近景和全身分别记住尺寸。可用空间不足时会自动缩小。{framing === 'full' && '推荐档的脸部大小接近标准近景。'}</span>
              </div>

              <label className="luna-switch-row">
                <span>始终置顶悬浮在桌面最前方</span>
                <input
                  type="checkbox"
                  checked={draft.appearance.alwaysOnTop}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      appearance: { ...prev.appearance, alwaysOnTop: e.target.checked },
                    }))
                  }
                />
              </label>

              <label className="luna-switch-row">
                <span>拖到屏幕左右边缘时自动贴边探头</span>
                <input
                  type="checkbox"
                  checked={draft.appearance.edgePeekEnabled}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      appearance: { ...prev.appearance, edgePeekEnabled: e.target.checked },
                    }))
                  }
                />
              </label>

              <section className="luna-subcard" id="luna-asahi-card" aria-label="朝日小助手">
                <strong className="luna-label">朝日小助手</strong>
                <div className="guide-choices" id="luna-asahi-enabled">
                  {([['smart', '智能（推荐）'], ['off', '关闭']] as const).map(([mode, label]) => {
                    const currentMode = draft.appearance.asahiMode === 'off' || draft.appearance.asahiEnabled === false ? 'off' : 'smart';
                    return <button key={mode} type="button" aria-pressed={currentMode === mode}
                      onClick={() => setDraft(prev => ({
                        ...prev,
                        appearance: { ...prev.appearance, asahiMode: mode, asahiEnabled: mode !== 'off' },
                      }))}>{label}</button>;
                  })}
                </div>
                <label className="luna-switch-row">
                  <span>对话窗口显示朝日 Q 版头像</span>
                  <input type="checkbox" checked={draft.appearance.asahiChatAvatar !== false}
                    onChange={e => {
                      const asahiChatAvatar = e.currentTarget.checked;
                      setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, asahiChatAvatar } }));
                    }} />
                </label>
                <label className="luna-switch-row">
                  <span>专注与日程桌面迷你小窗</span>
                  <input type="checkbox" checked={draft.appearance.miniTimerWidget !== false}
                    onChange={e => {
                      const miniTimerWidget = e.currentTarget.checked;
                      setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, miniTimerWidget } }));
                    }} />
                </label>
                <span className="luna-hint">毛绒小朝日可在工作或闲时环绕露娜，支持揪起全屏抛掷弹跳；免打扰与贴边时自动收起。</span>
              </section>

              <section className="luna-subcard" aria-label="樱屋敷轻特效">
                <strong className="luna-label">樱屋敷轻特效</strong>
                <label className="luna-switch-row">
                  <span>表情动作联动特效（推荐开启）</span>
                  <input
                    id="luna-reaction-effects"
                    type="checkbox"
                    checked={draft.appearance.reactionEffects !== false}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, reactionEffects: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="luna-switch-row">
                  <span>常驻樱花飘落</span>
                  <input
                    id="luna-sakura-petals"
                    type="checkbox"
                    checked={draft.appearance.sakuraPetals === true}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, sakuraPetals: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="luna-switch-row">
                  <span>常驻柔和微光</span>
                  <input
                    id="luna-soft-shimmer"
                    type="checkbox"
                    checked={draft.appearance.softShimmer === true}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, softShimmer: e.target.checked },
                      }))
                    }
                  />
                </label>
                <span className="luna-hint">
                  平时桌面保持干净，在开心、轻笑、摸头和好、打气安慰等互动瞬间短暂绽放樱花与微光；也可按需单独开启常驻飘落。自动避开脸部、眼睛、手势与手账。
                </span>
              </section>

            </div>
          )}
          {tab === 'desktop' && (
            <div className="luna-form-stack">
              <QuietPreferences
                settings={draft.watchers}
                input={quietInput}
                setInput={setQuietInput}
                pending={pendingApp}
                change={changeWatchers}
              />

              <DesktopReactionPreferences settings={draft.watchers} change={changeWatchers} />
              <ForegroundPreferences settings={draft.watchers} change={changeWatchers}
                input={privateInput} setInput={setPrivateInput} pending={pendingPrivate} />
            </div>
          )}
          {tab === 'time' && (
            <div className="luna-form-stack">
              <FocusSettings settings={draft.watchers} saved={settings.watchers} change={changeWatchers} />
              <section className="luna-subcard">
                <label className="luna-switch-row">
                  <strong className="luna-label">轻量日程</strong>
                  <input id="luna-schedule-enabled" type="checkbox" checked={draft.watchers.scheduleEnabled}
                    onChange={event => changeWatchers({ scheduleEnabled: event.currentTarget.checked })} />
                </label>
                <span className="luna-hint">
                  保存后在状态卡展开日程，按本机时间提醒。桌面只说到时间了，忙时可稍后查看。关闭会停止提醒，保留本机事项。
                </span>
              </section>
              <label className="luna-switch-row">
                <span>开启时段问候、久坐小憩与深夜催睡</span>
                <input
                  type="checkbox"
                  checked={draft.watchers.clockCareEnabled}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      watchers: { ...prev.watchers, clockCareEnabled: e.target.checked },
                    }))
                  }
                />
              </label>
              <div className="luna-two-col">
                <div className="luna-field">
                  <label className="luna-label" htmlFor="luna-late-night-start">深夜催睡起始时间</label>
                  <input
                    id="luna-late-night-start"
                    type="time"
                    className="luna-input"
                    disabled={!draft.watchers.clockCareEnabled}
                    value={draft.watchers.lateNightStart ?? (String(draft.watchers.lateNightHour).padStart(2, '0') + ':00')}
                    onChange={(e) => {
                      const lateNightStart = e.target.value || '23:00';
                      const hour = Number(lateNightStart.split(':')[0]);
                      setDraft((prev) => ({
                        ...prev,
                        watchers: { ...prev.watchers, lateNightStart, lateNightHour: Number.isFinite(hour) ? hour : prev.watchers.lateNightHour },
                      }));
                    }}
                  />
                </div>
                <div className="luna-field">
                  <label className="luna-label" htmlFor="luna-late-night-end">深夜催睡结束时间</label>
                  <input
                    id="luna-late-night-end"
                    type="time"
                    className="luna-input"
                    disabled={!draft.watchers.clockCareEnabled}
                    value={draft.watchers.lateNightEnd ?? '05:00'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        watchers: { ...prev.watchers, lateNightEnd: e.target.value || '05:00' },
                      }))
                    }
                  />
                </div>
              </div>
              <div className="luna-field">
                <label className="luna-label" htmlFor="luna-late-night-interval">重复催睡间隔（分钟，0 表示每晚只提醒一次）</label>
                <input
                  id="luna-late-night-interval"
                  type="number"
                  min={0}
                  max={240}
                  className="luna-input"
                  disabled={!draft.watchers.clockCareEnabled}
                  value={draft.watchers.lateNightIntervalMinutes ?? 45}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(240, Math.round(Number(e.target.value) || 0)));
                    setDraft((prev) => ({
                      ...prev,
                      watchers: { ...prev.watchers, lateNightIntervalMinutes: n },
                    }));
                  }}
                />
                <span className="luna-hint">支持跨零点作息（如 00:30 至 05:00）。露娜深夜犯困时段将自动跟随该区间。</span>
              </div>
            </div>
          )}
          {tab === 'work' && (
            <div className="luna-form-stack">
              <div className="luna-subcard">
                <div className="luna-status-row">
                  <label className="luna-label">工作时读手账，确认完成后浅笑</label>
                  <button
                    type="button"
                    className="luna-mini-link-btn"
                    onClick={() => void window.luna.openBridgePluginFolder()}
                  >
                    <FolderOpen size={12} />
                    打开桥接插件目录
                  </button>
                </div>
                <label className="luna-switch-row">
                  <span>观测本地 Codex 任务进度（只读）</span>
                  <input
                    type="checkbox"
                    checked={draft.watchers.codexEnabled}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        watchers: { ...prev.watchers, codexEnabled: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="luna-switch-row">
                  <span>接收 Antigravity 桥接状态同步</span>
                  <input
                    type="checkbox"
                    checked={draft.watchers.antigravityEnabled}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        watchers: { ...prev.watchers, antigravityEnabled: e.target.checked },
                      }))
                    }
                  />
                </label>
                <span className="luna-hint">
                  另需在 Antigravity 中启用「樱小路露娜状态桥接」。上方插件目录内有安装说明，当前接收端口为 {draft.watchers.bridgePort}。
                </span>
                <label className="luna-switch-row">
                  <span>任务提醒（关闭后仍会读手账）</span>
                  <input
                    type="checkbox"
                    checked={draft.watchers.announceTaskBubbles}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        watchers: { ...prev.watchers, announceTaskBubbles: e.target.checked },
                      }))
                    }
                  />
                </label>
              </div>
              <span className="luna-hint">到「主动说话」打开 AI 工作点评，可分别选择两款工具的触发时机。默认只点评状态。要分享提示词或公开进展的简述，需在「资料权限」单独授权。{jump('appearance', '朝日小助手设置')}</span>
              <TaskHintPanel saved={settings} draft={draft} />
            </div>
          )}
          {tab === 'companion' && (
            <div className="luna-form-stack">
              <CompanionshipSettings value={draft.companionship}
                draft={draft} saved={settings} onNavigate={setTab}
                onAutonomyChange={autonomy => setDraft(prev => ({ ...prev, autonomy }))}
                onChange={companionship => setDraft(prev => ({ ...prev, companionship }))}
                onApplySceneRates={rates => setDraft(prev => {
                  const prefs = prev.entertainment ?? defaultEntertainment;
                  return { ...prev, entertainment: { ...prefs,
                    music: { ...prefs.music, ...rates }, video: { ...prefs.video, ...rates }, game: { ...prefs.game, ...rates },
                  } };
                })} />
            </div>
          )}
        </div>

        <footer className="luna-modal-footer">
          {risk && risk===confirmed && !invalidDraft && <span className="guide-flag" role="alert">{warnings}</span>}
          {!saveError && !invalidDraft && !(risk && risk===confirmed) && <div className="manor-links manor-shortcuts" aria-label="常用设置">
            <button type="button" data-jump="desktop" className="luna-mini-link-btn" onClick={() => setTab('desktop')}>
              <BellOff size={14} />免打扰</button>
            {back&&<button className="luna-mini-link-btn" title={'返回'+pages[back.tab][1]} onClick={()=>{
              selectTab(back.tab);locate(back);remember(undefined);
            }}>‹ 返回</button>}
            {jump('speech')}{jump('budget','API 预算')}{dirty && <span className="guide-flag">未保存</span>}
          </div>}
          {saveError && <span className="luna-chatter-invalid" role="alert">{saveError}</span>}
          {invalidEntertainment && (
            <button type="button" className="luna-chatter-invalid" onClick={() => setTab('entertainment')}>娱乐陪伴 · {invalidEntertainment}</button>
          )}
          {invalidList && (
            <button type="button" className="luna-chatter-invalid" onClick={() => setTab('desktop')}>桌面感知 · 请检查{invalidList}</button>
          )}
          {!invalidList && invalidFocus && (
            <button type="button" className="luna-chatter-invalid" onClick={() => setTab('time')}>番茄钟 · {invalidFocus}请填 1 至 180 的整数</button>
          )}
          <button type="button" className="luna-secondary-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="luna-primary-btn"
            onClick={handleSaveClick}
            disabled={saving || invalidDraft}
          >
            <Save size={14} />
            {saving ? '保存中…' : risk && risk===confirmed ? '确认保存' : '保存设置'}
          </button>
        </footer>
        </>}
      </div>
  );

  return standalone ? dialog : <div className="luna-modal-backdrop">{dialog}</div>;
}
