# GitHub 与 DSH 社区目录发布

## 发布顺序

1. 在维护者完成 GitHub 注册后，建立公开仓库 `dsh-shared-memory-panel`。使用候选版的 MIT 许可文件，补上仓库元数据。
2. 推送源码并创建 `v0.2.0-preview.1` 预发布。附上同版本插件包和 SHA-256 校验值。GitHub 仓库标记 `dsh-plugin` 与 `deepseek-harness`。
3. 用干净配置验证从 GitHub 下载的插件包。使用同一完整提交 SHA 验证 Git 安装。
4. 在 DSH 社区目录核对公开仓库、topic、bundle 和 patch，提交审核并保留审核链接。

安装来源格式为 `github:<owner>/<repository>#<commit>`。本包的运行代码直接提交，安装阶段无需编译或执行构建脚本。

## 社区目录投稿文案

- 名称：Codex × DSH 协作看板
- 分类：界面增强、会话记录
- 简介：在 Better Sidebar 或独立浏览器查看 Codex 和 DSH 的交接、回执、决定与成果。内置演示，可按配置读取本地协作记录。
- 运行范围：Windows 优先。Better Sidebar 版本与验证结果见 README。
- 权限说明：运行时监听本机回环地址。仅当用户配置数据目录时读取本地协作记录；仅允许打开明确配置范围内、已列入记录的成果。无远程服务依赖。
- 可观察能力：打开「共享记忆看板」后出现演示数据，选择任一交接能找到对应回执，任务关系页能返回原消息。

参考：[DSH 插件打包说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md) · [DSH 社区目录发布入口](https://plugin.dshdesk.com/publish)
