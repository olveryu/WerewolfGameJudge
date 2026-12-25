# 角色立绘 Prompt（网易经典版画风）

> 2026-12 起唯一现行的立绘 prompt 文档，取代 `avatar-generation-prompts.md`、`avatar-generation-prompts.en.md`、`avatar-generation-prompts-other-games.md`。本页记录的是这批 71 张实际使用的写法；新增角色照此格式补一条。

## 画风规则

- 画风：网易狼人杀「经典版」身份牌——苍白但好看的脸、浓重烟熏眼窝（眼睛清晰可见，不是黑窟窿）、粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质、成年人物。
- 不要：写实漫画脸、Q 版、幼态、卡框、任何文字/字母/数字/水印。
- 只求贴题：角色身份和技能一眼可认；**不再要求主色等于阵营色**。
- 构图：纯白背景生成，1:1，半身像居中，主体约 80%，四周留余量、底部不顶边。
- 秘密希特勒：不画任何真实人物长相，不画任何徽章、臂章、旗帜、符号，不画小胡子。

## 生成方法

1. 参考图（按顺序喂入）：①网易同名角色的经典版身份牌（有就喂，造型可参考）；②网易经典版 12 张合集（只学画风）；③已入库的新版 `assets/avatars/web/seer.webp` 与 `witch.webp`（狼/怪物类把第二张换成 `wolf.webp`）。网易原图不入仓库，按「网易狼人杀 <角色名> 身份牌」搜索取得。
2. 正向 prompt = 下面的通用前缀 + `角色（<中文名>）：<该角色描述>。`
3. 抠图：rembg `u2netp` 模型去白底，背景边缘 6px 带内按近白色补键（不在内部补，保住白色高光），输出 512×512 透明 RGBA WebP；再用 `scripts/process_avatars.py` 派生徽章。神话头像不走这一步，用 `scripts/mythic-ink/cut_avatar.py` 统一取景后从四周漫灌抠白底，见下文「卡包头像（神话，无对应角色）」。

通用前缀（有网易同名牌时用括号①，没有时用括号②）：

```
完全按参考图的画风来画——网易狼人杀经典身份牌风格：苍白但好看的脸、浓重烟熏眼窝（眼睛清晰可见，不是黑窟窿）、粗糙刮擦墨线、做旧颜料上色、略诡异的哥特童话气质、成年人物，不要写实漫画脸、不要Q版幼态；只学画风，人物造型按下面描述新画①（造型可参考第一张网易同角色牌）。②，不要画成参考图里的任何人。不画卡框、不写任何文字字母数字，纯白背景，1:1，半身像居中，主体约80%，四周留余量，底部不要顶边。
```

## 角色描述

### 狼人杀

#### 平民 (`villager`)

- 网易同名牌参考：有

```
中世纪卑微平民男子，穿着粗布棕色束腰外衣和带补丁的斗篷，双手空着紧紧攥住斗篷，在恐惧中瑟缩，受惊的双眼惊恐地四处张望，双肩蜷缩畏缩，饱经风霜的朴实面孔冻结在惊恐之中，脸颊沾着泥土，头发里夹杂稻草
```

#### 灯影预言家 (`mirrorSeer`)

- 网易同名牌参考：无

```
神秘预言家，手持华丽魔法镜，魔镜散发诡异淡蓝色光芒，映照出与现实相反的扭曲倒影，人物穿着带微妙不对称设计的预言家长袍，面露困惑怀疑的神情，一只眼睛在镜中折射出不同的倒影
```

#### 酒鬼预言家 (`drunkSeer`)

- 网易同名牌参考：无

```
微醺的占卜师，衣衫不整，穿着沾有酒渍的紫色预言家长袍，一只手举着光芒闪烁不稳的水晶球，另一只手紧握酒杯，朦胧失神的双眼努力想要集中注意力，双颊泛红，歪斜的尖帽微微倾斜
```

#### 预言家 (`seer`)

- 网易同名牌参考：有

```
戴兜帽的智慧先知，身披长袍，深邃的兜帽在饱经风霜的面庞上投下阴影，双手捧着一颗散发蓝紫色光芒的明亮水晶球，额头上有隐约发光的第三只眼印记，洞穿一切欺骗的锐利全知目光，飘逸的暗色长袍上绘有奥术符文
```

#### 女巫 (`witch`)

- 网易同名牌参考：有

```
优雅的暗黑女巫炼金师，美丽但神情冷漠，身穿深色兜帽斗篷和束胸衣，一只手托着一瓶绿色发光的解药药剂，另一只手持着一瓶紫色冒烟的毒药，目光锐利精算，金色长发从兜帽中垂落
```

#### 猎人 (`hunter`)

- 网易同名牌参考：有

```
粗犷的荒野游侠猎人，满脸伤疤的硬汉，穿着皮甲和毛皮衬里的斗篷，背上绑着一把沉重的十字弩，一只手握着猎刀，鼻梁和脸颊有一道战斗伤疤，眼神凶悍坚定，肩上栖息着一只猎鹰
```

#### 守卫 (`guard`)

- 网易同名牌参考：有

```
警惕的夜间守望者，结实的披斗篷护卫，在黑暗中站岗，一只手握着沉重的铁门栓，另一只手持着散发温暖保护性光芒的提灯，身后隐约可见厚实的木门框，警觉的双眼在夜色中扫视危险，皮甲背心罩在简朴束腰外衣外，腰带上挂着一串铁钥匙
```

#### 愚者 (`idiot`)

- 网易同名牌参考：有

```
村庄傻子，愚钝的农民男子，带着茫然呆滞的傻笑和空洞的双眼凝视虚空，嘴巴微微张开，凌乱纠结的头发里夹着稻草，穿着一件过大不合身且满是补丁的束腰外衣，衣服从肩膀滑落，一只手拿着一根木棍，误以为那是一把剑，对周围的危险浑然不觉
```

#### 骑士 (`knight`)

- 网易同名牌参考：有

```
英勇的圣骑士决斗者，身穿华丽银色全身板甲，搭配飘逸深红披风，一只手将闪亮的长剑向前指出，呈决斗挑战姿态，高贵庄严的面容从打开的面甲中露出，胸甲上有精致雕刻纹饰，剑刃隐约散发圣光
```

#### 魔术师 (`magician`)

- 网易同名牌参考：有

```
优雅的舞台魔术师幻术师，戴高顶礼帽，穿正式马甲搭配戏剧性斗篷和白色手套，一只手做出魔法手势，指间旋转着象征交换与替换的发光粒子，另一只手持着纤细魔杖，面带神秘迷人的微笑，一只眼戴单片眼镜
```

