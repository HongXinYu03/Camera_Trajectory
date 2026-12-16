# Camera Trajectory — agent 上下文

其他 agent 先读这一页，再改代码。仓库是科研项目 **Content-Aware Sketch** 的工程页，本地目录即本仓库。

远程：https://github.com/HongXinYu03/Camera_Trajectory.git  
当前实现所在分支：`cursor/smooth-stroke-canvas`

## 项目是什么

用户在一张静态图上画一条自由曲线，系统把这条曲线平滑后留在画面上。长远目标是：平滑曲线和原图一起交给 VLM，推断每一段的运镜意图（`Position` × `Orientation`），用户再在画布上直接改。那一步还没做。

## 现在做到哪

只做到「导入图片 → 在图像内画线 → 松手平滑」。

- 没有内置图片。打开是空画布，中间 `ImagePlus` 和 “Import an image”，可点击或拖入。
- 没有图片时不能画。再导入一张图会清掉当前笔触。
- 采样点限制在图像内 `[0, 1] × [0, 1]`。画出图像边缘时坐标被钳住。图像外的灰色区域只平移和滚轮缩放。
- 松手后先 `smoothStroke`，再按曲率放节点并拟合切线连续的三次贝塞尔。直的地方节点少，急弯和小圈处更密，没有固定段数上限。画面和叠加图画的是这条曲线的密采样。发给千问的 `points` 只是节点，编号从 0 开始。
- 松手后只显示平滑结果，不自动推理。用户不满意就 Clear 或重画。满意后点 Infer，才把原图、叠加层、节点和 `drawable.md` POST 到 `http://175.178.152.10:5503/v1/infer`。超时 120 秒。失败时显示返回的 `detail`。成功时只在原曲线上标出分段和 `Position`。
- 一次只保留一条笔触。再画一条会替换上一条并取消上一次请求。Clear 只清笔触，不清图片。

## 不要自行加回来

下面这些曾经写过，用户明确要求拿掉。除非用户再次要求，不要恢复：

- 模拟 VLM：虚线加载、本地几何规则给笔触贴 `Orbit` / `Truck` / `Pedestal` / `Path Follow`。
- 按运镜类型重写成直线、圆弧，或拖端点改长短、拖圆弧改半径。
- 分段悬浮条、朝向图元、起点 `S` / 终点 `E`、准星、导出 `trajectory.json`。
真实调用只走 [qwen-vl-handoff.md](qwen-vl-handoff.md) 和 `175.178.152.10:5503`，实现在 `src/domain/infer.ts`。服务器仍要求 `startIndex` / `endIndex`。

提示词在 [prompts/candidate1.md](prompts/candidate1.md) 和 [prompts/drawable.md](prompts/drawable.md)。`candidate1.md` 是用户原先的版本，分段和凝视目标都是文字。`drawable.md` 让模型把这些小段收成大段，边界用顶点编号，并使用页面正在执行的合法组合。每次 `POST /v1/infer` 都会带上 `drawable.md` 的正文作为 `prompt`。要换提示词，改这个文件后重新加载页面。`candidate1.md` 不会被发送。

## 怎么跑

```bash
npm install
npm run dev    # http://127.0.0.1:5174
npm test
npm run build
```

栈：Vue 3 + TypeScript + Vite，端口 `5174`。图标用 `lucide-vue-next`，线宽 1.5。视觉是浅灰底 `#F8FAFC`、白底细边 `#E2E8F0`、强调色 `#3B6E8C`。

## 代码在哪

| 文件 | 作用 |
| --- | --- |
| `src/App.vue` | 图片对象 URL、当前笔触、导入和清除 |
| `src/components/CanvasStage.vue` | 空状态、绘制、平移缩放、把曲线画到图像上 |
| `src/components/TopBar.vue` | 项目名、导入、缩放比例 |
| `src/components/Toolbar.vue` | Draw、Clear |
| `src/domain/types.ts` | `Point2D` 与千问返回的 `MotionSegment` |
| `src/domain/smooth.ts` | 钳制、去重、按弧长重采样、`smoothStroke` |
| `src/domain/infer.ts` | 叠加层、`POST /v1/infer`、校验分段 |
| `src/domain/domain.test.ts` | 边界、手抖被抹平、拐角不被拉直 |

`smoothStroke` 先钳制并去重，再按约 `0.008` 的间距重采样，对内部点做 8 次邻域松弛，最后再重采样。起点和终点不动。
