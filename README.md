# Antigravity Liquid Glass

为 Windows 版 **Google Antigravity** 桌面端打造的**无侵入式液态玻璃主题与体验增强运行时**：支持无边框一体式融景 UI、深浅双态独立壁纸瞬切、离线可逆简体中文汉化、Windows 11 任务栏已完成任务数字角标、高清图片预览防糊，以及官方任务栏/桌面原图标无缝接管。

**零第三方 npm 依赖 · 零修改 `app.asar` · 0.3 秒热重载 · 一键无痕还原出厂原版**

**[下载 Windows 运行包 (v1.3.1)](https://github.com/Udkam/antigravity-liquid-glass/releases/download/v1.3.1/Antigravity-Liquid-Glass-1.3.1-Windows.zip)** · [效果预览](#效果预览) · [快捷键与控制面板](#快捷控制面板与快捷键) · [快速开始](#快速开始) · [替换背景图片](#如何替换背景图片保存即-03-秒热生效无需重启) · [一键还原](#恢复原版界面)

---

## 效果预览

> 深色默认搭配 Alena Aenami《Blue Hour》星河镜水，浅色默认搭配《Stardust》粉雪星环山丘，在 Antigravity 内切换深/浅主题时自动瞬时切换对应壁纸与光学对比度。

| 深色模式（Dark） | 浅色模式（Light） |
| :---: | :---: |
| ![Antigravity Liquid Glass 深色模式实机预览](docs/previews/dark-preview.jpg) | ![Antigravity Liquid Glass 浅色模式实机预览](docs/previews/light-preview.jpg) |

---

## 核心特性

1. **无边框一体式融景 Liquid Glass UI + 双缓冲 320ms 壁纸淡入淡出**
   - 开放式全透明顶栏、贴边轻雾侧栏与无框直出对话舞台，彻底告别笨重分割线与僵硬白框；
   - 切换深浅模式或轮播壁纸时通过双缓冲预加载实现 **320ms 平滑淡入淡出**，彻底消除切图闪烁；
   - 弹窗与下拉菜单自动采用高密磨砂（`92%–93%` + `36px` 模糊 + 背景遮罩），彻底杜绝背后聊天文字穿透；
   - 严格 **60fps 滚动纪律**：长对话正文与代码块不滥加 `backdrop-filter`，兼顾高颜值与流畅度；
   - 深度兼容右侧 **内置浏览器**（动态 `clip-path` 精确镂空浏览器打洞视口，左侧与对话区完整保留壁纸）与 **右侧终端**（零裁字无缝底色融合）。
2. **右下角紧凑液态玻璃控制面板（`Alt+G`）与一键专注模式（`Alt+Z`）**
   - 无需手动编辑 JSON：在 Antigravity 内按 **`Alt+G`** 在右下角空余区域唤出零遮挡的轻透三页小面板（`壁纸` / `阅读` / `更多`，不拦截页面滚动），支持一键切换内置壁纸或选取任意本机图片、拖动进度滑块实时调节深色压暗/浅色柔雾/散景/玻璃模糊，所有修改自动通过零端口通道回写 `config.json` 持久化保存；
   - 支持 **`Alt+[` / `Alt+]`** 快捷键静默轮播壁纸（无弹窗角标打扰）；
   - 支持 **宽屏阅读模式**（原生 / `980px` / `1160px` / `1360px` 同步拓宽正文与底部输入框）与 **自定义正文字体 / 代码字体 / 字号**；
   - 按 **`Alt+Z`** 一键进入 **沉浸专注模式**（隐藏左侧边栏与冗余装饰，右上角保留轻盈退出按钮），长文阅读与深度对话更清爽。
3. **Windows 11 任务栏已完成任务数字角标（类 Codex 体验）**
   - 自动实时监测侧栏未读已完成任务（`status-unread-dot`）、待审批交互提醒（`attention-dot`）以及窗口切到后台时完成的当前对话，通过原生 Badging API 直接在 Windows 任务栏图标上显示数字角标；查阅后自动归零。
4. **高清图片预览防糊**
   - 自动将粘贴/上传截图时的前端压图分辨率上限从 `1024px` 提升至 `2560px`（仍严格遵守官方 1MB 上传体积约束），并消除灯箱全屏预览在 HiDPI（125%/150% 缩放）下的 GPU 合成层发虚问题。
5. **离线可逆简体中文汉化 & 原版入口无缝接管**
   - 内置预编译离线词典包（基于 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) 社区词库），自带代码块、输入框、项目名与模型名防误翻白名单，支持一键还原英文原版；
   - 绝不修改 Antigravity 安装目录或 `resources/app.asar`，绝不强杀正在运行的进程；所有增强均通过官方本地 CDP 调试通道（`--remote-debugging-port=0`）在内存中动态挂载。

---

## 快捷控制面板与快捷键

