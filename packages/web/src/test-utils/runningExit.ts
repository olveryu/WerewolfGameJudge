/**
 * jsdom loads no stylesheet: give a closed surface a running exit, as `AppDialog.css` does. It
 * leaves on `animationEnd`; restore the mocks after the test.
 */
export function mockRunningExit(): void {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const styles = computed(element, pseudo);
    if (!(element instanceof HTMLElement) || element.dataset.part !== 'content') return styles;
    const isExiting = () => element.dataset.state === 'closed';
    Object.defineProperty(styles, 'animationName', {
      get: () => (isExiting() ? 'app-dialog-slide-down' : 'none'),
    });
    Object.defineProperty(styles, 'animationDuration', {
      get: () => (isExiting() ? '200ms' : '0s'),
    });
    return styles;
  });
}
