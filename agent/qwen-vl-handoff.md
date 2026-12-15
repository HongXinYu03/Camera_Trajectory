# 千问 VL 8B 服务交接

这份说明给**部署了千问 VL 8B 的服务器 agent**。不要改相机轨迹工程页的前端。用现有模型在一个端口上提供下面的 HTTP 服务，让用户的 Mac 能调用。

做完后只回复这三件事：

1. 这台 Mac 能访问的地址，形如 `http://IP:端口`。
2. `GET /health` 是否返回成功。
3. 如果现有服务要密钥，只写请求头的名字（例如 `Authorization`）。不要把密钥、token 或密钥文件路径写进回复。

## 监听

- 已有 HTTP 服务就沿用它的端口，在那个服务上补下面两个路径。
- 还没有对外端口时，监听 `0.0.0.0`，不要只绑 `127.0.0.1`。
- 本机防火墙或安全组要允许用户的 Mac 访问该端口。
- 不要新造一套鉴权。现有服务已经要密钥时，保持原来的请求头。

## GET /health

返回 `200` 和 JSON：

```json
{ "ok": true, "model": "Qwen-VL-8B" }
```

模型名用实际加载的千问 VL 8B 名称，但必须能看出是千问 VL、约 8B。

## POST /v1/infer

`Content-Type: multipart/form-data`，三个字段：

| 字段 | 内容 |
| --- | --- |
| `image` | 用户导入的原图文件 |
| `overlay` | 与原图同宽高的 PNG。背景透明，上面是平滑后的曲线 |
| `points` | JSON 字符串。数组元素为 `{ "x": number, "y": number }`，坐标相对图像宽高，范围 0 到 1，顺序就是绘制顺序 |

把原图和笔触叠加层一起交给千问 VL。`points` 是这条曲线的采样，索引从 0 开始。

成功时返回 `200` 和 JSON，不要改写或重采样调用方传来的点列，也不要把曲线收成直线或圆弧再返回：

```json
{
  "segments": [
    {
      "startIndex": 0,
      "endIndex": 40,
      "position": "Path Follow",
      "orientation": "Forward",
      "targetSubject": "table",
      "targetAnchor": { "x": 0.52, "y": 0.48 },
      "affordancePrior": "surface path"
    }
  ]
}
```

`segments` 规则：

- 按曲线顺序排列。第一段 `startIndex` 是 0，最后一段 `endIndex` 是 `points.length - 1`。
- 相邻段首尾相接：上一段的 `endIndex` 等于下一段的 `startIndex`。
- 每段 `endIndex` 大于 `startIndex`。
- `position` 只能是 `Dolly`、`Truck`、`Pedestal`、`Orbit`、`Path Follow`、`Weave`。
- `orientation` 只能是 `Aim`、`Lock`、`Forward`，并且必须合法：
  - `Orbit`：仅 `Aim`
  - `Weave`：`Aim`、`Lock`、`Forward`
  - `Path Follow`：`Forward`、`Aim`
  - `Dolly`：`Aim`、`Lock`、`Forward`
  - `Truck`：`Aim`、`Lock`
  - `Pedestal`：`Aim`、`Lock`
- `targetSubject`、`targetAnchor`、`affordancePrior` 可省略。`targetAnchor` 同样是 0 到 1。`Aim` 时应给出 `targetAnchor`。

推断不出时返回 `4xx` 或 `5xx`，正文是 JSON：`{ "detail": "人能读懂的原因" }`。不要返回半截 JSON，也不要用 `200` 包一个错误。

## 模型要判断什么

这条 2D 曲线是用户在静态图上画出的相机运动。按图像内容和物体的物理可供性，把曲线分成若干段。每一段用一个 `position` 和一个 `orientation` 表示运镜意图，例如绕物体是 `Orbit` + `Aim`，沿桌面或路径走是 `Path Follow` + `Forward`。不要输出合法组合以外的值。