#### 猎魔人 (`witcher`)

- 网易同名牌参考：无

```
银发的猎魔人怪物猎手，冷酷无情的刺客型杀手，白色头发，猫一样的竖瞳，穿着黑色铆钉皮甲，紧握一把刻有符文的银剑，剑身隐隐发光，脖子上挂着怪物奖杯徽章，脖颈和手臂有抗毒符文纹身，身上带多处伤疤
```

#### 通灵师 (`psychic`)

- 网易同名牌参考：有

```
灵媒通灵师，神秘人物，面覆半透明薄纱，额头和张开的手掌上有多个眼睛符号，周围环绕着幽灵般的魂火和幽魂气息，破碎飘渺的长袍，发光的眼睛标记
```

#### 摄梦人 (`dreamcatcher`)

- 网易同名牌参考：有

```
摄梦人梦境守护者，超凡脱俗的空灵人物，穿着饰有星辰和新月图案的长袍，手持一个散发柔光的编织捕梦网，双眼安详半闭，带着梦幻超然的气质，周围漂浮着梦幻气泡和星尘粒子，头戴月亮装饰的天界头饰
```

#### 守墓人 (`graveyardKeeper`)

- 网易同名牌参考：有

```
墓地守墓人，瘦削饱经风霜的老人，穿着破旧的兜帽斗篷，手持一盏燃着诡异蓝绿色幽灵火焰的提灯，深陷的双眼，一把磨损的铲子靠在肩上，疲惫苍老的面容承载着逝者的秘密
```

#### 纯白之女 (`pureWhite`)

- 网易同名牌参考：有

```
圣洁的白衣净化女祭司，宁静却危险的圣洁少女，穿着飘逸白色长裙，戴银色冠冕，周身散发白金色圣光，看似温柔无害，双眼中却蕴含着净化审判的坚定决心，一只手向前伸出释放一道圣光光束，白色和银色为主，与暗色阴影形成强烈对比，搭配淡金、白色点缀
```

#### 舞者 (`dancer`)

- 网易同名牌参考：无

```
迷人的暗黑舞者女巫，妖媚的女性，身穿飘逸半透明的深红与暗紫色舞裙，在旋转中定格，指尖拖曳着魔法光带，美丽却危险的诱惑面容，旋转的奥术符文环绕周身
```

#### 禁言长老 (`silenceElder`)

- 网易同名牌参考：无

```
沉默的古长老贤者，须发皆白的可敬老者，戴着古老巫师帽，一根手指坚定地压在唇上做出禁声手势，指尖和嘴唇处闪烁着封印魔法光芒，手持一根雕刻着沉默符文水晶的盘曲木杖，自带不怒自威的威严气息
```

#### 禁票长老 (`votebanElder`)

- 网易同名牌参考：无

```
严厉的禁令审判长老，严肃威严的老年议会首领，一手持着盖有红色火漆印章的法令卷轴，另一手持铁质法槌，神情严肃审判感拉满，长袍上刻印着禁令封印符文，手边悬浮着一个发光的红色禁止符号
```

#### 定序王子 (`sequencePrince`)

- 网易同名牌参考：有

```
高傲的年轻王子时间操控者，身穿深蓝与暗银色皇室制服，胸前佩戴精致的沙漏徽章，一只手高举一枚发着逆时针蓝色光芒的怀表，表盘指针逆转旋转，另一只手戴着刻有皇室纹章的铁手套做出制止手势，面容冷峻而年轻，眉宇间透着不可违抗的威严，身后隐约浮现逆转旋转的时间齿轮幻影
```

#### 狼人 (`wolf`)

- 网易同名牌参考：有

```
可怖的半人半狼形态狼人，竖起的鬃毛、暴露的獠牙、张开的锋利利爪，双眼发着暗红色光芒，肌肉虬结的野兽在隐约月光中形成剪影，真实威慑感的凶猛掠食者气质，毛发用粗粝手绘排线渲染
```

#### 狼美人 (`wolfQueen`)

- 网易同名牌参考：有

```
妖艳的狼族女王暗黑女妖，绝美的女子，身穿华丽深红和暗紫色贵族礼服，绝美的人类面容，藏着微妙的獠牙和野兽般的竖瞳，荆棘玫瑰藤蔓和暗色玫瑰装饰周身，魅惑致命的气质
```

#### 白狼王 (`wolfKing`)

- 网易同名牌参考：有

```
狼人之王首领，巨大威猛的半人半狼，一顶腐化堕落的金色王冠嵌在狼头上，比普通狼人更高大强壮，肩部和胸口有暗金色盔甲碎片，散发着野蛮的权威和统治力
```

#### 狼王 (`darkWolfKing`)

- 网易同名牌参考：有

```
暗影狼王暗杀狙击手，阴险的狼人，身穿全黑盔甲和黑色兜帽斗篷，手持一把被黑色暗影能量缠绕的暗黑弩弓，兜帽下只露出一只红色发光的眼睛，黑色能量卷须缠绕在武器上
```

#### 噩梦之影 (`nightmare`)

- 网易同名牌参考：无

```
噩梦实体，活体恐惧的化身，从黑暗迷雾中凝聚的烟雾般躯体，一张扭曲变形的面孔从迷雾中浮现，空洞的双眼和大张的嘴，不成比例的巨大双手向前伸出，深紫和黑色的噩梦能量旋转缠绕
```

#### 石像鬼 (`gargoyle`)

- 网易同名牌参考：有

```
伪装成石头的石像鬼潜伏者，拥有灰色石头纹理皮肤的生物，呈经典大教堂石像鬼蹲伏姿态，蝙蝠翅膀半折叠，身体看似雕刻的石头，眼睛却鲜活阴险，发着红光，一动不动地注视等待，石质表面有裂纹
```

#### 觉醒石像鬼 (`awakenedGargoyle`)

- 网易同名牌参考：有

```
觉醒后爆发力量的石像鬼，直立站起，双翼完全展开，石质皮肤正在崩裂碎开，裂缝中透出熔岩和火焰的灼热光芒，火焰从眼眶和口中倾泻而出，充满攻击性和爆发感
```

#### 血月使徒 (`bloodMoon`)

- 网易同名牌参考：有

```
血月邪教狂热祭司，狂热的暗黑祭司，穿着深红献祭法袍，皮肤和布料上涂满血红色仪式符文和印记，身后悬浮着一轮巨大的血红色月亮如同光环，双手捧着一只流血的圣杯，血液不断滴落，眼神虔诚到疯狂
```

