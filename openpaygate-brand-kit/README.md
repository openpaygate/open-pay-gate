# OpenPayGate Brand Asset Kit

与 OpenPayGate 现有 *Precision Fintech Design System*（主色靛蓝 `#4F46E5` → `#312E81`，深色模式 `#0B1120`）完全匹配的开源品牌视觉套件。

## 目录结构

### `svg/` — 纯矢量源文件（无限缩放，无损清晰）
- `favicon.svg` — `24×24` 轻量化圆角矢量图标，可直接替换仓库中的 `website/favicon.svg`
- `openpaygate-logo.svg` — `512×512` 靛蓝渐变直角主标志
- `openpaygate-logo-rounded.svg` — `512×512` 靛蓝渐变圆角 App 图标（`rx="112"`）
- `openpaygate-logo-dark.svg` — `512×512` 深邃午夜蓝（`#0B1120`）底色版
- `openpaygate-mark-white.svg` — 透明底纯白标志（适用于深色导航栏/横幅）
- `openpaygate-mark-indigo.svg` — 透明底靛蓝标志（`#4F46E5`，适用于浅色文档/白底页面）

### `png/` — 高清多规格位图
- `github-avatar-512.png` — `512×512` 推荐直接上传作为 GitHub 组织/账号头像
- `openpaygate-logo-1024.png` — `1024×1024` 高清主标志
- `openpaygate-logo-rounded-512.png` — `512×512` 透明圆角版
- `openpaygate-logo-dark-512.png` — `512×512` 深色背景版
- `openpaygate-mark-white-512.png` — `512×512` 透明底白色图形
- `openpaygate-mark-indigo-512.png` — `512×512` 透明底靛蓝图形
- `apple-touch-icon-180x180.png` — iOS 主屏幕图标（`180×180`）
- `android-chrome-192x192.png` / `android-chrome-512x512.png` — PWA / Android 图标
- `favicon-16x16.png` / `favicon-32x32.png` / `favicon-48x48.png` — 传统浏览器多尺寸 Favicon

### `ico/` — 多分辨率 ICO
- `favicon.ico` — 内嵌 `16×16`、`32×32`、`48×48`、`64×64` 四档分辨率的完整 ICO 文件

## HTML 快速引入示例

```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="icon" type="image/x-icon" href="/favicon.ico" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon-180x180.png" />
```

## 品牌色值参考
- **Primary Indigo**: `#4F46E5`
- **Deep Indigo Gradient End**: `#312E81`
- **Dark Surface**: `#0B1120`
- **Monochrome Mark**: `#FFFFFF`
