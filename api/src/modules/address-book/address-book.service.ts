import type { User } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

export const RULE_READ = 1;
export const RULE_READ_WRITE = 2;
export const RULE_FULL_CONTROL = 3;

export const RULE_TYPE_PERSONAL = 1;
export const RULE_TYPE_GROUP = 2;

export function composeGuid(gid: number, uid: number, cid: number): string {
  return `${gid}-${uid}-${cid}`;
}

export function parseGuid(guid: string): { gid: number; uid: number; cid: number } | null {
  const parts = guid.split('-');
  if (parts.length !== 2 && parts.length !== 3) return null;
  const gid = Number(parts[0]);
  const uid = Number(parts[1]);
  const cid = parts.length === 3 ? Number(parts[2]) : 0;
  if (!Number.isInteger(gid) || !Number.isInteger(uid) || !Number.isInteger(cid)) return null;
  if (gid <= 0 || uid <= 0 || cid < 0) return null;
  return { gid, uid, cid };
}

export function platformFromOs(os: string): string {
  const lower = os.toLowerCase();
  if (lower.includes('android')) return 'Android';
  if (lower.includes('windows')) return 'Windows';
  if (lower.includes('linux')) return 'Linux';
  if (lower.includes('mac')) return 'Mac OS';
  return '';
}

export async function checkGuid(
  currentUser: User,
  guid: string,
): Promise<{ gid: number; uid: number; cid: number } | null> {
  const parsed = parseGuid(guid);
  if (!parsed) return null;

  const owner = await prisma.user.findUnique({ where: { id: parsed.uid } });
  if (!owner || owner.groupId !== parsed.gid) return null;

  if (parsed.cid === 0) {
    if (currentUser.id !== parsed.uid) return null;
    return parsed;
  }

  const collection = await prisma.addressBookCollection.findUnique({
    where: { id: parsed.cid },
  });
  if (!collection || collection.userId !== parsed.uid) return null;

  return parsed;
}

export async function getUserMaxRule(
  currentUser: User,
  ownerId: number,
  cid: number,
): Promise<number> {
  if (currentUser.id === ownerId) return RULE_FULL_CONTROL;
  if (cid === 0) return 0;

  const rules = await prisma.addressBookCollectionRule.findMany({
    where: {
      collectionId: cid,
      OR: [
        { type: RULE_TYPE_PERSONAL, toId: currentUser.id },
        { type: RULE_TYPE_GROUP, toId: currentUser.groupId },
      ],
    },
  });

  let maxRule = 0;
  for (const r of rules) {
    if (r.rule > maxRule) maxRule = r.rule;
  }
  return maxRule;
}

export function toDbCollectionId(cid: number): number | null {
  return cid === 0 ? null : cid;
}

export function formatAddressBookForRustDesk(ab: {
  rowId: number;
  peerId: string;
  username: string;
  password: string;
  hostname: string;
  alias: string;
  platform: string;
  tags: unknown;
  hash: string;
  userId: number;
  forceAlwaysRelay: boolean;
  rdpPort: string;
  rdpUsername: string;
  online: boolean;
  loginName: string;
  sameServer: boolean;
  collectionId: number | null;
}) {
  return {
    row_id: ab.rowId,
    id: ab.peerId,
    username: ab.username,
    password: ab.password,
    hostname: ab.hostname,
    alias: ab.alias,
    platform: ab.platform,
    tags: Array.isArray(ab.tags) ? ab.tags : [],
    hash: ab.hash,
    user_id: ab.userId,
    forceAlwaysRelay: ab.forceAlwaysRelay,
    rdpPort: ab.rdpPort,
    rdpUsername: ab.rdpUsername,
    online: ab.online,
    loginName: ab.loginName,
    sameServer: ab.sameServer,
    collection_id: ab.collectionId ?? 0,
  };
}

export function formatTagForRustDesk(t: {
  id: number;
  name: string;
  color: bigint;
  userId: number;
  collectionId: number | null;
}) {
  return {
    id: t.id,
    name: t.name,
    color: Number(t.color),
    user_id: t.userId,
    collection_id: t.collectionId ?? 0,
  };
}
