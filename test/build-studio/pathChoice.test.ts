import { describe, expect, it } from 'vitest';
import { PATH_CHOICES, recommendPath } from '../../src/features/build-studio/pathChoice';

describe('builder path choice', () => {
  it('keeps the three existing destinations', () => {
    expect(PATH_CHOICES.map((choice) => [choice.id, choice.href])).toEqual([
      ['website', '/build?kind=landing'],
      ['modernize', '/app/siteos/modernize'],
      ['application', '/build?kind=web_app'],
    ]);
  });

  it('does not recommend from a short note', () => {
    expect(recommendPath('Website').path).toBeNull();
  });

  it('sends an existing backend to modernization', () => {
    const result = recommendPath('Wir haben ein bestehendes Backend und brauchen eine neue Oberfläche.');
    expect(result.path).toBe('modernize');
  });

  it('sends accounts and a database to the application path', () => {
    const result = recommendPath('Neue Anwendung mit Benutzerkonten und einer Datenbank.');
    expect(result.path).toBe('application');
  });

  it('sends a company site to the website path', () => {
    expect(recommendPath('Landingpage für ein Architekturbüro in Leipzig.').path).toBe('website');
  });

  it('does not guess when the text names no path', () => {
    expect(recommendPath('Bitte etwas Seriöses und Helles.').path).toBeNull();
  });
});
