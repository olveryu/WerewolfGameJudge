/**
 * Admin labels for every review quality check the Worker's word editorials emit, keyed by
 * check name. `contracts/reviewCheckLabels.contract.test.ts` keeps the keys equal to the
 * Worker's review schemas.
 */
export const REVIEW_CHECK_LABELS: Readonly<Record<string, string>> = {
  isEstablishedTerm: '真实词项',
  isDefinitionAccurate: '释义准确',
  isMeaningUnfamiliarToMostPlayers: '真义陌生',
  isMeaningDistinctFromLiteralReading: '字面不泄底',
  hasMultiplePlausibleWrongDefinitions: '假释义空间',
  hasRevealValue: '揭晓价值',
  isConcreteAndDrawable: '画法明确',
  isConcrete: '具体好联想',
  isSimplifiedChinese: '简体中文',
  isLengthValid: '字数合规',
  isDrawable: '能画出来',
  isUnderstandable: '题意好懂',
  isPlayfulOriginalPrompt: '有趣不套路',
  isCategoryAccurate: '分类准确',
  isAppropriate: '内容适宜',
  isUnambiguous: '无严重歧义',
  isHintCorrect: '拼音提示正确',
  isFamiliar: '词语常见',
  hasSimilarFamiliarity: '熟悉度相近',
  hasSharedDescriptions: '有共同描述',
  hasDistinctDescriptions: '有区别描述',
  isNotSynonymOrSubset: '不是同义或包含关系',
  isPlayableBothWays: '双向可玩',
  isFactuallyCertain: '事实明确',
};
