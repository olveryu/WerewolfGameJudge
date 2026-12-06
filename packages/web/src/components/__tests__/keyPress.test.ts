import { confirmFirst, type KeyPress, stepOf } from '../keyPress';

describe('confirmFirst', () => {
  it("draws its press's state and runs the press only through the confirmation", () => {
    const press: KeyPress = { loading: true, disabled: false, onClick: vi.fn<() => void>() };
    const ask = vi.fn<(confirmed: () => void) => void>();
    const key = confirmFirst(press, ask);
    expect(key).toMatchObject({ loading: true, disabled: false });
    key.onClick();
    expect(press.onClick).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledWith(press.onClick);
  });
});

describe('stepOf', () => {
  it('waits while its partner runs or is held, and is never busy itself', () => {
    const onClick = vi.fn<() => void>();
    expect(stepOf({ loading: false, disabled: false }, onClick)).toMatchObject({
      loading: false,
      disabled: false,
    });
    expect(stepOf({ loading: true, disabled: false }, onClick)).toMatchObject({
      loading: false,
      disabled: true,
    });
    expect(stepOf({ loading: false, disabled: true }, onClick).disabled).toBe(true);
  });
});
