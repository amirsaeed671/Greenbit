/**
 * Web or Android implementation, chosen at build time: `VITE_TARGET=android` aliases
 * `@platform-impl` to ./android.ts (see vite.config.ts); every other build uses ./web.ts.
 */
export { platform } from '@platform-impl';
export * from './types';
