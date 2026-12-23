import test from 'node:test';
import assert from 'node:assert/strict';
import { isCorporateEmail } from '../src/corporate-email.js';

test('only the two corporate domains are accepted, regardless of case', () => {
  for (const domain of ['gascoolcalling.com', 'aszendit.com']) {
    assert.equal(isCorporateEmail('ana+ventas@' + domain.toUpperCase()), true);
    for (const email of ['@' + domain, 'a@@' + domain, 'a b@' + domain,
      'ana@sub.' + domain, 'ana@' + domain + '.example', 'ana@' + domain + '.',
      'ana@otra' + domain, 'ana@' + domain + '\n']) {
      assert.equal(isCorporateEmail(email), false, email);
    }
  }
  for (const email of [null, undefined, '', 'ana@aszendir.com', 'ana@example.com', 'ana@aszenditXcom']) {
    assert.equal(isCorporateEmail(email), false);
  }
});
