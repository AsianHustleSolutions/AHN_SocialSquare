import { describe, expect, it } from 'vitest';
import { AUTOMATIC_READ_EXCLUDED, isManualReadOnly } from './automatic-reads.js';

describe('automatic reads (D-131)', () => {
  it('keeps X out of scheduled reads', () => {
    expect(AUTOMATIC_READ_EXCLUDED).toContain('X');
    expect(isManualReadOnly('X')).toBe(true);
  });

  it('leaves the other platforms on their normal schedule', () => {
    expect(isManualReadOnly('FACEBOOK')).toBe(false);
    expect(isManualReadOnly('INSTAGRAM')).toBe(false);
  });
});
