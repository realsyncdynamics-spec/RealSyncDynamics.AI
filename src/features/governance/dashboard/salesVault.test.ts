import { describe, it, expect } from 'vitest';
import { blank, amounts, validate, unlock } from './salesVault';
const job = {
  ...blank,
  id: 'job1',
  customer: 'Musterbetrieb',
  net: '499,00',
  vat: '19',
};
describe('Lokale Auftragsakte', () => {
  it('rechnet in Cent und prüft Rechnungsnummer, Betrag und URL', () => {
    expect(amounts(job)).toEqual({ net: 49900, tax: 9481, total: 59381 });
    expect(amounts({ ...job, vat: '0' }).total).toBe(49900);
    expect(() =>
      validate([
        { ...job, number: 'R1' },
        { ...job, id: 'job2', number: ' R1 ' },
      ]),
    ).toThrow();
    expect(() => validate([{ ...job, url: 'http://example.org' }])).toThrow();
    expect(() => validate([{ ...job, net: '1.234,56' }])).toThrow();
    expect(() => validate([{ ...job, stage: 'Rechnung' }])).toThrow();
  });
  it('öffnet die Sicherung nur mit Passwort und passendem Workspace', async () => {
    const v = await unlock('test passphrase', 'a', null);
    const backup = await v.seal([job]);
    expect(backup).not.toContain(job.customer);
    expect((await unlock('test passphrase', 'a', backup)).rows).toEqual([job]);
    await expect(unlock('test passphrase', 'b', backup)).rejects.toThrow();
    await expect(unlock('wrong password', 'a', backup)).rejects.toThrow();
  }, 15000);
});
it('liest ältere Einträge und schützt die Zuordnung zur Werbeaktion', () => {
  const old = JSON.parse(JSON.stringify(job));
  delete old.domain;
  delete old.campaign;
  expect(validate([old])[0].domain).toBe('');
  const ad = { ...job, id: 'ad', stage: 'Kampagne' };
  const lead = { ...job, campaign: ad.id, stage: 'Lead' };
  expect(validate([ad, lead])[1].campaign).toBe('ad');
  expect(() => validate([lead])).toThrow();
  expect(() =>
    validate([{ ...job, domain: 'https://example.org/path' }]),
  ).toThrow();
  expect(() => validate([{ ...job, renewal: '2027-01-02' }])).toThrow();
});
