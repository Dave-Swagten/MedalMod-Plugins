import assert from "node:assert/strict";
import { test } from "node:test";

import { planLabels, pullRequestFor } from "../scripts/lib/review.mjs";

const plan = over => planLabels({
    current: [], wanted: [], files: ["plugins/GoodPlugin/plugin.js"], testedAt: null, runCreatedAt: "2026-12-25T12:00:00Z", ...over,
});

test("a pull request is found by its commit, and only while it's open and current", () => {
    const pr = { number: 4, state: "open", head: { sha: "aaa" } };
    assert.equal(pullRequestFor([pr], "aaa"), pr);
    assert.equal(pullRequestFor([pr], "bbb"), null);
    assert.equal(pullRequestFor([{ ...pr, state: "closed" }], "aaa"), null);
    assert.equal(pullRequestFor([], "aaa"), null);
});

test("new plugin changes need testing", () => {
    assert.deepEqual(plan({ wanted: ["type: new plugin"] }), { add: ["type: new plugin", "status: needs testing"], remove: [] });
    assert.deepEqual(plan({ files: ["README.md"] }), { add: [], remove: [] });
    assert.deepEqual(plan({ current: ["status: blocked"] }), { add: [], remove: [] });
});

test("a push after testing takes the tested label away", () => {
    const tested = { current: ["status: tested"] };
    assert.deepEqual(plan({ ...tested, testedAt: "2026-12-25T11:00:00Z" }), { add: ["status: needs testing"], remove: ["status: tested"] });
    // tested while the check was still running
    assert.deepEqual(plan({ ...tested, testedAt: "2026-12-25T12:01:00Z" }), { add: [], remove: [] });
    // unknown when: not trusted
    assert.deepEqual(plan(tested).remove, ["status: tested"]);
});

test("the pull request's run can only ask for the bot's own labels", () => {
    const { add } = plan({ wanted: ["status: tested", "bug", "risk: patches"], files: ["README.md"] });
    assert.deepEqual(add, ["risk: patches"]);
});

test("labels that no longer fit go, and a check that didn't finish counts as failed", () => {
    const files = ["README.md"];
    assert.deepEqual(plan({ files, current: ["checks: failed", "bug"] }), { add: [], remove: ["checks: failed"] });
    for (const wanted of [null, undefined, "x"]) assert.deepEqual(plan({ files, wanted }).add, ["checks: failed"]);
});