无需记忆配置项，在 Antigravity 窗口内直接使用快捷键即可完成常用调节（全部实时热生效并自动回写 `config.json`）：

| 快捷键 | 功能 |
| :--- | :--- |
| **`Alt+G`** | 打开 / 关闭 **Liquid Glass 快捷控制面板**（选壁纸、调透明/模糊、宽屏阅读、字体字号、功能开关、一键恢复推荐参数） |
| **`Alt+]` / `Alt+[`** | 向后 / 向前静默轮播 `assets/backgrounds/` 中的壁纸（带 320ms 平滑淡入淡出） |
| **`Alt+Z`** | 进入 / 退出 **沉浸专注模式**（隐藏侧栏与概览条，专注当前对话，右上角提供点击退出胶囊） |
| **`Esc`** | 关闭已打开的快捷控制面板 |

---

## 快速开始

### 环境要求

- Windows 10 / 11
- 已安装官方桌面端 **Google Antigravity**
- 已安装 **Node.js 22+**（零 `npm install`，开箱即用）

### 方式一：无缝接入原版任务栏 / 桌面图标（推荐）

装好后无需改变任何使用习惯，以后直接点任务栏原来的 Antigravity 图标打开即自动生效：

1. 点击右上角 **Code → Download ZIP**（或 `git clone https://github.com/Udkam/antigravity-liquid-glass.git`），解压到一个固定文件夹（请勿删除该目录）。
2. 先正常关闭当前正在运行的 Antigravity（若已打开）。
3. 双击根目录下的 **`install.cmd`**，等待提示完成（会自动为桌面 / 开始菜单 / 任务栏原版快捷方式追加 `--remote-debugging-port=0`，并注册零轮询轻量开机守护）。
4. 像平时一样点击任务栏或桌面的 **原版 Antigravity 图标** 启动即可自动呈现液态玻璃主题与全部增强功能。

### 方式二：绿色便携单次启动（不改任何快捷方式）

如果只想先体验，不想改动快捷方式或开机自启：

1. 解压仓库到任意目录，并先正常退出当前 Antigravity。
2. 双击根目录下的 **`start.cmd`** 即可自动拉起带主题增强的 Antigravity；关闭 Antigravity 后托管进程会自动退出，零残留。

### 常用脚本一览

| 脚本 | 作用 |
| :--- | :--- |
| `install.cmd` | 接入原版桌面 / 开始菜单 / 任务栏快捷方式并启用后台事件驱动守护（推荐） |
| `start.cmd` | 绿色便携方式单次启动 Antigravity 并保持 0.3 秒热重载 |
| `restore.cmd` | **一键彻底还原**：无痕卸载内存中所有 UI/汉化/角标，恢复原版快捷方式并停止守护 |
| `launchers\Sync-Dictionary.cmd` | 手动拉取最新社区汉化词典并重建离线包 |

---

## 配置与换壁纸

