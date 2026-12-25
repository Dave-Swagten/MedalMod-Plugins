#!/usr/bin/env node
// Posts the review check.yml saved: updates the bot's comment on the pull request and its labels.
// Runs in review.yml with write access. Everything in the review folder came from a pull request's run, so it is
// read as data only. Which pull request it's for comes from GitHub, not from that folder: otherwise one pull request
// could have the bot comment on another.
//
//   GH_TOKEN=... REPO=owner/name HEAD_OWNER=... HEAD_BRANCH=... HEAD_SHA=... RUN_CREATED_AT=... \
//       node scripts/post-review.mjs <review folder>
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TESTED } from "./config.mjs";
import { planLabels, pullRequestFor } from "./lib/review.mjs";

const MARKER = "<!-- medalmod-store-review -->";
const dir = process.argv[2] ?? "review";
const { REPO: repo, HEAD_OWNER, HEAD_BRANCH, HEAD_SHA, RUN_CREATED_AT } = process.env;
if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("REPO must be owner/name");
if (!HEAD_SHA || !RUN_CREATED_AT) throw new Error("HEAD_SHA and RUN_CREATED_AT must be set");

const read = f => existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8").trim() : "";

const api = (args, input) => {
    const extra = [];
    if (input !== undefined) {
        const file = join(tmpdir(), `review-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
        writeFileSync(file, JSON.stringify(input));
        extra.push("--input", file);
    }
    return execFileSync("gh", ["api", ...args, ...extra], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
};
const list = path => JSON.parse(api([path, "--paginate", "--slurp"])).flat();

const head = encodeURIComponent(`${HEAD_OWNER}:${HEAD_BRANCH}`);
const pull = HEAD_OWNER && HEAD_BRANCH ? pullRequestFor(list(`repos/${repo}/pulls?state=open&head=${head}`), HEAD_SHA) : null;
if (!pull) {
    console.log("No open pull request is at this run's commit (closed, or newer commits were pushed); nothing to post");
    process.exit(0);
}
const issue = `repos/${repo}/issues/${pull.number}`;

// ---------------------------------------------------------------------------------------------
// Labels

let wanted = null; // stays null when check.yml didn't get as far as writing labels
try {
    wanted = JSON.parse(read("labels.json"))?.set;
} catch { }

const { add, remove } = planLabels({
    current: list(issue + "/labels").map(l => l.name),
    wanted,
    files: list(`repos/${repo}/pulls/${pull.number}/files`).flatMap(f => [f.filename, f.previous_filename].filter(Boolean)),
    testedAt: list(issue + "/events").filter(e => e.event === "labeled" && e.label?.name === TESTED).at(-1)?.created_at ?? null,
    runCreatedAt: RUN_CREATED_AT,
});

if (add.length) api([issue + "/labels", "-X", "POST"], { labels: add });
for (const l of remove) api([`${issue}/labels/${encodeURIComponent(l)}`, "-X", "DELETE"]);
console.log(`Labels: +[${add.join(", ")}] -[${remove.join(", ")}]`);

// ---------------------------------------------------------------------------------------------
// Comment: one per pull request, updated in place

let body = read("comment.md") || `${MARKER}\n## Store check\n\nThe check didn't finish. Open the **Check** run for details.`;
if (!body.startsWith(MARKER)) body = `${MARKER}\n${body}`;
if (body.length > 60000) body = body.slice(0, 60000) + "\n\n…cut short; the full review is in the Check run's summary.";

const comments = list(issue + "/comments");
const mine = comments.find(c => c.user?.type === "Bot" && typeof c.body === "string" && c.body.startsWith(MARKER));
if (mine) api([`repos/${repo}/issues/comments/${mine.id}`, "-X", "PATCH"], { body });
else api([issue + "/comments", "-X", "POST"], { body });
console.log(mine ? `Updated comment ${mine.id}` : "Posted a comment");
