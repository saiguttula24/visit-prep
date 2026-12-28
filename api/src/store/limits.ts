import { createHmac, randomBytes } from 'node:crypto';
import type { Store } from './store';

export const PREPARATIONS_PER_DAY = 5;
/** Nobody approves this much by hand. The limit keeps a script from filling up the database. */
const SAVES_PER_DAY = 100;
/** Cloudflare gives 10,000 free units a day to the whole account. A preparation uses about 55, so this is enough for 35 and leaves most to other projects. */
const UNITS_PER_DAY = 2000;
/** Cloudflare refuses when the account has no units left. After an hour it is worth another try, because the account can get a new plan at any time. */
const PAUSE = 60 * 60 * 1000;

export interface Limits {
  /** How many preparations this visitor can still start today */
  getLeft(address: string): Promise<number>;
  /** Counts a preparation. Returns how many are left after it, or undefined if there was none left. */
  takePreparation(address: string): Promise<number | undefined>;
  /** For a run that failed, which is not the visitor's fault */
  giveBack(address: string): Promise<void>;
  /** Whether this visitor may save another note today */
  takeSave(address: string): Promise<boolean>;
  /** Whether all visitors together have used the share of this project for today */
  isUsedUp(): Promise<boolean>;
  addUnits(units: number): Promise<void>;
  /** Cloudflare says that the account has no units left, so nobody has to try again for an hour. */
  setUsedUp(): Promise<void>;
}

function getUnitsPerDay(): number {
  const wanted = process.env.AI_UNITS_PER_DAY?.trim();
  return wanted && Number(wanted) >= 0 ? Number(wanted) : UNITS_PER_DAY;
}

/** The day ends at midnight UTC, when Cloudflare's free amount starts again. */
export function createLimits(store: Store, now: () => Date = () => new Date()): Limits {
  // Addresses are only stored scrambled with a secret that is not in the database. All servers of this project share it.
  const secret = process.env.CLOUDFLARE_API_TOKEN || process.env.MONGODB_URI || randomBytes(32).toString('hex');

  const getDay = () => now().toISOString().slice(0, 10);
  const getMidnight = () => {
    const midnight = now();
    midnight.setUTCHours(24, 0, 0, 0);
    return midnight;
  };
  const getKey = (what: string, address: string) => `${what} ${createHmac('sha256', secret).update(`${getDay()} ${address}`).digest('hex')}`;
  const getUnitsKey = () => `ai units ${getDay()}`;
  const REFUSED = 'refused by Cloudflare';

  async function take(key: string, limit: number): Promise<number | undefined> {
    const count = await store.add(key, 1, getMidnight());
    if (count <= limit) return limit - count;
    await store.add(key, -1, getMidnight());
    return undefined;
  }

  return {
    getLeft: async (address) => Math.max(PREPARATIONS_PER_DAY - (await store.read(getKey('preparations', address))), 0),
    takePreparation: (address) => take(getKey('preparations', address), PREPARATIONS_PER_DAY),
    giveBack: async (address) => void (await store.add(getKey('preparations', address), -1, getMidnight())),
    takeSave: async (address) => (await take(getKey('saves', address), SAVES_PER_DAY)) !== undefined,
    async isUsedUp() {
      const [units, refused] = await Promise.all([store.read(getUnitsKey()), store.read(REFUSED)]);
      return units >= getUnitsPerDay() || refused > 0;
    },
    addUnits: async (units) => void (units > 0 && (await store.add(getUnitsKey(), units, getMidnight()))),
    setUsedUp: async () => void (await store.add(REFUSED, 1, new Date(now().getTime() + PAUSE))),
  };
}
