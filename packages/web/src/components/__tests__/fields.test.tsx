import { fireEvent, render, screen } from '@testing-library/react';

import { Checkbox } from '../Checkbox';
import { Radio } from '../Radio';
import { LabeledSelect, OptionSelect, Select } from '../Select';
import { TextArea } from '../TextArea';
import { TextField } from '../TextField';

describe('TextField', () => {
  it('renders a plain text input that reports changes', () => {
    const onChange = vi.fn();
    render(<TextField aria-label="名称" value="" onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: '名称' });
    expect(input).toHaveAttribute('type', 'text');
    expect(input).not.toHaveAttribute('aria-invalid');
    fireEvent.change(input, { target: { value: '狼' } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('marks a rejected value invalid', () => {
    render(<TextField aria-label="页码" defaultValue="9" invalid align="center" />);
    const input = screen.getByRole('textbox', { name: '页码' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('data-align', 'center');
  });

  it('draws the search frame around a searchbox', () => {
    render(<TextField aria-label="搜索角色" type="search" />);
    const input = screen.getByRole('searchbox', { name: '搜索角色' });
    expect(input.closest('label')).not.toBeNull();
  });

  it('shows and hides a revealable password', () => {
    render(<TextField aria-label="密码" type="password" defaultValue="secret" reveal />);
    const input = screen.getByLabelText('密码');
    expect(input).toHaveAttribute('type', 'password');
    const toggle = screen.getByRole('button', { name: '显示密码' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('offers the reveal key on a password field only', () => {
    // @ts-expect-error `reveal` is typed for `type="password"` alone.
    render(<TextField aria-label="名字" type="text" reveal />);
    expect(screen.getByRole('textbox', { name: '名字' })).toHaveAttribute('type', 'text');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('has no reveal key unless asked', () => {
    render(<TextField aria-label="密码" type="password" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('TextArea', () => {
  it('renders a multi-line field with its height mode and tone', () => {
    render(<TextArea aria-label="笔记" height="auto" tone="quiet" invalid />);
    const field = screen.getByRole('textbox', { name: '笔记' });
    expect(field.tagName).toBe('TEXTAREA');
    expect(field).toHaveAttribute('data-height', 'auto');
    expect(field).toHaveAttribute('data-tone', 'quiet');
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('defaults to the boxed field and keeps the capped growth a separate mode', () => {
    render(<TextArea aria-label="输入消息" height="auto-capped" />);
    const field = screen.getByRole('textbox', { name: '输入消息' });
    expect(field).toHaveAttribute('data-height', 'auto-capped');
    expect(field).toHaveAttribute('data-tone', 'field');
  });
});

describe('Select', () => {
  it('renders a single-choice combobox', () => {
    const onChange = vi.fn();
    render(
      <Select aria-label="类别" value="a" onChange={onChange}>
        <option value="a">甲</option>
        <option value="b">乙</option>
      </Select>,
    );
    const select = screen.getByRole('combobox', { name: '类别' });
    fireEvent.change(select, { target: { value: 'b' } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

const RARITIES = [
  { value: 'all', label: '全部' },
  { value: 'mythic', label: '神话' },
  { value: 'legend', label: '传说级' },
] as const;

describe('OptionSelect and LabeledSelect', () => {
  it('offers the options and reports the picked value', () => {
    const onChange = vi.fn();
    render(
      <OptionSelect
        label="选择稀有度"
        name="rarity"
        options={RARITIES}
        value="all"
        onChange={onChange}
      />,
    );
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: '选择稀有度' });
    expect(Array.from(select.options, (option) => option.text)).toEqual(['全部', '神话', '传说级']);
    fireEvent.change(select, { target: { value: 'legend' } });
    expect(onChange).toHaveBeenCalledWith('legend');
  });

  it('keeps the width of its widest label, whichever value is picked', () => {
    render(
      <OptionSelect
        label="稀有度"
        name="rarity"
        options={RARITIES}
        value="all"
        onChange={vi.fn()}
      />,
    );
    const field = screen.getByRole('combobox', { name: '稀有度' }).parentElement;
    expect(field).toHaveClass('select-fitted');
    expect(field?.style.getPropertyValue('--select-label-width')).toBe(
      'max(calc(2ic + 0ch), calc(3ic + 0ch))',
    );
  });

  it('measures ideographs at 1ic and every other character at 1ch', () => {
    render(
      <OptionSelect
        label="阵营"
        name="faction"
        options={[
          { value: 'all', label: '全部 · 50' },
          { value: 'god', label: '神职 · 20' },
        ]}
        value="all"
        onChange={vi.fn()}
      />,
    );
    const field = screen.getByRole('combobox', { name: '阵营' }).parentElement;
    expect(field?.style.getPropertyValue('--select-label-width')).toBe('max(calc(2ic + 5ch))');
  });

  it('fails fast on a value it does not offer', () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    const onChange = vi.fn();
    try {
      render(
        <OptionSelect
          label="稀有度"
          name="rarity"
          options={RARITIES}
          value="all"
          onChange={onChange}
        />,
      );
      const select = screen.getByRole<HTMLSelectElement>('combobox', { name: '稀有度' });
      const stray = document.createElement('option');
      stray.value = 'zzz';
      select.append(stray);
      fireEvent.change(select, { target: { value: 'zzz' } });
    } finally {
      window.removeEventListener('error', onError);
    }
    expect(errors).toEqual([new Error('[FAIL-FAST] Select「rarity」offers no option zzz')]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('names the field by its visible label', () => {
    render(
      <LabeledSelect
        label="阵营"
        name="faction"
        options={RARITIES}
        value="mythic"
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('combobox', { name: '阵营' })).toHaveValue('mythic');
    expect(screen.getByText('阵营').tagName).toBe('LABEL');
  });
});

describe('Checkbox and Radio', () => {
  it('render native check box and radio controls', () => {
    render(
      <>
        <Checkbox aria-label="全选" defaultChecked />
        <Radio aria-label="随机" size="sm" name="track" />
      </>,
    );
    expect(screen.getByRole('checkbox', { name: '全选' })).toBeChecked();
    const radio = screen.getByRole('radio', { name: '随机' });
    expect(radio).not.toBeChecked();
    expect(radio).toHaveAttribute('data-size', 'sm');
    fireEvent.click(radio);
    expect(radio).toBeChecked();
  });
});
