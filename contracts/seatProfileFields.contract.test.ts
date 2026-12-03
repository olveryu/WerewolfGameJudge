/**
 * Contract test: createSeatProfile output fields == RosterEntry fields.
 *
 * `createSeatProfile` (packages/web/src/features/room) builds the profile stored for a
 * seated player; its shape is the engine's `RosterEntry`. If RosterEntry
 * gains a field, the builder must populate it (or explicitly omit it via
 * RoomProfileUpdate) — this test fails until the builder is updated.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as ts from 'typescript';

const REPO_ROOT = join(import.meta.dirname, '..');

function parseFile(relativePath: string): ts.SourceFile {
  const fullPath = join(REPO_ROOT, relativePath);
  return ts.createSourceFile(
    fullPath,
    readFileSync(fullPath, 'utf-8'),
    ts.ScriptTarget.Latest,
    true,
  );
}

function getInterfaceMembers(source: ts.SourceFile, interfaceName: string): string[] {
  const members: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isInterfaceDeclaration(node) && node.name.text === interfaceName) {
      for (const member of node.members) {
        if (ts.isPropertySignature(member)) members.push(member.name.getText());
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return members;
}

/** Keys explicitly supplied to the shared profile builder, including composed public fields. */
function getReturnedObjectKeys(source: ts.SourceFile, functionName: string): string[] {
  const declaration = source.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === functionName,
  );
  if (!declaration || !ts.isFunctionDeclaration(declaration) || declaration.body === undefined) {
    throw new Error(`Missing profile builder ${functionName}`);
  }
  const returned = declaration.body.statements.find(ts.isReturnStatement)?.expression;
  if (
    returned === undefined ||
    !ts.isCallExpression(returned) ||
    !ts.isIdentifier(returned.expression) ||
    returned.expression.text !== 'buildRoomSeatProfile' ||
    returned.arguments.length !== 1 ||
    returned.arguments[0] === undefined ||
    !ts.isObjectLiteralExpression(returned.arguments[0])
  ) {
    throw new Error(`${functionName} must return buildRoomSeatProfile with a field object`);
  }
  const keys: string[] = [];
  for (const prop of returned.arguments[0].properties) {
    if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
      keys.push(prop.name.getText());
    } else if (
      ts.isSpreadAssignment(prop) &&
      ts.isCallExpression(prop.expression) &&
      ts.isIdentifier(prop.expression.expression) &&
      prop.expression.expression.text === 'createPublicRoomProfile'
    ) {
      keys.push(...getReturnedObjectKeys(source, 'createPublicRoomProfile'));
    } else {
      throw new Error(`Unsupported profile field in ${functionName}: ${prop.getText(source)}`);
    }
  }
  return keys;
}

describe('seat profile fields contract', () => {
  it('createSeatProfile returns exactly the RosterEntry fields', () => {
    const rosterSource = parseFile('packages/game-engine/src/platform/room/roster.ts');
    const rosterFields = getInterfaceMembers(rosterSource, 'RosterEntry');

    const builderSource = parseFile('packages/web/src/features/room/model/createSeatProfile.ts');
    const returnedKeys = getReturnedObjectKeys(builderSource, 'createSeatProfile');

    expect([...returnedKeys].sort()).toEqual([...rosterFields].sort());
  });

  it('detects a missing field in the composed public profile', () => {
    const source = parseFile('packages/web/src/features/room/model/createSeatProfile.ts');
    const withoutAvatar = ts.createSourceFile(
      source.fileName,
      source.text.replace('avatarUrl: user.avatarUrl ?? undefined,', ''),
      ts.ScriptTarget.Latest,
      true,
    );

    expect(getReturnedObjectKeys(withoutAvatar, 'createSeatProfile')).not.toContain('avatarUrl');
  });
});
