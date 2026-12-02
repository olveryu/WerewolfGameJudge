export type BootProgressMilestone = 'environment-ready' | 'app-ready';

declare global {
  interface WindowEventMap {
    'boot-progress': CustomEvent<BootProgressMilestone>;
  }
}

export function reportBootProgress(milestone: BootProgressMilestone): void {
  window.dispatchEvent(new CustomEvent('boot-progress', { detail: milestone }));
}
