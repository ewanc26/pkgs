/**
 * App-password credentials saved by versions of Malachite before browser
 * sign-in. They are no longer read; this only lets users find and delete them
 * (`--clear-credentials`).
 */

import fs from 'fs';
import path from 'path';
import { getMalachiteStateDir } from './platform.js';

interface StoredCredentials {
  handle: string;
  createdAt: string;
  lastUsedAt: string;
}

function getCredentialsPath(): string {
  return path.join(getMalachiteStateDir(), 'credentials.json');
}

/** Whether an old saved app password is still on disk. */
export function hasStoredCredentials(): boolean {
  return fs.existsSync(getCredentialsPath());
}

/** Delete the old saved app password. */
export function clearCredentials(): void {
  const credentialsPath = getCredentialsPath();
  if (fs.existsSync(credentialsPath)) {
    fs.unlinkSync(credentialsPath);
  }
}

/** Who the old saved app password was for, without decrypting it. */
export function getCredentialsInfo(): { handle: string; createdAt: string; lastUsedAt: string } | null {
  try {
    const credentials = JSON.parse(fs.readFileSync(getCredentialsPath(), 'utf-8')) as StoredCredentials;
    return {
      handle: credentials.handle,
      createdAt: credentials.createdAt,
      lastUsedAt: credentials.lastUsedAt,
    };
  } catch {
    return null;
  }
}
