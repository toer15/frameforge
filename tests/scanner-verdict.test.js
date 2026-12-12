const { test } = require('node:test');
const assert = require('node:assert/strict');
const scanner = require('../src/scanner');

const win = (...parts) => ['C:', ...parts].join('\\');
const v = (threat, file, extra = {}) => scanner.verdict(threat, file, { exists: true, ...extra });

// The point of the verdict is not to call everything a virus, and not to wave real malware through as a
// "false positive" just because it has a signature or sits in Program Files.

test('a signed, known-good file with a generic detection is a false alarm', () => {
  const r = v('Trojan:Win32/Wacatac.B!ml', win('Program Files', 'PixelForge Studio', 'PixelForge.exe'), {
    signed: true,
    signer: 'PixelForge Software Ltd',
    known: { source: 'NIST NSRL' },
    severity: 2,
  });
  assert.equal(r.verdict, 'fp');
});

test('an unsigned generic detection in a risky folder is a real threat, not “unsure”', () => {
  const r = v('Trojan:Win32/Wacatac.B!ml', win('Users', 'Me', 'AppData', 'Local', 'Temp', 'dropper.exe'), { signed: false, severity: 2 });
  assert.equal(r.verdict, 'real');
});

test('an unsigned generic detection in a normal program folder stays unsure instead of scaring the user', () => {
  const r = v('Trojan:Win32/Wacatac.B!ml', win('Program Files', 'Indie Game', 'game.exe'), { signed: false, severity: 2 });
  assert.equal(r.verdict, 'unsure');
});

test('a named malware family is real even when the file is signed', () => {
  const r = v('Trojan:Win32/Lumma.GA!MTB', win('Users', 'Me', 'Downloads', 'invoice.exe'), { signed: true, signer: 'Some Publisher', severity: 5 });
  assert.equal(r.verdict, 'real');
});

test('a signed, known unwanted program is called unwanted, not a false alarm', () => {
  const r = v('PUA:Win32/OfferCore', win('Program Files', 'Bundler', 'setup.exe'), { signed: true, known: { source: 'NIST NSRL' }, severity: 2 });
  assert.equal(r.verdict, 'pua');
});

test('the EICAR test file is a test, never a virus', () => {
  assert.equal(v('Virus:DOS/EICAR_Test_File', win('Users', 'Me', 'Downloads', 'eicar.com')).verdict, 'test');
});

test('a severe unsigned generic detection is real even in a normal folder', () => {
  const r = v('Trojan:Win32/Wacatac.B!ml', win('Program Files', 'Game', 'game.exe'), { signed: false, severity: 5 });
  assert.equal(r.verdict, 'real');
});

test('a detection in memory, with no file, is a real active threat', () => {
  const r = v('Trojan:Win32/Lumma.GA!MTB', '', { signed: false, severity: 5 });
  assert.equal(r.verdict, 'real');
});

test('the explanation includes the Defender severity and the folder reason', () => {
  const r = v('Trojan:Win32/Wacatac.B!ml', win('Users', 'Me', 'Downloads', 'a.exe'), { signed: false, severity: 4 });
  assert.ok(r.reasons.some((x) => /Microsoft rates this detection High/.test(x)));
  assert.ok(r.reasons.some((x) => /Downloads/.test(x)));
  assert.equal(scanner.severityText(5), 'Severe');
});
