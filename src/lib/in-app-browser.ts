/**
 * The browser some apps open links in. Google refuses to sign anyone in there,
 * so offering it only leads to an error page.
 */
export function inAppBrowser(userAgent: string): string | null {
  if (/Instagram/i.test(userAgent)) return "Instagram";
  if (/FBAN|FBAV|FB_IAB/.test(userAgent)) return "Facebook";
  if (/musical_ly|BytedanceWebview|TikTok/i.test(userAgent)) return "TikTok";
  return null;
}
