/**
 * CRC-16 as documented by WiiBrew "Mii data" and 3dbrew "Mii": bitwise, MSB
 * first, polynomial 0x1021, initial value 0, followed by 16 zero bits.
 */
export function crc16(data: Uint8Array): number {
	let crc = 0;
	for (const byte of data) {
		for (let bit = 7; bit >= 0; bit--) {
			const top = crc & 0x8000;
			crc = ((crc << 1) | ((byte >> bit) & 1)) & 0xffff;
			if (top) crc ^= 0x1021;
		}
	}
	for (let i = 0; i < 16; i++) {
		const top = crc & 0x8000;
		crc = (crc << 1) & 0xffff;
		if (top) crc ^= 0x1021;
	}
	return crc;
}
