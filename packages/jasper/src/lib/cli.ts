/**
 * CLI argument parsing and command routing
 */
import { parseArgs } from "node:util";
import chalk from "chalk";
import { VERSION } from "../core/version.js";
import type { CommandLineArgs, ImportOptions } from "../core/types.js";
import { LogLevel } from "../utils/logger.js";

export const HELP_TEXT = `
${chalk.bold("Jasper")} — Instagram → AT Protocol Importer
${chalk.gray("Convert your Instagram photos to posts on Grain or Spark")}

${chalk.bold("USAGE")}
  jasper [OPTIONS]

${chalk.bold("OPTIONS")}
  -i, --input <path>      Path to Instagram export ZIP or directory
  --target <platform>     Target platform: grain or spark (default: grain)
  --dry-run               Preview posts without importing
  --limit <N>             Import at most N posts
  --reverse               Process newest posts first (default: oldest first)
  --alt <text>            Override alt text for all photos (default: use captions)
  -v, --verbose           Enable debug logging
  -q, --quiet             Suppress non-essential output
  -y, --yes               Skip confirmation prompts
  --non-interactive       Fail fast instead of prompting (auto-detected in
                          CI, or when stdin isn't a TTY)
  --no-tui                Plain text output instead of the terminal interface

${chalk.bold("DAILY LIMIT OPTIONS")}
  --daily-limit <N>       Maximum posts to import per day (default: 100)
  --resume                Resume previous import session
  --session <n>           Which pending session to resume, when --resume
                          matches multiple (see --list-imports)
  --list-imports          List pending import sessions
  --clear-imports         Clear all saved import state

${chalk.bold("AUTH OPTIONS")}
  --oauth-login           Sign in through your browser (OAuth)
  --logout [handle|DID]   Sign out (forgets the saved sign-in)
  --list-sessions         List signed-in accounts
  --handle <handle>       Account to use or sign in as. Only needed when
                          several accounts are signed in

${chalk.bold("EXAMPLES")}
  ${chalk.gray("# Interactive mode")}
  jasper

  ${chalk.gray("# Import from ZIP to Grain (default)")}
  jasper -i instagram-export.zip

  ${chalk.gray("# Import from ZIP to Spark")}
  jasper -i instagram-export.zip --target spark

  ${chalk.gray("# Preview without importing")}
  jasper -i instagram-export.zip --dry-run

  ${chalk.gray("# Import first 50 posts, skip confirmation")}
  jasper -i instagram-export.zip --limit 50 -y

  ${chalk.gray("# Import with daily limit for large exports")}
  jasper -i large-export.zip --daily-limit 50

  ${chalk.gray("# Resume previous import")}
  jasper --resume

  ${chalk.gray("# Sign in (opens your browser; later runs reuse it)")}
  jasper --oauth-login --handle your.handle

  ${chalk.gray("# CI / LLM-safe: never prompts, fails fast on missing input")}
  ${chalk.gray("# (sign in once beforehand with --oauth-login)")}
  jasper -i export.zip --handle your.handle -y --non-interactive

${chalk.bold("MORE INFO")}
  ${chalk.gray("Privacy:")} https://github.com/ewanc26/pkgs/tree/main/packages/jasper/PRIVACY.md
  ${chalk.gray("Issues:")} https://github.com/ewanc26/pkgs/issues
`;

/**
 * Parse CLI arguments
 */
export function parseCliArgs(argv: string[]): CommandLineArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      help: { type: "boolean", short: "h" },
      input: { type: "string", short: "i" },
      target: { type: "string" },
      "dry-run": { type: "boolean" },
      limit: { type: "string" },
      reverse: { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      verbose: { type: "boolean", short: "v" },
      quiet: { type: "boolean", short: "q" },
      alt: { type: "string" },
      "oauth-login": { type: "boolean" },
      logout: { type: "string" },
      "list-sessions": { type: "boolean" },
      handle: { type: "string" },
      password: { type: "string" },
      "daily-limit": { type: "string" },
      resume: { type: "boolean" },
      "list-imports": { type: "boolean" },
      "clear-imports": { type: "boolean" },
      session: { type: "string" },
      "non-interactive": { type: "boolean" },
      "no-tui": { type: "boolean" },
    },
    strict: false,
  }) as { values: Record<string, string | boolean | undefined> };

  return {
    help: values.help as boolean | undefined,
    input: values.input as string | undefined,
    target: values.target as string | undefined as
      | "grain"
      | "spark"
      | undefined,
    dryRun: values["dry-run"] as boolean | undefined,
    limit: values.limit ? parseInt(values.limit as string, 10) : undefined,
    reverse: values.reverse as boolean | undefined,
    yes: values.yes as boolean | undefined,
    verbose: values.verbose as boolean | undefined,
    quiet: values.quiet as boolean | undefined,
    alt: values.alt as string | undefined,
    oauthLogin: values["oauth-login"] as boolean | undefined,
    logout: values.logout as string | undefined,
    listSessions: values["list-sessions"] as boolean | undefined,
    handle: values.handle as string | undefined,
    // App passwords are no longer supported; kept so the CLI can say so.
    password: values.password as string | undefined,
    dailyLimit: values["daily-limit"]
      ? parseInt(values["daily-limit"] as string, 10)
      : undefined,
    resume: values.resume as boolean | undefined,
    listImports: values["list-imports"] as boolean | undefined,
    clearImports: values["clear-imports"] as boolean | undefined,
    session: values.session ? parseInt(values.session as string, 10) : undefined,
    nonInteractive: values["non-interactive"] as boolean | undefined,
  };
}

/**
 * Convert CLI args to ImportOptions
 */
export function argsToImportOptions(args: CommandLineArgs): ImportOptions {
  return {
    input: args.input || "",
    dryRun: args.dryRun || false,
    limit: args.limit,
    reverse: args.reverse || false,
    yes: args.yes || false,
    verbose: args.verbose || false,
    quiet: args.quiet || false,
    alt: args.alt,
    target: args.target || "grain",
  };
}

/**
 * Get log level from CLI args
 */
export function getLogLevelFromArgs(args: CommandLineArgs): LogLevel {
  if (args.quiet) return LogLevel.WARN;
  if (args.verbose) return LogLevel.DEBUG;
  return LogLevel.INFO;
}

/**
 * Print help text
 */
export function printHelp(): void {
  console.log(HELP_TEXT);
}

/**
 * Print version
 */
export function printVersion(): void {
  console.log(`Jasper v${VERSION}`);
}

/**
 * Validate import options
 */
export function validateImportOptions(options: ImportOptions): string | null {
  if (!options.input) {
    return "Input path required. Use -i <path> or --input <path>";
  }
  return null;
}
