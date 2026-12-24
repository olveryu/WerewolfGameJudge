# 墨线神话套装的来源与复现

神话档 14 套（新制 10 套、旧套重画 4 套）的头像框、座位饰品、宠物、入座暗影都是位图：入库成品在
`packages/web/src/assets/mythic/<avatarId>/{frame,glow,flair,pet,eclipse}.webp`（加 `sizes.json`）。炉心铸匠的暗影导出为左右两张 WebP，以便入座时沿中缝打开。
素材由 `scene/inkCollection.ts` 读入，`frames/ink.ts`、`flairs/ink.ts`、`pets/ink.ts`、`entrances/ink.ts` 各画一份。
生成 prompt 在 [`prompts.md`](./prompts.md)；生成器给的原图归档在仓库根 `assets/mythic/raw/<avatarId>/`
（照 `assets/reveal/raw/` 的先例，不进 npm 包），`sources.json` 记每张图生成时的文件名。

套的编号（s1–s10 新套，m1–m4 原套）与头像 id 的对应在 `sets.py`。

## 三步

依赖：Python 3 + Pillow、NumPy、SciPy、`rembg`（u2netp 模型只给宠物抠图用；`cut_avatar.py` 不跑模型，但和 `cut_set.py` 共用的 `keying.py` 导入 rembg）。

逐字节复现入库文件须同版本（实测）：抠图 Python 3.12.3、rembg 2.0.87、onnxruntime 1.32.0、numpy 2.5.5、SciPy 1.18.1（`cut_avatar.py` 另用 Pillow 13.0.0）；
`export.py` 的 WebP 编码随 libwebp 变，入库宠物位图用 Pillow 10.2.0（libwebp 1.3.2）编码。

```sh
W=/tmp/mythic-ink-work
python3 scripts/mythic-ink/cut_set.py   $W s1 s2 s3 s4 s5 s6 s7 s8 s9 s10 m1 m2 m3 m4
python3 scripts/mythic-ink/fit_frame.py $W s1 s2 s3 s4 s5 s6 s7 s8 s9 s10 m1 m2 m3 m4
python3 scripts/mythic-ink/export.py    $W          # 写入 packages/web/src/assets/mythic/
python3 scripts/mythic-ink/export.py    $W verify   # 只比对不写：按同一 WebP 参数重编码后逐张比对已入库文件、sizes.json 一致
```

1. `cut_set.py` 抠图：框、饰品、暗影按白度软抠（亮度 250→200 线性透明）；宠物用抠图模型（`keying.model_cut`，rembg u2netp），
   按内容分主体和纸面，白毛保得住，被线条围住的纸白也去掉。
   每件裁到不透明区外留 12px、长边缩到 700px，写 `<work>/<set>/{frame,flair,pet,eclipse}.png` 与 `meta.json`。
2. `fit_frame.py` 收框：把框重排进 116% 的盒子（每边外伸 ≤ `AVATAR_FRAME_OVERFLOW` = 8%），框洞对齐头像 90%，
   框条按轴分段重映射变细，大装饰缩小贴回框条，右上角给宠物让位。逐套参数在文件里的 `FIT` 表。
   s4、s8 用收框重生成的原图 `frame-refit.webp`。
   最后做让头检查：头像统一取景后头顶在头像区 `AVATAR_TOP_MARGIN`（12%）处，框正上方（水平 ±`HEAD_HALF_WIDTH`）的饰物
   最低点必须比头顶高出 `HEAD_CLEARANCE`（头像边长的 2.5%，座位头像上约 2 CSS px），否则报出该套实测值并失败；实测值写进 `meta.json` 的 `lowest_over_head`。
   顶饰缩小后，原先藏在大徽章后面的框条补丁残影（内角阴影弧、补丁中缝透出的颜色）会露出来，用 `FIT` 的 `erase`
   （元组＝硬抹；`dict(box=…, soft='lrb')`＝列出的边渐变）或补一块 `patches` 清掉，配置写错直接失败。
3. `export.py` 出成品：框 512px、发光层（框外轮廓的套色光晕）、饰品/宠物/暗影按显示尺寸缩放，统一 WebP
   q86、alpha 100、method 6。宠物加纸白细晕＋淡投影：光晕只围主体（小于画布 0.5% 的碎屑不长光晕，光晕外的碎屑丢掉），
   四周留白等于光晕和投影实际伸出的距离（`pet_reach`），主体占位图边长的比例写进 `pet.json`，
   `scene/pets/ink.ts` 按它把位图画大，主体在座位上的大小不变；s1 月影狼崽描边加深（`OUTLINE_DARKEN`）。
   每只宠物出图时打一行指标，并由 `check_pet` 卡住：抠图留下大块纸白、四条边有可见像素（光晕被切）、
   可见像素不连成一块，任一条都直接失败并报出宠物。

