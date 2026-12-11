const YEAR = /^(?:19|20)\d{2}$/;
const EDITION = /^([a-z][a-z0-9-]{1,29}?)[-_]?(19\d{2}|20\d{2})$/i;
const NAME = /^[a-z][a-z0-9-]{1,29}$/i;
const GENERIC = /^(?:www|conf|conference|conferences|event|events|research|software|engineering|symposium|workshop|journal|special-issue|home|track|tracks|series|page|pages|index|call|cfp|annual|archive|about|sites|github|researchr|acm|ieee|org|com|net|edu)$/i;

export function venueWebsiteUrl(input) {
  const value = input.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[a-z\d.-]+:\d+(?:\/|$)/i.test(value);
    const url = new URL(hasScheme ? value : 'https://' + value);
    if (!['https:','http:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    return url;
  } catch {
    return null;
  }
}

export function venueWebsiteKey(input) {
  const url = venueWebsiteUrl(input);
  return url ? url.host.toLowerCase().replace(/^www\./,'') + url.pathname.replace(/\/+$/,'') + url.search : '';
}

export function suggestVenueName(url) {
  const labels = url.hostname.replace(/^www\./i,'').split('.');
  const host = labels.slice(0,-1);
  const path = url.pathname.split('/').filter(Boolean);
  const isName = value => typeof value === 'string' && NAME.test(value) && !GENERIC.test(value);
  for (const parts of [path,host]) {
    for (let index=0;index<parts.length;index++) {
      const part = parts[index];
      const edition = EDITION.exec(part);
      if (edition && isName(edition[1])) return edition[1].toUpperCase() + ' ' + edition[2];
      if (YEAR.test(part)) {
        const candidate = [parts[index-1],parts[index+1]].find(isName);
        if (candidate) return candidate.toUpperCase() + ' ' + part;
      }
    }
  }
  const fromHostedPath = /(?:^|\.)github\.io$/i.test(url.hostname) && path.find(isName);
  const subdomain = host.slice(0,-1).find(isName);
  const label = fromHostedPath || subdomain || host.find(isName);
  return label ? label.toUpperCase() : '';
}