#### 机械狼人 (`wolfRobot`)

- 网易同名牌参考：无

```
蒸汽朋克机械狼混合体，半机械半狼的生物，外露的金属骨架和齿轮与狼的解剖结构融合，一只眼是红色机械扫描镜头，另一只是野兽般的狼眼，身上可见蒸汽管道和钟表齿轮机构，暗铁和黄铜构造，蒸汽朋克暗黑机械美学
```

#### 狼巫 (`wolfWitch`)

- 网易同名牌参考：无
- 说明：旧文档写的是毒药瓶，与技能不符；按引擎技能（查验非狼人阵营玩家的具体角色）重写。

```
堕落的男性邪术师狼巫，扭曲的暗黑男性术士，面部被破烂的半面罩和兜帽部分遮挡，堕落长袍上有狼图腾纹身和狼族标记，一手高举一面古旧的魔镜，镜中映出一个模糊的人影轮廓，镜面泛着幽光，另一只手的指尖燃着查验之眼的符印，目光阴险地窥探对方的真实身份，不拿任何药剂瓶
```

#### 恶灵骑士 (`spiritKnight`)

- 网易同名牌参考：无

```
幽灵骑士亡灵骑手，被蓝绿色幽灵魂火吞噬的幻影骑士，破损残缺的盔甲下是虚空黑暗，眼眶中只有跳动的幽灵火焰，身形带有飘渺半透明质感，幽灵能量从盔甲缝隙中滴落
```

#### 假面 (`masquerade`)

- 网易同名牌参考：无

```
神秘的假面舞会人物，戴着精致华丽的假面舞会面具遮住半张脸，面具一半美丽一半扭曲丑陋，象征阵营翻转，身穿优雅深色正装，手指纤巧地托着另一副悬浮的面具，充满令人不安的暧昧模糊感
```

#### 典狱长 (`warden`)

- 网易同名牌参考：无

```
阴险的监狱典狱长狱卒，冷酷残忍面容的地牢看守，穿着缀有铁钉和扣环的厚重典狱官制服，一只手握着一大串沉重的铁钥匙，另一只手握着粗铁链和脚镣，铁栅栏和锁链元素环绕周身，充满压迫性的权威威慑感
```

#### 蚀时狼妃 (`eclipseWolfQueen`)

- 网易同名牌参考：有

```
暗黑月蚀狼妃暗夜庇护者，高贵冷艳的女性，身穿深蓝与漆黑交织的华丽长裙，裙摆渐变为星空与月蚀图案，头戴一弯残月形状的暗银冠冕，一只手向前伸出在身前展开一面由暗蓝色月光凝成的半透明庇护结界，另一只手优雅地拢在胸前，结界折射出微弱的蓝紫色光芒，面容绝美却透着狼族特有的竖瞳和微露的尖牙，眼眸如同被月蚀吞噬的月亮散发幽暗蓝光
```

#### 隐狼 (`hiddenWolf`)

- 网易同名牌参考：有

```
伪装完美的孤狼间谍，外表是温文尔雅的青年旅人，穿着朴素灰褐色旅行斗篷和束腰外衣，面容英俊无害带着和善微笑，但斗篷下隐约透出兽化的利爪和尾巴尖端，一只眼瞳在阴影中闪过竖瞳的瞬间，身后有三只若隐若现的狼影虚像环绕，整体气质是完美的伪装下藏着孤独的野性
```

#### 种狼 (`seedWolf`)

- 网易同名牌参考：无

```
披着苔藓斗篷的古老狼人播种者，狼形轮廓与枯藤般的手臂交织，一只手托着散发幽绿光芒的嫩芽，嫩芽根须化作细密暗色狼纹缠绕手腕，胸口藏着一颗即将萌发的狼种，神情克制而危险，象征将猎物转化为同伴
```

#### 混血儿 (`slacker`)

- 网易同名牌参考：无

```
懒散的无赖混子流浪汉，无精打采的冷漠流浪者，半靠着一面看不见的墙，双眼半睁半闭满是困倦，邋遢凌乱的衣服，蓬乱的头发，一只手懒洋洋地转着一个骰子，满不在乎的态度，无阵营归属感
```

#### 野孩子 (`wildChild`)

- 网易同名牌参考：有

```
被狼群抚养的野孩子，年轻未驯的少年，穿着兽皮和皮毛衣物，赤脚，头发狂野纠结，一只手与一只小狼崽伙伴玩耍互动，天真的大眼睛里，闪烁着随时可能变得凶猛的危险野性光芒
```

#### 吹笛者 (`piper`)

- 网易同名牌参考：无

```
阴险的花衣魔笛手催眠师，暗黑吟游诗人，正在吹奏华丽的魔法长笛，金色和紫色音符与催眠螺旋音波从乐器中流淌而出，穿着深色版本的彩色吟游诗人弄臣服装，双眼散发着催眠螺旋图案
```

#### 影子 (`shadow`)

- 网易同名牌参考：无

```
诡异的暗影模仿者，身形模糊不清的神秘人物，面容隐没在深黑兜帽的阴影中只露出一双窥探的眼睛，身披漆黑如墨的斗篷，斗篷边缘化作流动的暗影烟雾，一只手伸出模仿他人的姿态，指尖拖曳着影子般的黑色丝线，身体轮廓若隐若现如同活动的影子
```

#### 复仇者 (`avenger`)

- 网易同名牌参考：无

```
怒火中烧的复仇战士，伤痕累累的孤胆斗士，穿着破损残缺的暗红色皮甲和带血迹的绷带，一只手紧握一把刻满复仇誓言的锯齿短剑，另一只手握紧成拳，眼神凶狠坚定燃烧着不灭的复仇之火，面部有一道横跨眼角的深刻伤疤，身上缠绕着象征命运牵绊的暗红丝线
```

#### 乌鸦 (`crow`)

- 网易同名牌参考：有

```
阴郁的乌鸦信使诅咒者，瘦削阴沉的暗黑信使，身披漆黑羽毛斗篷，斗篷由真实乌鸦羽毛编织而成，肩上栖息着一只硕大的乌鸦，通体漆黑双眼发着诡异紫光，一只手举起散发暗紫色诅咒光芒的乌鸦羽毛笔，指尖滴落墨色诅咒符文，面容苍白消瘦，深陷的眼眶中目光阴鸷，鹰钩鼻如同鸟喙
```

