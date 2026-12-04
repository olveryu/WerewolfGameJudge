import { applyMotionTokens, DICE_CUP_SHAKE_MS, IDENTITY_REVEAL_TIMELINE } from './motion';

describe('applyMotionTokens', () => {
  it('publishes every script-timed duration as a root custom property', () => {
    const root = document.createElement('div');
    applyMotionTokens(root);
    expect(root.style.getPropertyValue('--duration-dice-cup-shake')).toBe(`${DICE_CUP_SHAKE_MS}ms`);
    expect(root.style.getPropertyValue('--identity-reveal-flood-start')).toBe('2600ms');
    expect(root.style.getPropertyValue('--identity-reveal-confirm-enabled')).toBe('5000ms');
    for (const [name, ms] of Object.entries(IDENTITY_REVEAL_TIMELINE)) {
      const property = `--identity-reveal-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      expect(root.style.getPropertyValue(property)).toBe(`${ms}ms`);
    }
  });
});
