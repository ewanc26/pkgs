#!/usr/bin/env node
import { Client } from '@atproto/lex';
import { PasswordSession } from '@atproto/lex-password-session';
import { api } from '@bsky/sdk';
import { com } from '@bsky/sdk/lexicons';
import { handleSelfUpdate } from '@ewanc26/self-update';
import dotenv from "dotenv";
import { packageVersion, runCli, standardOptions, type CliSpec, type CliValues } from "@ewanc26/tui/cli";
import { log } from "@ewanc26/tui/log";
import { confirm, isNonInteractive, select } from "@ewanc26/tui/prompt";
import { startTui, stopTui } from "@ewanc26/tui/session";
import { reportFailure, reportOutcome, reportResume } from "@ewanc26/tui/status";
import { restartArgv, selfCommand } from "./restart.js";
import fs from "fs";
import path from "path";
import { execSync } from "child_process";

dotenv.config();

export const spec: CliSpec = {
  name: "tangled-sync",
  tui: "Tangled Sync",
  tuiNote: "tangled-sync tui asks its questions on the whole screen, then closes it and syncs in plain text.",
  summary: "Mirror your GitHub repositories to Tangled",
  usage: ["[--dry-run] [--force]"],
  options: [
    standardOptions.dryRun("Clone and set remotes, but push nothing and write no records or READMEs"),
    { name: "force", type: "boolean", description: "Sync every repository, including ones already synced" },
    standardOptions.yes("Sync without asking first"),
  ],
  notes: [
    "Settings come from .env: BASE_DIR, GITHUB_USER, ATPROTO_DID, BLUESKY_PDS, BLUESKY_USERNAME and BLUESKY_PASSWORD (see SETUP.md).",
    "Run tangled-sync with no arguments in a terminal to choose what to do.",
  ],
};

let FORCE_SYNC = false;
let DRY_RUN = false;

const BASE_DIR = process.env.BASE_DIR!;
const GITHUB_USER = process.env.GITHUB_USER!;
const ATPROTO_DID = process.env.ATPROTO_DID! as `did:${string}:${string}`;
const BLUESKY_PDS = process.env.BLUESKY_PDS!;
const TANGLED_BASE_URL = `git@tangled.sh:${ATPROTO_DID}`;

let client: Client;

async function login() {
  const username = process.env.BLUESKY_USERNAME;
  const password = process.env.BLUESKY_PASSWORD;
  if (!username || !password) {
    throw new Error("Missing Bluesky credentials. Please set BLUESKY_USERNAME and BLUESKY_PASSWORD in src/.env");
  }

  try {
    const session = await PasswordSession.login({ service: BLUESKY_PDS, identifier: username, password });
    client = new Client(session, { service: api.app.service });
    log.info(`Successfully logged in to AT Proto as ${session.did}`);
    log.info(`Session handle: ${session.handle}`);
  } catch (error: any) {
    log.error("Failed to login to AT Proto:", error.message);
    throw error;
  }
}

async function getGitHubRepos(): Promise<{ clone_url: string; name: string; description?: string }[]> {
  const curl = `curl -s "https://api.github.com/users/${GITHUB_USER}/repos?per_page=200"`;
  const output = run(curl);
  const json = JSON.parse(output);
  return json
    .filter((r: any) => r.name !== GITHUB_USER)
    .map((r: any) => ({ clone_url: r.clone_url, name: r.name, description: r.description }));
}

async function ensureTangledRemoteAndPush(repoDir: string, repoName: string, cloneUrl: string, dryRun: boolean) {
  const tangledUrl = `${TANGLED_BASE_URL}/${repoName}`;
  try {
    const remotes = run("git remote", repoDir).split("\n");
    if (!remotes.includes("tangled")) {
      log.info(`Adding Tangled remote for ${repoName}`);
      run(`git remote add tangled ${tangledUrl}`, repoDir);
    }

    const originPushUrl = run("git remote get-url --push origin", repoDir);
    if (originPushUrl.includes("tangled.sh")) {
      run(`git remote set-url --push origin ${cloneUrl}`, repoDir);
      log.info(`Reset origin push URL to GitHub`);
    }

    if (dryRun) {
      log.info(`Would push main to Tangled remote ${tangledUrl}`);
    } else {
      run(`git push tangled main`, repoDir);
      log.success(`Pushed main to Tangled`);
    }
  } catch (error) {
    log.warn(`Could not push ${repoName} to Tangled. Check SSH or repo existence.`);
  }
}

const BASE32_SORTABLE = "234567abcdefghijklmnopqrstuvwxyz";

