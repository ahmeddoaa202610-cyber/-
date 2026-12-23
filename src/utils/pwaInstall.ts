export function detectStandaloneDisplayMode(params: {
  matchStandalone: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return Boolean(params.matchStandalone || params.navigatorStandalone === true);
}

export function detectIOSUserAgent(userAgent: string): boolean {
  return /iphone|ipad|ipod/i.test(userAgent);
}

export function shouldShowInstallButton(isInstalled: boolean): boolean {
  return !isInstalled;
}
