const publicVersion = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

export function isPublicVersion(value: unknown): value is string {
  return typeof value === 'string' && publicVersion.test(value) &&
    value.split('.').every(part => Number.isSafeInteger(Number(part)));
}

export function compareVersions(first: string, second: string): number {
  if (!isPublicVersion(first) || !isPublicVersion(second)) throw new Error('Version MAJOR.MINOR.PATCH invalide');
  const left = first.split('.').map(Number);
  const right = second.split('.').map(Number);
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return Math.sign(left[index] - right[index]);
  }
  return 0;
}
