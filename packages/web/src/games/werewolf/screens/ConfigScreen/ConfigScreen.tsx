/**
 * ConfigScreen — werewolf role configuration (render-only); the Rules step that follows owns
 * create/save, except nominate mode, which submits the board here.
 *
 * The role list is data-driven from FACTION_GROUPS + the role catalog; all state and callbacks come
 * from useConfigScreenState.
 */
import '@/features/room/config/GameConfigPage.css';
import '@/games/werewolf/components/faction.css';
import './ConfigScreen.css';

import {
  type Faction,
  getRoleCard,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { Fragment, type ReactNode, useState } from 'react';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { DraftFieldset } from '@/components/DraftFieldset';
import { GameSettingsSummary } from '@/components/GameSettings';
import { IconButton } from '@/components/IconButton';
import { KeyGroupProvider } from '@/components/keyGroup';
import { PanelDialog } from '@/components/PanelDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Stepper } from '@/components/Stepper';
import { TabPanel, Tabs } from '@/components/Tabs';
import { confirmAction } from '@/features/room/confirm';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import type { WerewolfConfigParams, WerewolfRulesParams } from '@/games/werewolf/navigation/types';
import { BoardPickerScreen } from '@/games/werewolf/screens/BoardPickerScreen/BoardPickerScreen';
import { TESTIDS } from '@/testids';
import IconChevronDown from '~icons/ion/chevron-down';
import IconTrashOutline from '~icons/ion/trash-outline';

import { FactionTabs } from './components/FactionTabs';
import { RoleChip } from './components/RoleChip';
import { Section } from './components/Section';
import { FACTION_GROUPS } from './configData';
import { expandSlotToChipEntries, FACTION_COLOR_MAP } from './configHelpers';
import { useConfigScreenState } from './useConfigScreenState';

/** A bulk role (plain wolf / villager) counted with the shared stepper. */
function BulkRoleStepper({
  roleId,
  count,
  maxCount,
  onCountChange,
}: {
  readonly roleId: RoleId;
  readonly count: number;
  readonly maxCount: number;
  readonly onCountChange: (roleId: RoleId, newCount: number) => void;
}) {
  const label = getRoleCard(roleId).displayName;
  return (
    <div className="config-stepper-row">
      <Stepper
        label={label}
        entry={{ kind: 'readonly', value: count }}
        decrementKey={{
          disabled: count <= 0,
          onClick: () => onCountChange(roleId, count - 1),
        }}
        incrementKey={{
          disabled: count >= maxCount,
          onClick: () => onCountChange(roleId, count + 1),
        }}
        decrementLabel={`减少${label}`}
        incrementLabel={`增加${label}`}
        testId={TESTIDS.configStepperCount(roleId)}
        decrementTestId={TESTIDS.configStepperDec(roleId)}
        incrementTestId={TESTIDS.configStepperInc(roleId)}
      />
    </div>
  );
}

const FACTION_TABS: ReadonlyMap<string, Faction> = new Map(
  FACTION_GROUPS.map((group) => [group.faction, group.faction]),
);

function parseFactionTab(value: string): Faction {
  const faction = FACTION_TABS.get(value);
  if (faction === undefined) throw new Error(`[FAIL-FAST] Unknown faction tab: ${value}`);
  return faction;
}

interface ConfigScreenProps {
  readonly session: WerewolfRoomSession;
  readonly params: WerewolfConfigParams;
  /** Where Back goes when this is the first page of a directly opened flow. */
  readonly exitPath: string;
  readonly onPickBoard: () => void;
  readonly onContinue: (rulesParams: WerewolfRulesParams) => void;
  readonly onReturnToRoom: (roomCode: string) => void;
  /** The two dialog surfaces are controlled by the caller, which keeps them mounted through the exit. */
  readonly nominationDialog?: {
    readonly open: boolean;
    readonly title: string;
    readonly onClose: () => void;
    readonly onExitComplete?: () => void;
  };
  readonly settingsDialog?: {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly onExitComplete?: () => void;
    readonly rulesDirty: boolean;
    readonly children: ReactNode;
  };
}

/** Role configuration screen; the Rules step that follows owns create/save. */
export function ConfigScreen({
  session,
  params,
  exitPath,
  onPickBoard,
  onContinue,
  onReturnToRoom,
  nominationDialog,
  settingsDialog,
}: ConfigScreenProps) {
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const state = useConfigScreenState({
    params,
    session,
    onPickBoard:
      nominationDialog === undefined && settingsDialog === undefined
        ? onPickBoard
        : () => setIsPickerOpen(true),
    onContinue,
    onReturnToRoom,
    keepNominationOpen: nominationDialog !== undefined,
  });
  const { activeGroup } = state;

  const templateControl = (
    <span className="config-header-center">
      {/* Picking a board replaces the draft's roles: it freezes with the draft. */}
      <DraftFieldset legend="板子">
        <Chip
          onClick={state.pickBoard}
          data-testid={TESTIDS.configTemplatePill}
          aria-label={`选择板子：${state.selectedTemplateLabel}`}
        >
          {state.selectedTemplateLabel}
          <IconChevronDown aria-hidden />
        </Chip>
      </DraftFieldset>
      <span className="config-player-count">{state.totalCount}人</span>
    </span>
  );
  const reset = (
    <DraftFieldset legend="清空板子角色">
      <IconButton
        label="清空角色"
        variant="plain"
        icon={<IconTrashOutline aria-hidden />}
        onClick={state.clearRoles}
        data-testid={TESTIDS.configClearRoles}
      />
    </DraftFieldset>
  );

  const fields = (
    <>
      <Tabs
        value={state.activeTab}
        onValueChange={(value) => state.handleTabPress(parseFactionTab(value))}
        fill
      >
        <div className="config-card-tabs">
          <FactionTabs tabs={state.tabItems} />
        </div>
        <p className="config-hint">
          <span className="config-hint-icon" aria-hidden="true">
            i
          </span>
          点按选角色 · 长按看介绍 · 变体在卡里换
        </p>
        <TabPanel value={state.activeTab} fill>
          <div className="config-scroll">
            <DraftFieldset legend="板子角色">
              <div className="config-card-roles">
                {activeGroup.sections.map((section, index) => {
                  const faction = FACTION_COLOR_MAP[section.faction ?? activeGroup.faction];
                  const bulkSlot = section.roles.find((slot) => slot.isBulk === true);
                  return (
                    <Fragment key={section.title}>
                      {index > 0 && <hr className="config-card-divider" />}
                      {bulkSlot !== undefined ? (
                        <BulkRoleStepper
                          roleId={bulkSlot.roleId}
                          count={state.getBulkCount(bulkSlot.roleId, bulkSlot.count ?? 1)}
                          maxCount={bulkSlot.count ?? 1}
                          onCountChange={state.handleBulkCountChange}
                        />
                      ) : (
                        <Section title={section.title}>
                          {section.roles
                            .flatMap((slot) =>
                              expandSlotToChipEntries(slot, state.variantOverrides),
                            )
                            .map((entry) => (
                              <RoleChip
                                key={entry.key}
                                id={entry.key}
                                label={entry.label}
                                selected={state.selection[entry.key] === true}
                                onToggle={state.toggleRole}
                                faction={faction}
                                hasVariants={entry.hasVariants}
                                onInfoPress={state.handleChipInfoPress}
                              />
                            ))}
                        </Section>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            </DraftFieldset>
          </div>
        </TabPanel>
      </Tabs>

      <RoleCardSimple
        visible={state.roleInfoId !== null}
        roleId={state.roleInfoId}
        onClose={state.handleCloseRoleInfo}
        showRealIdentity
        variant={state.roleInfoVariant}
        board={{ selected: state.roleInfoSelected, onToggle: state.toggleRoleInfoBoard }}
      />
    </>
  );
  const submit = (
    <>
      {nominationDialog !== undefined && !state.canNominate && (
        <p role="status">本局建议已结束，不能提交。</p>
      )}
      {settingsDialog !== undefined && !state.canEdit && (
        <p role="status">房间状态或权限已变化，不能保存设置。</p>
      )}
      <GameSettingsSummary>已选 {state.totalCount} 人</GameSettingsSummary>
      <Button
        size="lg"
        fullWidth
        {...state.continueKey}
        disabled={
          (state.isNominateMode && !state.canNominate) ||
          (settingsDialog !== undefined && !state.canEdit) ||
          state.continueKey.disabled
        }
        data-testid={TESTIDS.configNextButton}
      >
        {state.isNominateMode ? '提交建议' : '下一步：规则'}
      </Button>
    </>
  );
  const dialog = nominationDialog ?? settingsDialog;
  if (dialog !== undefined) {
    const requestClose = () => {
      if (state.isDirty || settingsDialog?.rulesDirty === true) {
        confirmAction({
          label: '放弃修改？',
          body: '还没有保存此次修改。',
          onConfirm: dialog.onClose,
        });
      } else {
        dialog.onClose();
      }
    };
    return (
      <KeyGroupProvider group={state.keys}>
        <PanelDialog
          open={dialog.open}
          title={nominationDialog?.title ?? '房间设置'}
          onClose={requestClose}
          // Leaving mid-save would drop the save's outcome: no close key and no Escape until it settles.
          heldBy="any"
          onExitComplete={dialog.onExitComplete}
          dismissOnEscape
          footer={submit}
        >
          <div className="config-dialog-tools">
            {templateControl}
            {reset}
          </div>
          {fields}
          <PanelDialog
            open={isPickerOpen}
            title="选择板子"
            onClose={() => setIsPickerOpen(false)}
            dismissOnEscape
            footer={null}
          >
            <BoardPickerScreen
              exitPath={null}
              onCustom={null}
              onSelect={(name) => {
                state.selectPreset(name);
                setIsPickerOpen(false);
              }}
            />
          </PanelDialog>
          {settingsDialog?.children}
        </PanelDialog>
      </KeyGroupProvider>
    );
  }
  return (
    <KeyGroupProvider group={state.keys}>
      <div className="game-config-page" data-testid={TESTIDS.configScreenRoot}>
        <ScreenHeader
          parentPath={exitPath}
          backTestId={TESTIDS.configBackButton}
          title={templateControl}
        >
          {reset}
        </ScreenHeader>
        {fields}
        <footer className="game-config-footer">{submit}</footer>
      </div>
    </KeyGroupProvider>
  );
}
