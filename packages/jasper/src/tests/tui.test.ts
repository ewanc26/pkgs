import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { allOptions, CliUsageError, parseCli, renderHelp } from "@ewanc26/tui/cli";
import { countFlag, spec, targetFlag } from "../lib/cli.js";
import { TARGETS } from "../core/offerings.js";

describe("jasper command line", () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  it("has no clashing flags and lists every target in its help", () => {
    assert.doesNotThrow(() => allOptions(spec));
    const help = renderHelp(spec);
    for (const target of TARGETS) assert.match(help, new RegExp(target.value));
  });

  it("keeps the old sign-in spellings working", () => {
    const { values, notices } = parseCli(spec, ["--oauth-login", "--handle", "you.test"]);
    assert.equal(values.login, true);
    assert.deepEqual(notices, ["--oauth-login is now --login."]);
  });

  it("checks the target and counts", () => {
    assert.equal(targetFlag({}), "grain");
    assert.equal(targetFlag({ target: "spark" }), "spark");
    assert.throws(() => targetFlag({ target: "flickr" }), CliUsageError);
    assert.equal(countFlag({ limit: "50" }, "limit"), 50);
    assert.throws(() => countFlag({ limit: "-1" }, "limit"), CliUsageError);
    assert.equal(countFlag({}, "limit"), undefined);
  });
});
