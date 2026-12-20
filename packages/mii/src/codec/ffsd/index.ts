import type { Mii } from '../../model/types.js';
import type { ParseOptions, Result } from '../../model/result.js';
import type { BuildOptions } from '../shared/spec.js';
import { buildWith, parseWith, validateMii } from '../shared/engine.js';
import { FFSD_SPEC } from './spec.js';

export { FFSD_SIZE } from './spec.js';
export const parseFfsd = (bytes: Uint8Array, options?: ParseOptions): Result<Mii> => parseWith(FFSD_SPEC, bytes, options);
export const buildFfsd = (mii: Mii, options?: BuildOptions): Uint8Array => buildWith(FFSD_SPEC, mii, options);
export const validateFfsd = validateMii;
