import { isIP } from 'node:net';

export interface ClientAddress {
  address: string | null;
  ipV4: string | null;
}

function expandIpv6(address: string): number[] | null {
  const sections = address.toLowerCase().split('::');
  if (sections.length > 2) return null;
  const left = sections[0] ? sections[0].split(':') : [];
  const right = sections.length === 2 && sections[1] ? sections[1].split(':') : [];
  const missingGroups = 8 - left.length - right.length;
  if ((sections.length === 1 && missingGroups !== 0) || missingGroups < 0) return null;
  const groups = sections.length === 2
    ? [...left, ...Array<string>(missingGroups).fill('0'), ...right]
    : left;
  const parsed = groups.map((group) => Number.parseInt(group, 16));
  return parsed.length === 8 && parsed.every((group) =>
    Number.isInteger(group) && group >= 0 && group <= 0xffff,
  ) ? parsed : null;
}

export function normalizeIp(raw: string | undefined): string | null {
  if (!raw) return null;
  let address = raw.trim();
  if (address.startsWith('[') && address.endsWith(']')) {
    address = address.slice(1, -1);
  }
  const zoneIndex = address.indexOf('%');
  if (zoneIndex >= 0) address = address.slice(0, zoneIndex);

  const dottedMapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (dottedMapped && isIP(dottedMapped[1]) === 4) return dottedMapped[1];
  if (isIP(address) === 4) return address;
  if (isIP(address) !== 6) return null;

  const groups = expandIpv6(address);
  if (
    groups &&
    groups.slice(0, 5).every((group) => group === 0) &&
    groups[5] === 0xffff
  ) {
    return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
  }
  return address.toLowerCase();
}

export function isPublicIp(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split('.').map(Number);
    if (a === undefined || b === undefined || c === undefined) return false;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && (b === 0 || b === 2)) return false;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }

  if (isIP(address) !== 6) return false;
  const groups = expandIpv6(address);
  if (!groups) return false;
  if (groups[0] < 0x2000 || groups[0] > 0x3fff) return false;
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return false;
  return true;
}

function toClientAddress(address: string | null): ClientAddress {
  const publicIpv4 = address && isIP(address) === 4 && isPublicIp(address)
    ? address
    : null;
  return {
    address: publicIpv4,
    ipV4: publicIpv4,
  };
}

export function resolveClientAddress(
  remoteAddress: string | undefined,
  realIp: string | undefined,
  forwardedFor: string | undefined,
  vercelDeployment: boolean,
): ClientAddress {
  if (vercelDeployment) {
    const preferredAddress = normalizeIp(realIp);
    if (preferredAddress) return toClientAddress(preferredAddress);

    const firstForwardedAddress = normalizeIp(forwardedFor?.split(',')[0]);
    return toClientAddress(firstForwardedAddress);
  }

  return toClientAddress(normalizeIp(remoteAddress));
}
