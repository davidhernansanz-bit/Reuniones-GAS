const domains = ['gascoolcalling.com', 'aszendit.com'];
export const corporateDomains = domains.map(domain => '@' + domain).join(' o ');

export function isCorporateEmail(email) {
  if (typeof email !== 'string') return false;
  const match = /^[^@\s]+@([^@\s]+)$/.exec(email);
  return Boolean(match && domains.includes(match[1].toLowerCase()));
}
