// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import type { ProjectPage, ReleaseInfo, UpdateResult } from '../../shared/release';
import { getAsahiUiAssets } from '../asahi-ui';
import { exampleBuild } from '../../shared/public-repository.mjs';

const messages = {
  unconfigured: exampleBuild ? '开发示例默认关闭项目链接与更新检查。' : '公开仓库地址尚未确认，未联网。',
  unavailable: '暂时无法确认版本。请检查网络，或稍后再试。',
  current: '已是当前渠道的最新版本。',
  busy: '正在查询 GitHub…',
};
export function About({ go }: {go: (tab:'budget' | 'privacy')=>void}) {
  const [info,show] = useState<ReleaseInfo>();
  const [result,report] = useState<UpdateResult>();
  const [note,notify] = useState('');
  useEffect(() => {
    let active = true;
    void window.luna.releaseInfo?.().then(v=>{if(active) show(v);}).catch(()=>notify('版本信息暂不可用。'));
    return () => { active = false; };
  }, []);
  async function check() {
    if (!info?.configured) return;
    report({state:'busy'});
    try { const next = await window.luna.checkRelease!(); report(next.state==='busy'?{state:'unavailable'}:next); }
    catch { report({state:'unavailable'}); }
  }
  function link(page:ProjectPage, name:string) {
    return <button type="button" className="luna-mini-link-btn" disabled={!info?.configured}
      onClick={()=>void window.luna.openProjectPage?.(page).catch(()=>notify('无法打开项目页面。'))}>{name}</button>;
  }
  return <div className="luna-form-stack luna-about">
    <section className="guide-box">
      <div className="luna-status-row">
        <div><strong>露娜桌宠 · Luna Companion{exampleBuild && ' · 开发示例'}</strong><p>简体中文　Windows x64　{info && 'v'+info.version}</p></div>
        <img alt={exampleBuild ? '示例伙伴' : '小朝日'} width="66" height="70" style={{objectFit:'contain'}} src={getAsahiUiAssets().full}/>
      </div>
      <div className="guide-choices">
        <button type="button" data-check-release disabled={!info?.configured || result?.state==='busy'} onClick={check}>检查更新</button>
        {link('home','项目主页')}{link('releases','下载与更新记录')}{link('feedback','反馈问题')}
      </div>
      <small role="status">{result ? result.state === 'new' ? '发现新版本 v'+result.version+'，可前往下载页查看。' : messages[result.state]
        : info?.configured ? '仅点击后访问 GitHub，测试版包含预发布更新。不会自动下载。' : messages.unconfigured}</small>
    </section>
    <details className="guide-more" open><summary>帮助、隐私与费用</summary>
      <p>右键露娜可以选动作，双击打开聊天。离线陪伴无需密钥。接入模型后，聊天、点评和手账可能产生服务商费用。预算按本机记录估算。</p>
      <div className="manor-links">
        <button className="luna-mini-link-btn" onClick={()=>go('privacy')}>资料权限</button>
        <button className="luna-mini-link-btn" onClick={()=>go('budget')}>用量与预算</button>
        {link('help','使用教程')}{link('privacy','隐私说明')}
      </div>
    </details>
    <details className="guide-more"><summary>原作、致谢与许可</summary>
      <p>《近月少女的礼仪》／Navel · © Omegavision, Inc.</p>
      <p>免费非商业同人作品，未经官方背书。感谢原作团队与桌宠社区。</p>
      <p><strong>项目发起与制作统筹 · gyihao</strong></p>
      <p>桌宠的自制美术和自有代码全部由 AI 工具 Codex 和 Antigravity 完成。它们还提出了许多功能、界面和互动设计方案。</p>
      {exampleBuild ? <p>本示例使用所安装 Electron 自带的运行库。请查阅其运行目录中的 LICENSE 和 LICENSES.chromium.html 及各依赖的许可，分发前核对实际使用的组件与对应源码。</p>
        : <p>本软件使用 FFmpeg（LGPL-2.1-or-later）。FFmpeg © FFmpeg 项目开发者及各文件所列权利人。完整署名和许可见程序目录的 LICENSES.chromium.html。对应源码及构建说明见同版本的第三方源码附件。其余第三方条款见 THIRD_PARTY_NOTICES.txt 和 LICENSE。</p>}
      <p>自有代码与公开示例采用 MPL-2.0，允许按许可修改、再分发和商用。正式美术与展示图单独保留，详见 ASSETS.md。</p>
      {exampleBuild ? <p>本示例使用独立绘制的伙伴，未包含正式美术。许可全文见源码根目录 LICENSE。</p>
        : <p>欢迎分享项目链接。请勿转载或销售含正式美术的整包。使用说明见 LUNA_TERMS.txt，代码许可见 MPL-2.0.txt。第三方许可赋予的权利不受影响。</p>}
      <div className="manor-links">{link('source','本版源代码')}{link('credits','制作与特别感谢')}</div>
    </details>
    {info && <details className="guide-more"><summary>反馈前查看诊断摘要</summary>
      <p>{info.diagnostics}</p>
      <button className="luna-mini-link-btn" data-copy-summary onClick={()=>void window.luna.copyReleaseInfo?.()
        .then(()=>notify('已复制上方版本和运行环境信息。')).catch(()=>notify('复制失败，请手动复制。'))}>复制诊断摘要</button>
      <small>反馈时请勿附带密钥、聊天、个人路径或原始日志。</small>
    </details>}
    {note && <small role="status">{note}</small>}
  </div>;
}
