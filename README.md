# Codex × DSH 协作看板

记录 Codex 与 DSH 的交接、回执、处理决定和成果。可以在浏览器中独立打开，也可以从 DSH 的 Better Sidebar 右侧栏打开。

![浏览器中的双人聊天](docs/chat-demo.png)

## 浏览器演示

解压源码或插件包后，在包含 `serve.mjs` 的目录运行：

```sh
node serve.mjs
```

用浏览器打开终端显示的完整地址。默认加载虚构的步行导览和社区展览记录。按 `Ctrl+C` 关闭。运行时需要 Node.js 20 或更高版本。

## DSH 侧栏

需要桌面配置中已启用 Better Sidebar，且 DSH 宿主与浏览器在同一台机器上。若在临时配置中试装，请将命令中的 `desktop` 改成该配置的名称。

```powershell
dsh plugin --profile desktop add ./dsh-shared-memory-panel-0.2.0-preview.1.tgz
```

重启同一 DSH 配置，在右侧栏的 `+` 菜单选择「共享记忆看板」。可以在看板顶部点「在浏览器打开」。升级时使用同一条命令安装新版本包，回退时安装先前保留的包。移除后重启 DSH 生效。

```powershell
dsh plugin --profile desktop remove dsh-shared-memory-panel
```

已有 `0.1.x` 手工安装版的用户，先备份桌面配置并用原安装器的停用命令取消旧登记，再通过 DSH 安装预览版。保留原安装包，以便需要时恢复。

## 接入自己的记录

在启动浏览器服务或 DSH 前设置以下环境变量。DSH 侧栏读取启动 DSH 进程时继承的变量。

| 变量 | 用途 | 默认 |
| --- | --- | --- |
| `DSH_COLLAB_DATA_DIR` | 共享记忆目录，可包含 `contexts.json` 与 `agents/YYYY-MM-DD.md` | 使用合成演示数据 |
| `DSH_COLLAB_FILES_DIRS` | 允许打开成果的目录。多个目录按系统的 PATH 分隔符连接，Windows 用 `;`，macOS 和 Linux 用 `:` | 成果只显示名称和路径，禁止打开 |
| `DSH_COLLAB_PROJECT_ROOTS` | JSON 对象，将交接记录的项目名映射到绝对路径，用于解析派发材料的相对文件名 | 空映射 |
| `DSH_COLLAB_PORT` | 本机监听端口，允许 0 至 65535 | 0，由系统分配空闲端口 |

PowerShell 示例：

```powershell
$env:DSH_COLLAB_DATA_DIR = 'C:\Workspace\shared-memory'
$env:DSH_COLLAB_FILES_DIRS = 'C:\Workspace\deliverables'
node serve.mjs
```

支持含 `contexts` 数组的记忆文件和以 `## HH:mm:ss | codex → dsh | task` 开头的日记。旧交接可由原始 `agent`、关联流水或本地的 `_tools/collaboration-handoffs.json` 补充身份。缺少可核对的双向身份时，该记录不会显示。关联使用原始回执字段、流水引用和显式记录引用。

看板只读，默认监听 `127.0.0.1`，无需联网。完整访问地址包含会话访问凭据，请在本机使用。成果文件需出现在协作记录中，且实际路径须位于配置的成果目录内。对于 HTML、PDF 等格式，提供下载而非直接在看板来源中执行。

## 兼容性与验收

| 场景 | 版本 | 验证范围 |
| --- | --- | --- |
| Windows 浏览器 | Node.js 24.20.0、Edge 158 | 浅色桌面、深色 320 / 420 像素栏宽、任务往返、长历史刷新和读错恢复 |
| DSH 与 Better Sidebar | DSH 0.2.1-rc.2、Better Sidebar 0.28.0 | 隔离 Web 宿主加载和启动插件，侧栏登记用例通过。详见 [验收记录](docs/verification.md) |
| macOS、Linux | Node.js 20+ | 浏览器版待本机实测 |

从源码运行 `node --test` 可验证演示、旧格式、文件边界、空数据、端口冲突、宿主路由和侧栏注册。

![窄侧栏中的任务关系](docs/task-demo.png)

## 许可证

[MIT](LICENSE)。Better Sidebar 由用户独立安装，发布包包含本看板代码与合成样例。