#### 蒙面人 (`maskedMan`)

- 网易同名牌参考：无

```
神秘的蒙面战士守护者，身材魁梧坚毅的男性，戴着覆盖整张脸的暗银色铁质面具，面具上刻有古老的守护符文，仅露出一双沉静坚定的眼睛透过面具缝隙散发淡淡银光，身穿厚重的暗色皮甲搭配深灰色长披风，胸口有一道已经愈合的深色旧伤疤隐约可见，一只手按在胸前伤疤处，另一只手握着一面刻有荆棘纹路的小型铁盾，整体姿态沉稳如山
```

#### 毒师 (`poisoner`)

- 网易同名牌参考：无

```
冷酷的暗黑毒药大师炼毒师，消瘦的男性炼金术士，戴着遮住半张脸的皮质防毒面罩，露出一双冷静精算的眼睛，身穿布满药渍和灼痕的深灰长袍，一只手小心翼翼地举着一瓶冒着毒绿色毒烟的骷髅标记毒药瓶，另一只手戴着被腐蚀发黑的皮手套，腰间挂满大小不一的药瓶和研磨器具，毒烟从药瓶口袅袅升起
```

#### 盗宝大师 (`treasureMaster`)

- 网易同名牌参考：无

```
狡黠的怪盗大师宝藏猎人，身手矫健的神偷，戴着遮住上半脸的黑色眼罩面具，露出一抹自信狡猾的微笑，身穿紧身深色皮甲搭配飘逸的暗红披风，一只手灵巧地在指间翻转三张发光的神秘身份卡牌，卡牌散发金色和紫色的魔法光芒，另一只手藏在披风下，腰间别着精致的开锁工具和宝石袋
```

#### 盗贼 (`thief`)

- 网易同名牌参考：有

```
鬼鬼祟祟的暗夜盗贼窃者，身形瘦削敏捷的蒙面小偷，戴着遮住下半脸的深色面巾，只露出一双狡黠机警的眼睛，身穿紧身深灰色皮甲搭配短披风，一只手灵巧地从暗处抽出两张发光的身份卡牌犹豫选择，另一只手藏在背后握着弯刀，腰间别着撬锁工具和小型飞爪，动作轻盈如猫
```

#### 丘比特 (`cupid`)

- 网易同名牌参考：有

```
暗黑版丘比特爱神，调皮却危险的小天使形象，拥有一对破损残缺的暗色羽翼，穿着破旧的古典束腰短衫，一只手拉满一把精致的小型弓箭，箭头散发深红色的命运之光，另一只手指间缠绕着象征情侣羁绊的暗红丝线，面带天真却暗藏算计的微笑，卷发凌乱，头顶歪斜的小光环若隐若现
```

#### 咒狐 (`cursedFox`)

- 网易同名牌参考：无

```
狡猾的咒术狐妖窃胜者，半人半狐的诡异生物，拥有竖起的尖耳朵和蓬松的暗红色狐尾从斗篷下露出，穿着深红与暗金色的东方风格法袍，面容妩媚却暗藏阴险，嘴角挂着不怀好意的微笑，竖瞳散发着琥珀色妖光，一只手掌心悬浮着一颗被暗红色诅咒符文环绕的狐火灵珠，另一只手优雅地藏在宽袖中，身周漂浮着若隐若现的诅咒文字和狐火
```

#### 狼女孩 (`wolfGirl`)

- 网易同名牌参考：无
- 说明：按旧文档英文条目转述。

```
年轻的成年狼女孩，深色兜帽斗篷镶灰色毛边、露出狼耳，黑色长发，神情冷静神秘，一手提着一盏发光的小提灯，一头巨大的灰狼站在她肩后
```

#### 猩红狼王 (`scarletWolfKing`)

- 网易同名牌参考：无
- 说明：旧文档无条目；按引擎技能写（每夜挂猩红之子标记、全局最多 3 个、狼王倒下被标记者同死）。

```
猩红狼王，半人半狼的狼族之王，头戴缠绕玫瑰的猩红荆棘王冠，披深红天鹅绒披风，一只利爪牵出恰好三根猩红丝线，每根丝线末端悬着一枚发光的猩红印记（象征被标记的猩红之子，最多三人），露出獠牙狞笑，王者般傲慢
```

#### 蜂之狂猎 (`beeHunter`)

- 网易同名牌参考：无
- 说明：旧文档无条目；按引擎技能写（从第二夜起每夜蛰两名不同玩家）。

```
蜂之狂猎，成年养蜂人猎手，防蜂面纱兜帽掀到脑后，穿皮革猎装，腰间挂着木制蜂箱，左右两只手上各停着一只发光的蜜蜂、分别指向两个不同方向（象征每夜蛰两名不同玩家），眼神冷峻，脸颊有一道淡淡伤疤
```

### 阿瓦隆

#### 梅林 (`merlin`)

- 网易同名牌参考：无

```
白发长须的睿智大法师梅林，年迈却目光如炬，身披绣有星辰与新月纹样的深蓝法袍，手持一根盘曲的古老木杖，杖端悬浮着一颗散发淡金色光芒的水晶，双眼透着洞悉一切秘密的微光，神情慈祥却深不可测
```

#### 派西维尔 (`percival`)

- 网易同名牌参考：无

```
年轻忠诚的骑士侍从，穿着打磨光亮的银色轻甲与湖蓝色披风，一只手按在剑柄上，另一只手抚胸行礼，目光坚定而仰慕，身后隐约浮现两个真假难辨、面目模糊的法师身影
```

#### 刺客 (`assassin`)

- 网易同名牌参考：无

```
神秘的兜帽刺客，面容大半隐没在深灰兜帽的浓重阴影中，只露出一双锐利冰冷的眼睛，身穿深色皮革刺客装束，腰间佩着一柄收在鞘中的细长短剑，腰间一条窄窄的血红色腰带点缀，双臂自然垂落静立警戒，身形挺拔沉静
```

#### 莫甘娜 (`morgana`)

- 网易同名牌参考：无

```
妖艳危险的女巫，身穿暗紫与墨绿交织的华丽贵族长裙，头戴一顶黑曜石小冠，一只手轻抬，指尖萦绕着紫色蛊惑烟雾，面带真假难辨的温柔微笑，眼神深处藏着算计
```

#### 奥伯伦 (`oberon`)

- 网易同名牌参考：无

