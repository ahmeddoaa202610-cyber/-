import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectIOSUserAgent,
  detectStandaloneDisplayMode,
  shouldShowInstallButton,
} from './pwaInstall.ts';

test('detectStandaloneDisplayMode returns true when display-mode standalone or iOS navigator.standalone matches', () => {
  assert.equal(detectStandaloneDisplayMode({ matchStandalone: true }), true);
  assert.equal(detectStandaloneDisplayMode({ matchStandalone: false, navigatorStandalone: true }), true);
  assert.equal(detectStandaloneDisplayMode({ matchStandalone: false, navigatorStandalone: false }), false);
});

test('detectIOSUserAgent identifies iPhone, iPad, iPod user agents', () => {
  assert.equal(detectIOSUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), true);
  assert.equal(detectIOSUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), true);
  assert.equal(detectIOSUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), false);
});

test('shouldShowInstallButton renders install button only when app is not installed', () => {
  assert.equal(shouldShowInstallButton(false), true);
  assert.equal(shouldShowInstallButton(true), false);
});
