import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { convertSpotifyToPlayRecord, spotifyPlayStart } from "../spotify.js";
import type { SpotifyRecord } from "../types.js";

const AGENT = "malachite-test/0";

const spotify = (over: Partial<SpotifyRecord> = {}): SpotifyRecord => ({
  ts: "2021-06-15T20:00:00Z",
  platform: "web",
  ms_played: 180000,
  conn_country: "GB",
  master_metadata_track_name: "Test Track",
  master_metadata_album_artist_name: "Test Artist",
  master_metadata_album_album_name: "Test Album",
  spotify_track_uri: "spotify:track:7qiZfU4dY1lsylvNFutmtK",
  ...over,
}) as SpotifyRecord;

describe("spotifyPlayStart", () => {
  it("subtracts ms_played from the end time Spotify reports", () => {
    // ts is when the play ended: a 3-minute play ending at 20:00:00 began at 19:57:00.
    assert.equal(spotifyPlayStart("2021-06-15T20:00:00Z", 180000), "2021-06-15T19:57:00.000Z");
  });

  it("keeps milliseconds from ms_played", () => {
    assert.equal(spotifyPlayStart("2021-06-15T20:00:00Z", 1500), "2021-06-15T19:59:58.500Z");
  });

  it("uses the end time as the start when ms_played is zero", () => {
    assert.equal(spotifyPlayStart("2021-06-15T20:00:00Z", 0), "2021-06-15T20:00:00.000Z");
  });

  it("uses the end time as the start when ms_played is negative or not a number", () => {
    assert.equal(spotifyPlayStart("2021-06-15T20:00:00Z", -5000), "2021-06-15T20:00:00.000Z");
    assert.equal(spotifyPlayStart("2021-06-15T20:00:00Z", Number.NaN), "2021-06-15T20:00:00.000Z");
  });

  it("leaves an unparseable ts as it was given", () => {
    assert.equal(spotifyPlayStart("not a date", 180000), "not a date");
  });
});

describe("convertSpotifyToPlayRecord start time", () => {
  it("publishes the start of the play as playedTime", () => {
    const play = convertSpotifyToPlayRecord(spotify(), AGENT);
    assert.ok(play);
    assert.equal(play.playedTime, "2021-06-15T19:57:00.000Z");
  });

  it("leaves the rest of the record as it was", () => {
    const play = convertSpotifyToPlayRecord(spotify(), AGENT);
    assert.ok(play);
    assert.equal(play.trackName, "Test Track");
    assert.equal(play.artists?.[0].artistName, "Test Artist");
    assert.equal(play.releaseName, "Test Album");
    assert.equal(play.originUri, "https://open.spotify.com/track/7qiZfU4dY1lsylvNFutmtK");
    assert.equal(play.duration, undefined);
  });

  it("returns null for a record with no track name, as before", () => {
    assert.equal(convertSpotifyToPlayRecord(spotify({ master_metadata_track_name: null }), AGENT), null);
  });
});
