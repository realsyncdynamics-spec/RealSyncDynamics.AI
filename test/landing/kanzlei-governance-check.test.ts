import { describe, expect, it } from 'vitest';
import { buildChecklist, QUESTIONS, summarize, type Answers } from '../../src/pages/niche/kanzleiGovernanceCheck';

describe('§ 203-Orientierungscheck', () => {
  it('treats unanswered questions as open rather than compliant', () => {
    expect(summarize({})).toMatchObject({ answered: 0, documented: 0, complete: false });
    expect(summarize({}).open).toHaveLength(QUESTIONS.length);
  });
  it('keeps negative and uncertain answers open', () => {
    const result = summarize({ inventory: 'yes', secrecy: 'no', contract: 'unknown' });
    expect(result).toMatchObject({ answered: 3, documented: 1, complete: false });
    expect(result.open.map((q) => q.id)).toContain('secrecy');
    expect(result.open.map((q) => q.id)).toContain('contract');
    expect(result.open.map((q) => q.id)).not.toContain('inventory');
  });
  it('exports only the local self-assessment and retains its limitation even with every answer yes', () => {
    const answers = Object.fromEntries(QUESTIONS.map((q) => [q.id, 'yes'])) as Answers;
    const result = summarize(answers);
    expect(result).toMatchObject({ answered: 7, documented: 7, complete: true, open: [] });
    const text = buildChecklist(answers, 'Rechtsanwälte');
    expect(text).toContain('Kein Rechtsgutachten, kein technischer Audit und keine Freigabe');
    expect(text).toContain('Berufsgruppe: Rechtsanwälte');
  });
});
