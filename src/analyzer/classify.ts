// Which work is routine (simple, repetitive) and so a candidate for a lighter model.

import { ctxOf } from './util';
import type { Usage } from '../types';
const ROUTINE_SKILLS = ['create-commit', 'create-pull-request', 'sync-docs', 'build-release', 'commit', 'commit-push-pr'];
// Fallback for work without a recognised skill: a short session that barely grows is "simple, repetitive" work.
const SIMPLE_MAX_TURNS = 8;          // main-session replies
const SIMPLE_MAX_GROWTH = 30000;     // tokens the conversation may grow beyond its first reply
/** True for a short, small, helper-free session (a quick question, a small fix). Skills decide when a skill is attributed. */
function isSimpleSession(F: { reqs: { side: boolean; usage: Usage; }[]; compacts: any[]; }) {
  const main = [];
  for (const r of F.reqs) { if (r.side) return false; main.push(ctxOf(r.usage)); }
  return main.length > 0 && main.length <= SIMPLE_MAX_TURNS && !F.compacts.length && Math.max(...main) - main[0] <= SIMPLE_MAX_GROWTH;
}

export { ROUTINE_SKILLS, isSimpleSession };
