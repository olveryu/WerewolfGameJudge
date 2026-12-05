/** Role description: one single-clause field is centered text, more are sections, none fails fast. */
import { render, screen } from '@testing-library/react';

import { RoleDescription } from '@/features/room/components/RoleCard';
import type { DescriptionField } from '@/features/room/model/RevealRoleData';

const skill: DescriptionField = { label: '主动技能', content: '每晚袭击一名玩家', testID: 'skill' };
const restriction: DescriptionField = {
  label: '限制条件',
  content: '不能自刀；不能空刀',
  tone: 'warning',
};

describe('RoleDescription', () => {
  it('renders a single field as the titled text, without its label', () => {
    render(<RoleDescription fields={[skill]} title="技能介绍" roleId="seer" />);

    expect(screen.getByRole('heading', { name: '技能介绍' })).toBeInTheDocument();
    expect(screen.getByTestId('skill')).toHaveTextContent('每晚袭击一名玩家');
    expect(screen.queryByText('主动技能')).not.toBeInTheDocument();
  });

  it('ignores empty fields when counting', () => {
    render(
      <RoleDescription
        fields={[skill, { label: '被动特性', content: '' }]}
        title="技能介绍"
        roleId="seer"
      />,
    );

    expect(screen.getByRole('heading', { name: '技能介绍' })).toBeInTheDocument();
    expect(screen.queryByText('被动特性')).not.toBeInTheDocument();
  });

  it('fails fast when no field has content', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(
        <RoleDescription
          fields={[{ label: '被动特性', content: '' }]}
          title="身份"
          roleId="seer"
        />,
      ),
    ).toThrow('[FAIL-FAST] role seer description "身份" has no filled field');
    consoleError.mockRestore();
  });

  it('renders a single field holding several clauses as a labelled section with bullets', () => {
    render(<RoleDescription fields={[restriction]} title="技能介绍" roleId="seer" />);

    expect(screen.queryByRole('heading', { name: '技能介绍' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '限制条件' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '不能自刀',
      '不能空刀',
    ]);
  });

  it('renders two or more fields as labelled sections with semicolon bullets', () => {
    render(<RoleDescription fields={[skill, restriction]} title="技能介绍" roleId="seer" />);

    expect(screen.queryByRole('heading', { name: '技能介绍' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '主动技能' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '限制条件' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '不能自刀',
      '不能空刀',
    ]);
  });
});
