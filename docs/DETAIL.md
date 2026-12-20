# 兼容性预检

更新 DSH 或插件**之前**运行，提前发现静态可判定的冲突。

## 工具

- `compat_check`：检查当前已安装 DSH 插件的兼容性，可传入 `pluginDir` 与 `targetDshVersion`。
- `compat_simulate`：模拟把 DSH 升级到目标版本后的兼容性（不改动任何文件），`targetDshVersion` 必填。

## 检查项

- 插件声明的 DSH 版本约束：`engines.dsh` 或 `dshVersionRange` 与目标 DSH 版本不匹配时标记为 `error`。
- peer 依赖缺失：声明了 `peerDependencies` 但 profile 与宿主中均未安装时标记为 `warning`。
- peer 依赖版本不匹配：已安装版本不满足插件声明范围时标记为 `error`。

## 说明

- 仅扫描包名匹配 `dsh-*`、`@dsh-market/*`、`@dsh-ops/*`、`@local/dsh-*` 的 DSH 插件，避免把普通 npm 包当作插件。
- 插件目录通过 `DSH_PROFILE_DIR`、`DSH_INSTALL_DIR`、插件配置 `pluginDirs` 与工具参数 `pluginDir` 发现。
- 只检查可静态推断的依赖与版本约束；运行时 API 破坏性变化需结合 DSH 实际更新日志人工确认。
- 不会自动修改依赖、修复文件或执行升级。
