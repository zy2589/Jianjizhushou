# macOS 0.1.21 源码构建版安全复核与修复记录

审核日期：2026-12-15（Pacific/Auckland）。参考 2026-11-17 完整范围报告及后续增量报告。本文保留最初针对本机 0.1.20 的发现，并记录随后针对 0.1.21 源码构建版完成的修复和 CI 验收。此次为静态检查和隔离安全回归，不是第三方认证或完整渗透测试。

**当前状态：** 本机安装版仍为 0.1.20；0.1.21 已从默认分支 `master` 的源码提交 `3e557aeaae081b67ea03c2b97c3c5a7026691024` 构建并通过两平台 CI，随后以 [GitHub Release v20261215-160354](https://github.com/zy2589/Jianjizhushou/releases/tag/v20261215-160354) 正式发布并标记为 Latest。本机尚未安装该版本。当前 [Mac Actions 构建记录](https://github.com/zy2589/Jianjizhushou/actions/runs/49453236721) 与 [Windows Actions 构建记录](https://github.com/zy2589/Jianjizhushou/actions/runs/49453241898) 均成功。

## 源码和安装版

先上传源码快照：`bc07a1a3515b83cab2ed08e981715a9170bff3e4`，分支 `codex/update-current-version-20261210`，远端哈希核对一致。包含当前 Mac 改动和远端已有的首次启动空缓存修复。未上传凭据、用户工程、交付媒体、本地模板设置、构建目录或测试副本。此次是源码快照，不是新的已验收安装包；推送可触发已有 CI，报告未验证新 CI 工件。

本机安装版：0.1.20，修订 `20261215-command-paste`。安装版延续此前选定的 0.1.10 播放内核，并保留后续下载器/字幕等修复；工作区包含后续播放器实现，不能把整个工作区重新构建后视为当前安装版的精确复现。

## 原审查发现及待办（修复前记录）

| 级别 | 事项 | 证据和建议 |
|---|---|---|
| 中（发布一致性） | 源码快照与安装版入口不同，缺少可重复生成当前混合版本的发布流程 | `core/editor_runtime/src/main.mjs` 与安装版不同；此次比较的 security、preset-safety、secret-store、platform、project-store、cache-maintenance 六模块一致。建议将实际安装版选择的内核与补丁整理为明确源码分支、构建清单及哈希门禁，再发布新包。此次不擅自替换播放器。 |
| 中（资源耗尽） | 工程归档恢复未统一限制解压总字节数、条目数和耗时 | `core/editor_runtime/src/platform.mjs:518`、`project-store.mjs:573`：解压前有路径和类型校验，但未见总容量预算。畸形大包可能耗尽磁盘/CPU。建议先检查条目数量、声明大小并在解压过程中执行预算；未实际投放压缩炸弹。 |
| 待验证 | 下载器公网限制并非端到端覆盖所有提取器请求 | `core/downloader_runtime/app.py:3931` 对多数普通地址先做公网重定向检查，`app.py:4018` 再调用 yt-dlp；Instagram 有独立分支。尚未验证提取器后续请求、DNS 重绑定和站点返回媒体地址的全部网络边界，不能宣称 SSRF 已完全解决。 |
| 待验证 | Python 与预编译运行时依赖漏洞覆盖不足 | 本机未安装 pip-audit，本轮未运行其扫描；没有对 Python wheel、FFmpeg、模型、Swift helper 等全部二进制建立完整 SBOM/漏洞扫描。 |

## 本轮实际检查

- 仓库 `tests/security.test.mjs`：7/7 通过，覆盖 SVG 绘制注入、nonce CSP、RPC Host/Origin/令牌、请求分帧、PNG 目录边界、凭据目录隔离及上传名。
- 将同一安全测试的导入指向实际安装模块：7/7 通过；另运行工程缓存清理隔离测试 5/5，通过共享缓存保护、原片保护、不可读工程阻止清理及符号链接拒绝。本轮共运行 19 次测试断言所在的测试项（7 + 7 + 5）；不是完整产品回归。
- 本地 RPC 入口 `main.mjs:476` 使用 authorizeRequest，CSP 在 `main.mjs:481` 设置，只监听 `127.0.0.1`（`main.mjs:620`）。这几处已静态复查，不等于实网攻击测试。
- Mac 凭据 `secret-store.mjs:92` 通过 helper/stdin 访问钥匙串，索引写文件，失败不退回保存明文；只检查代码，没有读取真实 API 密钥或触发钥匙串权限提示。
- 清理逻辑 `cache-maintenance.mjs` 具备无链接检查、工程引用保护、过期扫描票据和文件大小/时间/inode 再验证；未执行真实磁盘清理，仍存在所有路径检查与使用间竞态需要进一步压力验证的边界。
- 字面导入与 RPC 合约扫描：304 文件、263 相对导入、186 调用、147 方法，缺失导入和缺失 RPC 均为 0；不能覆盖动态调用和运行时权限。
- 上传前定向私钥、Google/GitHub/OpenAI 常见密钥格式扫描：所选 289 文件零命中；排除了用户目录，不是全磁盘或 Git 历史秘密证明。
- npm 官方 advisories bulk 接口查询锁文件 3 个包，返回空告警集合。仅对该锁文件版本有效，不覆盖打包的全部第三方二进制。
- 安装版 `codesign --verify --deep --strict` 通过；仍为 ad-hoc 签名、未公证，不等于 Apple 发行认证。按路径扫描未发现 credential-seed/user-seed 文件；不是二进制秘密内容全扫描。

## 边界与结论

已验证的原有安全保护未在本轮回归中失败；不能据此判定没有高危或所有功能可用。未实施真实恶意媒体/归档攻击、外部 AI 账户安全测试、全量 UI 回归或完整第三方依赖扫描。建议优先解决发布源码与实际安装包的一致性，再加归档资源预算和下载网络边界验证。

已按用户要求向“降噪助手”和“鼠标助手”各自对话发送同类审核任务；本报告不把消息送达当作其审核已经完成。


## 后续修复：0.1.21 源码构建版

用户要求以源码上传、由仓库构建；本轮不上传本机 `.app`，不替换已安装 0.1.20。

- **发布一致性：已在源码/构建流程修复，仓库构建验证通过。** 选定的 Mac 播放入口和五个 UI 模块纳入 `macos/editor-runtime`，明确覆盖公共版本；宿主/降噪别名从唯一源码生成。包内 source manifest 记录逐文件来源、SHA-256、生成页面及构建输入；签名后再次检查，未知文件和不一致均阻止发布。既有公共源码与 Mac 平台变体都有测试，不默默切回后来预览拼接方案。此证明覆盖业务源码一致性，不声称编译器/SDK/签名下整个二进制可逐字节复现。
- **归档资源限制：已修复。** 上限 100,000 条目/输出文件目录、压缩体积 32 GiB、单文件 16 GiB、实际解压数据 64 GiB、工作进程 10 分钟。ZIP/TAR/gzip TAR 流式读取，检查实际字节、ZIP CRC 和路径/类型；先私有暂存，成功后发布，失败/超时清理，已有数据不覆盖。旧备份格式和同目录 Whisper ZIP 调用保留兼容路径。
- **构建洁净性：已修复。** 默认模板与配色不再依赖未上传的本机模板目录或本机自定义配色；首次源码上传 CI 暴露的一项测试依赖本地 `.build/localmac` 目录，已改为独立系统临时目录。
- **新增依赖：** yauzl 3.4.0、tar-stream 3.3.0 及传递依赖锁入 package-lock；两平台构建都按锁文件安装、暂存归档读取器。`npm audit --omit=dev` 当前返回 0 已知漏洞。实现参考 [yauzl 流式接口](https://www.npmjs.com/package/yauzl) 和 [tar-stream 接口](https://www.npmjs.com/package/tar-stream)，不将单独的库尺寸校验当作完整解压预算。

本地验证：公共 Node 回归 267/267、实际 Mac 暂存模块回归 127/127、Python 67/67 通过；其中归档安全测试 18 项覆盖压缩/实际容量、隐式目录数量、CRC、伪报尺寸、路径/链接、超时及异常清理，另有真实备份导出/恢复隔离测试。一致性清单含 240 个运行时源码/生成文件与默认配置/字体。最终仓库构建结果见下文。原报告中未覆盖的真实网络边界、Python/二进制依赖扫描和完整 UI 回归仍未标记为通过。


仓库实构建还暴露并修正了两类历史问题：

- GitHub macOS 15 运行器默认 Xcode 16.4，缺少 FoundationModels；现在 CI 固定选择 Xcode 26.3，构建开始即验证 SDK 并类型检查四个原生组件，版本清单记录实际 SDK。Apple helper 最低部署版本保留 macOS 15，FoundationModels 弱链接且由系统可用性判断保护；本机实际编译和弱链接检查通过。工具链选择依据 [GitHub 官方镜像清单](https://github.com/actions/runner-images/blob/main/images/macos/macos-15-arm64-Readme.md)。
- 明确的单单元格私有剪贴板包络现在保留两个链接，未知/多个歧义网格仍拒绝合并；旧媒体预检补齐真实输入变量桩，并按现有产品规则验证文案段落换行不丢失，不再要求把多行文案压成一行。新增对应回归。本机完整媒体预检通过，涵盖真实临时视频降噪/活动画面、标题 PNG、多链接归属、五行独立分发和未降噪字节一致性；下载动作使用受控本地视频替身，不代表真实 Google 站点端到端测试。


## 最终仓库验收

源码提交：`8e44ce67d2dbdc88e164472da27adb55859ae3e1`，分支 `codex/update-current-version-20261210`。不是上传本机安装包再标成源码构建。

| 验证 | 实际结果 |
|---|---|
| [Mac 全量源码构建](https://github.com/zy2589/Jianjizhushou/actions/runs/49447703706) | success；包含原生组件编译、媒体预检、PyInstaller、签名验证、隔离启动自检与工件上传 |
| [同源 Windows 构建](https://github.com/zy2589/Jianjizhushou/actions/runs/49447703958) | success；新增归档安全门禁通过，Windows 安装/便携工件生成成功 |
| 公共 Node / Python | 267/267、67/67 通过；CI 前后运行未发现失败 |
| 实际 Mac 暂存源码回归 | 127/127 通过，不仅测试公共目录中的另一播放器版本 |
| 来源清单 | 240 文件，源码来源映射和 SHA-256 在暂存后、签名后均核对通过 |
| 媒体预检 | CI 记录 `MEDIA PREFLIGHT PASSED`：真实临时视频与降噪、标题 PNG、批量分发和未降噪字节一致性通过；下载站为受控替身 |
| 冻结应用启动 | 构建门禁核对 `PASS:` 标记，工件附带 `source-build-self-test-20261215-153312.txt`；只覆盖主窗、动态下载器和 12 行表格，不等于全软件人工验收 |
| 工具链 | Xcode 26.3 / macOS SDK 26.2；最低应用部署版本仍为 macOS 15 |
| 本机安装和用户数据 | 本轮没有替换本机 0.1.20，没有操作原工程或原片；新工件为 0.1.21 |

Mac 工件名：`clipassistant-macos-arm64-8e44ce67d2dbdc88e164472da27adb55859ae3e1`。CI 生成的制品摘要：

- `ClipAssistant-macos-20261215-153312.zip`：`899b61483da3d6aecd315b7af8dfabb072028b8e0955eef6cf9329dd17115a46`
- `ClipAssistant-macos-20261215-153312.dmg`：`566aa0fceb899672dcac83cd6b897afbe4e7f1e166e5f3097af758bd84d30f34`

摘要来自成功 CI 的实际输出；本轮没有独立重新下载并逐条展开这两个大制品。源码一致性和归档容量两项重点已完成源码修复并通过仓库构建；原报告列出的真实网络边界、全部二进制/Python 依赖漏洞覆盖、恶意媒体与完整人工界面回归仍保留未验证状态。ad-hoc 签名不等于 Apple 公证。

## 默认分支源码重建

用户要求直接从仓库构建后，在 `master` 提交 `3e557aeaae081b67ea03c2b97c3c5a7026691024` 手动启动了两平台 Actions。两项均完成并成功，工件保留 14 天。此为同一源码版本在默认分支的再构建；没有把本机 `.app` 上传到仓库，也没有创建 Release。

| 平台 | 仓库构建结果 | 工件 | 校验值 |
|---|---|---|---|
| macOS Apple Silicon | [Actions 49453236721](https://github.com/zy2589/Jianjizhushou/actions/runs/49453236721) 成功；应用构建、自检与工件上传完成 | `ClipAssistant-macos-20261215-160354.zip` | `927bcff178f232151386b6aaa8516fb3e7bbd38857eeba42258ccc94f969e6f8` |
| macOS Apple Silicon | 同上 | `ClipAssistant-macos-20261215-160354.dmg` | `74830c6fb8fc7e51bce5d80a684acec0153547640b0fe780384deccd67297f35` |
| Windows x64 | [Actions 49453241898](https://github.com/zy2589/Jianjizhushou/actions/runs/49453241898) 成功；安装 ZIP 和便携 ZIP 构建并上传完成 | `ClipAssistant-installer-20261215-160354.zip` | `7FE7C08B4A1D7AD45686BF0AA923B84FB292C3F1AD3E57FE085B1E35F7659BC9` |
| Windows x64 | 同上 | `ClipAssistant-portable-20261215-160354.zip` | `2E9648A491FAB3BFD0FA36CE0361BB0F8C73FB605D88C624713473F6FBF85EF2` |

Windows 公共源代码回归和归档安全门禁通过。macOS 构建再次经过 Xcode/SDK 检查、媒体预检、来源清单与冻结应用自检；Actions 工件直接从构建目录生成。之后已将 macOS/Windows 安装包、分卷合并与校验说明、SHA-256、来源清单和启动自检文件发布到正式 Release v20261215-160354，并确认它在 Releases 中标记为 Latest。macOS ZIP/DMG 分卷经拼接流式 SHA-256 核对，与 CI 生成的原始包校验值一致；未安装本机软件。
