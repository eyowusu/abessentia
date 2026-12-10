import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getDeliveryInfo, validateShipping, type ShippingInput } from './shipping';
import { COUNTRIES, countryName, flagUrl, isSupportedCountry } from './countries';

const ghana: ShippingInput = {
  country: 'GH',
  address: '12 Oxford Street',
  city: 'Accra',
  state: 'greater accra',
  postalCode: 'GA-183-4290',
  phone: '+233241234567',
};

const uk: ShippingInput = {
  country: 'gb',
  address: '10 Downing Street',
  city: 'London',
  state: 'Greater London',
  postalCode: 'SW1A 2AA',
  phone: '+447700900123',
};

test('every country code resolves to a real display name', () => {
  assert.ok(COUNTRIES.length > 200);
  for (const { code, name } of COUNTRIES) {
    assert.match(code, /^[A-Z]{2}$/);
    assert.notEqual(name, code);
  }
  assert.equal(countryName('GH'), 'Ghana');
  assert.equal(flagUrl('GH'), '/flags/gh.svg');
  assert.equal(isSupportedCountry('ZZ'), false);
});

test('every country has a flag image on disk', () => {
  for (const { code } of COUNTRIES) {
    assert.ok(existsSync(join(process.cwd(), 'public', flagUrl(code))), `no flag for ${code}`);
  }
});

test('a Ghana address passes and its region is canonicalised', () => {
  const result = validateShipping(ghana);
  assert.ok(result.ok);
  assert.equal(result.value.state, 'Greater Accra');
  assert.equal(result.value.country, 'GH');
});

test('a missing country defaults to Ghana', () => {
  const result = validateShipping({ ...ghana, country: undefined });
  assert.ok(result.ok);
  assert.equal(result.value.country, 'GH');
});

test('Ghana requires a GhanaPost GPS address and a real region', () => {
  const noGps = validateShipping({ ...ghana, postalCode: ' ' });
  assert.deepEqual(noGps, { ok: false, error: 'Please provide your GhanaPost GPS address.' });

  const badRegion = validateShipping({ ...ghana, state: 'Greater London' });
  assert.equal(badRegion.ok, false);
});

test('a foreign address passes with a free-text state', () => {
  const result = validateShipping(uk);
  assert.ok(result.ok);
  assert.equal(result.value.country, 'GB');
  assert.equal(result.value.state, 'Greater London');
});

test('the postal code is optional outside Ghana', () => {
  const result = validateShipping({ ...uk, country: 'AE', postalCode: '' });
  assert.ok(result.ok);
  assert.equal(result.value.postalCode, '');
});

test('a foreign address still requires a state / province', () => {
  const result = validateShipping({ ...uk, state: '' });
  assert.deepEqual(result, { ok: false, error: 'Please provide your state / province.' });
});

test('unknown countries and country names are rejected', () => {
  assert.equal(validateShipping({ ...uk, country: 'ZZ' }).ok, false);
  assert.equal(validateShipping({ ...uk, country: 'United Kingdom' }).ok, false);
});

test('values PayGlobe would reject after payment are rejected up front', () => {
  assert.equal(validateShipping({ ...uk, phone: '+44 7700 900123 ext 123456' }).ok, false);
  assert.equal(validateShipping({ ...uk, postalCode: 'X'.repeat(21) }).ok, false);
  assert.equal(validateShipping({ ...uk, city: 'X'.repeat(101) }).ok, false);
});

test('delivery info is international outside Ghana', () => {
  assert.equal(getDeliveryInfo('Greater Accra').zone, 'accra');
  assert.equal(getDeliveryInfo('Greater Accra', 'GH').zone, 'accra');
  assert.equal(getDeliveryInfo('Greater London', 'GB').zone, 'international');
});
