/**
 * Unit tests for Spotify parsing and record conversion
 * 
 * Tests cover:
 * - JSON parsing (single file and directories)
 * - Record filtering
 * - Spotify record conversion
 * - Track metadata extraction
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  parseSpotifyJson,
  convertSpotifyToPlayRecord,
} from '../lib/spotify.js';
import type { Config } from '../types.js';

const mockConfig: Config = {
  RECORD_TYPE: 'fm.teal.feed.play',
  MIN_RECORDS_FOR_SCALING: 20,
  BASE_BATCH_SIZE: 200,
  MAX_BATCH_SIZE: 200,
  SCALING_FACTOR: 1.5,
  DEFAULT_BATCH_SIZE: 100,
  DEFAULT_BATCH_DELAY: 2000,
  MIN_BATCH_DELAY: 1000,
  RECORDS_PER_DAY_LIMIT: 10000,
  SAFETY_MARGIN: 0.75,
  AGGRESSIVE_SAFETY_MARGIN: 0.85,
  SLINGSHOT_RESOLVER: 'https://slingshot.microcosm.blue',
};

// Helper function to create a valid Spotify record
function createSpotifyRecord(overrides: any = {}) {
  return {
    ts: '2021-06-15T20:00:00Z',
    platform: 'web',
    ms_played: 180000,
    conn_country: 'US',
    master_metadata_track_name: 'Track',
    master_metadata_album_artist_name: 'Artist',
    master_metadata_album_album_name: null,
    spotify_track_uri: null,
    episode_name: null,
    episode_show_name: null,
    spotify_episode_uri: null,
    reason_start: 'uriopen' as const,
    reason_end: 'endplay' as const,
    shuffle: false,
    skipped: false,
    offline: false,
    offline_timestamp: null,
    incognito_mode: false,
    ...overrides,
  };
}

describe('Spotify JSON Parsing', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spotify-test-'));
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('should parse single Spotify JSON file', () => {
    const spotifyData = [
      createSpotifyRecord({
        master_metadata_track_name: 'Track One',
        master_metadata_album_artist_name: 'Artist One',
        master_metadata_album_album_name: 'Album One',
        spotify_track_uri: 'spotify:track:123',
      }),
    ];

    const filePath = path.join(tempDir, 'Streaming_History_Audio_0.json');
    fs.writeFileSync(filePath, JSON.stringify(spotifyData));

    const records = parseSpotifyJson(filePath);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].master_metadata_track_name, 'Track One');
    assert.strictEqual(
      records[0].master_metadata_album_artist_name,
      'Artist One'
    );
  });

  it('should parse directory with multiple Spotify JSON files', () => {
    const spotifyData1 = [
      createSpotifyRecord({
        master_metadata_track_name: 'Track One',
        master_metadata_album_artist_name: 'Artist One',
        master_metadata_album_album_name: 'Album One',
        spotify_track_uri: 'spotify:track:123',
      }),
    ];

    const spotifyData2 = [
      createSpotifyRecord({
        ts: '2021-06-14T20:00:00Z',
        platform: 'mobile',
        ms_played: 200000,
        master_metadata_track_name: 'Track Two',
        master_metadata_album_artist_name: 'Artist Two',
        master_metadata_album_album_name: 'Album Two',
        spotify_track_uri: 'spotify:track:456',
      }),
    ];

    fs.writeFileSync(
      path.join(tempDir, 'Streaming_History_Audio_0.json'),
      JSON.stringify(spotifyData1)
    );
    fs.writeFileSync(
      path.join(tempDir, 'Streaming_History_Audio_1.json'),
      JSON.stringify(spotifyData2)
    );

    const records = parseSpotifyJson(tempDir);
    assert.strictEqual(records.length, 2);
    assert.strictEqual(records[0].master_metadata_track_name, 'Track One');
    assert.strictEqual(records[1].master_metadata_track_name, 'Track Two');
  });

  it('should filter out non-music records (podcasts, audiobooks)', () => {
    const spotifyData = [
      createSpotifyRecord({
        master_metadata_track_name: 'Music Track',
        master_metadata_album_artist_name: 'Artist',
        master_metadata_album_album_name: 'Album',
        spotify_track_uri: 'spotify:track:123',
      }),
      createSpotifyRecord({
        ts: '2021-06-15T19:00:00Z',
        master_metadata_track_name: null,
        master_metadata_album_artist_name: null,
        episode_name: 'Podcast Episode',
        episode_show_name: 'Podcast Show',
        spotify_episode_uri: 'spotify:episode:123',
      }),
    ];

    const filePath = path.join(tempDir, 'Streaming_History_Audio_0.json');
    fs.writeFileSync(filePath, JSON.stringify(spotifyData));

    const records = parseSpotifyJson(filePath);
    assert.strictEqual(
      records.length,
      1,
      'Should filter out podcast/audiobook records'
    );
    assert.strictEqual(records[0].master_metadata_track_name, 'Music Track');
  });

  it('should skip plays Spotify does not count as streams', () => {
    const spotifyData = [
      createSpotifyRecord({ master_metadata_track_name: 'Streamed', ms_played: 30000 }),
      createSpotifyRecord({ master_metadata_track_name: 'Skipped', ms_played: 29999 }),
      createSpotifyRecord({ master_metadata_track_name: 'Private', incognito_mode: true }),
    ];

    const filePath = path.join(tempDir, 'Streaming_History_Audio_0.json');
    fs.writeFileSync(filePath, JSON.stringify(spotifyData));

    const records = parseSpotifyJson(filePath);
    assert.deepStrictEqual(
      records.map((r) => r.master_metadata_track_name),
      ['Streamed']
    );
  });

  it('should handle empty files', () => {
    const filePath = path.join(tempDir, 'Streaming_History_Audio_0.json');
    fs.writeFileSync(filePath, JSON.stringify([]));

    const records = parseSpotifyJson(filePath);
    assert.strictEqual(records.length, 0);
  });

  it('should ignore non-streaming history files', () => {
    const filePath1 = path.join(tempDir, 'Streaming_History_Audio_0.json');
    const filePath2 = path.join(tempDir, 'other_file.json');

    fs.writeFileSync(
      filePath1,
      JSON.stringify([
        createSpotifyRecord({
          master_metadata_track_name: 'Track',
          master_metadata_album_artist_name: 'Artist',
          spotify_track_uri: 'spotify:track:123',
        }),
      ])
    );
    fs.writeFileSync(filePath2, JSON.stringify([]));

    const records = parseSpotifyJson(tempDir);
    assert.strictEqual(records.length, 1);
  });
});

describe('Spotify Record Conversion', () => {
  it('should convert Spotify record to PlayRecord', () => {
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: 'Test Track',
      master_metadata_album_artist_name: 'Test Artist',
      master_metadata_album_album_name: 'Test Album',
      spotify_track_uri: 'spotify:track:7qiZfU4dY1lsylvNFutmtK',
    });

    const playRecord = convertSpotifyToPlayRecord(spotifyRecord, mockConfig);
    assert.ok(playRecord);

    assert.strictEqual(playRecord.trackName, 'Test Track');
    assert.strictEqual(playRecord.artists?.[0].artistName, 'Test Artist');
    assert.strictEqual(playRecord.releaseName, 'Test Album');
    // ts is when the play ended; the 180 s it played puts the start three minutes earlier.
    assert.strictEqual(playRecord.playedTime, '2021-06-15T19:57:00.000Z');
    assert.strictEqual(playRecord.musicServiceUri, 'https://open.spotify.com/');
    assert.match(playRecord.originUri ?? '', /spotify.com/);
    assert.match(playRecord.originUri ?? '', /7qiZfU4dY1lsylvNFutmtK/);
  });

  it('should generate Spotify origin URL from track URI', () => {
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: 'Track',
      master_metadata_album_artist_name: 'Artist',
      spotify_track_uri: 'spotify:track:abc123xyz',
    });

    const playRecord = convertSpotifyToPlayRecord(spotifyRecord, mockConfig);
    assert.ok(playRecord);

    assert.strictEqual(
      playRecord.originUri,
      'https://open.spotify.com/track/abc123xyz'
    );
  });

  it('should handle records without track URI', () => {
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: 'Track',
      master_metadata_album_artist_name: 'Artist',
      spotify_track_uri: null,
    });

    const playRecord = convertSpotifyToPlayRecord(spotifyRecord, mockConfig);
    assert.ok(playRecord);

    assert.strictEqual(playRecord.trackName, 'Track');
    assert.strictEqual(playRecord.originUri, undefined);
  });

  it('should handle missing album name', () => {
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: 'Track',
      master_metadata_album_artist_name: 'Artist',
      master_metadata_album_album_name: null,
      spotify_track_uri: 'spotify:track:123',
    });

    const playRecord = convertSpotifyToPlayRecord(spotifyRecord, mockConfig);
    assert.ok(playRecord);

    assert.strictEqual(playRecord.trackName, 'Track');
    assert.ok(!playRecord.releaseName);
  });

  it('should skip a play with no track name', () => {
    // Podcast episodes and local files land here. trackName is the lexicon's
    // one required field, so the play is dropped rather than published as
    // "Unknown Track".
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: null,
      master_metadata_album_artist_name: 'Artist',
      spotify_track_uri: 'spotify:track:123',
    });

    assert.strictEqual(convertSpotifyToPlayRecord(spotifyRecord, mockConfig), null);
  });

  it('should set correct record type', () => {
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: 'Track',
      master_metadata_album_artist_name: 'Artist',
      spotify_track_uri: 'spotify:track:123',
    });

    const playRecord = convertSpotifyToPlayRecord(spotifyRecord, mockConfig);
    assert.ok(playRecord);

    assert.strictEqual(playRecord.$type, mockConfig.RECORD_TYPE);
  });

  it('should set submission client agent', () => {
    const spotifyRecord = createSpotifyRecord({
      master_metadata_track_name: 'Track',
      master_metadata_album_artist_name: 'Artist',
      spotify_track_uri: 'spotify:track:123',
    });

    const playRecord = convertSpotifyToPlayRecord(spotifyRecord, mockConfig);
    assert.ok(playRecord);

    assert.ok(playRecord.submissionClientAgent);
    assert.match(playRecord.submissionClientAgent, /malachite/i);
  });
});
