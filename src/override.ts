import type { Override } from './gate.ts';
import type { GitHub, IssueEvent } from './github.ts';

/** How long a label lets a pull request past its branch limits, counted from when it was added. */
export const OVERRIDE_HOURS = 24;
const HOUR = 3_600_000;

const WRITE = new Set(['admin', 'write']);

const hoursAgo = (ms: number): string => {
  const hours = Math.floor(ms / HOUR);
  return hours < 1 ? 'less than an hour ago' : hours === 1 ? 'an hour ago' : `${hours} hours ago`;
};

/**
 * Whether the label on this pull request really lets it through. It does only when a person with write access
 * added it in the last 24 hours and it is still there. A bot, an app acting for someone, a person with triage
 * access, an old label, or anything GitHub would not tell us all mean no. Never throws.
 */
export async function checkOverride(gh: GitHub, pr: number, label: string, now = Date.now()): Promise<Override> {
  const name = `the "${label}" label`;
  const wanted = label.toLowerCase();
  const no = (why: string): Override => ({ granted: false, note: why });
  const unreadable = (what: string, e: unknown): Override => no(`Could not check ${what}, so ${name} does not count: ${(e as Error).message}`);

  let labels: string[];
  try {
    labels = await gh.labels(pr);
  } catch (e) {
    return unreadable(`the labels of #${pr}`, e);
  }
  if (!labels.some((l) => l.toLowerCase() === wanted)) {
    return no(`To run it anyway, someone with write access adds ${name} and re-runs this job. It counts for ${OVERRIDE_HOURS} hours.`);
  }

  let events: IssueEvent[] | undefined;
  try {
    events = await gh.issueEvents(pr);
  } catch (e) {
    return unreadable(`who added ${name}`, e);
  }
  if (!events) return no(`#${pr} has too many events to find who added ${name}, so it does not count.`);
  const last = events.findLast((e) => (e.event === 'labeled' || e.event === 'unlabeled') && e.label?.name.toLowerCase() === wanted);
  if (last?.event !== 'labeled') return no(`GitHub does not say who added ${name}, so it does not count.`);

  const who = last.actor;
  if (!who || who.type !== 'User' || last.performed_via_github_app) {
    const by = who ? `@${who.login}` : 'an unknown account';
    return no(`The "${label}" label was added by ${by} through a bot or an app, so it does not count. A person with write access has to add it.`);
  }
  const age = now - Date.parse(last.created_at);
  if (Number.isNaN(age)) return no(`GitHub does not say when ${name} was added, so it does not count.`);
  if (age > OVERRIDE_HOURS * HOUR) {
    return no(`@${who.login} added ${name} ${hoursAgo(age)}, and it counts for ${OVERRIDE_HOURS} hours. Remove it and add it again to let this through.`);
  }

  let permission: string;
  try {
    permission = await gh.permission(who.login);
  } catch (e) {
    return unreadable(`the access of @${who.login}`, e);
  }
  if (!WRITE.has(permission)) {
    return no(`@${who.login} added ${name} but has ${permission} access, so it does not count. It needs write access.`);
  }
  return { granted: true, note: `@${who.login} added ${name} ${hoursAgo(Math.max(0, age))}.` };
}
