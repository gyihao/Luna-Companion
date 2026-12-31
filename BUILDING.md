# 从源码运行桌宠

[返回首页](README.md) · [本版源码](https://github.com/gyihao/Luna-Companion/tree/v1.0.0-beta.1) · [美术与示例](ASSETS.md) · [参与开发](CONTRIBUTING.md)

只想使用露娜？请从[版本发布页](https://github.com/gyihao/Luna-Companion/releases/tag/v1.0.0-beta.1)下载 Windows 便携版。下面的步骤适合想读代码或制作新桌宠的开发者。

## 先认识小芽

仓库内置一台头顶嫩芽的小机器人。它能眨眼、挥手、说话和切换表情。可用它测试拖动、右键、聊天、设置、专注计时和本地记录。桌宠日常操作见[使用教程](HELP.md)。

程序保留了动作引擎、窗口交互和业务逻辑。示例使用独立的 SVG 角色，不加载正式立绘、毛绒小朝日和场景图层。依赖特定图层的动作及演出不会出现，部分设置只影响加载了这些资源的角色。仓库内的展示图片仅用于说明成品效果，构建不读取它们。

## 在 Windows x64 上构建

建议从与发布版本匹配的标签开始。将源码放在新的、可写的本地文件夹中。不要和日常使用的便携程序混放。

- 准备 Node.js 和 npm。本版离线复核使用 Node.js 26.15.0，Electron 版本由锁文件固定。
- 构建两个 Windows 助手时需要 .NET Framework 自带的 C# 编译器。脚本使用系统目录下的 `Microsoft.NET/Framework/v4.0.30319/csc.exe`。
- 在包含 `package.json` 的目录打开 PowerShell。首次安装依赖需要访问 npm 和 Electron 的下载服务。请使用可信的下载来源并保留锁文件。

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

检查和构建不会启动桌宠。编译完成后，`dist/main`、`dist/preload` 和 `dist/renderer` 分别包含主进程、窗口桥接和界面。要在开发环境实际运行，可执行下面一条命令。修改后需重新构建。

```powershell
npm.cmd start
```

默认采用离线陪伴，不需要模型密钥。示例使用独立的 `%APPDATA%\luna-companion-example`，不迁移便携版或旧版资料，也不写入开机启动项。桌面感知、外部服务和插件属于可选功能，启用前请阅读[隐私说明](PRIVACY.md)。建议只用虚构资料开发和反馈。

## 换成自己的角色

| 想改什么 | 从哪里开始 |
| --- | --- |
| 形象与表情 | `src/renderer/components/LunaPlaceholder.tsx` 内的七种心情、眨眼和说话状态 |
| 点击与拖动 | 角色可点击处保留 `data-luna-hit`，透明区域不要填满。交互入口在 `src/renderer/components/PetCanvas.tsx` |
| 昼夜背景、头像、图标 | `src/renderer/styles/manor-art.css`、同目录的 `companion.svg` 和 `example/` 下两枚图标 |
| 图层动画 | `src/renderer/main.tsx` 解析角色资源表，`src/motion/pose-sheet.ts` 定义尺寸与结构，`src/motion/` 负责动画 |
| 窗口和资料 | `src/main/`、`src/preload/` 和 `src/shared/` |
| 本地助手与桥接 | `tools/desktop-sense/`、`bridge-plugin/luna-bridge/` |

示例的 Vite 配置只装入示例头像，未提供分层资源表。接入分层角色时，请使用有权使用的素材，自行提供与引擎匹配的图层、坐标和资源表。单张头像无法直接复现分层动作。

## 与便携版的差异

同一版本的业务源码使用不同的构建配置。示例在 `src/shared/public-repository.mjs` 中启用 `exampleBuild`，将 `publicRepository` 留空以关闭更新检查及项目按钮。便携版关闭示例开关，固定使用 `gyihao/Luna-Companion`。

可选桥接插件请按源码内说明单独安装为 `luna-bridge-example`。示例使用 `LunaCompanionExample` 记录、端口 `17422`、手动配置 `LUNA_EXAMPLE_BRIDGE_URL` 和 `LUNA_EXAMPLE_BRIDGE_TOKEN`。便携版使用 `LunaCompanion`、`17421` 和 `LUNA_BRIDGE_` 前缀。不要混用两套插件或令牌。

构建脚本使用示例图标、示例矢量立绘和独立的场景样式，移除了与运行无关的原画参考编号。开发构建使用 Electron 自带的运行环境，不生成带有正式美术、第三方运行库替换和版本信息的发行包。

项目自有代码和示例采用 [MPL-2.0](LICENSE)。如需分发，请查看[贡献与许可](CONTRIBUTING.md#贡献与许可)及[第三方说明](CREDITS.md)，另行准备适用于自己版本的源码、署名和许可文件。
