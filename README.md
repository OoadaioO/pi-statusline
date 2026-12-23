# pi-statusline

pi 扩展：在状态栏显示当前会话的轮次/步骤与输出速度，并通过 `/speed` 查看完整会话统计。

## 功能

- 保留内置 footer 的主要信息：当前目录、git 分支、session 名称、token 用量、cache 命中率、费用、上下文占用、模型/provider/thinking level，以及其他扩展的状态。
- footer 追加紧凑统计：`1/1(R/S)·94tok/s`，其中 `R` 为轮次（一次用户请求到 agent settled），`S` 为步骤（模型请求数）。
- `/speed` 输出当前会话完整统计：轮次/步骤、模型用时、工具调用用时、TTFT 平均、输出速度 TPS、累计输出 token、工具调用次数。
- 统计仅保存在当前运行内存中；新建、恢复、reload、fork 或切换 session 后从零开始。

## 目录结构

```
pi-statusline/
├── package.json          # pi 扩展清单与脚本
├── CHANGELOG.md          # 更新日志，pi 更新后自动展示
├── tsconfig.json
├── src/
│   ├── index.ts          # 扩展工厂，注册事件、/speed 和 footer
│   ├── stats.ts          # 会话统计状态机
│   ├── footer.ts         # 自定义 footer 渲染
│   └── format.ts         # 统计文本格式化
└── test/                 # vitest 单元测试
```

## 开发

```bash
npm install
npm run typecheck
npm test
```

## 打包

在仓库目录执行：

```bash
npm pack
```

会在当前目录生成 `pi-statusline-<version>.tgz`，包含 `src/`、`package.json`、`tsconfig.json`、`CHANGELOG.md` 等文件；`node_modules/`、`.git/` 不会被打入包内。

## 发布

pi 内置了包更新日志展示：包更新后的下一次全新启动，pi 会读取包根目录的 `CHANGELOG.md`，把比上次看到的版本更新的条目显示在 **Extension Updates** 区域。要让远程更新的用户看到日志，每次发版做三件事：

1. 在 `CHANGELOG.md` 顶部加一个版本条目，标题格式必须是 `## [x.y.z]` 或 `## x.y.z - YYYY-MM-DD`。
2. 同步递增 `package.json` 的 `version`。pi 按这个字段比对，git 包只有它变大才会显示日志。
3. 提交并打 tag 推送，例如 `git tag v0.2.0 && git push origin main --tags`。

注意事项：

- 首次安装只记录版本、不显示日志，所以日志从第二个版本开始才会出现。
- 只在交互式 TUI 的全新启动时展示；`/reload`、恢复或继续已有会话（`pi -c` / `pi -r`）不会显示。
- `/changelog` 只展示 pi 自身的日志，不包含扩展包的日志。
- 设置 `collapseChangelog: true` 会压缩成一行，例如 `Updated pi-statusline to v0.2.0.`。
- 日志文件默认读包根的 `CHANGELOG.md`；放在别处时在 `package.json` 里用 `pi.changelogPath` 指定包内路径。

## 安装

### 从 GitHub 安装（推荐）

```bash
pi install git:github.com/OoadaioO/pi-statusline
```

指定分支、tag 或 commit：

```bash
pi install git:github.com/OoadaioO/pi-statusline@main
pi install git:github.com/OoadaioO/pi-statusline@v0.1.0
```

也可以直接使用 GitHub URL：

```bash
pi install https://github.com/OoadaioO/pi-statusline
```

临时试用（不写入 settings）：

```bash
pi -e git:github.com/OoadaioO/pi-statusline
```

更新已安装的 git 包：

```bash
pi update --extensions
```

卸载：

```bash
pi remove git:github.com/OoadaioO/pi-statusline
```

### 从打包产物安装

```bash
pi install ./pi-statusline-0.1.0.tgz
```

### 从本地目录安装

```bash
pi install ./pi-statusline
```

### 临时加载本地目录（不写入 settings）

```bash
pi -e ./pi-statusline
```

### 从 npm 安装（发布后）

```bash
pi install npm:pi-statusline
```

安装后启动 pi 即可生效；执行 `/reload` 可热重载扩展。卸载本地目录或 npm 包：

```bash
pi remove pi-statusline
```

或在 `~/.pi/agent/settings.json` 的 `packages` 中移除对应条目。

## 命令

- `/speed`：在 TUI 中通过通知显示当前会话统计报告。
