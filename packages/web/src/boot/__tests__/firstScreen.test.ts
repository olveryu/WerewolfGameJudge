import { prepareFirstScreen } from '../firstScreen';

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fonts');
  document.body.replaceChildren();
});

it('does not wait for an unrendered lazy image with a box inside the viewport', async () => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign([], { ready: Promise.resolve() }),
  });
  document.body.innerHTML = '<details><summary>Scores</summary><img loading="lazy"></details>';
  const image = document.querySelector('img')!;
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 50, 32, 32));
  vi.spyOn(image, 'checkVisibility').mockReturnValue(false);
  const decode = vi.spyOn(image, 'decode').mockResolvedValue(undefined);
  await prepareFirstScreen(document.body);
  expect(decode).not.toHaveBeenCalled();
});

it('does not finish on the maintenance placeholder or before font and image readiness', async () => {
  let resolveFont!: () => void;
  let resolveImage!: () => void;
  const fonts = Object.assign([], {
    ready: new Promise<void>((resolve) => {
      resolveFont = resolve;
    }),
  });
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  document.body.innerHTML = '<main data-boot-pending></main>';
  const done = vi.fn();
  const ready = prepareFirstScreen(document.body).then(done);
  await new Promise(requestAnimationFrame);
  expect(done).not.toHaveBeenCalled();
  const image = document.createElement('img');
  image.crossOrigin = 'anonymous';
  image.src = '/first.webp';
  document.body.replaceChildren(image);
  vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
  vi.spyOn(image, 'decode').mockReturnValue(
    new Promise<void>((resolve) => {
      resolveImage = resolve;
    }),
  );
  await vi.waitFor(() => expect(image.decode).toHaveBeenCalled());
  resolveFont();
  await new Promise(requestAnimationFrame);
  expect(done).not.toHaveBeenCalled();
  resolveImage();
  await ready;
  expect(done).toHaveBeenCalledOnce();
});
