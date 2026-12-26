import { it } from 'vitest';
import { checkToolchain } from './toolchain.mjs';
it(
  'combined toolchain: generated output passes format, lint, typecheck, engine and client tests',
  (context) => checkToolchain(context, 'combined'),
  900_000,
);
