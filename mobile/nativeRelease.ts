import { compareVersions, isPublicVersion } from './versions.ts';

export type NativeRelease = { version: string; downloadUrl: string };

export function findNativeRelease(data: unknown, installedVersion: string, repository: string): NativeRelease | null {
  if (!data || typeof data !== 'object' || !isPublicVersion(installedVersion)) return null;
  const release = data as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
  if (release.draft !== false || release.prerelease !== false || typeof release.tag_name !== 'string' ||
    !release.tag_name.startsWith('v') || !Array.isArray(release.assets)) return null;

  const version = release.tag_name.slice(1);
  if (!isPublicVersion(version) || compareVersions(version, installedVersion) <= 0) return null;
  const assetName = `bibliotheque-v${version}.apk`;
  const downloadUrl = `https://github.com/${repository}/releases/download/v${version}/${assetName}`;
  const hasApk = release.assets.some((asset: unknown) => {
    if (!asset || typeof asset !== 'object') return false;
    const { name, browser_download_url, state } = asset as Record<string, unknown>;
    return name === assetName && browser_download_url === downloadUrl && state === 'uploaded';
  });
  return hasApk ? { version, downloadUrl } : null;
}

export async function fetchNativeRelease(installedVersion: string, repository: string, signal: AbortSignal) {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' }, signal,
  });
  if (!response.ok) return null;
  return findNativeRelease(await response.json(), installedVersion, repository);
}
