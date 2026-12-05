# 墨线神话 12 套的来源与复现

神话档 12 套（新 8 套＋原 4 套重画）的头像框、座位饰品、宠物、入座暗影都是位图：入库成品在
`packages/web/src/assets/mythic/<avatarId>/{frame,glow,flair,pet,eclipse}.webp`（加 `sizes.json`），
由 `scene/inkCollection.ts` 读入，`frames/ink.ts`、`flairs/ink.ts`、`pets/ink.ts`、`entrances/ink.ts` 各画一份。
生成 prompt 在 [`prompts.md`](./prompts.md)；生成器给的原图归档在仓库根 `assets/mythic/raw/<avatarId>/`
（照 `assets/reveal/raw/` 的先例，不进 npm 包），`sources.json` 记每张图生成时的文件名。

套的编号（s1–s8 新套，m1–m4 原套）与头像 id 的对应在 `sets.py`。

## 三步

依赖：Python 3 + Pillow、NumPy、SciPy。

```sh
W=/tmp/mythic-ink-work
python3 scripts/mythic-ink/cut_set.py   $W s1 s2 s3 s4 s5 s6 s7 s8 m1 m2 m3 m4
python3 scripts/mythic-ink/fit_frame.py $W s1 s2 s3 s4 s5 s6 s7 s8 m1 m2 m3 m4
python3 scripts/mythic-ink/export.py    $W          # 写入 packages/web/src/assets/mythic/
python3 scripts/mythic-ink/export.py    $W verify   # 只比对不写：按同一 WebP 参数重编码后逐张比对已入库文件、sizes.json 一致
```

1. `cut_set.py` 抠图：框、饰品、暗影按白度软抠（亮度 250→200 线性透明）；宠物按「连到画面边缘的近白区」洪泛抠，保住白毛。
   每件裁到不透明区外留 12px、长边缩到 700px，写 `<work>/<set>/{frame,flair,pet,eclipse}.png` 与 `meta.json`。
2. `fit_frame.py` 收框：把框重排进 116% 的盒子（每边外伸 ≤ `AVATAR_FRAME_OVERFLOW` = 8%），框洞对齐头像 90%，
   框条按轴分段重映射变细，大装饰缩小贴回框条，右上角给宠物让位。逐套参数在文件里的 `FIT` 表。
   s4、s8 用收框重生成的原图 `frame-refit.webp`。
3. `export.py` 出成品：框 512px、发光层（框外轮廓的套色光晕）、饰品/宠物/暗影按显示尺寸缩放，统一 WebP
   q86、alpha 100、method 6。宠物加纸白细晕＋淡投影；s1 月影狼崽描边加深（`OUTLINE_DARKEN`）。

## 头像

新 8 套的头像走和角色立绘同一条路（`docs/portrait-prompts.md`「神话头像」一节）：

```sh
python3 scripts/mythic-ink/cut_avatar.py moonWolfSire=assets/mythic/raw/moonWolfSire/avatar.webp …   # rembg u2netp → assets/avatars/raw/<id>.png
python3 scripts/process_avatars.py moonWolfSire …                                                     # 派生 web 头像与徽章
```

`cut_avatar.py` 另需 `rembg`（u2netp 模型）。

## 检查

`packages/web/src/scene/frames/__tests__/frameOverflow.contract.test.ts` 量每个头像框实际画出的范围（位图按不透明像素），
任一边外伸超过 `AVATAR_FRAME_OVERFLOW` 即失败。重出任何框后先跑它。
