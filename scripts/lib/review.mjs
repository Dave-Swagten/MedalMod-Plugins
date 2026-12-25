// What the review bot decides, apart from post-review.mjs so it can be tested without GitHub.
import { BOT_LABELS, NEEDS_TESTING, STATUS_PREFIX, TESTED } from "../config.mjs";

/**
 * The open pull request a Check run was for, or null. GitHub leaves `workflow_run.pull_requests` empty for forks, so
 * it's looked up by branch; `pulls` is what GitHub lists for that branch. A pull request that has moved on to newer
 * commits doesn't count: those get their own run.
 */
export const pullRequestFor = (pulls, headSha) => pulls.find(p => p.state === "open" && p.head?.sha === headSha) ?? null;

/**
 * Which labels to add and remove.
 *
 * `wanted` comes from the pull request's own run, so only labels the bot manages count. Whether it needs testing is
 * decided from what GitHub says (its files, and when it was labelled), never from that run.
 *
 * @param current       labels on the pull request now
 * @param wanted        labels the check asked for, or null when it didn't finish
 * @param files         paths the pull request changes
 * @param testedAt      when "status: tested" was last added, or null
 * @param runCreatedAt  when the Check run was started, by a push or by opening the pull request
 */
export function planLabels({ current, wanted, files, testedAt, runCreatedAt }) {
    const now = new Set(current);
    const set = new Set((Array.isArray(wanted) ? wanted : ["checks: failed"]).filter(l => BOT_LABELS.includes(l)));
    const add = [...set].filter(l => !now.has(l));
    const remove = BOT_LABELS.filter(l => now.has(l) && !set.has(l));

    if (files.some(f => f.startsWith("plugins/"))) {
        // tested before this run started: the code pushed since hasn't been tried
        if (now.has(TESTED) && !(Date.parse(testedAt) >= Date.parse(runCreatedAt))) {
            remove.push(TESTED);
            now.delete(TESTED);
        }
        if (![...now].some(l => l.startsWith(STATUS_PREFIX))) add.push(NEEDS_TESTING);
    }
    return { add, remove };
}
