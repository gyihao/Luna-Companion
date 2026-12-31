# 露娜桌宠 · Luna Companion

![月下的露娜和毛绒小朝日](images/hero-zh.jpg)

让樱小路露娜在桌面上陪你写作业、赶稿，或者歇一会儿。她会端起红茶，翻开手账，有时还会伸手摸摸从身边飞过的毛绒小朝日。

**Windows x64 · 简体中文 · 免费便携版 · v1.0.0-beta.1**

[下载 Windows x64 便携版](https://github.com/gyihao/Luna-Companion/releases/download/v1.0.0-beta.1/Luna-Companion-v1.0.0-beta.1-win-x64.zip)　·　[SHA-256 校验清单](https://github.com/gyihao/Luna-Companion/releases/download/v1.0.0-beta.1/SHA256SUMS.txt)　·　[使用教程](HELP.md)　·　[旧版更新与备份](HELP.md#更新与迁移)

本软件使用 FFmpeg（LGPL-2.1-or-later）。[同版本的 FFmpeg 与 Opus 源码、补丁和构建说明](https://github.com/gyihao/Luna-Companion/releases/download/v1.0.0-beta.1/FFmpeg-Opus-Electron-45.8.3-win-x64-source.zip)另附，运行桌宠无需解压源码。

## 第一次见面

1. 在[本次发布页](https://github.com/gyihao/Luna-Companion/releases/tag/v1.0.0-beta.1)展开 **Assets**，选择 `Luna-Companion-v1.0.0-beta.1-win-x64.zip`，里面有露娜和小朝日的正式立绘。GitHub 自动生成的 **Source code** 供开发使用，运行时使用示例资源。
2. [核对校验值](HELP.md#下载与校验)，把整个压缩包解压到有写入权限的文件夹，双击 `Luna.exe`。
3. 保留默认的「离线陪伴」即可。无需注册、购买 API 或安装开发工具。右键露娜，选「神情与互动」里的「红茶小歇」，先一起喝杯茶吧。

## 今天想怎么陪伴？

| 想做的事 | 试试这里 |
| --- | --- |
| 给露娜留个座位 | 右键切换站姿、坐姿或交叠腿。全身模式还能选择书桌等家具 |
| 逗逗小朝日 | 右键把「小朝日」设为「智能」。等它飞来时，轻轻揪起再松手 |
| 一起专注 | 在「时间与日程」开启番茄钟或轻量日程。需要安静时，右键选「安静陪伴」 |
| 听歌、看视频 | 右键选「娱乐陪伴」手动开始。也可以在偏好设置里按需开启识别 |
| 说说话，留点回忆 | 双击露娜打开聊天。离线时使用预写台词。接入自选模型后，可分别决定哪些事留在本机、哪些能用于聊天或手账 |

![陪伴总览与日常动作](images/companion.jpg)

![工作时的露娜与小朝日](images/work.jpg)

![手账的昼夜主题](images/journal.jpg)

**软件免费，第三方模型可能收费。** 新装默认离线。如果希望手动聊天也受每日预算限制，请在「用量与预算」勾选「达到上限时也暂停手动 API 聊天」并保存。详见[费用和预算](PRIVACY.md#费用和预算)。

便携目录会保存你的个人资料，请勿把用过的文件夹分享给别人。可在[隐私说明](PRIVACY.md)查看哪些资料留在电脑上、哪些会发给模型。

欢迎分享[版本发布页](https://github.com/gyihao/Luna-Companion/releases/tag/v1.0.0-beta.1)。含正式美术的整包暂不授权第三方转载或销售。详见[使用与分享](CREDITS.md#使用与分享)及程序目录的 `LUNA_TERMS.txt`。

## 帮助与反馈

[使用教程与常见问题](HELP.md) · [更新记录](CHANGELOG.md) · [问题反馈与安全报告](SECURITY.md) · [原作、制作与致谢](CREDITS.md)

## 源码与美术

[本版源码](https://github.com/gyihao/Luna-Companion/tree/v1.0.0-beta.1)包含程序、测试、工具和原创机器人示例头像。想自己做一只桌宠，可以从[构建指南](BUILDING.md)开始。欢迎按[贡献指南](CONTRIBUTING.md)提交改进。

项目自有代码和公开示例资源按 [MPL-2.0](LICENSE) 开源，可按许可修改、再分发及商用。发布程序时须向接收者提供对应的 MPL 源码及获取方式，包括对受许可文件的修改。正式立绘、场景、专用图标和本页展示图另见[美术使用说明](ASSETS.md)。

## 制作与原作

**项目发起与制作统筹 · gyihao**

桌宠的自制美术和自有代码全部由 AI 工具 Codex 和 Antigravity 完成。它们还提出了许多功能、界面和互动设计方案。

这是以 Navel《近月少女的礼仪》为题材的免费、非商业同人作品，未经官方背书。原作 © Omegavision, Inc.

首发提供简体中文 Windows x64 便携版。日语和英语版本计划后续分别制作。

## 特别感谢

感谢 Navel 让我们遇见露娜和朝日。也感谢 hagemi-pet-agy、Luna-Desktop、dsh-pet、DeepSeek Harness 和养大肥鱼社区，为桌宠的日常互动、记忆和手账带来灵感。[完整致谢](CREDITS.md#特别感谢)
