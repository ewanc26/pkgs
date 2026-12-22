import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc16 } from '../bits/crc16.js';

// CRC-16/XMODEM (poly 0x1021, init 0), the algorithm WiiBrew and 3dbrew describe.
// Its published check value is 0x31C3 for the ASCII string "123456789".
test('matches the CRC-16/XMODEM check value', () => {
	assert.equal(crc16(new TextEncoder().encode('123456789')), 0x31c3);
});

test('empty input and zeros give 0', () => {
	assert.equal(crc16(new Uint8Array(0)), 0);
	assert.equal(crc16(new Uint8Array(16)), 0);
});
