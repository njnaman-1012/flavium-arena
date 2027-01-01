/** Why this is not the link of a CricHeroes match, or null when it is one (or is empty). */
export function problemWithLink(link: string): string | null {
  const text = link.trim();
  if (!text) {
    return null;
  }
  if (text.includes(' ')) {
    return 'The link must not contain spaces.';
  }
  // Characters that the Android app refuses, but a browser would quietly repair.
  const url = /[\s<>"{}|\\^`]/.test(text) ? null : parsed(text);
  if (!url) {
    return 'This is not a valid web address.';
  }
  if (url.protocol !== 'https:') {
    return 'The link must start with https://';
  }
  if (!/^(.+\.)?cricheroes\.(com|in)$/.test(url.hostname)) {
    return 'Only CricHeroes match links are accepted (cricheroes.com).';
  }
  return url.pathname.length <= 1
    ? 'Paste the link of the match itself, not just the CricHeroes home page.' : null;
}

function parsed(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}
