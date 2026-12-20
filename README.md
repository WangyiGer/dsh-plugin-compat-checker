# DSH Plugin Compat Checker

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![DSH Plugin](https://img.shields.io/badge/DSH-Plugin-4B32C3)](https://github.com/WangyiGer/dsh-plugin-compat-checker)
[![Docs](https://img.shields.io/badge/Docs-DETAIL-blue)](./docs/DETAIL.md)

一个面向 DSH 的本地兼容性预检插件：在升级 DSH 或插件之前，静态扫描已安装的 DSH 插件，检查它们声明的 DSH 版本约束与 peer 依赖，并输出可读的 Markdown 报告。插件只读取本地 `node_modules` 与 `package.json`，不会修改任何文件。

## 功能特性

- **`compat_check`**：检查当前已安装 DSH 插件的兼容性，可指定目标 DSH 版本。
- **`compat_simulate`**：模拟把 DSH 升级到指定版本后的插件兼容性，不改动任何文件。
- **自动发现环境**：扫描 profile 与 DSH 宿主两处 `node_modules`，并支持通过环境变量覆盖路径。
- **结构化输出**：返回 Markdown 报告、一句话摘要与问题总数，方便直接阅读或在自动化流程中使用。
- **可扩展扫描目录**：支持插件配置 `pluginDirs` 和单次工具参数 `pluginDir`。

## 检查规则

| 检查项 | 级别 | 说明 |
| --- | --- | --- |
| DSH 版本约束 | `error` | 插件声明了 `engines.dsh` 或 `dshVersionRange`，但当前/目标 DSH 版本不满足 semver 范围 |
| peer 依赖缺失 | `warning` | 插件声明了 peer 依赖，但 profile 与宿主中均未安装 |
| peer 依赖版本不匹配 | `error` | 已安装的 peer 依赖版本不满足插件声明范围 |

每个插件按结果标记为 `blocked`（至少一个 error）、`warning`（仅 warning）或 `ok`，报告按 `blocked → warning → ok` 排序。只有包名匹配 `dsh-*`、`@dsh-market/*`、`@dsh-ops/*`、`@local/dsh-*` 的包会被当作 DSH 插件。

## 目录结构

```text
dsh-plugin-compat-checker/
├── index.js            # 插件入口：发现插件、检查依赖、注册两个工具
├── package.json        # 包信息与 peer 依赖声明
├── cordis.patch.yml    # DSH bundle patch：注册 compat-checker 插件
├── docs/
│   └── DETAIL.md       # 简要功能说明
├── locale/
│   ├── zh.json         # 中文文案
│   └── en.json         # 英文文案
├── icon.svg            # 插件图标
├── README.md
└── LICENSE
```

## 环境要求

- Node.js 20+
- 运行在提供 `@deepseek-ai/dsh-tools`、`@deepseek-ai/cordis` 与 `semver` 的 DSH 环境中（见 `package.json` 的 `peerDependencies`）
- Windows / Linux / macOS 均可使用，路径默认基于当前用户的 home 目录，不包含硬编码的本机路径

## 安装与启用

本仓库是 DSH 插件包（包名 `@local/dsh-compat-checker`，默认 `private: true`，不发布到 npm）。`cordis.patch.yml` 声明 bundle patch，入口为 `index.js`。

```bash
git clone https://github.com/WangyiGer/dsh-plugin-compat-checker.git
cd dsh-plugin-compat-checker
```

按你的 DSH 本地插件加载方式把仓库链接或安装到 DSH profile 中；如果 profile 不在默认位置，通过 `DSH_PROFILE_DIR` 指定。依赖由 DSH 宿主或 profile 提供，无需把任何个人路径写进仓库配置。

## 配置与参数

| 名称 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `DSH_PROFILE_DIR` | 环境变量 | `~/.dsh/profiles/desktop` | profile 目录；插件扫描其中的 `node_modules` |
| `DSH_INSTALL_DIR` | 环境变量 | 自动探测 | DSH 安装目录；用于读取 DSH 版本与宿主 `node_modules` |
| `pluginDirs` | 插件配置 | `[]` | 额外扫描的插件目录数组（绝对路径） |
| `pluginDir` | 工具参数 | 无 | 单次调用额外扫描的插件目录 |
| `targetDshVersion` | 工具参数 | 自动检测的当前版本 | 目标 DSH 版本（semver） |

## 使用方式

在 DSH 中调用插件注册的两个工具：

| 工具 | 必填参数 | 可选参数 | 作用 |
| --- | --- | --- | --- |
| `compat_check` | 无 | `pluginDir`、`targetDshVersion` | 检查当前已安装插件与当前/目标 DSH 的兼容性 |
| `compat_simulate` | `targetDshVersion` | `pluginDir` | 模拟升级到目标 DSH 版本后的兼容性 |

返回字段：

- `report`：完整的 Markdown 报告；
- `summary`：一句话汇总（扫描数量、问题数、阻塞数）；
- `issueCount`：问题总数。

## 已知限制

- 只做可静态推断的依赖与版本约束检查，不分析插件运行时 API 行为；实际 API 破坏需结合 DSH 更新日志判断。
- 只识别符合 DSH 命名约定的包，普通 npm 包不会被当作插件。
- 不自动修复依赖或修改任何文件。
- 当前仓库没有独立自动化测试套件；修改代码后请至少运行语法检查，并在 DSH 中实际调用两个工具验证。

## 开发

```bash
node --check index.js
```

更多说明见 [`docs/DETAIL.md`](./docs/DETAIL.md)。

## 贡献

欢迎通过 Issue 反馈问题或提交 Pull Request。提交前请确认 `node --check index.js` 通过，并在 PR 中说明验证方式与改动范围。

## License

本项目采用 [MIT License](./LICENSE)，Copyright (c) 2026 WangyiGer。
