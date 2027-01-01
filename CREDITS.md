# 原作、制作与致谢

[返回首页](README.md) · [问题反馈与权利联系](SECURITY.md)

## 原作

《近月少女的礼仪》／《月に寄りそう乙女の作法》

Navel · © Omegavision, Inc.

桜小路ルナ、小倉朝日等原作角色及相关设定的权利归原权利人所有。感谢原作团队创造了露娜、朝日与樱屋敷。

露娜桌宠是出于个人兴趣制作、免费提供的非商业同人作品。与原作方没有官方合作或背书关系。原作素材与二次创作的范围请参阅 [Navel 著作权规定](https://project-navel.com/navel/copyright.html)和[版权问答](https://project-navel.com/navel/faq/copyright.html)。

## 这款桌宠是怎么做出来的

**项目发起与制作统筹 · gyihao**

大家好，我是 gyihao。作为项目发起人，我负责提出需求、决定方向、挑选造型，在自己的电脑上一轮轮试用、反馈和验收。

**桌宠的自制美术和自有代码全部由 AI 工具 Codex 和 Antigravity 完成。** 许多功能、界面和互动设计方案也是它们先提出的，再由我试用和取舍。

拿毛绒小朝日来说，画面里不同的表情来自分层美术，松手后的速度、反弹和回飞则由程序控制。首页用桌宠现有动作和模拟资料演示互动。《藏在裙摆里的月亮》是为演示创作的同人小故事，未摘录游戏剧本，也没有使用玩家的聊天记录。Codex 和 Antigravity 也参与了代码审查、测试和文档编写。

以上分工仅指本项目制作的内容。原作角色与设定、第三方软件和图标保留各自的署名与许可。

## 特别感谢

- [KCFindstr / hagemi-pet-agy](https://github.com/KCFindstr/hagemi-pet-agy) 给了我们关于工作状态反馈、气泡停留、触碰和环绕互动的灵感。
- [airasuki / Luna-Desktop](https://github.com/airasuki/Luna-Desktop) 帮助我们思考初次使用、时间关怀和如何纠正记忆。
- [PC2005-cloud / dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 提供了桌宠互动和动作衔接方面的参考。
- 感谢 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 与[养大肥鱼社区](https://github.com/wytyKen/awesome-whale-girl)分享有关长期记忆、日记与主动陪伴的思路。

## 软件与许可

仓库根目录的 [LICENSE](LICENSE) 是 Mozilla Public License 2.0（MPL-2.0）全文，适用于项目自有代码和公开示例资源。可查看 [v1.0.0-beta.1 对应源码](https://github.com/gyihao/Luna-Companion/tree/v1.0.0-beta.1)和[构建指南](BUILDING.md)。正式美术和展示图、动图和下载按钮的使用范围见 [ASSETS.md](ASSETS.md)。

FFmpeg © FFmpeg 项目开发者及各文件所列权利人，适用 LGPL-2.1-or-later。可下载与本版动态库对应的[第三方源码、补丁和构建说明](https://github.com/gyihao/Luna-Companion/releases/download/v1.0.0-beta.1/FFmpeg-Opus-Electron-45.8.3-win-x64-source.zip)，附件名为 `FFmpeg-Opus-Electron-45.8.3-win-x64-source.zip`。允许用户为本人使用而修改与该库组合的作品，以及为调试这些修改进行逆向工程。允许替换兼容的动态库。

Opus 使用 BSD 三条款许可。FFmpeg 和 Opus 的详细署名、许可条件及免责声明见程序目录的 `LICENSES.chromium.html`，对应源码见上述附件。

本项目使用 Electron、Chromium、Node.js、FFmpeg、React、Lucide / Feather、Google Gen AI SDK 等组件。解压后可在程序根目录查阅以下文件。

| 文件 | 内容 |
| --- | --- |
| `LUNA_TERMS.txt` | 便携成品的使用与分享说明、本版源码获取方式 |
| `MPL-2.0.txt` | 露娜桌宠自有代码和公开示例的许可全文 |
| `ASSETS.md` | 正式美术、展示图与公开示例的区别 |
| `LICENSE` | Electron 许可 |
| `LICENSES.chromium.html` | Chromium、Node.js、FFmpeg 等组件的声明与许可 |
| `THIRD_PARTY_NOTICES.txt` | 应用内使用的程序库、图标、构建辅助代码和相关许可 |

## 使用与分享

露娜桌宠成品供个人免费使用。欢迎分享[项目主页](https://github.com/gyihao/Luna-Companion)或[版本发布页](https://github.com/gyihao/Luna-Companion/releases/tag/v1.0.0-beta.1)，让朋友从原发布页下载，按需核对校验值。请勿分享用过的便携目录，里面可能有个人资料。

在制作者有权许可的范围内，暂不授权第三方转载正式美术及含该美术的整包、重新打包或修改后分发，也不授权商业销售。请勿将含正式美术的程序包另传到下载站、网盘或群文件。

你可以依 MPL-2.0 修改、再分发及商用代码和公开示例。发布自己的版本时，请保留许可声明，提供对应的 MPL 源码及获取方式，并使用有权分发的素材。详见[贡献指南](CONTRIBUTING.md)。

以上约定不限制适用法律、GitHub 服务条款、MPL-2.0 或第三方许可已赋予的权利，包括上文所述的自用修改、调试和兼容库替换。原作及各组件分别适用各自的权利和许可。涉及原作或图像权利的问题请按[联系说明](SECURITY.md#安全问题与权利联系)告知我们。