function run(cmd: string, cwd?: string): string {
  const options: import("child_process").ExecSyncOptions = {
    cwd,
    stdio: "pipe",
    shell: process.env.SHELL || "/bin/bash",
    encoding: "utf-8",
  };
  return execSync(cmd, options).toString().trim();
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function generateClockId(): number {
  return Math.floor(Math.random() * 1024);
}

function toBase32Sortable(num: bigint): string {
  if (num === 0n) return "2222222222222";
  let result = "";
  while (num > 0n) {
    result = BASE32_SORTABLE[Number(num % 32n)] + result;
    num = num / 32n;
  }
  return result.padStart(13, "2");
}

function generateTid(): string {
  const nowMicroseconds = BigInt(Date.now()) * 1000n;
  const clockId = generateClockId();
  const tidBigInt = (nowMicroseconds << 10n) | BigInt(clockId);
  return toBase32Sortable(tidBigInt);
}

type TangledRepoRecord = {
  $type: "sh.tangled.repo";
  name: string;
  knot: string;
  createdAt: string;
  spindle?: string;
  description?: string;
  website?: string;
  topics?: string[];
  source?: string;
  labels?: string[];
}

const recordCache: Record<string, string> = {};

async function ensureTangledRecord(
  client: Client,
  atprotoDid: `did:${string}:${string}`,
  githubUser: string,
  repoName: string,
  description: string | undefined,
  dryRun: boolean
): Promise<{ tid: string; existed: boolean }> {
  if (recordCache[repoName]) {
    return { tid: recordCache[repoName], existed: true };
  }

  let cursor: string | undefined = undefined;
  let tid: string | null = null;

  do {
    const res: com.atproto.repo.listRecords.$OutputBody = await client.call(com.atproto.repo.listRecords, {
      repo: atprotoDid,
      collection: "sh.tangled.repo",
      limit: 50,
      cursor,
    });

    for (const record of res.records) {
      const value = record.value as TangledRepoRecord;
      const rkey = record.uri.split("/").pop();
      if (value.name === repoName && rkey) {
        const existingTid = rkey;
        tid = existingTid;
        recordCache[repoName] = existingTid;
        log.info(`Existing record for ${repoName} (TID: ${existingTid})`,
        );
        return { tid: existingTid, existed: true };
      }
    }

    cursor = res.cursor;
  } while (!tid && cursor);

  if (!tid) {
    tid = generateTid();
    const record: TangledRepoRecord = {
      $type: "sh.tangled.repo",
      name: repoName,
      knot: "knot1.tangled.sh",
      createdAt: new Date().toISOString(),
      description: description ?? repoName,
      source: `https://github.com/${githubUser}/${repoName}`,
      labels: [],
    };

    if (dryRun) {
      log.info(`Would create ATProto record sh.tangled.repo for ${repoName} (rkey: ${tid}, repo: ${atprotoDid})`
      );
    } else {
      try {
        const result = await client.call(com.atproto.repo.putRecord, {
          repo: atprotoDid,
          collection: "sh.tangled.repo",
          rkey: tid,
          record,
        });
        log.success(`ATProto record URI: ${result.uri}`);
      } catch (error: any) {
        log.error(`Failed to create ATProto record for ${repoName}:`, error.message);
        throw error;
      }

      log.success(`Tangled record for ${repoName} (TID: ${tid})`);
    }

    recordCache[repoName] = tid;
    return { tid, existed: false };
  }

  return { tid, existed: false };
}

function updateReadme(baseDir: string, repoName: string, atprotoDid: string, dryRun: boolean) {
  const repoDir = path.join(baseDir, repoName);
  const readmeFiles = ["README.md", "README.MD", "README.txt", "README"];
  const readmeFile = readmeFiles.find((f) => fs.existsSync(path.join(repoDir, f)));
  if (!readmeFile) return;
  const readmePath = path.join(repoDir, readmeFile);
  const content = fs.readFileSync(readmePath, "utf-8");
  if (!/tangled\.org/i.test(content)) {
    if (dryRun) {
      log.info(`Would append Tangled mirror note to ${readmeFile} and push for ${repoName}`);
    } else {
      fs.appendFileSync(
        readmePath,
        `
Mirrored on Tangled: https://tangled.org/${atprotoDid}/${repoName}
`
      );
      run(`git add ${readmeFile}`, repoDir);
      run(`git commit -m "Add Tangled mirror reference to README"`, repoDir);
      run(`git push origin main`, repoDir);
      log.success(`Updated for ${repoName}`);
    }
  }
}

async function main({ values }: { values: CliValues }) {
  FORCE_SYNC = values.force === true;
  DRY_RUN = values["dry-run"] === true;

  // Nothing chosen and a person at the terminal: ask.
  if (!FORCE_SYNC && !DRY_RUN && !values.yes && !isNonInteractive()) {
    await startTui();
    const choice = await select("Tangled Sync: what would you like to do?", [
      { value: "preview", label: "Preview", hint: "No pushes, records or README commits; still clones and sets remotes" },
      { value: "sync", label: "Sync new repositories", hint: "Pushes, writes records and READMEs" },
      { value: "force", label: "Sync every repository", hint: "Including ones already synced" },
    ]);
    DRY_RUN = choice === "preview";
    FORCE_SYNC = choice === "force";
    if (!DRY_RUN) {
      const question = `Push to Tangled and commit README notes for ${GITHUB_USER}'s repositories?`;
      if (!(await confirm(question, false, "--yes"))) return log.info("Nothing was synced.");
    }
  }
  // The interface only asks the questions. git runs synchronously, so it has to
  // run with the terminal restored or Ctrl+C could not interrupt it.
  await stopTui();

  // If the terminal restarts mid-sync, this brings the same sync back. Repos
  // already synced are skipped on a rerun, so it picks up where it stopped.
  if (!DRY_RUN) {
    const given = process.argv.slice(2);
    const flags = FORCE_SYNC && !given.includes("--force") ? [...given, "--force"] : given;
    reportResume(restartArgv(flags, selfCommand(process.argv[1], process.execPath)));
  }

  log.section("Tangled Sync");
  if (FORCE_SYNC) {
    log.info("Force sync enabled - will process all repos");
  }
  if (DRY_RUN) {
    log.info("Dry run enabled - no pushes, records, or README writes will be made");
  }
  log.keyValue("Base directory", BASE_DIR);
  log.keyValue("GitHub user", GITHUB_USER);
  log.keyValue("ATProto DID", ATPROTO_DID);
  log.keyValue("PDS", BLUESKY_PDS);

  await login();

  ensureDir(BASE_DIR);

  log.info(`Fetching repositories for ${GITHUB_USER}...`);
  const repos = await getGitHubRepos();
  log.info(`Found ${repos.length} repositories`);

  let reposToProcess = repos;
  let skippedRepos: typeof repos = [];

  if (!FORCE_SYNC) {
    log.info(`Fetching existing Tangled records...`);
    let cursor: string | undefined = undefined;
    const existingRepos = new Set<string>();

    do {
      const res: com.atproto.repo.listRecords.$OutputBody = await client.call(com.atproto.repo.listRecords, {
        repo: ATPROTO_DID,
        collection: "sh.tangled.repo",
        limit: 100,
        cursor,
      });

      for (const record of res.records) {
        const value = record.value as TangledRepoRecord;
        if (value.name) {
          existingRepos.add(value.name);
          recordCache[value.name] = record.uri.split("/").pop()!;
        }
      }

      cursor = res.cursor;
    } while (cursor);

    log.info(`Found ${existingRepos.size} existing Tangled records`);

    reposToProcess = repos.filter(r => !existingRepos.has(r.name));
    skippedRepos = repos.filter(r => existingRepos.has(r.name));

    log.info(`${reposToProcess.length} new repos to sync`);
    log.info(`${skippedRepos.length} repos already synced (skipping)`);

    if (skippedRepos.length > 0) {
      log.info("The following repos already have AT Proto records:");
      skippedRepos.forEach(r => log.raw(`  - ${r.name}`));
    }
  } else {
    log.info(`Processing all ${repos.length} repos (force sync mode)`);
  }

  let syncedCount = 0;
  let errorCount = 0;

  for (const { clone_url, name: repoName, description } of reposToProcess) {
    log.info(`Processing ${repoName} (${syncedCount + 1}/${reposToProcess.length})`);
    const repoDir = path.join(BASE_DIR, repoName);

    try {
      if (!fs.existsSync(repoDir)) {
        run(`git clone ${clone_url} ${repoDir}`);
        log.info(`Cloned ${repoName}`);
      } else {
        log.info(`${repoName} already cloned`);
      }

      await ensureTangledRemoteAndPush(repoDir, repoName, clone_url, DRY_RUN);
      updateReadme(BASE_DIR, repoName, ATPROTO_DID, DRY_RUN);
      const result = await ensureTangledRecord(client, ATPROTO_DID, GITHUB_USER, repoName, description, DRY_RUN);

      if (!result.existed) {
        syncedCount++;
      }
    } catch (error: any) {
      log.error(`Failed to sync ${repoName}: ${error.message}`);
      errorCount++;
    }
  }

  log.section("Sync finished");
  log.keyValue("New repos synced", syncedCount);
  if (!FORCE_SYNC) log.keyValue("Repos skipped", skippedRepos.length);
  if (errorCount > 0) log.keyValue("Errors", errorCount);
  if (errorCount > 0) process.exitCode = 1;
  if (errorCount > 0) reportFailure(`${errorCount} repo(s) failed`);
  else reportOutcome(DRY_RUN ? `Preview: ${reposToProcess.length} repo(s)` : `Synced ${syncedCount} repo(s)`);
}

const updateExit = await handleSelfUpdate({ packageName: '@ewanc26/tangled-sync', from: import.meta.url });
if (updateExit !== null) process.exit(updateExit);
await runCli({ ...spec, version: packageVersion(import.meta.url) }, main);
