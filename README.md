# 零点突击（抖音小游戏与 Web）

## 大厅机甲与战斗视觉

- 浏览器版可在标题页进入战术大厅，或打开 `src/web/index.html?lobby=1`。Web 版与抖音标题页分别使用高清和轻量版机甲背景。
- [大厅机甲白模](art/models/lobby-mech/HY3D-mech.glb) 由混元 3D V3.6 根据[补全的三视图](art/models/lobby-mech/turnaround.png)生成。[正交三视图](art/models/lobby-mech/white-views.png)直接由该网格渲染。单人第三幕、四人猎杀和模型图鉴中的「闩卫」均采用它的轻量版。战斗模型有 20 个骨骼节点，含装饰共 44,112 个三角面，使用顶点色和发光饰条。原始白模只用于美术制作。
- 预览机甲可打开 `src/web/index.html?mechview=1`。直接试玩首领战可用 `src/web/index.html?stage3=1&bossnow=1&autostart=1` 或用 `scripts/build_web.py --boss` 生成 `releases/web/zero-breach-boss.html`。普通版保留完整战役。
- 修改模型制作参数后运行 `node scripts/build_boss.cjs` 重新生成 Web 内嵌数据，再用 `scripts/build_minigame.py` 同步到小游戏。运行 `node scripts/build_boss.cjs --check` 核对原始 GLB 与内嵌数据。运行 `node scripts/check_boss.cjs` 检查战斗，或在命令末尾指定 `src/minigame/core/app.bundle.js` 测试小游戏版。
- ARC-07 在静态表面留下沿挥刀方向冷却的斩痕。水面触发水花，移动目标和闸门只触发瞬时效果。枪械仍保留弹孔。运行 `node scripts/check_blade.cjs` 检查连段、冲刺、命中分流、裁切和回收。
- 战役新增湿路霓虹与断电联动。四人猎杀的熔炉屏幕会依次显示中继进度、Boss 血量、开放的撤离点。

基于 Three.js（WebGL 2）赛博雨夜 3D FPS 原型改造的**抖音小游戏（路线 A）+ 浏览器双端调试工程**。

打开 `src/web/index.html` 即可游玩。键盘设置在「设置 → 操作与键位」，主菜单的「模型图鉴」可查看三把武器和机甲闩卫。抖音版可在主菜单的「自定义触屏按键」中拖动战斗按钮并保存。

击败第三关 Boss「闩卫」并守住撤离区后，成功撤离会解锁 CX-36「闩卫纪念」皮肤。网页版可在行动简报或设置里装备，抖音版可在主菜单、暂停或行动简报里切换。原版冲锋枪仍为默认外观，解锁与选择保存在本机。

## 目录结构说明

```text
霓虹突击/
├── README.md                              # 项目总览与开发/提审指南
├── .gitignore                             # Git 忽略规则
├── src/                                   # 【源代码】日常开发都在这里进行
│   ├── web/                               # 浏览器调试版（由单文件自动拆出，可直接浏览器打开）
│   │   ├── index.html                     # 浏览器入口
│   │   ├── styles/ui.css                  # UI 样式表
│   │   └── js/
│   │       ├── app.bundle.js              # 完整可运行脚本（含 Three.js + 游戏业务）
│   │       └── game.only.reference.js     # 纯游戏业务参考源码（已剔除 Three.js，用于重构与软著）
│   ├── minigame/                          # 抖音小游戏工程源码（无 DOM/CSS）
│   │   ├── game.js                        # 【必填】抖音小游戏唯一入口
│   │   ├── game.json                      # 【必填】横屏/超时/分包配置
│   │   ├── project.config.json            # 【必填】抖音开发者工具工程配置
│   │   ├── adapter/tt-adapter.js          # 抖音小游戏运行时适配层（Canvas/Touch/Storage）
│   │   ├── ui/canvas-ui.js                # 2D Canvas 界面与虚拟按键绘制层
│   │   └── core/bootstrap.js              # 小游戏启动引导与移动端渲染降级入口
│   └── assets/                            # 后续新增的外部静态资源
│       ├── audio/                         # 预导出 MP3/OGG 音效
│       ├── textures/                      # 外部贴图/压缩纹理
│       └── icons/                         # 小游戏图标与宣传图
├── scripts/                               # 【脚本】Python 3 自动化工具（零第三方依赖）
│   ├── extract_from_html.py               # 从原始单文件 HTML 拆离源码到 src/web/
│   ├── build_minigame.py                  # 构建抖音小游戏目录到 releases/douyin-minigame/ 并校验 4MB 主包
│   ├── backup.py                          # 一键打包备份源码快照到 backups/snapshots/
│   └── export_copyright_source.py         # 一键导出软著申报用 60 页源程序（自动剔除 Three.js）
├── releases/                              # 【作品存放】可交付/可发布的产物目录
│   ├── web/                               # 浏览器版本归档产物
│   ├── douyin-minigame/                   # 抖音开发者工具直接导入的构建产物
│   └── copyright/                         # 软著申报材料（60 页源程序 + 操作说明书草稿 + 截图）
└── backups/                               # 【备份】只读原始文件与历史时间戳快照
    ├── original/                          # 原始单文件 HTML（请保持只读，不要直接修改）
    └── snapshots/                         # 每次改版前的 ZIP 备份快照
```

## 常用脚本命令（PowerShell）

在本仓库根目录运行：

```powershell
# 1. 将当前网页版打包为可直接打开的 releases/web/zero-breach.html
python scripts\build_web.py

# 2. 构建抖音小游戏产物到 releases\douyin-minigame 并检查 4MB 包体限制
python scripts\build_minigame.py

# 3. 备份当前源代码与脚本到 backups\snapshots
python scripts\backup.py

# 4. 导出软著申报源程序（前30页+后30页，生成可打印转PDF的HTML）
python scripts\export_copyright_source.py --name "霓虹突击游戏软件" --version "V1.0"
```

## 路线 A 抖音小游戏改造进度清单

- [x] 建立工程目录规范、原始单文件只读备份、自动化脚本
- [x] 拆离浏览器调试版（`src/web/`）并定位 Three.js / 自研代码边界
- [x] 建立抖音小游戏基础结构（`game.js`、`game.json`、`project.config.json`、`tt-adapter.js`）
- [ ] 将 `src/web/js/app.bundle.js` 进一步拆分为模块化 ES/CommonJS 文件并接入 `three-platformize`
- [ ] 将原 HTML/CSS HUD、主菜单、设置面板、触屏摇杆完整迁移到 `src/minigame/ui/canvas-ui.js`
- [ ] 移动端默认启用前向渲染精简分支、预导出音效为 MP3/OGG
- [ ] 接入抖音小游戏能力（激励视频广告、录屏分享、自动开火与辅助瞄准）
- [ ] 提交软著登记与抖音后台 ICP 备案


## 网页双入口

运行 `python scripts/build_web.py` 后，将 `releases/web/zero-breach.html` 和 `releases/web/vista.html` 放在同一目录。机甲战役标题页可打开蝴蝶大厅，蝴蝶大厅封面可返回战役。两个模式分别启动，切换时会重新加载页面。

战役使用 `src/web/js/app.bundle.js`，并与抖音小游戏同步。星港、双潮等地图使用上游压缩版 `src/web/js/vista.bundle.js`，仅在网页入口提供。两个模式的后续代码修改需分别验证。
