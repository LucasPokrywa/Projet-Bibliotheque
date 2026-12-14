import assert from 'node:assert/strict';
import test from 'node:test';
import { findNativeRelease } from '../nativeRelease.ts';
import { compareVersions, isPublicVersion } from '../versions.ts';

const repo = 'LucasPokrywa/Projet-Bibliotheque';
const asset = {
  name: 'bibliotheque-v1.10.0.apk', state: 'uploaded',
  browser_download_url: `https://github.com/${repo}/releases/download/v1.10.0/bibliotheque-v1.10.0.apk`,
};
const release = { tag_name: 'v1.10.0', draft: false, prerelease: false, assets: [asset] };

test('la version publique est strictement numérique et comparée par composant', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('2.0.0', '2.0.0'), 0);
  assert.equal(compareVersions('1.10.0', '2.0.0'), -1);
  for (const version of ['v1.0.0', '1.0.0-beta.1', '1.00.0', '1.0', '9007199254740992.0.0']) {
    assert.equal(isPublicVersion(version), false);
  }
});

test('propose seulement un APK public officiel plus récent que le binaire installé', () => {
  assert.deepEqual(findNativeRelease(release, '1.9.9', repo), {
    version: '1.10.0', downloadUrl: asset.browser_download_url,
  });
  assert.equal(findNativeRelease(release, '1.10.0', repo), null);
  assert.equal(findNativeRelease(release, '2.0.0', repo), null);
  for (const invalid of [
    { ...release, draft: true }, { ...release, prerelease: true }, { ...release, assets: null },
    { ...release, assets: [{ ...asset, state: 'new' }] },
    { ...release, assets: [{ ...asset, browser_download_url: 'https://other.example/update.apk' }] },
  ]) assert.equal(findNativeRelease(invalid, '1.9.9', repo), null);
});
