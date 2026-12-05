import { createClientProductUi } from '@/features/product/model/ClientProductUi';
import type { GameProductUiContribution } from '@/features/product/model/GameProductUi';

const werewolfContribution: GameProductUiContribution = {
  getAvatarDisplayName: (id) => (id === 'wolf' ? '狼人' : null),
  getPetPresentation: (id) =>
    id === 'roulette'
      ? {
          id: 'roulette',
          label: '骰灵',
          icon: 'radio-button-on-outline',
          description: '装备后座位旁出现骰灵',
        }
      : null,
};

describe('createClientProductUi', () => {
  it('owns generated avatar labels in the product catalog', () => {
    const productUi = createClientProductUi([werewolfContribution]);

    expect(productUi.getAvatarDisplayName('genC001')).toBe('色环 001');
    expect(productUi.getAvatarDisplayName('genR001')).toBe('人像 001');
  });

  it('resolves game-owned avatar and pet presentation', () => {
    const productUi = createClientProductUi([werewolfContribution]);

    expect(productUi.getAvatarDisplayName('wolf')).toBe('狼人');
    expect(productUi.getPetPresentation('roulette').label).toBe('骰灵');
  });

  it('fails fast for missing or duplicate game owners', () => {
    const missing = createClientProductUi([
      {
        getAvatarDisplayName: () => null,
        getPetPresentation: () => null,
      },
    ]);
    const duplicate = createClientProductUi([werewolfContribution, werewolfContribution]);

    expect(() => missing.getPetPresentation('roulette')).toThrow(
      'Expected exactly one product UI owner for pet roulette',
    );
    expect(() => duplicate.getAvatarDisplayName('wolf')).toThrow(
      'Expected exactly one product UI owner for avatar wolf',
    );
  });
});
