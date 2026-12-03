'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanData, checkData, checkCreationLimits } = require('./jc-validation');

function validData(overrides = {}) {
  return {
    jcid: 'academia',
    name: 'Academia',
    uni: 'University of Academia',
    email: 'lead@academia.ac',
    post: 'Room 1, Academia',
    country: 'United Kingdom',
    lead: 'Good Scholar',
    geolocation: [51.5, -0.1],
    ...overrides
  };
}

test('cleanData strips diacritics from jcid and lowercases it', () => {
  const cleaned = cleanData({ jcid: 'ÉCOLE-Normale' });
  assert.equal(cleaned.jcid, 'ecole-normale');
});

test('cleanData fills missing optional fields with empty strings', () => {
  const cleaned = cleanData({});
  assert.equal(cleaned.www, '');
  assert.equal(cleaned.description, '');
  assert.equal(cleaned.adminNote, '');
});

test('cleanData collects helperN fields into a helpers array', () => {
  const cleaned = cleanData({ helper0: 'A', helper1: 'B', helper2: '' });
  assert.deepEqual(cleaned.helpers, ['A', 'B']);
});

test('cleanData extracts an OSF id from a full URL', () => {
  const cleaned = cleanData({ osf: 'https://osf.io/3qrj6/' });
  assert.equal(cleaned.osf, '3qrj6');
});

test('checkData accepts fully valid data with no authCode field', () => {
  assert.equal(checkData(cleanData(validData())), null);
});

test('checkData rejects an invalid jcid', () => {
  const data = cleanData(validData({ jcid: 'bad id!' }));
  assert.match(checkData(data), /invalid characters/);
});

test('checkData rejects a malformed email', () => {
  const data = cleanData(validData({ email: 'not-an-email' }));
  assert.match(checkData(data), /invalid/);
});

test('checkData rejects malformed geolocation', () => {
  const data = cleanData(validData({ geolocation: [51.5] }));
  assert.match(checkData(data), /geolocation/);
});

test('checkCreationLimits rejects an overlong description', () => {
  const data = cleanData(validData({ description: 'a'.repeat(10001) }));
  assert.match(checkCreationLimits(data), /description is too long/);
});

test('checkCreationLimits rejects an overlong address', () => {
  const data = cleanData(validData({ post: 'a'.repeat(501) }));
  assert.match(checkCreationLimits(data), /address is too long/);
});

test('checkCreationLimits rejects an overlong admin note', () => {
  const data = cleanData(validData({ adminNote: 'a'.repeat(10001) }));
  assert.match(checkCreationLimits(data), /note is too long/);
});

test('checkCreationLimits accepts data within the limits', () => {
  assert.equal(checkCreationLimits(cleanData(validData({ description: 'a'.repeat(10000), adminNote: 'a'.repeat(10000) }))), null);
});

test('checkData does not reject a long description (the edit path stays open)', () => {
  const data = cleanData(validData({ description: 'a'.repeat(10100) }));
  assert.equal(checkData(data), null);
});

test('checkData does not reject a long address (the edit path stays open)', () => {
  const data = cleanData(validData({ post: 'a'.repeat(600) }));
  assert.equal(checkData(data), null);
});

test('checkData does not require or check an authCode field', () => {
  const data = cleanData(validData());
  assert.ok(!('authCode' in data) || checkData(data) === null);
});

test('checkData accepts a blank or well-formed KC username', () => {
  assert.equal(checkData(cleanData(validData())), null);
  assert.equal(checkData(cleanData(validData({ kcUser: ' mdjaquiery ' }))), null);
});

test('checkData rejects a KC username that KCWorks could not have issued', () => {
  for (const kcUser of ['65554', 'a b', 'x@y', 'ab']) {
    assert.match(checkData(cleanData(validData({ kcUser }))), /Knowledge Commons username/);
  }
});
