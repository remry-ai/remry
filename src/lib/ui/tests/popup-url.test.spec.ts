import { describe, it, expect } from 'vitest';
import { closesPopup } from '../popup-url';

const key = (key: string, over: Partial<{ defaultPrevented: boolean; isComposing: boolean }> = {}) => ({ key, defaultPrevented: false, isComposing: false, ...over });

describe('closesPopup', () => {
  it('closes on Escape', () => {
    expect(closesPopup(key('Escape'))).toBe(true);
  });

  it('leaves an Escape a control inside already handled, or one ending a composition', () => {
    expect(closesPopup(key('Escape', { defaultPrevented: true }))).toBe(false);
    expect(closesPopup(key('Escape', { isComposing: true }))).toBe(false);
  });

  it('ignores other keys, pasting among them', () => {
    expect(closesPopup(key('v'))).toBe(false);
    expect(closesPopup(key('Enter'))).toBe(false);
  });
});
