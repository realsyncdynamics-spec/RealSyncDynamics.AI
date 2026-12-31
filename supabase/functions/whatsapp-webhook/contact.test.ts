import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactIntent, syncAnswer } from './contact.ts';

for (const [input, expected] of [
  ['Hallo Dominik, ich interessiere mich für individuelles Webdesign.', 'info'],
  ['Was kostet ein Voice Agent?', 'info'],
  ['Ich möchte keinen Anruf', 'info'],
  ['Mit Dominik chatten', 'chat'],
  ['Chat', 'chat'],
  ['Mensch bitte', 'chat'],
  ['Ich möchte mit Dominik sprechen', 'call'],
  ['Anruf', 'call'],
  ['Bitte ruf mich zurück', 'call'],
  ['Was macht SYNC?', 'info'],
  [' SYNC! ', 'resume'],
]) test(input, () => assert.equal(contactIntent(input), expected));

test('Long replies retain disclosure and contact options', () => {
  const result = syncAnswer('x'.repeat(5000));
  assert.ok(result.length < 4000);
  assert.match(result, /KI-Assistent.*Chat.*Anruf/s);
});
