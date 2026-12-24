# 纸裱桌游盒

创建页和图鉴共用同一套成品。分类盒和每款游戏各有一张独立的**无字封画**，当前为占位画。正式画稿只需替换 [covers](../../assets/game-box/covers/) 下的同名 WebP，再重新导出。题签、墨框、盒盖、盒脊和阴影由 [paper_box.py](./paper_box.py) 合成，不要交给画师。名称只在正面题签印一次，盒脊保留纸纹、底色和折边，不加文字或装饰字章。旧 `raw/`、`entry-cover/` 是摄影盒档案，不参与当前导出。

1. 按[封画说明](./prompts.md)准备原画。竖幅 1024×1280，狼人杀横幅 1536×1024。`main` 和 `mini` 是分类盒，其他文件名使用游戏 ID。
2. 新游戏还要在 `PRINTS` 登记与游戏展示名一致的题签和盒脊色，在游戏的 `home.ts` 使用 `...gameArtwork('<gameId>')`。更名时同步更新印字。原图与印刷表不匹配、尺寸不对或本地字库缺字都会中止导出。
3. 从仓库根执行以下命令。需要 NumPy 和能通过 FreeType 读取 WOFF2 的 Pillow；字体直接读取 Web 的两份 Ma Shan Zheng 子集。

```sh
python3 scripts/game-box/export.py
python3 scripts/game-box/export.py --verify
```

[导出器](../lib/webp_export.py) 使用 Lanczos 和质量 82 写入 `packages/web/src/assets/game-box/<id>-440.webp`、`<id>-880.webp`，并把带透明边的成品尺寸写入 `sizes.json`。网页用这些尺寸预留版面，以 `srcset` 和 `sizes` 选择一档。`--verify` 只核对文件，不覆盖成品。提交时同时包含源画、成品和尺寸清单。

每款游戏还从同一张无字原画导出两种平面图（质量 85），不裁切盒子成品。分类盒不生成平面图。

- `packages/web/src/assets/game-art/<id>.webp`：960×320 玩法长卷。[横幅合成](./panorama.py) 保留主体比例，以原画色调向两侧延展山景。玩法页与预热使用同一 `gameGuideCover`。
- `packages/web/src/assets/game-art/<id>-square.webp`：256×256 最近房间和战绩方图。主体需避开竖幅上下边缘，横幅靠左取景。

换稿时同时检查三种构图。先画盒脊竖线，再画盒顶，让竖线停在斜折边，不穿过顶面。若主体被遮住，调整源画构图，不要单独替换某个页面的导出图。启动与微信登录背景不属于这一组。