```
面部比例端正自然，平视构图。高大威严的妖精之王、荒野之主，身形高大挺拔，修长而比例协调的尖耳朵，黑眼睛深邃而野性，头发间缠绕着荆棘枝条，身披绿叶缝缀的深色皮革斗篷，神情高傲冷峻，嘴角噙着高深莫测的冷笑，双手在身前优雅交叠
```

#### 莫德雷德 (`mordred`)

- 网易同名牌参考：无

```
背叛的黑骑士，身穿布满裂痕与划痕的漆黑板甲，暗红披风破损飘动，一只手杵着一柄带缺口的黑色长剑立于身前，面甲半掀，露出冷酷年轻的面孔，胸甲上有一道发光的暗红色裂纹
```

#### 亚瑟的忠臣 (`loyal`)

- 网易同名牌参考：有

```
坚毅正直的圆桌骑士，身穿保养完好的银色板甲，配纯白披风，胸前绣着金色纹章（无字图案），双手交叠拄着一柄宽刃长剑立于身前，目光忠诚坚定
```

#### 莫德雷德的爪牙 (`minion`)

- 网易同名牌参考：无

```
面部比例端正自然，平视构图，画面中只有两只手。机灵谄媚的年轻仆从，微微躬身，身穿暗沉的深褐与墨绿杂役服，腰间只挂两三只小药瓶与一把铁钥匙，一只手在身前讨好地按着胸口，另一只手藏在身后握着一小瓶暗绿色毒液，脸上堆着讨好的笑，眼珠机灵地斜瞟
```

### 瞎掰王

#### 瞎掰王 (`fibber`)

- 网易同名牌参考：无
- 说明：强调三四十岁中国男子（前两版偏西方脸，重画到第 3 版）。

```
面部比例端正自然，平视构图，标准半身构图不贴脸。一位三四十岁的中国男子，满脸真诚的胡说大师，穿着略显浮夸的杂色针织毛衣，一只手竖起食指煞有介事地讲解，另一只手摊开作无辜状，眉毛微挑、目光炯炯，嘴角憋着一本正经的自信微笑，神情从容不夸张
```

#### 老实人 (`honest`)

- 网易同名牌参考：无

```
面部比例端正自然，平视构图。一位中国青年男子，憨厚老实的读书人，面容温和圆润，穿着整洁的格子衬衫外搭毛背心，戴着黑框眼镜，一只手抱着一本厚厚的无字词典，另一只手按在胸口，目光正视观众，表情温和认真、亲切可信，眉头轻蹙像在逐字核对
```

#### 大聪明 (`guesser`)

- 网易同名牌参考：无

```
面部比例端正自然，平视构图，不使用仰拍透视。一位中国青年男子，自命不凡的推理家，穿着侦探风衣并立起衣领，戴着一副圆框眼镜，一只手托着下巴作沉思状，另一只手食指指天，挑着眉毛，嘴角上扬一抹自负得意的自信微笑，神情可爱不浮夸
```

### 谁是卧底

#### 平民 (`civilian`)

- 网易同名牌参考：无

```
面部比例端正自然，平视构图。一位中国年轻男子，年轻亲和的普通市民，面容干净清爽，穿着日常的浅色卫衣，双手坦然摊开，表情无辜坦荡、带着坦然的微笑，眉眼舒展、目光明亮
```

#### 卧底 (`undercover`)

- 网易同名牌参考：无

```
神秘的潜伏者，穿着深色风衣，戴着墨镜与鸭舌帽，衣领竖起遮住半张下脸，目光透过墨镜上方斜瞟出来，一只手插在兜里，另一只手竖起一根手指放在唇边作噤声状
```

#### 白板 (`blank`)

- 网易同名牌参考：无

```
脑袋空白的局外人，面容是一张光滑无五官的苍白面具脸，身穿素白长衫，双手抱着一块空白无字的白色小画板，歪着头一脸茫然
```

### 秘密希特勒

#### 希特勒 (`hitler`)

- 网易同名牌参考：无
- 说明：沿用原设计：礼帽、脸全在阴影里、举空白红牌；西装与帽檐加冷色轮廓光，深色底上看得清。

```
一个身穿深色三件套西装、戴宽檐礼帽的神秘男人，整张脸完全隐藏在礼帽投下的浓重阴影里、看不到任何五官，只隐约有一点冷光的眼睛反光，一只戴手套的手举着一张空白的红色卡片；西装边缘和礼帽轮廓带清晰的冷灰蓝色高光描边，使人物在深色背景上也能看清轮廓；不是任何真实人物，不画任何徽章、臂章、旗帜或符号，不画小胡子
```

#### 法西斯党员 (`fascist`)

- 网易同名牌参考：无
- 说明：旧文档无条目；按秘密希特勒设计文档与原图写。

```
秘密希特勒的法西斯党员：一个穿深色西装、系暗红领带的阴险政客，压低帽檐，嘴角挂着狡诈冷笑，一只手里藏着一张空白的红色政策牌，另一只手竖在唇边示意保密；不是任何真实人物，不画任何徽章、臂章、旗帜或符号
```

#### 自由党人 (`liberal`)

- 网易同名牌参考：无
- 说明：旧文档无条目；按秘密希特勒设计文档与原图写。

```
秘密希特勒的自由党人：一个穿蓝色西装、白衬衫的正直议员，一只手按在胸前，另一只手高举一张空白的蓝色政策牌，目光坚定而警惕地看向旁边；不是任何真实人物，不画任何徽章或符号
```

### 卡包头像（神话，无对应角色）

神话头像与上面的角色立绘是两套画风：神话档要一眼和普通档拉开，用全彩彩墨（colored ink wash）的国风游戏立绘。银月狼神是画风标杆，其余各张按它的笔法、墨色和设色画成一套。

#### 画风规则

