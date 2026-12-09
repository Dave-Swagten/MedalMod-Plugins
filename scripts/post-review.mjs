#!/usr/bin/env node
// Posts the review check.yml saved: updates the bot's comment on the pull request and its labels.
// Runs in review.yml with write access. Everything in the review folder came from a pull request's run, so it is
// read as data only: the PR number must be a number and labels must be ones the bot manages.
//
//   GH_TOKEN=... REPO=owner/name node scripts/post-review.mjs <review folder>
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BOT_LABELS, NEEDS_TESTING, STATUS_PREFIX, TESTED } from "./config.mjs";

const MARKER = "<!-- medalmod-store-review -->";
const dir = process.argv[2] ?? "review";
const repo = process.env.REPO;
if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("REPO must be owner/name");

const read = f => existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8").trim() : "";
const pr = read("pr.txt");
if (!/^\d{1,9}$/.test(pr)) throw new Error(`pr.txt isn't a pull request number: ${JSON.stringify(pr.slice(0, 20))}`);
const event = read("event.txt");

const api = (args, input) => {
    const extra = [];
    if (input !== undefined) {
        const file = join(tmpdir(), `review-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
        writeFileSync(file, JSON.stringify(input));
        extra.push("--input", file);
    }
    return execFileSync("gh", ["api", ...args, ...extra], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
};
const issue = `repos/${repo}/issues/${pr}`;

// ---------------------------------------------------------------------------------------------
// Labels

let wanted = { set: [], needsTesting: null };
try {
    wanted = JSON.parse(read("labels.json") || "{}");
} catch { }
const set = new Set((Array.isArray(wanted.set) ? wanted.set : []).filter(l => BOT_LABELS.includes(l)));
const needsTesting = wanted.needsTesting === NEEDS_TESTING;
// check.yml didn't get as far as writing labels: it failed before checking anything
if (!read("labels.json")) set.add("checks: failed");

const current = new Set(JSON.parse(api([issue + "/labels", "--paginate", "--slurp"])).flat().map(l => l.name));
const add = [...set].filter(l => !current.has(l));
const remove = BOT_LABELS.filter(l => current.has(l) && !set.has(l));

if (needsTesting) {
    // new commits haven't been tried: they need testing again
    if (event === "synchronize" && current.has(TESTED)) {
        remove.push(TESTED);
        current.delete(TESTED);
    }
    if (![...current].some(l => l.startsWith(STATUS_PREFIX))) add.push(NEEDS_TESTING);
}

if (add.length) api([issue + "/labels", "-X", "POST"], { labels: add });
for (const l of remove) api([`${issue}/labels/${encodeURIComponent(l)}`, "-X", "DELETE"]);
console.log(`Labels: +[${add.join(", ")}] -[${remove.join(", ")}]`);

// ---------------------------------------------------------------------------------------------
// Comment: one per pull request, updated in place

let body = read("comment.md") || `${MARKER}\n## Store check\n\nThe check didn't finish. Open the **Check** run for details.`;
if (!body.startsWith(MARKER)) body = `${MARKER}\n${body}`;
if (body.length > 60000) body = body.slice(0, 60000) + "\n\n…cut short; the full review is in the Check run's summary.";

const comments = JSON.parse(api([issue + "/comments", "--paginate", "--slurp"])).flat();
const mine = comments.find(c => c.user?.type === "Bot" && typeof c.body === "string" && c.body.startsWith(MARKER));
if (mine) api([`repos/${repo}/issues/comments/${mine.id}`, "-X", "PATCH"], { body });
else api([issue + "/comments", "-X", "POST"], { body });
console.log(mine ? `Updated comment ${mine.id}` : "Posted a comment");
