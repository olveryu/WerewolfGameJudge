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

import { Faction, getRoleCard, type RoleId } from '@game-judge/game-engine/games/werewolf/public';
import { type ReactNode, useState } from 'react';

import pines from '@/assets/journal/pines.svg';
import { ActionArt } from '@/components/ActionArt';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { KeyGroupProvider } from '@/components/keyGroup';
import { PanelDialog, PanelHeaderActions, PanelSubpage } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { RolePortrait } from '@/components/RolePortrait';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Stepper } from '@/components/Stepper';
import { TabPanel, Tabs } from '@/components/Tabs';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import type { WerewolfConfigParams, WerewolfRulesParams } from '@/games/werewolf/navigation/types';
import { BoardPickerScreen } from '@/games/werewolf/screens/BoardPickerScreen/BoardPickerScreen';
import { TESTIDS } from '@/testids';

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
      <RolePortrait image={getRolePortrait(roleId)} size="md" />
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
  const selectable = activeGroup.sections.filter(
    (section) => !section.roles.some((slot) => slot.isBulk),
  );
  const hasVariants = selectable.some((section) =>
    section.roles.some((slot) => slot.variants?.length),
  );

  const templateControl = (
    <span className="config-header-center">
      {/* Picking a board replaces the draft's roles: it freezes with the draft. */}
      <DraftFieldset legend="板子">
        <Pressable
          onClick={state.pickBoard}
          data-testid={TESTIDS.configTemplatePill}
          aria-label={`选择板子：${state.selectedTemplateLabel}`}
        >
          <span className="config-template-key">
            {state.selectedTemplateLabel}
            <InkIcon name="down" />
          </span>
        </Pressable>
      </DraftFieldset>
      <span className="config-player-count" aria-live="polite" aria-atomic="true">
        {state.totalCount}人
      </span>
    </span>
  );
  const reset = (
    <DraftFieldset legend="清空板子角色">
      <IconButton
        label="清空角色"
        variant="plain"
        icon={<InkIcon name="trash" />}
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
        <TabPanel value={state.activeTab} fill>
          <div className="config-scroll ink-scene">
            {activeGroup.faction === Faction.Special && (
              <InkWash src={pines} className="ink-landscape" />
            )}
            {selectable.length > 0 && (
              <ul className="config-hint" aria-label="选角操作" role="list">
                <li>
                  <strong>
                    <ActionArt name="tap" />
                    点按
                  </strong>
                  <span>选中或移除</span>
                </li>
                <li>
                  <strong>
                    <ActionArt name="hold" />
                    长按
                  </strong>
                  <span>查看介绍</span>
                </li>
                {hasVariants && (
                  <li>
                    <strong>
                      <ActionArt name="swap" />
                      变体
                    </strong>
                    <span>在介绍中切换</span>
                  </li>
                )}
              </ul>
            )}
            <DraftFieldset legend="板子角色">
              <div className="config-card-roles board-paper">
                {activeGroup.sections.map((section) => {
                  const faction = FACTION_COLOR_MAP[section.faction ?? activeGroup.faction];
                  const bulkSlot = section.roles.find((slot) => slot.isBulk === true);
                  return bulkSlot !== undefined ? (
                    <BulkRoleStepper
                      key={section.title}
                      roleId={bulkSlot.roleId}
                      count={state.getBulkCount(bulkSlot.roleId, bulkSlot.count ?? 1)}
                      maxCount={bulkSlot.count ?? 1}
                      onCountChange={state.handleBulkCountChange}
                    />
                  ) : (
                    <Section key={section.title} title={section.title}>
                      {section.roles
                        .flatMap((slot) => expandSlotToChipEntries(slot, state.variantOverrides))
                        .map((entry) => (
                          <RoleChip
                            key={entry.key}
                            id={entry.key}
                            roleId={entry.roleId}
                            selected={state.selection[entry.key] === true}
                            onToggle={state.toggleRole}
                            faction={faction}
                            hasVariants={entry.hasVariants}
                            onInfoPress={state.handleChipInfoPress}
                          />
                        ))}
                    </Section>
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
    return (
      <KeyGroupProvider group={state.keys}>
        <PanelDialog
          open={dialog.open}
          title={nominationDialog?.title ?? '房间设置'}
          pageTitle
          height="full"
          unsavedChanges={{
            isDirty: state.isDirty || settingsDialog?.rulesDirty === true,
            isSubmitting: state.keys.holds('any'),
          }}
          onClose={dialog.onClose}
          onExitComplete={dialog.onExitComplete}
          footer={submit}
        >
          <PanelHeaderActions>{reset}</PanelHeaderActions>
          <div className="panel-page-content">
            <div className="config-dialog-template">{templateControl}</div>
            {fields}
          </div>
          {isPickerOpen && (
            <PanelSubpage
              title="选择板子"
              pageTitle
              unsavedChanges={null}
              onBack={() => setIsPickerOpen(false)}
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
            </PanelSubpage>
          )}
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