- 画风：全彩彩墨。粗细变化的书法墨线做骨架；头发、毛皮、羽毛和衣角用飞白干笔；湿墨晕开、层层淡彩渐变；发光道具和衣摆附近少量泼墨。颜色饱满：用人设主色层层罩染，明暗对比强（深而饱和的墨色暗部、带色的亮部），再加一两处小面积对比色点睛。五官和手用细而利落的墨线，衣服、头发和特效用放松的笔触。成熟的成年人脸，眼神清楚有瞳孔。
- 不要：黑白、去色、做旧褐色调；赛璐璐平涂的日系手游二次元；写实、半写实、西式厚涂；Q 版、幼态；文字、书法字、印章、边框、水印。
- 视觉中心：每张一个发光的标志道具或灵物，放在胸前附近、饱和度全图最高，座位上 64px 也认得出人物。
- 人物身上不留纯白：白色或浅色的材质（骨、珍珠、纸、毛、布、头发、火焰、皮肤高光）都画成带色的浅色（浅象牙、浅月蓝、浅薄荷、浅薰衣草），抠图默认参数才不会把它们当背景抠穿。
- 构图：纯白背景，1:1，从头顶到腰的半身像，脸水平居中，双手和全部道具在画面内；头顶以上留白约 12%，头约占画高 20%；人物（含披风、袖子、头发、翅膀、泼墨和特效）尽量收在中间 80% 宽度内，泼墨贴着人物不散开；每只手五指。头顶不放高耸的饰物。
- 验收：每张逐条判，第一条是「是否一眼全彩彩墨、有一个发光视觉中心」，第二条是「是否和标杆同一笔法与设色」，然后才是五官、手、道具、居中和抠图（脸和身体无洞）。任何一条不过就重出。

#### 生成方法

1. 参考图：画风标杆 `assets/mythic/raw/moonWolfSire/avatar-style-reference.webp` 取景抠图后的 512 图（`python3 scripts/mythic-ink/cut_avatar.py inkStyleReference=assets/mythic/raw/moonWolfSire/avatar-style-reference.webp` 输出到 `assets/avatars/raw/inkStyleReference.png`，用完删掉，不入库）。只传这一张，只学画法与设色，不学人物、道具、姿势和配色。标杆本身不传参考图、只用文字生成，再做一次只改颜色的编辑去掉纯白（见银月狼神条目）。
2. 正向 prompt = 开头指令 ＋ 空行 ＋ 风格段 ＋ 空行 ＋ 角色段 ＋ 空行 ＋ 构图段，原样拼接；角色段用英文。
3. 生成原图存 `assets/mythic/raw/<id>/avatar.webp`（1600×1600），在 `sources.json` 登记生成时的文件名。
4. 取景与抠图：`python3 scripts/mythic-ink/cut_avatar.py <id>=assets/mythic/raw/<id>/avatar.webp`。先按统一规则取景（头顶留白 `AVATAR_TOP_MARGIN` = 0.12、底边对齐、头肩重心移到水平正中，缩放直接作用在 1600 原图上），再从四周漫灌抠掉白底（`keying.flood`），被线条围住、面积超过 `ENCLOSED_WHITE` 的白区也当背景。没有逐张偏移：人物不为躲框顶饰物或右上角宠物左右、上下挪，框的饰物由 `fit_frame.py` 的让头检查和头像框让头契约管住（见 `scripts/mythic-ink/README.md`）。脚本每张打一行 JSON（缩放、偏移、居中迭代、最终指标）。再跑 `python3 scripts/process_avatars.py <id>` 派生 web 头像和徽章。

开头指令：

```
Match the painting style of the first image exactly (its brushwork, ink-wash technique, flying-white dry brush, ink splashes, line weight, level of detail and colored-ink rendering), but draw a completely different character: do NOT copy its wolf, wolf skull, fur, silver hair, blue spirit fire, crescent moons, pose or blue color palette.
```

风格段：

```
A premium full-color Chinese ink-painting (彩墨 / colored ink wash) game character illustration, like high-end guofeng ink-style gacha splash art. Style: confident calligraphic brush lines with varying thickness, dry-brush flying-white (飞白) strokes on hair, fur, feathers and fabric edges, wet ink bleeds and soft layered wash gradients, a few bold ink splashes around the glowing focal prop and the garment hem. FULL RICH COLOR, not black-and-white, not desaturated, not sepia: layered saturated washes in the character's main colors listed below, with strong value contrast (deep saturated ink shadows, bright luminous tinted highlights) and one or two small contrasting accent colors. Handsome/beautiful, cool and commanding: sharp clear eyes with pupils, a piercing confident gaze, mature adult face with refined features, not cute, not chibi, not childish. Refined and expensive-looking: crisp fine ink lines on the face and hands, loose expressive brushwork on clothes, hair and effects. One clear glowing focal point (the character's signature glowing prop or spirit creature) in strong saturated color near the chest, so the figure reads at a glance even at thumbnail size. No pure white anywhere inside the figure: white or pale materials (skin highlights, bone, pearls, paper, fur, cloth, hair, flames) are painted as pale tinted washes (pale ivory, pale moon-blue, pale mint, pale lavender), never flat paper white.
```

构图段：

```
Composition: square 1:1, upper-body portrait from the top of the head down to the waist, centered horizontally with the face at the horizontal center, front-facing or slight three-quarter turn, both hands and all props fully inside the frame. The figure is drawn SMALL in the frame: the top 12% of the image is completely empty pure white above the highest point of the head or headwear, and the whole figure including cloak, sleeves, hair, wings, splashes and effects stays inside the middle 80% of the width, leaving at least 10% clean empty white margin on both the left and right sides. Head about 20% of image height. Five fingers on each hand. Pure white flat paper background, no scene, no landscape, no text, no calligraphy characters, no seal stamp, no border, no signature, no watermark; ink splashes stay attached to the figure for clean cutout.
```

生成器偶尔把背景画成深色或黑色；遇到时在开头指令末尾加 `Keep the same pure white paper background as the first image (NOT a black or dark background).` 重出。

框、饰品、宠物、入座的 prompt 见 `scripts/mythic-ink/prompts.md`。

#### 银月狼神 (`moonWolfSire`)

- 网易同名牌参考：无
- 说明：画风标杆。标杆原图（`avatar-style-reference.webp`）不传参考图，用下面的「标杆 prompt」生成，再用「去纯白编辑」以原图为唯一参考只改颜色。入库头像 `avatar.webp` 是以标杆为参考、按「重绘指令 ＋ 风格段 ＋ 角色段 ＋ 构图段」重画的小一号版本，左右不再贴边。

重绘指令（代替开头指令）：

```
Redraw the same character as the first image in exactly the same colored-ink painting style, the same face, wolf-skull hood, silver hair, fur mantle, navy robe, crescent pendant and glowing cyan-blue spirit-fire wolf, but drawn SMALLER in the frame with clean empty white margins on the left and right; a fresh composition, not a crop.
```

角色段：

