/**
 * testids.ts - Centralized testID registry
 *
 * All testIDs used in the app should be defined here.
 * Components and tests import from this single source of truth.
 *
 * Rules:
 * - Only extract EXISTING testIDs from code/tests
 * - New testIDs must have corresponding test coverage
 * - Do not rename testIDs without updating all E2E/unit tests
 */

export const TESTIDS = {
  decryptoStage: 'decrypto-stage',
  decryptoSteps: 'decrypto-steps',
  decryptoStep: (key: string) => `decrypto-step-${key}`,
  decryptoTaskSentence: 'decrypto-task-sentence',
  decryptoPublicJudgement: 'decrypto-public-judgement',
  decryptoTeamDialog: 'decrypto-team-dialog',
  decryptoTeam: (team: string) => `decrypto-team-${team}`,
  decryptoTeamMember: (seat: number) => `decrypto-team-member-${seat}`,
  decryptoEncryptorSelect: (team: string) => `decrypto-encryptor-select-${team}`,
  decryptoEncryptorName: (seat: number) => `decrypto-encryptor-name-${seat}`,
  decryptoNumberOption: (number: number) => `decrypto-number-option-${number}`,
  decryptoRevealedAnswer: (team: string, kind: string) => `decrypto-revealed-${team}-${kind}`,
  decryptoConfirmTeams: 'decrypto-confirm-teams',
  decryptoKeyword: (index: number) => `decrypto-keyword-${index}`,
  decryptoClueInput: (index: number) => `decrypto-clue-input-${index}`,
  decryptoClueNumber: (index: number) => `decrypto-clue-number-${index}`,
  decryptoSubmitClues: 'decrypto-submit-clues',
  decryptoGuessDigit: (kind: string, index: number) => `decrypto-guess-${kind}-${index}`,
  decryptoSubmitGuess: (kind: string) => `decrypto-submit-${kind}`,
  decryptoContinue: 'decrypto-continue',
  decryptoTiebreakInput: (index: number) => `decrypto-tiebreak-input-${index}`,
  decryptoTiebreakSubmit: 'decrypto-tiebreak-submit',
  decryptoJudgement: (index: number) => `decrypto-judgement-${index}`,
  decryptoSubmitJudgement: 'decrypto-submit-judgement',
  decryptoOutcome: 'decrypto-outcome',
  decryptoEndedKeyword: (team: string, index: number) => `decrypto-ended-keyword-${team}-${index}`,
  /** The stage's past-clue board of `team` (the screen's scroller once it has lists). */
  decryptoNoteBoard: (team: string) => `decrypto-note-board-${team}`,
  /** The key that opens the 「两队每轮」 drawer. */
  decryptoNoteDrawerKey: 'decrypto-note-drawer-key',
  /** The spectator's team switch on the stage. */
  decryptoNoteFace: (team: string) => `decrypto-note-face-${team}`,
  /** The drawer's team tabs. */
  decryptoNoteDrawerFace: (team: string) => `decrypto-note-drawer-face-${team}`,
  spotmatchCentralCard: 'spotmatch-central-card',
  spotmatchOwnCard: 'spotmatch-own-card',
  spotmatchSymbol: (symbolId: number) => `spotmatch-symbol-${symbolId}`,
  spotmatchResult: 'spotmatch-result',
  toolboxIdentitySelect: 'toolbox-identity-select',
  toolboxOpenDice: 'toolbox-open-dice',
  toolboxRoll: 'toolbox-roll',
  toolboxCup: 'toolbox-cup',
  toolboxDie: 'toolbox-die',
  toolboxHand: 'toolbox-hand',
  toolboxEndIdentity: 'toolbox-end-identity',
  toolboxIdentityNameField: 'toolbox-identity-name-field',
  toolboxIdentityAddButton: 'toolbox-identity-add-button',
  toolboxDiceCount: 'toolbox-dice-count',
  toolboxDiceCountDecrement: 'toolbox-dice-count-decrement',
  toolboxDiceCountIncrement: 'toolbox-dice-count-increment',
  // RoomScreen - Seat Grid
  // Used by: RoomScreen.tsx, e2e/night1.basic.spec.ts
  seatTile: (seat: number) => `seat-tile-${seat}`,

  // RoomScreen - Seat Grid (pressable target)
  // Purpose: avoid duplicate testID collisions when the wrapper View also has seatTile.
  seatTilePressable: (seat: number) => `seat-tile-pressable-${seat}`,
  seatStatusBadge: (seat: number) => `seat-status-badge-${seat}`,
  seatMarker: (seat: number, key: string) => `seat-marker-${seat}-${key}`,
  seatProgress: (seat: number) => `seat-progress-${seat}`,
  seatNumberBadge: (seat: number) => `seat-number-badge-${seat}`,
  seatNameRow: (seat: number) => `seat-name-row-${seat}`,
  seatSecondaryLabel: (seat: number) => `seat-secondary-label-${seat}`,
  seatSelectionReason: (seat: number) => `seat-selection-reason-${seat}`,
  mySeatBadge: 'my-seat-badge',

  // Home / Config / Room readiness gates (stable, non-copy based)
  homeScreenRoot: 'home-screen-root',
  homeEnterRoomButton: 'home-enter-room-button',
  homeCreateRoomButton: 'home-create-room-button',
  homeHeroImage: 'home-hero-image',
  homeCreateOption: (gameType: string) => `home-create-option-${gameType}`,
  homeReturnLastGameButton: 'home-return-last-game-button',
  homeRecentAllButton: 'home-recent-all-button',
  homeRecentEmpty: 'home-recent-empty',
  homeRecentSkeleton: 'home-recent-skeleton',
  homeGachaButton: 'home-gacha-button',
  homeAnnouncementButton: 'home-announcement-button',
  homeAnnouncementTab: (tab: string) => `home-announcement-tab-${tab}`,
  homeAnnouncementCloseButton: 'home-announcement-close-button',
  joinRoomDialog: 'join-room-dialog',
  joinRoomCancelButton: 'join-room-cancel-button',
  joinRoomSubmitButton: 'join-room-submit-button',
  joinRoomError: 'join-room-error',
  gamePickerEntryPage: 'game-picker-entry-page',
  gamePickerEntryBox: (tier: string) => `game-picker-entry-box-${tier}`,
  gamePickerTierPage: (tier: string) => `game-picker-tier-page-${tier}`,
  gameModePickerOption: (gameType: string) => `game-mode-picker-option-${gameType}`,
  gamePickerSelect: 'game-picker-select',

  // User bar / login (HomeScreen)
  homeUserName: 'home-user-name',
  loginDialog: 'login-dialog',
  loginEmailInput: 'login-email-input',
  loginPasswordInput: 'login-password-input',
  loginDisplayNameInput: 'login-display-name-input',
  loginEmailSubmit: 'login-email-submit',
  homeAnonLoginButton: 'home-anon-login-button', // "👤 匿名登录" button in modal
  homeSettingsButton: 'home-settings-button', // Top bar settings icon
  screenHeaderTitle: 'screen-header-title',

  // SettingsScreen - Display section
  settingsBackButton: 'settings-back-button',
  settingsSeatDecorationsSwitch: 'settings-seat-decorations-switch',
  settingsBindEmailButton: 'settings-bind-email-button',
  settingsStatsEntry: 'settings-stats-entry',
  settingsStatsCard: 'settings-stats-card',
  settingsStatsGameSelect: 'settings-stats-game-select',
  matchHistoryTab: 'match-history-tab',
  matchHistoryEntry: (id: string) => `match-history-entry-${id}`,
  matchHistoryDetail: 'match-history-detail',
  matchHistoryTile: (seat: number) => `match-history-tile-${seat}`,
  matchHistoryMore: 'match-history-more',
  matchHistoryEmpty: 'match-history-empty',
  settingsEmail: 'settings-email',

  // Appearance / Unlocks
  appearanceScreen: 'appearance-screen',
  appearanceAvatarInput: 'appearance-avatar-input',
  /** The appearance page's scrolling grid panel. */
  appearancePanel: 'appearance-panel',
  /** A cosmetic category tab (CosmeticTabList) of the appearance, unlocks and shard pages. */
  cosmeticTab: (tab: string) => `cosmetic-tab-${tab}`,
  /** An item cell of the appearance page's frame, flair and entrance grids, by reward id. */
  appearanceStillCell: (id: string) => `appearance-still-cell-${id}`,
  unlocksScreen: 'unlocks-screen',
  shardExchangeScreen: 'shard-exchange-screen',
  /** The shard page's item grid, drawn once the product UI loads. */
  shardExchangeGrid: 'shard-exchange-grid',
  /** The shared rarity drop-down of the appearance, unlocks and shard pages. */
  raritySelect: 'rarity-select',

  configScreenRoot: 'config-screen-root',
  configBackButton: 'config-back-button',
  configTemplatePill: 'config-template-pill',
  configNextButton: 'config-next-button',

  boardPickerScreenRoot: 'board-picker-screen-root',
  boardPickerCategoryTab: (category: string) => `board-picker-category-tab-${category}`,
  boardCardHeader: (templateName: string) => `board-card-header-${templateName}`,
  boardNominationListButton: 'board-nomination-list-button',
  boardNominationCardHeader: (userId: string) => `board-nomination-card-header-${userId}`,
  boardCardSelectButton: (templateName: string) => `board-card-select-button-${templateName}`,
  boardCardStrategyButton: (templateName: string) => `board-card-strategy-button-${templateName}`,
  boardStrategyPanel: 'board-strategy-panel',
  disclosureSummary: 'disclosure-summary',

  configPresetSection: 'config-preset-section',
  configClearRoles: 'config-clear-roles',
  configRoleChip: (id: string) => `config-role-chip-${id}`,
  configRoleBoardAction: 'config-role-board-action',
  configVariantOption: (id: string) => `config-variant-option-${id}`,
  configStepperDec: (roleId: string) => `config-stepper-dec-${roleId}`,
  configStepperInc: (roleId: string) => `config-stepper-inc-${roleId}`,
  configStepperCount: (roleId: string) => `config-stepper-count-${roleId}`,
  configFactionTab: (key: string) => `config-faction-tab-${key}`,
  gameRulesScreenRoot: 'game-rules-screen-root',
  /** Werewolf rules render through the shared config form; alias kept for existing callers. */
  gameRuleSwitch: (rule: string) => `werewolf-config-field-${rule}`,
  gameRulesSubmitButton: 'game-rules-submit-button',
  // Schema-driven config form (src/features/room/config); shared by every non-Werewolf game.
  gameConfigScreenRoot: (gameType: string) => `${gameType}-config`,
  gameConfigField: (gameType: string, key: string) => `${gameType}-config-field-${key}`,
  gameConfigFieldOption: (gameType: string, key: string, value: string) =>
    `${gameType}-config-field-${key}-${value}`,
  gameConfigFieldDecrement: (gameType: string, key: string) =>
    `${gameType}-config-field-${key}-decrement`,
  gameConfigFieldIncrement: (gameType: string, key: string) =>
    `${gameType}-config-field-${key}-increment`,
  gameConfigFieldIssue: (gameType: string, key: string) => `${gameType}-config-issue-${key}`,
  gameConfigReset: (gameType: string) => `${gameType}-config-reset`,
  gameConfigSubmit: (gameType: string) => `${gameType}-config-submit`,
  // Shared rules layout (GameRules) and the room's guide entry
  gameGuideScreenRoot: (gameType: string) => `${gameType}-guide-screen-root`,
  gameGuideHeading: 'game-guide-heading',
  gameGuideSectionTitle: 'game-guide-section-title',
  gameGuideBackButton: 'game-guide-back-button',
  /** A tab of the shared rules layout: room (本局), play (快速上手) or full (完整规则). */
  gameRulesTab: (tab: string) => `game-rules-tab-${tab}`,
  gameRulesFlow: 'game-rules-flow',
  roomGuideButton: (gameType: string) => `${gameType}-room-guide-button`,
  roomConfigurationButton: 'room-configuration-button',
  roomStrategyButton: 'room-strategy-button',
  roomGameSummaryTitle: 'room-game-summary-title',

  roomScreenRoot: 'room-screen-root',
  roomBackButton: 'room-back-button',
  roomHeader: 'room-header',
  roomBoardStatus: 'room-board-status',
  /** The room's content box; `data-arrangement` is the window's arrangement (column or split). */
  roomContent: 'room-content',
  /** The information block above the seats (status bar, configuration card, tracks). */
  roomBoardInformation: 'room-board-information',
  roomSeatGrid: 'room-seat-grid',
  roomSeatContentWidthProbe: 'room-seat-content-width-probe',
  roomSeatPagination: 'room-seat-pagination',
  roomSeatPreviousPage: 'room-seat-previous-page',
  roomSeatNextPage: 'room-seat-next-page',
  roomSeatPageInput: 'room-seat-page-input',
  roomEncyclopediaButton: 'room-encyclopedia-button',
  roomShareButton: 'room-share-button',
  roomUserSettingsButton: 'room-user-settings-button',
  roomUserSettingsCard: 'room-user-settings-card',
  roomActionZone: 'room-action-zone',
  roomTaskFrameHeader: 'room-task-frame-header',
  roomTaskFrameBody: 'room-task-frame-body',
  roomTaskFrameAside: 'room-task-frame-aside',
  roomTaskFrameFooter: 'room-task-frame-footer',
  roomActionZoneConfirm: 'room-action-zone-confirm',
  roomActionZoneCancel: 'room-action-zone-cancel',
  roomActionZoneAcknowledge: 'room-action-zone-acknowledge',
  roomActionZoneLookups: 'room-action-zone-lookups',
  /** A decision dialog's last row of keys (DecisionDialog), pinned while its content scrolls. */
  decisionDialogKeys: 'decision-dialog-keys',
  roomActionZonePortrait: 'room-action-zone-portrait',
  /** The title of the question or notice the zone presents in place (absent while it shows keys). */
  roomActionZonePromptTitle: 'room-action-zone-prompt-title',
  roomActionZonePromptMessage: 'room-action-zone-prompt-message',
  promptFacts: 'prompt-facts',
  recognitionSeat: 'recognition-seat',
  roomMenuButton: 'room-menu-button',
  roomMenuSheet: 'room-menu-sheet',
  roomMenuSheetBody: 'room-menu-sheet-body',
  roomHostTaskCard: 'room-host-task-card',
  roomViewIdentityButton: 'room-view-identity-button',
  roomDialogCloseButton: 'room-dialog-close-button',
  panelSubpageBack: 'panel-subpage-back',
  playerProfileCard: 'player-profile-card',
  playerProfileEquipment: 'player-profile-equipment',
  playerProfileLeaveSeatButton: 'player-profile-leave-seat-button',
  playerProfileKickButton: 'player-profile-kick-button',
  playerProfileHistoryButton: 'player-profile-history-button',
  roleCardModal: 'role-card-modal',
  roleCardName: 'role-card-name',
  roleCardConfirmButton: 'role-card-confirm-button',
  roleIntroCloseButton: 'role-intro-close-button',
  roleIntroAskAIButton: 'role-intro-ask-ai-button',
  /** A role of the room's public composition (本局配置), which opens its introduction. */
  boardInfoRoleChip: (roleId: string) => `board-info-role-chip-${roleId}`,
  assistantBubble: 'assistant-bubble',
  assistantWindow: 'assistant-window',
  roomSettingsButton: 'room-settings-button',
  roomFillBotsButton: 'room-fill-bots-button',
  roomClearSeatsButton: 'room-clear-seats-button',
  roomMusicSettingsButton: 'room-music-settings-button',
  roomMarkBotsViewedButton: 'room-mark-bots-viewed-button',
  roomMarkBotsConfirmedButton: 'room-mark-bots-confirmed-button',
  roomSettingsOverlay: 'room-settings-overlay',
  assignRolesButton: 'assign-roles-button',
  startGameButton: 'start-game-button',
  nextRoundButton: 'next-round-button',
  returnLobbyButton: 'return-lobby-button',
  restartButton: 'restart-button',
  skipTurnButton: 'skip-turn-button',
  lastNightInfoButton: 'last-night-info-button',
  lastNightDeathsButton: 'last-night-deaths-button',
  personalDaytimeViewButton: (key: string) => `personal-daytime-view-${key}`,
  werewolfAnnouncementButton: (key: string) => `werewolf-announcement-${key}`,
  lastNightInfoBottomButton: 'last-night-info-bottom-button',
  nextRoundBottomButton: 'next-round-bottom-button',
  returnLobbyBottomButton: 'return-lobby-bottom-button',
  chooseBottomCardModal: 'choose-bottom-card-modal',
  chooseBottomCardOption: (cardIndex: number) => `choose-bottom-card-option-${cardIndex}`,
  stepCardPicker: 'step-card-picker',
  stepCardConfirm: 'step-card-confirm',
  stepCardOption: (cardIndex: number) => `step-card-option-${cardIndex}`,
  stepInteractionButton: (actionKey: string) => `step-interaction-button-${actionKey}`,
  bgmToggleButton: 'bgm-toggle-button',
  connectionStatusContainer: 'connection-status-container',
  connectionPendingContainer: 'connection-pending-container',
  connectionRetryNowButton: 'connection-retry-now-button',

  // Stage settle rescue (D3 follow-up: host self-rescue for an overdue deadline)
  stageSettleRescue: 'stage-settle-rescue',
  stageSettleRescueRetryButton: 'stage-settle-rescue-retry-button',

  // Werewolf MVP selection (host, ended)
  mvpSelectionModal: 'mvp-selection-modal',
  mvpSelectionCandidate: (seat: number) => `mvp-selection-candidate-${seat}`,

  // Avalon night step button

  // Avalon bottom actions
  avalonEarlyStrike: 'avalon-early-strike',
  avalonLadyResultOpen: 'avalon-lady-result-open',
  avalonNominatePreselect: 'avalon-nominate-preselect',
  avalonNominateSubmit: 'avalon-nominate-submit',
  avalonVoteOpen: 'avalon-vote-open',
  avalonQuestOpen: 'avalon-quest-open',
  avalonLadyAcknowledgeOpen: 'avalon-lady-acknowledge-open',

  // Avalon vote / quest modals
  avalonVoteModal: 'avalon-vote-modal',
  avalonVoteTeam: (seat: number) => `avalon-vote-team-${seat}`,
  avalonVotePendingSeats: 'avalon-vote-pending-seats',
  avalonVoteApprove: 'avalon-vote-approve',
  avalonVoteReject: 'avalon-vote-reject',
  avalonVoteClose: 'avalon-vote-close',
  avalonQuestModal: 'avalon-quest-modal',
  avalonQuestPendingSeats: 'avalon-quest-pending-seats',
  avalonQuestSuccess: 'avalon-quest-success',
  avalonQuestFail: 'avalon-quest-fail',
  avalonQuestClose: 'avalon-quest-close',

  // Avalon settlement panels (kind: vote | quest)
  avalonResultPanel: (kind: 'vote' | 'quest') => `avalon-${kind}-result-panel`,
  avalonResultBanner: (kind: 'vote' | 'quest') => `avalon-${kind}-result-banner`,
  avalonResultBannerImage: (kind: 'vote' | 'quest') => `avalon-${kind}-result-banner-image`,
  avalonVoteResultCounts: 'avalon-vote-result-counts',
  avalonVoteResultSummary: 'avalon-vote-result-summary',
  avalonVoteResultConfirmation: 'avalon-vote-result-confirmation',
  avalonVoteResultRow: (seat: number) => `avalon-vote-result-row-${seat}`,
  avalonQuestResultCounts: 'avalon-quest-result-counts',

  // Avalon team pick
  avalonTeamPickModal: 'avalon-team-pick-modal',
  avalonTeamPickCount: 'avalon-team-pick-count',
  avalonTeamPickRow: (seat: number) => `avalon-team-pick-row-${seat}`,
  avalonTeamPickCancel: 'avalon-team-pick-cancel',
  avalonTeamPickConfirm: 'avalon-team-pick-confirm',

  // Avalon history
  avalonHistorySummary: 'avalon-history-summary',
  avalonHistoryButton: 'avalon-history-button',
  avalonHistorySummaryPendingSeats: 'avalon-history-summary-pending-seats',
  avalonHistoryOverlay: 'avalon-history-overlay',
  avalonHistoryTab: (round: number) => `avalon-history-tab-${round}`,
  avalonHistoryRound: (round: number) => `avalon-history-round-${round}`,
  /** The fold head of a rejected proposal in the record (AvalonRecordRound's prefix + `-toggle`). */
  avalonHistoryProposalToggle: (round: number, proposal: number) =>
    `avalon-history-proposal-${round}-${proposal}-toggle`,
  avalonHistoryRoundBanner: (round: number) => `avalon-history-banner-${round}`,

  // Avalon Lady of the Lake
  avalonLadyAcknowledgeModal: 'avalon-lady-acknowledge-modal',
  avalonLadyAcknowledge: 'avalon-lady-acknowledge',
  avalonLadyAcknowledgeClose: 'avalon-lady-ack-close',
  avalonLadyResultModal: 'avalon-lady-result-modal',
  avalonLadyResultText: 'avalon-lady-result-text',
  avalonLadyResultClose: 'avalon-lady-result-close',

  // Secret Hitler vote / policy cards
  secrethitlerGameAction: 'secrethitler-game-action',
  secrethitlerHistoryButton: 'secrethitler-history-button',
  secrethitlerActionModal: 'secrethitler-action-modal',
  secrethitlerVoteYes: 'secrethitler-vote-yes',
  secrethitlerNominationModal: 'secrethitler-nomination-modal',
  secrethitlerNominationCount: 'secrethitler-nomination-count',
  secrethitlerNominationRow: (seat: number) => `secrethitler-nomination-row-${seat}`,
  secrethitlerNominationCancel: 'secrethitler-nomination-cancel',
  secrethitlerNominationConfirm: 'secrethitler-nomination-confirm',
  secrethitlerVoteNo: 'secrethitler-vote-no',
  secrethitlerSettledVoteBanner: 'secrethitler-settled-vote-banner',
  secrethitlerVoteResultSummary: 'secrethitler-vote-result-summary',
  secrethitlerVoteResultRow: (seat: number) => `secrethitler-vote-result-row-${seat}`,
  secrethitlerChaosResultSummary: 'secrethitler-chaos-result-summary',
  secrethitlerPolicyResultImage: 'secrethitler-policy-result-image',
  secrethitlerPublicResultDialog: 'secrethitler-public-result-dialog',
  secrethitlerLatestResult: 'secrethitler-latest-result',
  secrethitlerPolicyPeekModal: 'secrethitler-policy-peek-modal',
  secrethitlerPolicyPeekCard: (index: number) => `secrethitler-policy-peek-card-${index}`,
  secrethitlerPolicyPeekAcknowledge: 'secrethitler-policy-peek-acknowledge',
  secrethitlerInvestigationResultDialog: 'secrethitler-investigation-result-dialog',
  secrethitlerInvestigationResultTitle: 'secrethitler-investigation-result-title',
  secrethitlerInvestigationResultFaction: 'secrethitler-investigation-result-faction',
  secrethitlerInvestigationAcknowledge: 'secrethitler-investigation-acknowledge',
  secrethitlerVetoRequest: 'secrethitler-veto-request',
  secrethitlerVetoApprove: 'secrethitler-veto-approve',
  secrethitlerVetoReject: 'secrethitler-veto-reject',
  secrethitlerPolicyCard: (
    action: 'discard' | 'enact',
    policy: 'liberal' | 'fascist',
    index: number,
  ) => `secrethitler-policy-${action}-${policy}-${index}`,

  // Werewolf sheriff election
  sheriffElectionPanel: 'sheriff-election-panel',
  sheriffElectionHud: 'sheriff-election-hud',
  sheriffElectionHudPhase: 'sheriff-election-hud-phase',
  sheriffDetailsButton: 'sheriff-details-button',
  sheriffElectionDialog: 'sheriff-election-dialog',
  sheriffRegisteredSeats: 'sheriff-registered-seats',
  sheriffWithdrawnSeats: 'sheriff-withdrawn-seats',
  sheriffActiveCandidateSeats: 'sheriff-active-candidate-seats',
  sheriffSpeakingInstruction: 'sheriff-speaking-instruction',
  sheriffVoteProgress: 'sheriff-vote-progress',
  sheriffHudPendingSeats: 'sheriff-hud-pending-seats',
  sheriffVoteProgressPendingSeats: 'sheriff-vote-progress-pending-seats',
  sheriffRegisterButton: 'sheriff-register-button',
  sheriffCancelRegistrationButton: 'sheriff-cancel-registration-button',
  sheriffWithdrawButton: 'sheriff-withdraw-button',
  sheriffOpenVoteButton: 'sheriff-open-vote-button',
  sheriffVoteDialog: 'sheriff-vote-dialog',
  sheriffVoteClose: 'sheriff-vote-close',
  sheriffCandidateButton: (seat: number) => `sheriff-candidate-button-${seat}`,
  sheriffAbstainButton: 'sheriff-abstain-button',
  sheriffAdvanceButton: 'sheriff-advance-button',
  sheriffSelfDestructButton: 'sheriff-self-destruct-button',
  sheriffCompletedRound: (round: string) => `sheriff-completed-round-${round}`,
  sheriffRegisteredSeatDot: (seat: number) => `sheriff-registered-seat-${seat}`,
  sheriffActiveCandidateSeatDot: (seat: number) => `sheriff-active-candidate-seat-${seat}`,
  sheriffTallyGroup: (round: string, seat: number) => `sheriff-tally-${round}-${seat}`,
  sheriffBallotChip: (round: string, voterSeat: number) =>
    `sheriff-ballot-chip-${round}-${voterSeat}`,
  sheriffAbstainRow: (round: string) => `sheriff-abstain-${round}`,
  sheriffAbstainChip: (round: string, voterSeat: number) =>
    `sheriff-abstain-chip-${round}-${voterSeat}`,
  sheriffElectionResult: 'sheriff-election-result',
  sheriffResultDialog: 'sheriff-result-dialog',
  werewolfNotepadButton: 'werewolf-notepad-button',
  werewolfNotepadVoteNotes: 'werewolf-notepad-vote-notes',

  // ActionMessage / BottomActionPanel
  actionMessage: 'action-message',
  audioWaitingMessage: 'audio-waiting-message',

  // SeatConfirmModal
  seatConfirmModal: 'seat-confirm-modal',
  seatConfirmTitle: 'seat-confirm-title',
  seatConfirmMessage: 'seat-confirm-message',
  seatConfirmOk: 'seat-confirm-ok',
  seatConfirmCancel: 'seat-confirm-cancel',

  // RoomProgressIndicator
  roomProgressIndicator: 'room-progress-indicator',
  controlledSeatBanner: 'controlled-seat-banner',
  controlledSeatReleaseButton: 'controlled-seat-release-button',
  // Stage content (docs/room-stage-layout-design.md)
  roomStageHud: 'room-stage-hud',
  /** The shared ranking's champion banner (final rankings) and each listed row. */
  roomRankingChampion: 'room-ranking-champion',
  roomRankingRow: 'room-ranking-row',
  roomStageTimer: 'room-stage-timer',
  roomTaskHeading: 'room-task-heading',
  roomTaskHeadingTitle: 'room-task-heading-title',
  roomTaskHeadingContent: 'room-task-heading-content',
  roomStageChip: (key: string) => `room-stage-chip-${key}`,
  roomStageRosterChip: 'room-stage-roster-chip',
  roomStageRosterSheet: 'room-stage-roster-sheet',
  roomStageRosterRow: (seat: number) => `room-stage-roster-row-${seat}`,
  roomStageTakeOverButton: (seat: number) => `room-stage-take-over-${seat}`,
  roomStageProfileButton: (seat: number) => `room-stage-profile-${seat}`,
  fibIdentityModal: 'fib-identity-modal',
  fibIdentityRole: 'fib-identity-role',
  fibIdentityWord: 'fib-identity-word',
  fibIdentityPinyin: 'fib-identity-pinyin',
  fibIdentityDefinition: 'fib-identity-definition',
  fibIdentityCoreMeaning: 'fib-identity-core-meaning',
  fibIdentityUsageNote: 'fib-identity-usage-note',
  fibRulesButton: 'fib-rules-button',
  fibPreparationStatus: 'fib-preparation-status',
  fibCancelPreparingButton: 'fib-cancel-preparing-button',
  fibRetryPreparationButton: 'fib-retry-preparation-button',
  fibRevealRoundButton: 'fib-reveal-round-button',
  fibRedrawRoundButton: 'fib-redraw-round-button',
  fibViewResultButton: 'fib-view-result-button',

  // Shared drawing toolbar (features/drawing), used by Pictionary and DrawGuess
  drawingToolbarToolButton: 'drawing-toolbar-tool-button',
  drawingToolbarColorButton: 'drawing-toolbar-color-button',
  drawingToolbarColorButtonSwatch: 'drawing-toolbar-color-button-swatch',
  drawingToolbarWidthButton: 'drawing-toolbar-width-button',
  drawingToolbarUndoButton: 'drawing-toolbar-undo-button',
  drawingToolbarRedoButton: 'drawing-toolbar-redo-button',
  drawingToolbarPanelCloseButton: 'drawing-toolbar-panel-close-button',
  drawingToolbarToolOption: (tool: string) => `drawing-toolbar-tool-${tool}`,
  drawingToolbarClearButton: 'drawing-toolbar-clear-button',
  drawingToolbarColorPanel: 'drawing-toolbar-color-panel',
  drawingToolbarColorSwatch: (name: string) => `drawing-toolbar-color-${name}`,
  drawingToolbarCustomColorButton: 'drawing-toolbar-custom-color',
  drawingToolbarColorBackButton: 'drawing-toolbar-color-back-button',
  drawingToolbarRecentColor: (index: number) => `drawing-toolbar-recent-color-${index}`,
  drawingToolbarWidthOption: (width: number) => `drawing-toolbar-width-${width}`,
  drawingColorPickerArea: 'drawing-color-picker-area',
  // Shared answer banner (features/drawing), used by DrawGuess and Drawbluff
  drawingAnswerBanner: 'drawing-answer-banner',
  drawingAnswerBannerPictureButton: 'drawing-answer-banner-picture-button',
  drawingAnswerBannerFullscreenPreview: 'drawing-answer-banner-fullscreen-preview',
  drawingAnswerBannerFullscreenCloseButton: 'drawing-answer-banner-fullscreen-close-button',
  drawingColorPickerHue: 'drawing-color-picker-hue',

  // Pictionary
  relayPromptOption: (index: number) => `relay-prompt-option-${index}`,
  pictionaryStageFrame: 'pictionary-stage-frame',
  pictionaryWaitingCard: 'pictionary-waiting-card',
  pictionaryDrawingImage: 'pictionary-drawing-image',
  pictionaryDrawingFullscreenCloseButton: 'pictionary-drawing-fullscreen-close-button',
  pictionaryGalleryViewerNotice: 'pictionary-gallery-viewer-notice',
  pictionaryDrawingCanvas: 'pictionary-drawing-canvas',
  pictionaryDrawingSubmitButton: 'pictionary-drawing-submit-button',
  pictionaryTextInput: 'pictionary-text-input',
  pictionaryTextSubmitButton: 'pictionary-text-submit-button',
  pictionaryDrawingImageButton: 'pictionary-drawing-image-button',
  pictionaryDrawingFullscreenPreview: 'pictionary-drawing-fullscreen-preview',
  pictionaryGalleryAlbum: 'pictionary-gallery-album',
  pictionaryGalleryEntry: 'pictionary-gallery-entry',
  pictionaryGalleryAdvanceButton: 'pictionary-gallery-advance-button',
  pictionaryGalleryShareButton: 'pictionary-gallery-share-button',

  // Forehead
  foreheadThemes: 'forehead-themes',
  foreheadThemePicker: 'forehead-theme-picker',
  foreheadThemeOption: (theme: string) => `forehead-theme-option-${theme}`,
  foreheadThemeCancel: 'forehead-theme-cancel',
  foreheadThemeConfirm: 'forehead-theme-confirm',
  foreheadStage: 'forehead-stage',
  foreheadScroll: 'forehead-scroll',
  foreheadCard: (cardId: string) => `forehead-card-${cardId}`,
  foreheadPlayer: (seat: number) => `forehead-player-${seat}`,
  foreheadIdentity: 'forehead-identity',
  foreheadShowIdentities: 'forehead-show-identities',
  foreheadShowCandidates: 'forehead-show-candidates',
  foreheadToolsButton: 'forehead-tools-button',
  foreheadToolsSheet: 'forehead-tools-sheet',
  foreheadRestoreAll: 'forehead-restore-all',
  foreheadSurrender: 'forehead-surrender',
  foreheadPick: 'forehead-pick',
  foreheadPass: 'forehead-pass',
  foreheadCancelPick: 'forehead-cancel-pick',
  foreheadGuess: 'forehead-guess',
  foreheadOwnCard: 'forehead-own-card',
  foreheadResult: 'forehead-result',
  foreheadChampion: (seat: number) => `forehead-champion-${seat}`,
  foreheadUnranked: (seat: number) => `forehead-unranked-${seat}`,
  foreheadSeatedPlayers: 'forehead-seated-players',
  foreheadNoSolverNotice: 'forehead-no-solver-notice',
  foreheadTestNotice: 'forehead-test-notice',

  // StoryRelay
  storyRelayStage: 'storyrelay-stage',
  storyRelayTask: 'storyrelay-task',
  storyRelayEditor: 'storyrelay-editor',
  storyRelayReady: 'storyrelay-ready',
  storyRelayWaitingCard: 'storyrelay-waiting-card',
  storyRelayPreviousEntry: 'storyrelay-previous-entry',
  storyRelayGallery: 'storyrelay-gallery',
  storyRelayGalleryList: 'storyrelay-gallery-list',
  storyRelayGalleryEntry: 'storyrelay-gallery-entry',
  storyRelayViewerNotice: 'storyrelay-viewer-notice',
  storyRelayEntry: (index: number) => `storyrelay-entry-${index}`,
  storyRelayGalleryShareButton: 'storyrelay-gallery-share-button',

  // Gallery (shared heading, playback and pager controls)
  galleryAlbumEyebrow: 'gallery-album-eyebrow',
  galleryAlbumTitle: 'gallery-album-title',
  galleryRewindButton: 'gallery-rewind-button',
  galleryAdvanceButton: 'gallery-advance-button',
  galleryTogglePlayButton: 'gallery-toggle-play-button',
  galleryFinishButton: 'gallery-finish-button',
  galleryPagerPrevButton: (scope: string) => `${scope}-pager-prev`,
  galleryPagerNextButton: (scope: string) => `${scope}-pager-next`,
  galleryPagerPosition: (scope: string) => `${scope}-pager-position`,

  // Undercover
  undercoverWordModal: 'undercover-word-modal',
  undercoverWord: 'undercover-word',
  undercoverConfirm: 'undercover-confirm',
  undercoverRetry: 'undercover-retry',
  undercoverAllowRepeated: 'undercover-allow-repeated',

  // DrawGuess
  drawbluffWaitingFrame: 'drawbluff-waiting-frame',
  drawbluffWaitingCard: 'drawbluff-waiting-card',
  drawbluffWordSelectTask: 'drawbluff-word-select-task',
  drawbluffWordChoice: (index: number) => `drawbluff-word-choice-${index}`,
  drawbluffDrawingSubmit: 'drawbluff-drawing-submit',
  drawbluffVoteSubmit: 'drawbluff-vote-submit',
  drawbluffNext: 'drawbluff-next',
  drawbluffViewerNotice: 'drawbluff-viewer-notice',
  drawbluffDrawingTask: 'drawbluff-drawing-task',
  drawbluffAnswerTask: 'drawbluff-answer-task',
  drawbluffAnswerInput: 'drawbluff-answer-input',
  drawbluffAnswerSubmit: 'drawbluff-answer-submit',
  drawbluffAnswerEdit: 'drawbluff-answer-edit',
  drawbluffAnswerError: 'drawbluff-answer-error',
  drawbluffAnswerSubmitted: 'drawbluff-answer-submitted',
  drawbluffVoteTask: 'drawbluff-vote-task',
  drawbluffVoteChoice: 'drawbluff-vote-choice',
  drawbluffVoteSubmitted: 'drawbluff-vote-submitted',
  drawbluffArtworkCard: 'drawbluff-artwork-card',
  drawbluffCanvas: 'drawbluff-canvas',
  drawbluffPictureImage: 'drawbluff-picture-image',
  drawbluffPictureRetry: 'drawbluff-picture-retry',
  drawbluffReveal: 'drawbluff-reveal',
  drawbluffEnded: 'drawbluff-ended',
  drawGuessDrawingCanvas: 'drawguess-drawing-canvas',
  /** The drawing step's task frame (its `data-arrangement`: canvas beside or above the tools). */
  drawGuessTaskFrame: 'drawguess-task-frame',
  drawGuessDrawerZeroedNote: 'drawguess-drawer-zeroed-note',
  drawGuessRoundPicture: 'drawguess-round-picture',
  drawGuessGuessPeek: 'drawguess-guess-peek',
  drawingReactionChips: 'drawing-reaction-chips',
  drawingReactionChoice: (kind: string) => `drawing-reaction-${kind}`,
  drawingReactionAnnouncement: 'drawing-reaction-announcement',
  drawGuessGuessLogSheet: 'drawguess-guess-log-sheet',
  drawGuessWordChoice: (index: number) => `drawguess-word-choice-${index}`,
  drawGuessWordSelectTitle: 'drawguess-word-select-title',
  drawGuessGuessInput: 'drawguess-guess-input',
  drawGuessGuessSendButton: 'drawguess-guess-send-button',
  drawGuessGuessLockedBar: 'drawguess-guess-locked-bar',
  drawGuessGuessLog: 'drawguess-guess-log',

  // AlertModal
  alertModalOverlay: 'alert-modal-overlay',
  alertModal: 'alert-modal',
  alertTitle: 'alert-title',
  alertMessage: 'alert-message',
  alertInput: 'alert-input',
  alertButton: (index: number) => `alert-button-${index}`,

  // AppToaster: every toast
  toast: 'toast',

  // Button
  buttonLoadingIndicator: 'button-loading-indicator',

  // LoadingScreen
  loadingScreen: 'loading-screen',

  // NumPad
  numpadKey: (key: string) => `numpad-${key}`,

  // Room review （本局复盘）
  roomReviewOpenButton: 'room-review-open',
  roomReviewDialog: 'room-review-dialog',
  roomReviewShareButton: 'room-review-share',
  roomReviewSharePageButton: 'room-review-share-page',
  roomReviewProgress: 'room-review-progress',
  roomReviewImage: 'room-review-image',
  roomReviewStagePage: (pageKey: string) => `room-review-stage-page-${pageKey}`,
  roomReviewRosterRow: (seat: number) => `room-review-roster-row-${seat}`,
  roomReviewTransfer: (from: number, to: number) => `room-review-transfer-${from}-${to}`,

  // Music settings page
  musicSettingsBack: 'music-settings-back',
  musicBgmSwitch: 'music-bgm-switch',
  musicBgmTrack: (trackId: string) => `music-bgm-track-${trackId}`,

  // ShareReviewModal (werewolf: grant seats access to the review)
  shareReviewButton: 'share-review-button',
  shareReviewModal: 'share-review-modal',
  shareReviewSeat: (seat: number) => `share-review-seat-${seat}`,
  shareReviewConfirmButton: 'share-review-confirm-button',

  // QRCodeModal
  qrCodeModal: 'qr-code-modal',
  qrCodeShareButton: 'qr-code-share-button',
  qrCodeCloseButton: 'qr-code-close-button',

  // EncyclopediaScreen
  homeGuideButton: 'home-guide-button',

  // Feedback (AnnouncementModal)
  feedbackInput: 'feedback-input',
  feedbackSubmitButton: 'feedback-submit-button',
  feedbackHistoryList: 'feedback-history-list',
  feedbackHistoryItem: (id: string) => `feedback-history-item-${id}`,
  feedbackNewButton: 'feedback-new-button',
  feedbackBackButton: 'feedback-back-button',
  feedbackReplyInput: 'feedback-reply-input',
  feedbackReplySendButton: 'feedback-reply-send-button',
  feedbackResolveButton: 'feedback-resolve-button',
  feedbackFilterToggle: 'feedback-filter-toggle',

  // RecentRoomsModal
  recentRoomsModal: 'recent-rooms-modal',
  recentRoomJoin: (roomCode: string) => `recent-room-join-${roomCode}`,

  encyclopediaScreenRoot: 'encyclopedia-screen-root',
  encyclopediaRoleItem: (id: string) => `encyclopedia-role-${id}`,
  encyclopediaSegment: (key: string) => `encyclopedia-segment-${key}`,
  encyclopediaFactionSelect: 'encyclopedia-faction-select',
  /** The werewolf guide's board category drop-down (BoardsGuideContent). */
  boardsGuideCategorySelect: 'boards-guide-category-select',
  encyclopediaTagFilter: (tag: string) => `encyclopedia-tag-${tag}`,

  // UI gallery (/__bench/ui): the visual gate screenshots one block per shared component.
  uiGalleryRoot: 'ui-gallery-root',
  /** The gallery's room-menu page (/__bench/ui/room-menu?menu=<id>), under the menu sheet. */
  uiGalleryRoomMenusRoot: 'ui-gallery-room-menus-root',
  uiGalleryStageHudRoot: 'ui-gallery-stage-hud-root',
  /** The gallery's ranking page (/__bench/ui/ranking?case=<id>). */
  uiGalleryRankingRoot: 'ui-gallery-ranking-root',
  /** The room title (房间 + code): masked by the visual gate, the code is random. */
  roomHeaderTitle: 'room-header-title',
  adminLoginScreen: 'admin-login-screen',
  /**
   * The admin rooms directory: a row's code key (expands its participants) and that details row,
   * a row's diagnose key, and the look-up of a code no longer listed.
   */
  adminRoomToggle: (code: string) => `admin-room-toggle-${code}`,
  adminRoomDetail: (code: string) => `admin-room-detail-${code}`,
  adminRoomDiagnose: (code: string) => `admin-room-diagnose-${code}`,
  adminRoomLookupCode: 'admin-room-lookup-code',
  adminRoomLookupSubmit: 'admin-room-lookup-submit',
  /** The room diagnosis panel: its timeline, filters, paging and a failed source's notice. */
  adminRoomDiagnosis: 'admin-room-diagnosis',
  adminRoomTimeline: 'admin-room-timeline',
  adminRoomTimelineAnomaliesOnly: 'admin-room-timeline-anomalies-only',
  /** A timeline row's toggle, by whether the row reads as an anomaly. */
  adminRoomTimelineToggle: (kind: 'anomaly' | 'normal') => `admin-room-timeline-toggle-${kind}`,
  adminRoomTimelineMore: 'admin-room-timeline-more',
  adminRoomTimelineLoadEarlier: 'admin-room-timeline-load-earlier',
  adminRoomTimelineSourceAlert: 'admin-room-timeline-source-alert',
  uiGalleryBlock: (block: string) => `ui-gallery-block-${block}`,
  uiGallerySelectMedia: 'ui-gallery-select-media',
  /** A shared Select's pick sheet, its rows, shown value and chevron, from the trigger's testid. */
  selectSheet: (field: string) => `${field}-sheet`,
  selectOption: (field: string, value: string) => `${field}-option-${value}`,
  selectValue: (field: string) => `${field}-value`,
  selectChevron: (field: string) => `${field}-chevron`,
  uiGalleryChoice: (state: string) => `ui-gallery-choice-${state}`,
  /** A gallery control the visual gate hovers or focuses before its state screenshot. */
  uiGalleryTarget: (name: string) => `ui-gallery-target-${name}`,
  uiGalleryScrollTabs: 'ui-gallery-scroll-tabs',
  uiGalleryOverlay: (overlay: string) => `ui-gallery-overlay-${overlay}`,
  /** The fixed-data gacha result bench (/__bench/gacha-result), drawn under the result dialog. */
  gachaResultBenchRoot: 'gacha-result-bench-root',
  /** A card pack opening; its `data-stage` is sealed → tearing → dealing → landed. */
  gachaPackReveal: 'gacha-pack-reveal',
  /** The summary after a run of two or more packs. */
  gachaPackSummary: 'gacha-pack-summary',
  gachaResults: 'gacha-results',
  gachaActions: 'gacha-actions',
  /** The card-pack page, and its empty state when the chosen pool has no packs. */
  gachaScreen: 'gacha-screen',
  gachaEmpty: 'gacha-empty',
  /** The signed-out / guest login key on the card-pack page. */
  gachaLoginButton: 'gacha-login-button',
  gachaPackTab: (packType: string) => `gacha-pack-tab-${packType}`,
} as const;
