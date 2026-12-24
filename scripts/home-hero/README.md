# 历史首页插画的来源与复现

以下 10 幅场景图（`r01`–`r10`）仅作存档。当前首页「创建房间」卡不加载场景图，改由 `packages/web/src/features/home/model/homeHero.ts` 从所有已上线游戏的角色立绘中随机选一张，与卡包封面共用图库。

- 原图：`assets/home-hero/raw/<id>.webp`，1920×1280，无损 WebP（图像生成器给出的 PNG 原样转存）。生成 prompt 见 [`prompts.md`](./prompts.md)。
- 入库成品：`packages/web/src/assets/home-hero/<id>-<宽>.webp`，960 / 1440 / 1920 三档。
- 处理：`export.py` 用 Lanczos 缩放，WebP 质量 82；同质量下最重的 r04、r05、r07 降到 78，使三张的体积回到这一组的平均水平。

```sh
# 重新导出全部 30 个文件
python3 scripts/home-hero/export.py
# 只比对、不覆盖：任一入库文件与导出结果不一致即失败
python3 scripts/home-hero/export.py --verify
```

复现时，`export.py` 导出 `raw/` 里的每一幅。