```
Character: Silver Moon Wolf God, an ancient wolf deity in human form, adult man. He wears an entire pale moon-blue tinted wolf skull as a low hood with short upright wolf ears; the skull's upper jaw rests on his forehead above his brows and his whole face is fully visible. Long silver hair spilling like a wolf's mane, painted in pale silver-lavender washes, amber-gold wolf eyes. Silver-grey wolf fur mantle over a deep navy and pale moon-blue robe with silver crescent-moon ornaments. His right hand holds a silver crescent-moon pendant on a chain at chest height; from his open left palm rises a large, intensely glowing saturated cyan-blue spirit-fire wolf head, the brightest and most saturated thing in the picture. Main colors: cold moon blue (#B6C8F0), deep indigo and navy, silver, glowing cyan-blue; one small vermilion red accent on a tassel.
```

标杆 prompt：

```
A premium full-color Chinese ink-painting (彩墨 / colored ink wash) game character illustration, like high-end guofeng ink-style gacha splash art. Character: Silver Moon Wolf God, an ancient wolf deity in human form, adult man. He wears an entire white wolf skull as a hood with upright wolf ears; the skull's upper jaw rests on his forehead above his brows and his whole face is fully visible. Long silver-white hair spilling like a wolf's mane, amber-gold wolf eyes. Silver-grey wolf fur mantle over a deep navy and moon-white robe with silver crescent-moon ornaments. His right hand holds a large crescent-moon silver pendant on a chain at chest height; from his open left palm rises a glowing cyan-blue spirit-fire wolf head.

Style: confident calligraphic brush lines with varying thickness, dry-brush flying-white (飞白) strokes on the fur and hair ends, wet ink bleeds and soft wash gradients, a few bold ink splashes around the spirit wolf and cloak hem. FULL RICH COLOR, not black-and-white, not desaturated: layered washes of cold moon blue (#B6C8F0), deep indigo and navy, luminous silver-white, glowing cyan-blue spirit fire, vivid amber-gold eyes, and one small vermilion red accent on a tassel. Strong value contrast: deep saturated indigo ink shadows, bright paper-white highlights. Handsome, cool, commanding: sharp narrow eyes with clear pupils, cold piercing gaze, defined jaw, mature adult face, not cute, not chibi. Refined and expensive-looking: crisp fine ink lines on the face, loose expressive brushwork on clothes and fur.

Composition: square 1:1, upper-body portrait from the top of the head down to the waist, centered horizontally with the face at the horizontal center, front-facing or slight three-quarter turn, both hands and all props fully inside the frame. The figure is a little small in the frame: the top 12% of the image is completely empty pure white above the wolf ears, and fur, hair, fire and props stay well inside the left and right edges. Head about 20-25% of image height. Five fingers on each hand. Pure white paper background, no scene, no landscape, no text, no calligraphy characters, no seal stamp, no border, no signature, no watermark; ink splashes stay attached to the figure for clean cutout.
```

去纯白编辑：

```
Edit the first image only in color: keep the exact same character, face, pose, composition, brushwork, ink splashes and colored-ink painting style unchanged. Remove every pure-white area inside the figure: the wolf skull hood, the white fur, the silver hair and the white robe panels become pale cool tints instead of pure paper white — pale moon-blue (#DCE4F6), pale silver-lavender and light ivory-grey washes, with soft blue-grey ink shading in the hollows, so no patch inside the figure is pure white. Highlights stay bright but tinted pale blue, never pure white. The background stays pure flat white everywhere outside the figure, uniform from top to bottom, no paper texture, no grey band. No new objects, no text.
```

#### 永夜君主 (`nightSovereign`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Eternal Night Sovereign, a young night monarch, adult man. A small low spiked black-and-silver crown, silver wavy hair painted in pale lavender-grey washes, crimson eyes. Royal robe in deep green and black ink with silver trim and a bright emerald-green inner lining shown in large areas, small pointed shoulder pieces, a large glowing crimson ruby on his chest, the focal point. A black night raven with blue-violet sheen perches on his left shoulder. His right hand rests on the pommel of a sheathed longsword, his left hand holds the edge of his cloak. Main colors: obsidian black ink, deep emerald green, silver, crimson ruby.
```

#### 司命星官 (`fateWeaver`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Fate-Weaving Star Official, an East Asian ancient star official, adult woman. Black hair in a neat low bun with a small golden astrolabe hairpin (nothing tall). Deep saturated teal-green long hanfu robe with darker peacock-teal ink shadows and jade-cyan inner layers, embroidered with golden star charts, gold trim. Between the fingers of both hands she draws glowing golden fate threads that weave into a clearly drawn, palm-sized, intensely glowing warm-gold astrolabe disc with concentric rings floating in front of her chest, radiating golden light; it is the brightest and most saturated thing in the picture. A small vermilion tassel accent on the hairpin. Main colors: deep teal green, jade cyan, warm gold.
```

#### 沧溟鲛姬 (`tidePriestess`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Abyssal Mermaid Priestess, a merfolk priestess, adult woman. Long pale aqua-silver wavy hair with small red coral sprigs at the sides (nothing tall), pointed fin-shaped ears, bright blue eyes. Pearl and coral necklace, sea-blue priestess robe with translucent aqua sleeves and pale aqua frills. Both hands hold up one large glowing pearl in front of her chest, tinted saturated pale cyan-blue inside, glowing; ribbons of sea water flow around her. Main colors: ocean cyan-blue, pearl aqua, coral red.
```

#### 执笔谪仙 (`inkImmortal`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Ink-Brush Banished Immortal, an East Asian xianxia immortal, adult man. Long black hair tied in a low topknot with a small brush-shaped hairpin (nothing tall). Flowing hanfu robe in warm ivory-cream with light grey wash shadows, black ink trim and a red inner collar. He holds one calligraphy brush in front of his chest: bristles on only ONE end (the top end); the bottom end is a plain wooden handle with a small rounded cap. A small glossy black ink dragon with a glowing vermilion-red eye and red-gold glow flows out of the brush tip and curls around his shoulder, staying inside the frame. Main colors: ivory, ink black, vermilion red.
```

