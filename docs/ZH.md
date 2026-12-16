# Rewind · 只撤销一个文件的修改，保留已经修好的功能

[English](../README.md) · [下载预览版](https://github.com/QivLabs/deepseek-harness-workflow-kit/releases)

智能体修好了购物车的总价计算，却把结账按钮改成了粉色。用 Rewind 可以只恢复样式文件，保留计算逻辑的修复。

![样式文件恢复为蓝色，购物车的单价乘以数量逻辑保持不变。](rewind.svg)

Workflow Kit **0.2.1-preview.5** 是独立的社区插件包。本版使用 Windows 上安装的 **DeepSeek Harness Desktop 0.3.0-rc.3** 运行时进行了隔离测试。界面组件在 Chrome 中测试，模型响应由离线程序模拟。尚未验证完整桌面流程、真实模型调用、macOS 或 Linux。

## 安装和升级

1. 首次打开 DSH 以初始化配置，然后退出。备份重要文件，核对压缩包的 SHA-256，将完整压缩包解压至新目录。
2. 打开 **Start.cmd**。按 **I** 安装默认的 Session Commands，按 **M** 加装 Memory，按 **D** 加装 Delete，按 **A** 安装全部三个插件。按 **V** 查看版本和安装方式。
3. 检查目标路径和变更，输入 **YES** 执行。保留输出的备份名称。重启 DSH 并新建会话。输入 `/checkpoint status`，返回 `Off` 表示命令已经可用。

也可使用 Node.js 24 执行 `node setup.cjs` 预览，然后执行 `node setup.cjs --apply`。可选参数为 `--with-memory` 和 `--with-delete`。从 Preview 1 至 4 升级时请选择所有需要更新的插件。安装程序会校验旧副本，包括两个已知的 Preview 4 版本。保留旧目录以便回滚。手动链接的插件仍用原方式管理。

按 **U** 卸载本版本安装的全部插件，按 **RM** 或 **RD** 移除单个可选插件。也可运行 `node setup.cjs --remove` 预览，确认后加上 `--apply`。使用原安装程序执行 `node setup.cjs --rollback "<backup-name>"` 可立即回滚指定的配置和链接变更。卸载后笔记和会话记录仍保留。

## 试用和限制

编辑前输入 `/checkpoint`。让智能体用原生工具修改两个小文件。输入 `/changes` 或打开会话面板或紧凑菜单中的“更改”。检查路径和操作。如果目标是第一个文件，输入 `/undo 1` 预览，在 120 秒内执行显示的完整 `/restore` 命令。输入 `/restore cancel` 可取消。新建文件的撤销操作会删除该文件。

本版会拒绝过期选择，显示跳过的原因，并保留同一补丁多次修改同一文件前的原始内容。检查点只在内存中保存，最多 24 个文件，每个文件不超过 256 KiB。重启后失效。Shell、外部程序和其他智能体的修改不在撤销范围内。

Session Commands 还提供任务约束、技能路由、设计模式、验证提醒、团队角色提示和 MCP 工具发现。系统会尝试识别只读要求和仅列出测试的命令。请人工核对测试范围及实际结果。Windows 本地完全访问会话在支持的预设下可使用已安装的 Git Bash。

## 隐私、费用和恢复

Memory 以明文保存手动笔记和项目自动记忆。索引包含标题、元数据和显式摘要。修改或删除前先用 `auto_memory_read` 读取最新版本。冲突的修改会被拒绝。`/memory readonly` 禁止写入，`/memory off` 停止注入记忆。过期插件内容会从活动上下文撤回，但原日志、普通消息、工具结果和摘要中仍可能存在副本。

`/clear` 打开空白会话，旧会话保留。Delete 可永久删除指定会话树或工作区历史。模型编辑、上下文、附加验证和 `/compact` 压缩可能消耗令牌。

关闭 DSH 后按 **B** 或执行 `node tools/make-recovery.cjs "D:\Backups\Workflow-5"`。使用新的绝对目录。进入备份目录，先运行 `node restore.cjs` 查看校验结果和激活列表，再运行 `node restore.cjs --apply` 补齐缺失文件。新版保存源配置的插件选择。旧版备份需要显式选择可选插件。请妥善保管备份，其中不含会话和记忆数据。

[已知限制](LIMITS.md) · [自定义目录和卸载](SETUP.md) · [恢复说明](../tools/recovery-guide.md)
