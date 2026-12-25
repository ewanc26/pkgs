import { test } from "node:test";
import assert from "node:assert/strict";
import { getVideoDimensions } from "../lib/image-utils.js";

const UPRIGHT = [1, 0, 0, 1];
const QUARTER_TURN = [0, 1, -1, 0];

/** A track header box, laid out as ISO 14496-12 gives it. */
function tkhd(version: 0 | 1, width: number, height: number, [a, b, c, d] = UPRIGHT): Buffer {
  // Where the matrix starts: the two times and the duration are wider in version 1.
  const matrix = version === 0 ? 48 : 60;
  const box = Buffer.alloc(matrix + 36 + 8);
  box.writeUInt32BE(box.length, 0);
  box.write("tkhd", 4);
  box[8] = version;
  box.writeInt32BE(a! * 0x10000, matrix);
  box.writeInt32BE(b! * 0x10000, matrix + 4);
  box.writeInt32BE(c! * 0x10000, matrix + 12);
  box.writeInt32BE(d! * 0x10000, matrix + 16);
  box.writeUInt32BE(0x40000000, matrix + 32);
  box.writeUInt32BE(width * 0x10000, matrix + 36);
  box.writeUInt32BE(height * 0x10000, matrix + 40);
  return box;
}

const read = (...boxes: Buffer[]) => getVideoDimensions(Buffer.concat(boxes));

test("reads a version 0 track header", async () => {
  assert.deepEqual(await read(tkhd(0, 720, 1280)), { width: 720, height: 1280 });
});

test("reads a version 1 track header", async () => {
  assert.deepEqual(await read(tkhd(1, 720, 1280)), { width: 720, height: 1280 });
});

test("looks past a sound track that comes first", async () => {
  assert.deepEqual(await read(tkhd(0, 0, 0), tkhd(0, 1080, 1350)), { width: 1080, height: 1350 });
});

test("swaps the sides of a video turned a quarter either way", async () => {
  for (const matrix of [QUARTER_TURN, [0, -1, 1, 0]]) {
    assert.deepEqual(await read(tkhd(0, 1280, 720, matrix)), { width: 720, height: 1280 });
  }
});

test("keeps the sides of a video turned half way", async () => {
  assert.deepEqual(await read(tkhd(0, 1280, 720, [-1, 0, 0, -1])), { width: 1280, height: 720 });
});

test("assumes 16:9 when no track has a size", async () => {
  assert.deepEqual(await read(tkhd(0, 0, 0)), { width: 1920, height: 1080 });
});

test("does not take an unset matrix for a quarter turn", async () => {
  assert.deepEqual(await read(tkhd(0, 1280, 720, [0, 0, 0, 0])), { width: 1280, height: 720 });
});

test("ignores bytes in the media that only spell a track header", async () => {
  const noise = Buffer.alloc(120, 1);
  noise.write("tkhd", 4);
  assert.deepEqual(await read(noise, tkhd(0, 720, 1280)), { width: 720, height: 1280 });
});
