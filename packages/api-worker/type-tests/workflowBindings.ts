/** Wrangler must expose every workflow with the payload of the corresponding entrypoint. */
import type { WORKER_GAME_REGISTRY } from '../src/games/registry';

type Registry = typeof WORKER_GAME_REGISTRY;
type Registration =
  | Registry[keyof Registry]['workerWorkflows'][number]
  | { binding: 'WORD_SUBMISSION_REVIEW'; exportName: 'WordSubmissionReviewWorkflow' };
type Entry = typeof import('../src/index');

type RegisteredBindings = {
  [R in Registration as R['binding']]: Workflow<
    Parameters<InstanceType<Entry[R['exportName']]>['run']>[0]['payload']
  >;
};

type RequireBindings<T extends RegisteredBindings> = T;
type GeneratedBindings = Pick<WorkerBindings, keyof RegisteredBindings>;
export type WorkflowBindingsContract = RequireBindings<GeneratedBindings>;
