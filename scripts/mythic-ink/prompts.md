# 墨线神话 14 套：生成 prompt 存档

每套 4 张图（框、饰品、宠物、入座暗影）用图像生成：**参考图只喂本套头像**（新制 10 套为同目录 `avatar.webp`，旧套重画 4 套为白底的现有头像），1600×1600 白底，每张只生成一次、不挑。原图逐张存于 `assets/mythic/raw/<avatarId>/`，`sources.json` 记生成时的原文件名。

标「重写」的 5 条：原 prompt 生成时只在对话里传给生成工具、没有存下逐字原文（彼岸引魂的框、饰品、宠物；烛火夜蛾、荒林鹿王收框重生成的框）。2026-12-05 入库时按设计要点重写，逐字记在这里。存档原图是当时那次生成的结果，不是用重写版生成的；以后照本页重出，结果会不同，须重新收框（`fit_frame.py`）并过框外伸 contract。

月下狼祖第一版坐姿宠物（pet2）的 prompt 同样丢失，它已被紧凑版月影狼崽（下方 s1 宠物）取代、不入库，不再补写。

## s1 月下狼祖（`moonWolfSire`）

- 头像框：`frame.webp` ← `media-generation-s1ink-frame-0-e04281aa-ca02-4e4c-a825-3bee52507bba.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%）：框条是做旧冷月蓝(#B6C8F0)银灰金属，带刮擦墨线和斑驳；框顶正中压着一具白色狼头骨，头骨背后一轮冷蓝满月，狼头骨眼窝里两点琥珀色(#E9A23B)微光；左右两条框边各嵌3个小月相浮雕（新月到满月）；左下角和右下角各有三道琥珀色爪痕划过框条。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-s1ink-flair2-0-6a36eefe-6769-4f80-b5ba-234721d1d214.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一条又宽又扁的横向小场景，只占画面正中一条横带（高度约占画面18%，左右铺满画面宽度）：低矮的深石板色(#1E2532)嶙峋山脊横贯，中间一汪映着冷月蓝(#B6C8F0)月光的小水池，山脊上三只小小的瘦长狼墨色剪影仰头长嚎（左一只、右两只），池后一轮冷蓝满月只露出一小半弧，零星琥珀色(#E9A23B)狼眼微光。横带上下全部留纯白，不画声波，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s1ink-petc-0-25bfe208-3605-4add-b2fe-1df7b82d1283.webp`

  > {'prompt': '完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只小狼魂崽的紧凑胸像，整体轮廓接近正方形：正面朝观者，大狼头占画面大部分，一对高高竖起的大尖耳，长吻，琥珀色(#E9A23B)细长眼睛发光，银白毛带冷月蓝(#B6C8F0)阴影，颈部一圈蓬松毛领，毛尖用深石板色(#1E2532)粗墨线勾出清楚外轮廓，脑后贴着一弯很小的冷月蓝月牙。不要全身、不要尾巴，所有东西都收在中间。剪影清楚、缩小到20像素也一眼认得出是狼。不写任何文字字母数字，纯白背景，1:1，主体居中约85%。', 'ref': '/home/hatch/workspace/mythic-six/raw/media-generation-s1-moonwolfgod-0-25479aab-fc76-47de-914e-39dde942fd69.webp', 'date': '2026-12-05', 'note': '22px 方框紧凑版（用户 10:47 批准），现用版；cut_set.py PETNAME=petc'}

