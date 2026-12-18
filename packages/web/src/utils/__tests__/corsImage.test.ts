import { createCorsImage } from '@/utils/corsImage';

describe('createCorsImage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts the request in CORS mode: crossOrigin is set before src', () => {
    const assigned: string[] = [];
    const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (srcDescriptor?.set === undefined) throw new Error('HTMLImageElement.src has no setter');
    const setSrc = srcDescriptor.set;
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (
      this: HTMLImageElement,
      value: string,
    ) {
      assigned.push(`${this.crossOrigin ?? 'none'} ${value}`);
      setSrc.call(this, value);
    });

    const image = createCorsImage('/wolf.webp');

    expect(assigned).toEqual(['anonymous /wolf.webp']);
    expect(image.getAttribute('src')).toBe('/wolf.webp');
  });

  it("sets a responsive image's sizes and srcset before src, so the first request is its candidate", () => {
    const assigned: string[] = [];
    const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (srcDescriptor?.set === undefined) throw new Error('HTMLImageElement.src has no setter');
    const setSrc = srcDescriptor.set;
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (
      this: HTMLImageElement,
      value: string,
    ) {
      assigned.push(`${this.crossOrigin ?? 'none'} ${this.sizes} ${this.srcset} ${value}`);
      setSrc.call(this, value);
    });

    createCorsImage({ src: '/a-640.webp', srcSet: '/a-640.webp 640w', sizes: '100vw' });

    expect(assigned).toEqual(['anonymous 100vw /a-640.webp 640w /a-640.webp']);
  });

  it('leaves the default priority unset and applies a requested one', () => {
    expect(createCorsImage('/wolf.webp').hasAttribute('fetchpriority')).toBe(false);
    expect(createCorsImage('/wolf.webp', 'low').fetchPriority).toBe('low');
  });
});
