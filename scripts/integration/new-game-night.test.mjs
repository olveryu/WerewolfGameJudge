import { it } from 'vitest';
import { checkToolchain } from './toolchain.mjs';
it(
  'night toolchain: generated output passes format, lint, typecheck, engine and client tests',
  (context) => checkToolchain(context, 'night'),
  900_000,
);
