import type { DrawbluffMatchView } from '../domain/matchView';
import { type DrawbluffRoomBase } from './types';

export interface DrawbluffView extends DrawbluffRoomBase {
  readonly match: DrawbluffMatchView | null;
}
