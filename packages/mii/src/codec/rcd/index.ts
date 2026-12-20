import type { Mii } from '../../model/types.js';
import type { ParseOptions, Result } from '../../model/result.js';
import { buildWith, parseWith, validateMii } from '../shared/engine.js';
import { RCD_SPEC } from './spec.js';

export { RCD_SIZE } from './spec.js';
export const parseRcd = (bytes: Uint8Array, options?: ParseOptions): Result<Mii> => parseWith(RCD_SPEC, bytes, options);
export const buildRcd = (mii: Mii): Uint8Array => buildWith(RCD_SPEC, mii);
export const validateRcd = validateMii;
