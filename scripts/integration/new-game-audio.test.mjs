import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import {
  featureProfile,
  generateNewGame,
  renderAudioFixture,
} from '../lib/new-game/testFixtures.mjs';
import { makeRealRepoCopy, typecheckFixture } from './project.mjs';
it('typechecks the narrated demoproto render in a real project', (context) => {
  const onFeatures = featureProfile({ night: 'narrated' });

  const on = renderAudioFixture(onFeatures);
  const root = makeRealRepoCopy(context);
  generateNewGame({ rootDir: root, gameId: 'demoproto', features: onFeatures });
  for (const [file, content] of on) {
    const destination = path.join(root, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, content);
  }
  for (const project of ['packages/web/tsconfig.json', 'packages/game-engine/tsconfig.test.json']) {
    typecheckFixture(root, project);
  }
}, 120_000);
