/** 聚会工具用法说明。 */
import { GameGuide, GameGuideSection, GameNotice, RuleItem } from '@/components/GameGuide';
import { TESTIDS } from '@/testids';

/** 独立用法页。 */
export function ToolboxGuideScreen() {
  return <ToolboxGuide />;
}

/** 与房间内「玩法」弹窗共用的说明。 */
export function ToolboxGuide({ embedded = false }: { readonly embedded?: boolean }) {
  return (
    <GameGuide
      title="聚会工具用法"
      heading="摇骰子、看身份，聚会道具随手用"
      intro="线下聚会时代替实体骰子和身份牌。房主选择工具，房间成员即可使用骰子。"
      testId={TESTIDS.gameGuideScreenRoot('toolbox')}
      embedded={embedded}
    >
      <GameGuideSection title="怎么用">
        <RuleItem
          icon="people-outline"
          title="参与名单"
          description="进入房间时自动入座。身份未开始时可以离座或重新入座；身份进行中加入的人可以继续使用骰子，结束后可自行入座。"
        />
        <RuleItem
          icon="game-controller-outline"
          title="骰子"
          description="房间成员点「骰子」打开自己的骰盅，普通六面骰 1–20 颗。摇好后自己掀开，只有你能看到点数；可以固定部分骰子，再摇时保留它们的点数。"
        />
        <RuleItem
          icon="albums-outline"
          title="身份牌"
          description="房主配置身份后开始游戏，系统为已入座者随机分配身份。参与者点「查看身份」，只有自己能看到结果。"
        />
      </GameGuideSection>
      <GameNotice text="本工具不判断胜负，不计战绩和奖励。房主可以结束身份并调整名单和配置；骰子不受影响。" />
    </GameGuide>
  );
}
