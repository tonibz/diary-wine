/**
 * Decides whether "/" must hold back the public landing page while the
 * session is being read: someone returning from OAuth or a magic link, or a
 * visitor who already has a stored session. Everyone else sees the landing
 * straight away.
 *
 * The same rule runs twice: as an inline script before first paint (so a
 * signed-in visitor never sees the landing flash) and from React on client
 * navigation. Both are built from the patterns below so they cannot drift.
 */
export const LANDING_WAIT_ATTR = "data-landing-wait";

const HASH_AUTH = "(^|[#&])(access_token|error)=";
const SEARCH_AUTH = "(^|[?&])(code|error)=";
const SESSION_KEY = "^sb-.+-auth-token$";

/** True while the URL still carries what an auth provider sent back. */
export function urlHasAuthParams(hash: string, search: string): boolean {
  return new RegExp(HASH_AUTH).test(hash) || new RegExp(SEARCH_AUTH).test(search);
}

/** True when any storage key looks like a stored Supabase session. */
export function hasStoredSessionKey(keys: readonly string[]): boolean {
  const pattern = new RegExp(SESSION_KEY);
  return keys.some((k) => pattern.test(k));
}

export function shouldHoldLanding(input: {
  hash: string;
  search: string;
  storageKeys: readonly string[];
}): boolean {
  return urlHasAuthParams(input.hash, input.search) || hasStoredSessionKey(input.storageKeys);
}

/** Reads the browser's state; safe to call only in the browser. */
export function shouldHoldLandingNow(): boolean {
  let keys: string[] = [];
  try {
    keys = Object.keys(window.localStorage);
  } catch {
    /* storage unavailable */
  }
  return shouldHoldLanding({
    hash: window.location.hash,
    search: window.location.search,
    storageKeys: keys,
  });
}

const re = (source: string) => `/${source}/`;

/** Inline, dependency-free copy of shouldHoldLandingNow for the server-rendered page. */
export const LANDING_GATE_SCRIPT =
  `(function(){try{var w=${re(HASH_AUTH)}.test(location.hash)||${re(SEARCH_AUTH)}.test(location.search);` +
  `if(!w){for(var i=0;i<localStorage.length;i++){if(${re(SESSION_KEY)}.test(localStorage.key(i)||"")){w=true;break}}}` +
  `if(w)document.documentElement.setAttribute("${LANDING_WAIT_ATTR}","")}catch(e){}})()`;
