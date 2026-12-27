import type { Preparation } from '../contract';
import daniel from './daniel.json';
import grace from './grace.json';
import james from './james.json';
import maria from './maria.json';
import priya from './priya.json';
import robert from './robert.json';

// Real runs, for visitors when the free amount of the AI is used up. A file contains null until a run was recorded.
// The imports are static, so the files are part of the build on every host. TypeScript only sees plain strings in JSON.
export const recordings = { maria, james, priya, robert, grace, daniel } as unknown as Record<string, Preparation | null | undefined>;