#### 彼岸引魂人 (`soulFerrier`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Soul Ferrier of the Other Shore, an East Asian underworld soul guide, adult woman. Long black hair with blue sheen, half tied up, one vivid red spider lily pinned at her temple, no other hair ornaments, no sticks or hanging bars near her head. Black wide-sleeved robe worn loose and open, showing large areas of bright crimson inner lining and a pale pink under-layer, embroidered with red spider lilies. Her right hand holds up by a short cord a clearly drawn round Chinese paper lantern of warm peach-orange paper with a dark wooden top and bottom rim, held in front of her chest; inside the lantern burns intense ice-blue ghost fire (saturated ice-blue #9AF0FF and teal, no white core) that makes the lantern glow, and thin wisps of ice-blue soul flame drift out of its top. Her other hand is raised gracefully; red petals fall around her. Main colors: black ink, crimson red, ice-blue soul fire.
```

#### 执秤冥判 (`duatJudge`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图；开头指令末尾加深色背景那一句（见生成方法）。

```
Character: Judge of the Duat, an ancient Egyptian underworld judge, adult man. On his head a black-and-gold striped nemes headcloth (smooth cloth, NO animal ears, nothing sticking up), its two lappets hanging in front of his shoulders, a small golden jackal-head ornament on his forehead. Black hair, golden eyes, thin black eyeliner, face fully visible. Wide collar breastplate in bright lapis-lazuli blue and gold with only plain geometric patterns (zigzags, diamonds, concentric half-circles; no symbols, no ankh, no letters), a warm sand-beige linen under-robe. One hand holds up a small glowing golden balance scale hanging from a plain round gold ring (a simple circle, NOT an ankh): a red heart on one pan and a pale gold feather on the other; glowing golden sand swirls around the scale. Main colors: lapis blue, gold, black ink; red heart accent.
```

#### 烛蛾女王 (`candleMoth`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Candle Moth Queen, a moth fairy queen, adult woman. Long voluminous wavy golden hair, small feathery moth antennae and a small gold-and-amethyst tiara (nothing tall), violet eyes. Violet moth wings with lavender and gold eye-spot patterns spread behind her shoulders but kept small and inside the margins. Violet and lavender off-shoulder gown with gold filigree trim and amethyst jewels. Both hands hold a small lit candle in a gold holder in front of her chest, the flame a warm saturated gold-orange with no white core, glowing strongly; two tiny glowing moths flutter near the flame. Main colors: violet, lavender, gold.
```

#### 提线戏偶师 (`puppetMaster`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Midnight Puppet Master, a marionettist of a midnight theatre, adult man. A SHORT low black top hat with a red ribbon, tilted slightly; black chin-length hair, a thin pale-blue teardrop painted under his left eye. Crimson velvet tailcoat with antique bronze buttons and a warm cream ruffled cravat. Thin glowing bronze-gold puppet strings tied to the fingers of both raised hands; at the other end hangs a small wooden puppet with a warm ivory-peach porcelain face in a red-and-black jester costume, bending forward at the waist in a polite bow, lit by a warm golden glow. Main colors: crimson red, black ink, warm ivory, antique bronze.
```

#### 敲钟守夜人 (`belltowerWarden`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Belltower Night Warden, the night keeper of an ancient bell tower, adult man. Long black hair with blue sheen tied back, a deep indigo night-watch greatcoat with a tall collar and bright light-blue lining, a ring of verdigris-green old keys hanging from it. One hand holds up a small lantern with a strongly glowing warm amber flame; the other holds a small verdigris-green hand bell. Behind his shoulders a SMALL verdigris-green bell-tower clock silhouette lower than the top of his head, the round clock face filled with pale mint-teal (not white, not cream), simple dark tick marks only, no numbers or letters, both clock hands pointing straight up to 12; faint teal sound-wave rings ripple from it. Main colors: deep indigo, verdigris green, amber lantern light.
```

#### 鸦喙夜医 (`plagueDoctor`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Raven-Beaked Night Doctor, a plague doctor who makes night calls, adult woman. A LOW-crowned wide-brimmed black hat, short black hair, her whole face visible, green eyes. Her left hand holds her raven-beak mask beside her face at shoulder height on the left side, beak pointing outward but staying well inside the frame, large and clearly readable (warm bone-ivory mask with beige shading, round green glass lenses), held not worn. Her right hand raises a small vial glowing intensely absinthe-green. Black glossy leather long coat with bright green inner lining, leather gloves, herb pouches; green sparkles drift around her. Main colors: black ink, bone ivory, absinthe green.
```

#### 鹿角林王 (`antlerKing`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Antlered King of the Forest, the king of the woods, adult man. Brown long hair with a few ivy leaves; a pair of light-brown branching deer antlers with three or four tines each, spreading to the left and right rather than tall, the tips below the top margin and inside the side margins, hung with a few bright red maple leaves and tiny glowing mushrooms. Bright amber-orange eyes. A cloak of fresh moss-green and autumn leaves over a pale cream tunic. One hand grips a short wooden staff wrapped in green vines topped with a glowing amber-green forest light, kept inside the frame; the other hand rests on his chest; red maple leaves drift around him. Main colors: moss green, bark brown, maple orange-red.
```

#### 极光旅人 (`auroraWayfarer`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Aurora Wayfarer, a traveler of the polar snowfield, adult woman. Deep indigo hooded cloak with soft pale blue-grey fur trim and light silver-blue lining, frost on her shoulders; under the hood her face is fully visible with dark hair strands. An aged-silver icicle brooch on her chest. One hand grips a short wooden walking staff topped with pale-blue ice crystals, kept below the top of her hood; the other palm-up holds a drifting aurora ribbon glowing saturated mint-green and teal throughout, no white highlights. Main colors: indigo, aged silver, aurora mint green.
```

#### 炉心铸匠 (`emberforgedSmith`)

- 网易同名牌参考：无
- 说明：按上面的生成方法出图。

```
Character: Emberforged Smith, a mythic forge smith, adult man. Short dark-auburn hair, a warm-grey hood pushed back on his shoulders; a bronze-and-iron mask pushed up onto his forehead so his whole face is visible, warm golden-amber eyes, a little gold glow in the mask's eye slit. Burnt-copper leather apron over a pale cream linen shirt with rolled sleeves, a bronze pauldron on one shoulder. One hand holds a SHORT forging hammer upright in front of his chest; the other holds short iron tongs gripping a glowing orange-gold iron billet near the center, the brightest thing in the picture; sparks and golden embers float around him. Main colors: burnt copper, bright forge gold, warm bronze, cream.
```

## 开牌墨线稿与卡内背景

开牌动画的墨线稿（`packages/web/src/assets/reveal/lineart/`）与卡内场景背景（`packages/web/src/assets/reveal/bg/`）另有一套 prompt 和处理脚本，见 `scripts/reveal-art/prompts.md` 与 `scripts/reveal-art/README.md`；线稿的角色设定逐字取本文件各角色描述。开牌发牌卡面用的 1024px 立绘（`packages/web/src/assets/reveal/portrait/`）不是重画，是本批原图按同一抠图流程留在 1024 的版本，见 `scripts/reveal-art/README.md`「卡面立绘」。