- 入座暗影：`eclipse.webp` ← `media-generation-s1ink-eclipse-0-6d4a92fc-265b-4e1e-9025-939c1e618ce8.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料晕染，不要扁平矢量、不要卡通。画一团浓重的墨色月食暗影：一个近乎正方形的大墨团，边缘是粗糙飞白和墨渍晕开，深石板色(#1E2532)到墨黑，暗影中间只露出一对细长的琥珀色(#E9A23B)狼眼微光，暗影右边缘透出一圈冷月蓝(#B6C8F0)月光的冷边。不画人物、不写任何文字字母数字，纯白背景，1:1，墨团居中约80%。

## s2 彼岸引魂（`soulFerrier`）

- 头像框（重写）：`frame.webp` ← `media-generation-s2ink-frame-0-e2603146-2ce4-435e-b26c-7c36b9861773.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧冥墨色(#17151C)的粗糙墨木，带飞白和零星金色斑驳；左边框条外侧只开一串彼岸红(#D3302C)彼岸花、不长叶子，右边框条外侧只长细长的墨绿叶子、不开花（花叶永不相见）；右上角挂一盏做旧纸灯笼，灯里一团冰蓝色(#9AF0FF)魂火，飘出几缕冰蓝火丝。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品（重写）：`flair.webp` ← `media-generation-s2ink-flair-0-af0b0ba1-722e-43ff-b3f7-ae8f6ec37459.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个横向的低矮小场景，只占画面最下方约三分之一：一片冥墨色(#17151C)黑水，水上一叶带篷的小渡舟，舟头挂一盏冰蓝色(#9AF0FF)魂火灯，几片彼岸红(#D3302C)花瓣落在水面泛起冰蓝涟漪，左右两侧水边各开一朵彼岸花。画面上面三分之二完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物（重写）：`pet.webp` ← `media-generation-s2ink-pet-0-82df91b4-c047-4061-84eb-6adaf77cc70c.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一个纸灯笼小鬼：一只做旧泛黄的圆纸灯笼，顶上一个黑木提架、底下垂一圈黑色流苏，灯笼面上画一朵彼岸红(#D3302C)彼岸花，灯纸上裂出一只眯起的眼睛和一张咧开吐舌的嘴，肚里透出冰蓝色(#9AF0FF)魂火，几缕冰蓝火丝和红色花瓣绕着它飘。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约75%。

- 入座暗影：`eclipse.webp` ← `media-generation-s2ink-eclipse-0-c143acef-4207-45eb-ba0b-fdf0e9e9720f.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的墨色暗影：一个近乎正方形的大墨团，边缘是粗糙飞白和墨渍晕开，冥墨色(#17151C)到墨黑，暗影中间只透出一点冰蓝色(#9AF0FF)魂火灯光，墨团边缘零星飘着几片彼岸红(#D3302C)花瓣。不画人物、不写任何文字字母数字，纯白背景，1:1，墨团居中约80%。

## s3 沙海冥判（`duatJudge`）

- 头像框：`frame.webp` ← `media-generation-s3ink-frame-0-ca945a5f-2738-4460-90ff-48c8f4668fb0.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧青金石蓝(#27459C)与圣金(#E2B04A)镶嵌的金属，嵌几何折线纹（不要任何真实象形文字、不要安卡符号）；框顶左右两边各蹲坐一只黑色胡狼侧身剪影（静坐、不仰头、不嚎叫），两只胡狼中间一架小金天秤，左盘一颗心、右盘一根羽毛；框左右两侧各立一根细方尖碑，尖顶闪金光；框下角有细沙流下。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-s3ink-flair-0-5bec2203-1129-41cb-a939-9f16a41c1967.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个横向的低矮小场景，只占画面最下方约三分之一：一抹沙褐色(#C9A27A)沙地，沙粒被风吹向一边，一侧立着一架做旧圣金(#E2B04A)天秤，左盘一颗心、右盘一根羽毛，几块刻着几何折线纹的青金石蓝(#27459C)碎石。画面上面三分之二完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s3ink-pet-0-991bc321-b0bd-4c94-8a60-062ff3a3980b.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只圣甲虫：青金石蓝(#27459C)甲壳带做旧刮痕，背上有圣金(#E2B04A)几何折线纹（不要象形文字），六条细腿，前腿推着一颗发光的小金太阳球，俯视偏侧角度。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约75%。

- 入座暗影：`eclipse.webp` ← `media-generation-s3ink-eclipse-0-eecb9eae-7852-4d65-973b-8e6348458940.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画两扇紧闭的做旧金门：合起来近乎正方形，门板圣金(#E2B04A)带青金石蓝(#27459C)几何折线纹（不要象形文字、不要安卡），门缝正中漏下一道细细的沙流和金光，边缘粗糙飞白墨渍。不画人物、不写任何文字字母数字，纯白背景，1:1，门居中约80%。

## s4 烛火夜蛾（`candleMoth`）

- 头像框：`frame.webp` ← `media-generation-s4ink-frame-0-6df78840-ca43-40c9-ae7e-66050e52cda8.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧灰紫(#8A7A9E)与烛金(#F3C766)的金属；框的左右两侧各伸出一扇灰紫色眼斑蛾翼（翼上有大眼斑纹，翼宽约占画面18%），框顶正中一对羽状触角；框四周飘落细细的金色鳞粉。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 头像框·收框重生成（参考图换成上面那张原框图）（重写）：`frame-refit.webp` ← `media-generation-s4ink-framefit-0-03bffca6-b79c-47b6-9457-639915fe7623.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。参考图是本套原来的头像框，照它的颜色和材质重画一个更紧凑的版本：外轮廓是圆角方形，占画面约96%，任何东西都不许伸出这个轮廓；框条连同装饰整圈宽度不超过轮廓边长的11%；中间框洞是居中的圆角方形，约占轮廓宽78%，整块留纯白空着。框条是做旧灰紫(#8A7A9E)与烛金(#F3C766)的金属，左右两条框条上各浮雕一对带眼斑纹的小蛾翅（贴在框条上，不向外伸），上沿正中一对小小的羽状触角；右上角只留素框条，不放任何装饰。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中。

- 座位饰品：`flair.webp` ← `media-generation-s4ink-flair2-0-5ed8aea0-3c0e-4d23-9f0a-f022d91fb0ce.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一条横向的低矮长条小场景，只占画面正中一条约 20% 高的横带、左右铺满：夜灰色(#2A2433)的地面横带，最左端立着一支矮矮的、融化淌泪的白蜡烛，烛火烛金色(#F3C766)带一小圈暖光；三只灰紫色小飞蛾从蜡烛向右一路飞散，地上落着金色鳞粉，右端散着几粒蜡滴。横带上下完全留纯白，画面正中不要放蜡烛，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s4ink-pet-0-e9f131f5-dcfa-455c-b136-70006570505f.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只小夜蛾：正面朝观者，毛茸茸月白身体，一对羽状触角，展开的灰紫色(#8A7A9E)翅膀上有一对大眼斑纹，翅下吊着一颗烛金色(#F3C766)暖光小火球。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约75%。

- 入座暗影：`eclipse.webp` ← `media-generation-s4ink-eclipse-0-7d5d3c87-19c7-4394-82c5-ac6ffb7e439b.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个灰紫色(#8A7A9E)的大茧：近乎正方形的丝茧团，表面层层缠丝和墨线，正中从上到下裂开一道烛金色(#F3C766)发光的细缝，边缘粗糙飞白墨渍。不画人物、不写任何文字字母数字，纯白背景，1:1，茧居中约80%。

## s5 午夜提线剧场（`puppetMaster`）

- 头像框：`frame.webp` ← `media-generation-s5ink-frame-0-92a44b04-605f-4af6-ac15-5921486a095c.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧古铜(#C99A4E)雕花剧场台口；框顶一道古铜幕杆，左右两侧挂着半拉开的帷幕红(#A8243A)丝绒帷幕，帷幕边垂古铜流苏；框底一排五盏小脚灯。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-s5ink-flair-0-f1b98a4b-7e9f-440f-93fa-5f27e26a8e67.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个横向的低矮小场景，只占画面最下方约三分之一：一块做旧木板小舞台，台沿古铜(#C99A4E)，舞台上两个瓷脸提线木偶（一个鞠躬、一个转身），从画面上方垂下细提线，一束象牙白(#F2E8D5)聚光照在舞台上。画面上面三分之二完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s5ink-petc-0-a38ead39-78bb-4118-a254-be3afe9a9d07.webp`

  > {'prompt': '完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一个小瓷脸木偶的紧凑半身像，整体轮廓接近正方形：象牙白(#F2E8D5)大瓷脸占画面上半部、带细裂纹和一道泪痕，头戴黑色小礼帽，帷幕红(#A8243A)小礼服配古铜(#C99A4E)纽扣只画到胸口，双臂张开垂着、手腕关节明显；头顶贴着礼帽画一个很短很小的十字木提线架，几根提线短短地连到帽子和手腕，提线不许拉长。不要全身、不要细长腿，所有东西都收在中间，粗墨线勾出清楚外轮廓。剪影清楚、缩小到20像素也一眼认得出是瓷脸木偶。不写任何文字字母数字，纯白背景，1:1，主体居中约85%。', 'ref': '/home/hatch/workspace/mythic-six/raw/media-generation-s5-puppetmaster-0-c6e6c3d2-59c8-4efb-aedd-6e85bf652afb.webp', 'date': '2026-12-05', 'note': '22px 方框紧凑版（用户 10:47 批准），现用版；cut_set.py PETNAME=petc'}

- 入座暗影：`eclipse.webp` ← `media-generation-s5ink-eclipse-0-9550b1c6-99fa-4111-a285-bd5fd47bd70c.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一块合拢的帷幕红(#A8243A)丝绒大幕：近乎正方形，厚重褶皱，顶上一道古铜(#C99A4E)幕杆，正中两片幕布交接处透出一线象牙白(#F2E8D5)聚光，边缘粗糙飞白墨渍。不画人物、不写任何文字字母数字，纯白背景，1:1，幕居中约80%。

## s6 钟楼守夜（`belltowerWarden`）

- 头像框：`frame.webp` ← `media-generation-s6ink-frame-0-209a00a0-3efe-4086-82ec-3cda3d9d9558.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧铜锈绿(#6B9A87)的铸铜，框边均匀刻12道短刻度线（只有短线，不要任何数字或罗马数字）；框顶是一道夜靛色(#232A52)哥特尖拱，拱顶下悬一口小铜钟；框右下角挂一把旧钥匙。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-s6ink-flair-0-b1a59571-6338-4ba4-a8aa-aa2a7feaf771.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个横向的低矮小场景，只占画面最下方约三分之一：夜靛色(#232A52)的石地上一座小木钟架，挂一口铜锈绿(#6B9A87)铜钟在摆动，地面荡开几圈钟声白(#F5EFE2)的波纹，旁边几点寒星。画面上面三分之二完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s6ink-pet-0-5cebe3d2-3b91-4cd7-b505-4a1a3c356bad.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一口小铜钟精灵：铜锈绿(#6B9A87)做旧小铜钟，钟身上一对细长半睁的眼睛，钟舌从钟口伸出像舌头，钟顶一个提环，周围一圈淡淡钟声波纹。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约75%。

- 入座暗影：`eclipse.webp` ← `media-generation-s6ink-eclipse-0-a7c14a57-8551-4a9d-b03d-5e434cb7c833.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的墨色暗影：一个近乎正方形的大墨团，边缘是粗糙飞白和墨渍晕开，夜靛色(#232A52)到墨黑，墨团正中隐约露出一个钟面：只有12道短刻度线和两根重叠竖直指向正上方的指针（不要任何数字），边缘一圈钟声白(#F5EFE2)冷光。不画人物、不写任何文字字母数字，纯白背景，1:1，墨团居中约80%。

## s7 瘟夜鸦医（`plagueDoctor`）

- 头像框：`frame.webp` ← `media-generation-s7ink-frame-0-4bcbbcb9-6844-4610-b8c0-dedcc2703aed.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧鸦黑(#1B1B18)皮革缝线；框顶正中一副骨白(#EAE3CF)鸦喙面具，眼窝里一点苦艾绿(#A6B94A)光；框左右两侧各吊一束干药草，左边挂一只发苦艾绿光的药瓶，右边挂一只冒黑烟的毒药瓶；框底飘一缕苦艾绿药烟。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-s7ink-flair-0-fba83729-9d65-472b-a6ce-20a282c1fcba.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个横向的低矮小场景，只占画面最下方约三分之一：鸦黑(#1B1B18)地面上一只挂在链上的小铜香炉，冒出苦艾绿(#A6B94A)药烟卷成小漩涡，脚边立一瓶发绿光的药和一瓶冒黑烟的毒药，散落几根干药草（不要锅）。画面上面三分之二完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s7ink-pet-0-15facc03-7c92-4940-aad3-8bc74202bb70.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只小灰鼠：正面朝观者，脸上戴一副迷你骨白(#EAE3CF)鸦喙面具，双手抱着一小瓶发苦艾绿(#A6B94A)光的药，长尾巴卷曲。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约75%。

- 入座暗影：`eclipse.webp` ← `media-generation-s7ink-eclipse-0-392a5f32-ea94-4adf-a23c-047f5f3523c3.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的苦艾绿(#A6B94A)到鸦黑(#1B1B18)的药雾：近乎正方形的雾团，边缘粗糙飞白和墨渍晕开，雾中央浮现一副骨白(#EAE3CF)鸦喙面具。不画人物、不写任何文字字母数字，纯白背景，1:1，雾团居中约80%。

## s8 荒林鹿王（`antlerKing`）

- 头像框：`frame.webp` ← `media-generation-s8ink-frame-0-1c681cbd-f19e-4f1b-adbb-e5f7c77e2417.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是暮林墨绿(#1E2A22)的枯木与青苔；两支苍白鹿角白(#EFE7DA)分叉鹿角从框顶正中向左右两边生长、沿框边垂到上角，鹿角枝头长着枫赤橙(#D9692F)枫叶，角间两颗发光小蘑菇；框底一圈青苔，几片枫叶在飘落。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 头像框·收框重生成（参考图换成上面那张原框图）（重写）：`frame-refit.webp` ← `media-generation-s8ink-framefit-0-bad8bc16-cb86-42db-b64f-94036b217623.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。参考图是本套原来的头像框，照它的颜色和材质重画一个更紧凑的版本：外轮廓是圆角方形，占画面约96%，任何东西都不许伸出这个轮廓；框条连同装饰整圈宽度不超过轮廓边长的11%；中间框洞是居中的圆角方形，约占轮廓宽78%，整块留纯白空着。框条是暮林墨绿(#1E2A22)的枯木与青苔；左上角一支短短的苍白鹿角白(#EFE7DA)鹿角顺着框条平放，枝头挂几片小小的枫赤橙(#D9692F)枫叶，旁边两朵发光的小蘑菇，下沿一圈青苔；右上角只留素框条，不放任何装饰。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中。

- 座位饰品：`flair.webp` ← `media-generation-s8ink-flair-0-5716cf43-2a15-4f66-843e-f2e71db23aa2.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个横向的低矮小场景，只占画面最下方约三分之一：暮林墨绿(#1E2A22)的林地上，一侧一棵枝杈像鹿角的迷你秋树，挂满枫赤橙(#D9692F)枫叶，叶子一片片旋落，树根旁两颗发光小蘑菇。画面上面三分之二完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-s8ink-pet-0-f2297e22-6deb-4d0c-b5be-d5a6fd2d554d.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只小鹿：正面端坐朝观者，身上带白斑，头顶刚冒尖的小鹿角上长着青苔，角尖一点微光，背上落一片枫赤橙(#D9692F)枫叶，眼神安静略诡异。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约75%。

- 入座暗影：`eclipse.webp` ← `media-generation-s8ink-eclipse-0-dd92ff30-5056-43a0-8340-888369c8f192.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的暮林墨绿(#1E2A22)到墨黑的枯枝团：近乎正方形，由交错的枯枝和墨渍组成，中间缝隙里透出一点枫赤橙(#D9692F)暖光，几片枫叶散落，边缘粗糙飞白。不画人物、不写任何文字字母数字，纯白背景，1:1，枝团居中约80%。

## m1 永夜君主（`nightSovereign`）

- 头像框：`frame.webp` ← `media-generation-m1ink-frame-0-c8c43c8b-69b6-4552-a4ec-94bab43eb466.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧银白(#DCE5DA)与铁灰绿(#708E82)的冷金属，一片片刀刃般的银色羽翼沿左右两条框边向外张开；框顶正中一顶黑铁尖刺王冠，王冠正中嵌一颗深红(#C73D5C)宝石；框底正中一颗菱形暗红(#951C3C)水晶；框条上细细的深红描边。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-m1ink-flair2-0-b3b6affd-aa69-42b6-ab92-6a7fb21d1a34.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一组低矮的横向小物件，整体只占画面下半部一条约25%高的横带：不要画成满底的长方形色块或画框，不要底板、不要地平线铺满，物件之间和四周露出纯白底，边缘用墨线和颜料自然散开、渐淡到白，正中一圈压扁成椭圆的暗红(#C73D5C)魔法阵纹刻在一小片黑曜石色(#152622)碎石地上（只用几何线和圆环，不要任何符号文字），阵心升起几缕银白(#DCE5DA)冷光，两边各散落两三根黑色渡鸦羽毛。不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-m1ink-pet-0-fc972f89-bf17-480f-ad9b-7e71580a5e05.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只渡鸦：正面略侧、蹲站，羽毛墨黑带铁灰绿(#708E82)冷光，一只翅膀半张开，翼羽边缘像银白(#DCE5DA)刀刃，一只眼睛深红(#C73D5C)发光，喙尖锐。剪影清楚、缩小到很小也一眼认得出是乌鸦。不写任何文字字母数字，纯白背景，1:1，主体居中约80%。

- 入座暗影：`eclipse.webp` ← `media-generation-m1ink-eclipse-0-52d49b16-2934-4d92-8e6c-b16ae54f8718.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的墨色暗影：一个近乎正方形的大墨团，边缘是粗糙飞白和墨渍晕开，黑曜石色(#152622)到墨黑，墨团中间隐约浮出一张高背王座的剪影，王座顶端一点深红(#C73D5C)宝石光，几根渡鸦羽毛从墨团边缘飘散。不画人物、不写任何文字字母数字，纯白背景，1:1，墨团居中约80%。

## m2 命运编织者（`fateWeaver`）

- 头像框：`frame.webp` ← `media-generation-m2ink-frame-0-47dc0ee2-6782-4afd-984b-8ba4d7b25127.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧深青(#173C3E)漆木镶古金(#E9B85F)细边，框条上用古金细线织着星图连线与小星点；框的上下左右四条边正中各嵌一个小小的古金浑天仪（同心圆环交错、中心一颗星）；框条四角各有一颗青绿(#47D9C0)小星微光，一缕金线从框顶垂下绕过框边。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-m2ink-flair2-0-0fc684ce-c705-46ab-aac4-0fb080f511eb.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一组低矮的横向小物件，整体只占画面下半部一条约25%高的横带：不要画成满底的长方形色块或画框，不要底板、不要地平线铺满，物件之间和四周露出纯白底，边缘用墨线和颜料自然散开、渐淡到白，一架很矮的旧木织机侧影（深青(#173C3E)做旧木色），机上经纬古金(#E9B85F)丝线织出一小片星图，几颗青绿(#47D9C0)星点沿金线滑动，两边几团散开的金线线头。不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-m2ink-pet2-0-a199f0d4-5bbc-4a97-8662-85570bd82e3c.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只古木梭子精灵，整体轮廓接近正方形、紧凑：一枚两头尖的做旧木梭竖着立在画面中间，梭身镶古金(#E9B85F)纹，梭腹嵌一颗发青绿(#47D9C0)光的星，梭身上一对细长半睁的眼睛；一个粗一些的古金圆环斜套在梭身上，几颗小星点贴着圆环。不要拖长线、不要长尾巴，所有东西都收在中间。剪影清楚、缩小到20像素也一眼认得出是梭子。不写任何文字字母数字，纯白背景，1:1，主体居中约85%。

- 入座暗影：`eclipse.webp` ← `media-generation-m2ink-eclipse-0-ca8fd9f0-b0f0-48d4-94e4-d0a211b78b89.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的墨色暗影：一个近乎正方形的大墨团，边缘是粗糙飞白和墨渍晕开，深青(#173C3E)到墨黑，墨团上横竖交织着发光的古金(#E9B85F)经纬丝线，像一张正在合拢的网，交点上零星几颗青绿(#47D9C0)星光。不画人物、不写任何文字字母数字，纯白背景，1:1，墨团居中约80%。

## m3 潮汐祭司（`tidePriestess`）

- 头像框：`frame.webp` ← `media-generation-m3ink-frame-0-0d91326d-4e6f-4875-aede-6e24b5836a89.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条是做旧深海蓝(#123E54)的礁石与珍珠母贝，贝壳内面泛珍珠白(#F0FFFA)虹光；珊瑚橘红(#FF836F)的枝状珊瑚从框顶左右两角向上和向外生长；框的四角各嵌一颗圆珍珠；框底一圈浅蓝(#38C8EC)浪花水沫翻卷。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-m3ink-flair2-0-3340edbc-7b11-4cea-985e-285d6c50ad5b.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一组低矮的横向小物件，整体只占画面下半部一条约25%高的横带：不要画成满底的长方形色块或画框，不要底板、不要地平线铺满，物件之间和四周露出纯白底，边缘用墨线和颜料自然散开、渐淡到白，几道深海蓝(#123E54)到浅蓝(#38C8EC)的小浪头向一边卷起，浪尖白沫，浪间一颗半露的珍珠，两边各一小簇珊瑚橘红(#FF836F)枝状珊瑚，浪上方一弯很小的冷白月牙。不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-m3ink-pet-0-8cb19cb6-5f95-4b45-8521-52075a1a5180.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只小鳐鱼：正面俯视，菱形身体像一片展开的翅膀，背上深海蓝(#123E54)到浅蓝(#38C8EC)带做旧斑点，腹缘泛珍珠白，一对细长半睁的眼睛，细长尾巴末端挂着一颗发光的小珍珠，翼尖带一点珊瑚橘红(#FF836F)。剪影清楚、缩小到很小也一眼认得出。不写任何文字字母数字，纯白背景，1:1，主体居中约80%。

- 入座暗影：`eclipse.webp` ← `media-generation-m3ink-eclipse-0-44de19be-e83e-415c-b126-db5b32eea990.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一团浓重的深海暗潮：一个近乎正方形的大水团，边缘是粗糙飞白和墨渍晕开、像浪头翻卷，深海蓝(#123E54)到墨黑，水团中间透出一颗发珍珠白(#F0FFFA)冷光的大珍珠，几缕浅蓝(#38C8EC)水光绕着它。不画人物、不写任何文字字母数字，纯白背景，1:1，水团居中约80%。

## m4 墨仙（`inkImmortal`）

- 头像框：`frame.webp` ← `media-generation-m4ink-frame-0-ae6e8d96-56c8-4f4b-a54b-7b1d49ed1f9b.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一个空心的圆角方形头像框（中间整块留纯白空着，框条宽约占画面8%，圆角约25%，四个角都是圆角）：框条像一笔粗犷的飞白墨迹，墨色深玉绿(#173D34)到浓黑，笔锋处露出纸白飞丝；一条墨色游龙沿框边盘绕，龙头在框右上角回首、龙尾在左下角化作墨烟；框条上零星点着淡玉绿(#B3D1BE)晕染；框左下角压着一方朱红(#DF513F)空白印章（印面只有方框和刻痕，不刻任何字）。不画人物、不写任何文字字母数字，纯白背景，1:1，框居中，四周留余量。

- 座位饰品：`flair.webp` ← `media-generation-m4ink-flair-0-a48d6f94-10ad-4931-b0d8-0d57907022dd.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一条横向的低矮长条小场景，只占画面正中一条约20%高的横带、左右铺满：一幅水墨小山水横卷，远山用淡玉绿(#B3D1BE)和浓墨层层晕开，近处一叶小舟、几株松，山间一缕白云，卷尾一点朱红(#DF513F)小印（只有方框，不刻字）。横带上下完全留纯白，不画人物、不写任何文字字母数字，纯白背景，1:1。

- 宠物：`pet.webp` ← `media-generation-m4ink-petc-0-ce16f464-816a-4ff8-8af9-803bfb652b24.webp`

  > {'prompt': '完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、苍白、略诡异的哥特童话气质，不要Q版、不要大眼萌系、不要卡通、不要扁平矢量。画一只紧凑的纸鹤，整体轮廓接近正方形：用旧宣纸折成，正面略侧，两只翅膀向上竖起成一个V字（不要向两侧平展），脖子和尾巴短短翘起，纸面泛黄带清楚折痕；翅膀上用浓墨和淡玉绿(#B3D1BE)画着几笔山水，整只鹤用浓黑粗墨线勾出清楚外轮廓，头顶一点醒目的朱红(#DF513F)。不要拖长墨烟、不要细长翅尖，所有东西都收在中间。剪影清楚、缩小到20像素也一眼认得出是纸鹤。不写任何文字字母数字，纯白背景，1:1，主体居中约85%。', 'ref': '/home/hatch/workspace/mythic-six/ink/old/inkImmortal-white.jpg', 'date': '2026-12-05', 'note': '22px 方框紧凑版（用户 10:47 批准），现用版；cut_set.py PETNAME=petc'}

- 入座暗影：`eclipse.webp` ← `media-generation-m4ink-eclipse-0-8214030c-7bed-4e2d-8a8f-a114892c609c.webp`

  > 完全按参考图的画风来画——网易狼人杀经典身份牌风格：粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质，不要扁平矢量、不要卡通。画一大滴落在宣纸上的浓墨：一个近乎正方形、正在晕开的墨团，边缘是粗糙飞白和水渍晕开，深玉绿(#173D34)到浓黑，墨团中心透出一点淡玉绿(#B3D1BE)微光，边缘一缕墨烟像龙尾卷起。不画人物、不写任何文字字母数字，纯白背景，1:1，墨团居中约80%。

## s9 极光旅人（`auroraWayfarer`）

使用 Codex 内置 ImageGen 生成。四件场景素材以本套头像为配色和笔触参考。原图见 `assets/mythic/raw/`。

- 头像（`avatar.webp`）

  > Stylized-concept, original hand-painted collectible character portrait for a gothic fairy-tale tabletop social game. Weathered gouache on textured paper, scratchy dry-brushed dark ink contours, strong graphic silhouette, subtle paint flecks inside the silhouette. Decorated but easy to recognize at 40 px. One centered bust, shoulders and entire hood fully inside the image, cutout composition with a balanced 12% margin. Square white canvas, flat #FFFFFF everywhere outside the subject; no fake shadow, type, badge, outline frame, or background scene. Restrained color, luminous accents; aged hand-painted book illustration. A solitary polar aurora wayfarer in a wind-torn deep indigo expedition cloak with frost crust on its broad raised shoulders and hood, an alert uncovered adult face turning slightly left in three-quarter view, and a simple etched silver clasp shaped like an ice spike. A ribbon of pale sea-glass green reflected on the edges of the cloth and their cheek. Palette dark blue-black #17263F, indigo #264676, weathered silver #AFC9D5 and aurora mint #A2EACF. Grounded, lived-in explorer with a quiet uncanny quality.

- 头像框（`frame.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. An empty square portrait surround of blackened silver and pale blue ice, with bevels carved into icicles and an aurora mint channel and a small central crown of icy crystals; spare frost notches along lower corners. The entire center is flat pure white, completely vacant. The hole spans at least 80% of the outside width and height, centered, gently rounded square with corner radius roughly a quarter of its side. The outer ring is very thin with a clear light-and-dark edge, square and symmetrical, front-on, fully within the canvas with margin. Keep the upper right corner clean, no bulky crystals there. No portrait, silhouette inside the hole, letters, or bottom pedestal.

- 座位装饰（`flair.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. A single very wide, short hand-painted game ornament, crosswise mountain snow ridge with a low, deep indigo rock silhouette, white-blue snows, and one sea-glass green aurora ribbon skimming the horizon. The total painted strip is at least 4.2 times as wide as it is tall, width ~84% of the canvas, height <=20%, centered on the canvas. The low left and right edges taper cleanly into paint strokes. Broad readable forms, restrained color and strong silhouette; no sky rectangle, no airbrush cast shadows, no text or figures. Borders are white.

- 宠物（`pet.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. A compact original silver-white stoat companion with a blue-black tail tip and deep ink contours, crouched in a low, curled near-square shape, head raised in three-quarter view toward the viewer, a tiny sea-glass green glint on its silver collar and nose. Very clear head/ears, dark paws and tail tip gather under its flank. Snow-white fur with slate-blue half tones and lively ink scratches. Fur maintains real near-white highlights; subtly brooding folk illustration, perfect recognition at 22 px. No landscape, pedestal, text or cast shadow.

- 入座暗影（`eclipse.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. A single broad, nearly square indigo-black ink shadow for a game character reveal, fully colored deep indigo throughout the center, wrinkled fabric-like dry-brush outlines, a bent horizontal sea-glass green aurora ribbon across its lower and right flank, pale silver ice dust at the wispy upper rim. It looks like a dark curtain of polar sky cut out for compositing, cohesive dark mass with edges ragged and hand-painted. Rounded-square solid mass, no obvious center void, no background wash or figure, no stars outside the mass, no text. Subject fills about 80% of canvas.

## s10 炉心铸匠（`emberforgedSmith`）

使用 Codex 内置 ImageGen 生成。四件场景素材以本套头像为配色和笔触参考。原图见 `assets/mythic/raw/`。

- 头像（`avatar.webp`）

  > Stylized-concept, original hand-painted collectible character portrait for a gothic fairy-tale tabletop social game. Weathered gouache on textured paper, scratchy dry-brushed dark ink contours, strong graphic silhouette, subtle paint flecks inside the silhouette. Decorated but easy to recognize at 40 px. One centered bust, shoulders and entire hood fully inside the image, cutout composition with a balanced 12% margin. Square white canvas, flat #FFFFFF everywhere outside the subject; no fake shadow, type, badge, outline frame, or background scene. Restrained color, luminous accents; aged hand-painted book illustration. A mythic forge artisan in a heavy, old, sharply angular forged-iron face mask, the eyes and seams catching a subtle deep orange furnace glow. A blackened hood, leather apron shoulder, wrought iron edges with small old brass rivets and a single orange reflection along one side. Imposing grounded bust in three-quarter view. Palette soot-black #211B19, iron gray #62635F, burned copper #A95237 and dull incandescent gold #FFBC61. Tactile hammered textures; brooding folktale craftsperson.

- 头像框（`frame.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. An empty square avatar surround of hammered black iron with old brass rivets, thin orange-red glowing seams, worn ridges and a small iron forged crest along the top center. Blank flat pure white center completely vacant, opening at least 80% of outer width and height, broad rounded square hole with corner radius about a quarter of its side. Thin front-on centered frame, strongly square and symmetric, entirely inside the canvas with clean white margins. Keep upper right simple for a separate pet; hints of copper metal and tiny points of worn gold, no sword, portrait, text or pedestal.

- 座位装饰（`flair.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. A single very wide, short hand-painted game ornament: a low dark hammered-iron anvil on a bed of black cinders, glowing orange coals, and a few sparks close to the anvil. A thin industrial relic of a gothic forge, red-brown and gold only at the bright accents. The painted strip is a minimum of 4.2 times wider than tall, width around 84% of the canvas and height <=20%, centered. Uncluttered strong form, clear from a distance, tapered sides, no horizon, floor rectangle, cast shadow, characters or lettering. Entire background white.

- 宠物（`pet.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. A squat original miniature forge turtle, compact near-square silhouette, head looking at the viewer in three-quarter view. Shell made of a few weathered soot-black ridged plates with the thin warm glow of embers between them. Four squat feet and a slightly raised blunt head clearly visible. Eyes bright muted ochre, slight suggestion of furnace warmth around the inside of shell seams. Realistic small tortoise proportions, sturdy and squat, readable at 22 px. No base, setting, cast shadow, weapon, lettering or tall effects.

- 入座暗影（`eclipse.webp`）

  > Stylized-concept; a single original isolated game asset on a square pure-white (#FFFFFF) canvas. Painted graphic gouache, weathered pigment, textured hand-drawn black scratchy ink edges in a brooding fairy-tale aesthetic. Use the attached portrait only as the color and painting style reference; the visual described below is independently composed. Keep four clean white outer margins, no watermark or labels. A self-contained nearly square eclipse shadow with two rough soot-black slabs like the closed iron doors of a medieval furnace, front-on, a ragged painterly perimeter dissolving into dense soot. A hair-thin orange-red glowing seam in the center, a few ember flecks near its lower edge, black-brown smoked metal and hints of hammered iron dry-brush. Dense centered mass, no central hole, no outside floor, no figure, no texts; subject fills about 80% of the square. This image is a dark mask over a game avatar, not a tile or an environment.