在 Antigravity 运行期间，直接编辑根目录的 **`config.json`**（或 `src/liquid-glass.css`）并保存，**0.3 秒内自动实时热生效**，无需重启客户端：

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "localization": {
    "enabled": true,
    "autoSyncIntervalDays": 7
  },
  "taskbarBadge": {
    "enabled": true
  },
  "imagePreview": {
    "enabled": true,
    "hdUploadMaxDim": 2560
  },
  "glass": {
    "theme": "auto",
    "blurPx": 22,
    "saturation": 1.45,
    "specularIntensity": 0.6,
    "surfaceOpacityDark": 0.22,
    "surfaceOpacityLight": 0.16,
    "readingOpacityDark": 0.56,
    "readingOpacityLight": 0.52,
    "radiusPx": 18
  },
  "background": {
    "mode": "image",
    "imagePath": "",
    "imagePathLight": "assets/backgrounds/12-aenami-stardust.jpg",
    "imagePathDark": "assets/backgrounds/07-aenami-starry-mirror.jpg",
    "position": "center center",
    "blurPx": 0,
    "grain": 0.008,
    "dim": 0.20,
    "veil": 0.08
  },
  "layout": {
    "contentMaxWidthPx": 0,
    "zenMode": false
  },
  "typography": {
    "fontFamily": "",
    "monoFontFamily": "",
    "fontSizePx": 0
  }
}
```

### 如何替换背景图片（保存即 0.3 秒热生效，无需重启）

支持 `JPG`、`PNG`、`WebP`、`AVIF`、`GIF` 格式（单张上限 25MB），提供三种替换方式：

#### 1. 切换仓库内置壁纸
仓库内置了 **5 张精选无水印壁纸**，均位于 `assets/backgrounds/`：

| 推荐模式 | 文件路径 | 说明 |
| :--- | :--- | :--- |
| 浅色默认 | `assets/backgrounds/12-aenami-stardust.jpg` | Alena Aenami《Stardust》粉雪星环山丘 |
| 深色默认 | `assets/backgrounds/07-aenami-starry-mirror.jpg` | Alena Aenami《Blue Hour》星河镜水 |
| 深色 / 暮色 | `assets/backgrounds/23-aenami-close-to-the-sun.jpg` | Alena Aenami《Close to the Sun》静海孤屿灯塔夕阳 |
| 浅色 / 晴日 | `assets/backgrounds/27-rocha-valley-of-echoes-3k.webp` | Andreas Rocha《Valley of Echoes》幽谷飞瀑与晨雾草坡（3K） |
| 深色 / 极光 | `assets/backgrounds/28-rocha-misty-path-25k.webp` | Andreas Rocha《Misty Path》翡翠极光峡谷（2.5K） |

打开根目录的 **`config.json`**，修改 `imagePathLight`（浅色模式壁纸）或 `imagePathDark`（深色模式壁纸）并保存即可 0.3 秒热生效：

```json
"background": {
  "mode": "image",
  "imagePath": "",
  "imagePathLight": "assets/backgrounds/12-aenami-stardust.jpg",
  "imagePathDark": "assets/backgrounds/07-aenami-starry-mirror.jpg",
  "position": "center center",
  "blurPx": 0,
  "grain": 0.008,
  "dim": 0.20,
  "veil": 0.08
}
```

#### 2. 换成你自己的本地图片
- **推荐做法（相对路径）**：把你的图片复制到 `assets/backgrounds/` 文件夹里（例如 `my-wallpaper.png`），然后在 `config.json` 中填写 `"assets/backgrounds/my-wallpaper.png"`；
- **直接引用任意硬盘路径（绝对路径）**：在 `config.json` 中直接写完整路径，注意 JSON 中路径请使用 **正斜杠 `/`** 或 **双反斜杠 `\\`**，例如：
  ```json
  "imagePathLight": "D:/Wallpapers/day.jpg",
  "imagePathDark": "D:/Wallpapers/night.png"
  ```
- **深浅模式共用同一张图**：直接填在 `"imagePath"` 字段中，并将 `"imagePathLight"` 和 `"imagePathDark"` 留空 `""` 即可。

#### 3. 换图后按需微调观感参数
- **`background.dim`**（默认 `0.20`）：深色模式下压暗背景的强度；原图本身较暗可调低至 `0`–`0.10`，原图偏亮可调高至 `0.30`–`0.45` 保证白字清晰。
- **`background.veil`**（默认 `0.08`）：浅色模式下背景柔光提亮强度；原图本身很亮可设为 `0`，原图偏暗可调高至 `0.20`–`0.35`。
- **`background.blurPx`**（默认 `0`）：给背景图增加电影感散景模糊（如设为 `6`–`12`，适合细节较杂乱的摄影图）。
- **`background.position`**（默认 `"center center"`）：调整构图焦点（如 `"center top"`、`"center 30%"`）。
- **不想用图片背景**：将 `"background.mode"` 改为 `"aurora-ribbons"`（纯矢量流光丝带）或 `"ambient"`（极简柔雾极光）。

### 其他常用开关

- **`layout.contentMaxWidthPx`**：正文与输入框宽屏阅读上限（`0` 为原生宽度，可选 `980` / `1160` / `1360` 等，范围 `720–1600`）
- **`layout.zenMode`**：是否开启沉浸专注模式（也可按 `Alt+Z` 随时切换）
- **`typography.fontFamily` / `monoFontFamily` / `fontSizePx`**：自定义中文字体、等宽代码字体与正文字号（`0` 为原生，`12–20` 自定义）
- **`glass.theme`**：`"auto"`（跟随 Antigravity 明暗主题自动切换）｜`"dark"`｜`"light"`
- **`localization.enabled`**：设为 `false` 可关闭中文汉化，保留纯英文界面
- **`taskbarBadge.enabled`**：设为 `false` 可关闭任务栏已完成任务数字角标
- **`imagePreview.enabled` / `hdUploadMaxDim`**：控制高清截图上传上限（默认 `2560`）与灯箱防糊优化

---

## 恢复原版界面

- **使用方式一（`install.cmd`）的用户**：双击根目录的 **`restore.cmd`**，即可一键从内存中移除所有样式、汉化与任务栏角标，恢复原版快捷方式并退出后台守护。
- **使用方式二（`start.cmd`）的用户**：直接关闭 Antigravity，再从官方原版入口重新打开即为 100% 出厂原生界面。

---

## 致谢与声明

- 中文词库来源：[antigravity-cn-community/Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)
- 内置精选示例壁纸来自 ArtStation 艺术家 **Alena Aenami** 与 **Andreas Rocha**，仅作个人桌面美化展示与非商业学习用途；版权归原作者所有，用户可按上方教程自由替换为自己的本地图片。
- 本项目与 Google 无官方关联，采用 [MIT License](LICENSE) 开源。