只重出指定套装时，三个命令都带上相同的编号。例如先运行 `cut_set.py "$W" s9 s10` 和
`fit_frame.py "$W" s9 s10`，再运行 `export.py "$W" s9 s10`；加 `verify` 只核对这两套。

## 头像

头像的画风、prompt 和验收在 `docs/portrait-prompts.md`「卡包头像（神话，无对应角色）」一节。画风标杆原图存 `assets/mythic/raw/moonWolfSire/avatar-style-reference.webp`，取景抠图后作为其余头像生成时唯一的参考图。生成原图存 `assets/mythic/raw/<id>/avatar.webp`，再取景、抠图、派生：

```sh
python3 scripts/mythic-ink/cut_avatar.py moonWolfSire=assets/mythic/raw/moonWolfSire/avatar.webp …   # 统一取景 + 漫灌抠白底 → assets/avatars/raw/<id>.png
python3 scripts/process_avatars.py moonWolfSire …                                                     # 派生 web 头像与徽章
```

`cut_avatar.py` 对每张头像做同一套取景：在 1600 原图上整体缩放到头顶留白 `AVATAR_TOP_MARGIN`、底边对齐，
再水平平移让头肩（上 35%）重心落到正中，迭代到偏差 ≤ `CENTRE_TOLERANCE`，最多 `CENTRE_PASSES` 次，不收敛即失败。
没有逐张偏移参数：人物不为躲框饰物或宠物挪位，框由 `fit_frame.py` 的让头检查负责。抠图从四周漫灌去掉白底，
被线条围住的白区面积超过 `ENCLOSED_WHITE` 也当背景。每张打一行 JSON（缩放、偏移、迭代次数、头顶留白、重心、覆盖率）。

## 接入新套装

1. 确定主题、主色和六件物品的名称。每套用头像统一配色和画风，再制作头像框、座位饰品、宠物和入座暗影四张原画。昵称样式由渐变、描边和光晕配置生成。把原画与原始文件名登记到 `assets/mythic/raw/`，生成提示词记在 [prompts.md](./prompts.md)。
2. 在 `sets.py` 登记套装（入座暗影从中缝打开的套装同时登记进 `DOOR_ECLIPSE`），在 `holes.json` 记框洞（`fit_frame.py` 遇到未登记的套装会报出 `cut_set.py` 实测值），在导出脚本登记发光色，按上文生成场景 WebP、头像及徽章。按实际画稿调框洞和外沿，保持 8% 的头像框外伸上限，并给右上角宠物留位置；`fit_frame.py` 的让头检查不过时调该套 `FIT` 的徽章参数（缩小、上移或擦掉压头部分），不挪头像。
3. 在引擎的 `product/rewards/catalog.ts` 登记六件独立神话物品。前端同步更新 `inkCollection.ts`、`mythicVisual.ts`、各部位注册表，以及昵称、头像和宠物的显示名。新增数量要和奖池分布、套装和资源契约一致。
4. 新增座位饰品和入座动画的卡面静帧按 [卡面烘焙](../reward-thumbs/README.md#a-new-reward) 运行 **Maintenance · Reward Thumbnails** 生成，再更新清单。用导出脚本的 `verify` 核对素材，再跑奖池、场景、头像框与卡面契约，以及受影响的类型检查和构建。

## 检查

`packages/web/src/scene/frames/__tests__/frameOverflow.contract.test.ts` 量每个头像框实际画出的范围（位图按不透明像素），
任一边外伸超过 `AVATAR_FRAME_OVERFLOW` 即失败。重出任何框后先跑它。

`fit_frame.py` 自带让头检查（见上文第 2 步），框的饰物压进头像头顶留白时出框就失败。
`packages/web/src/scene/frames/__tests__/frameHeadClearance.contract.test.ts` 对入库的 `frame.webp` 用同一口径再量一遍，改框后跑它。

`packages/web/src/scene/pets/__tests__/petBitmap.contract.test.ts` 读入库的宠物位图：四条边必须全透明、可见像素必须连成一块。重出任何宠物后跑它。
