/**
 * Jasper's command line: flags, help and checks, the same as every croft.click
 * CLI (`@ewanc26/tui/cli`); only the options differ.
 */
import { CliUsageError, standardOptions, type CliSpec, type CliValues } from "@ewanc26/tui/cli";
import { TARGETS } from "../core/offerings.js";
import type { Target } from "../core/types.js";

/** "a, b or c" for a list of names. */
function listOr(names: string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

const DAILY = "Daily limit";

export const spec: CliSpec = {
  name: "jasper",
  summary: `Import Instagram photos to ${listOr(TARGETS.map((t) => t.label))}`,
  usage: ["-i <export.zip|dir> [--target <platform>] [options]", "--resume [--session <n>]"],
  options: [
    standardOptions.input("Instagram export, a ZIP or extracted folder"),
    {
      name: "target", short: "t", type: "string", value: "platform",
      description: `Where to import to: ${listOr(TARGETS.map((t) => t.value))} (default grain)`,
    },
    standardOptions.dryRun("Show what would be imported without posting"),
    standardOptions.yes("Import without asking first"),
    { name: "limit", type: "string", value: "n", description: "Import at most n posts" },
    { name: "reverse", type: "boolean", description: "Newest posts first (default oldest first)" },
    { name: "alt", type: "string", value: "text", description: "Alt text for every photo (default: the caption)" },
    { name: "fix-captions", type: "boolean", description: "Add captions missing from Spark posts already imported (needs -i)" },
    { name: "daily-limit", type: "string", value: "n", group: DAILY, description: "Most posts to import a day (default 100)" },
    { name: "resume", type: "boolean", group: DAILY, description: "Carry on an import that stopped" },
    { name: "session", type: "string", value: "n", group: DAILY, description: "Which import to resume when several are pending (see --list-imports)" },
    { name: "list-imports", type: "boolean", group: DAILY, description: "List imports that are still pending" },
    { name: "clear-imports", type: "boolean", group: DAILY, description: "Forget every pending import" },
  ],
  signIn: true,
  examples: [
    { note: "Import a ZIP to Grain", command: "jasper -i instagram-export.zip" },
    { note: "Import to Spark", command: "jasper -i instagram-export.zip --target spark" },
    { note: "Import to Bluesky (supported, not recommended)", command: "jasper -i instagram-export.zip --target bluesky" },
    { note: "Preview the first 50 posts", command: "jasper -i instagram-export.zip --limit 50 --dry-run" },
    { note: "Sign in once (opens your browser)", command: "jasper --login --handle you.bsky.social" },
    { note: "Add captions older versions left off Spark posts", command: "jasper -i instagram-export.zip --fix-captions" },
    { note: "Carry on tomorrow", command: "jasper --resume" },
  ],
  notes: [
    `Platforms: ${TARGETS.map((t) => `${t.value} (${t.hint})`).join("; ")}.`,
    "Privacy: https://github.com/ewanc26/pkgs/tree/main/packages/jasper/PRIVACY.md",
    "Run jasper with no arguments in a terminal to be asked for everything.",
  ],
};

/** A whole positive number from a flag, or undefined when it wasn't given. */
export function countFlag(values: CliValues, name: string): number | undefined {
  const given = values[name];
  if (typeof given !== "string") return undefined;
  const n = Number(given);
  if (!Number.isInteger(n) || n <= 0) throw new CliUsageError(`--${name} must be a positive whole number.`);
  return n;
}

export function targetFlag(values: CliValues): Target {
  const given = typeof values.target === "string" ? values.target : "grain";
  if (!TARGETS.some((t) => t.value === given)) {
    throw new CliUsageError(`Unknown target "${given}". Choose ${listOr(TARGETS.map((t) => t.value))}.`);
  }
  return given as Target;
}
