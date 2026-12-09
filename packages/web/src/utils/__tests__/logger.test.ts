import { errorAttributes } from '@/utils/logger';

describe('errorAttributes', () => {
  it('keeps an Error queryable by name, message, and stack', () => {
    const error = new TypeError('boom');

    expect(errorAttributes(error)).toEqual({
      errorName: 'TypeError',
      errorMessage: 'boom',
      errorStack: error.stack,
    });
  });

  it('keeps a thrown non-Error as its string form', () => {
    expect(errorAttributes('offline')).toEqual({ errorMessage: 'offline' });
  });
});
