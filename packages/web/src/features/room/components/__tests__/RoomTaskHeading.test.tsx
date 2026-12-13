import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { HeadingsUnderTitle } from '@/components/SectionHeading';
import { TESTIDS } from '@/testids';

import { RoomTaskHeading } from '../RoomTaskHeading';

describe('RoomTaskHeading', () => {
  it('draws the step title as the stage heading beside a hidden icon', () => {
    render(<RoomTaskHeading icon={<svg data-testid="icon" />} title="写下一个题目" />);
    expect(screen.getByRole('heading', { level: 2, name: '写下一个题目' })).toBeInTheDocument();
    expect(screen.getByTestId('icon').parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId(TESTIDS.roomTaskHeading)).not.toHaveAttribute('data-has-content');
    expect(screen.queryByTestId(TESTIDS.roomTaskHeadingContent)).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomTaskHeading).querySelector('p')).toBeNull();
  });

  it('adds the description line only when given', () => {
    render(<RoomTaskHeading icon={<svg />} title="写下一个题目" description="一个词语或短句。" />);
    expect(screen.getByText('一个词语或短句。').tagName).toBe('P');
  });

  it('marks the heading when a lead text follows, so the title steps down to a kicker', () => {
    render(<RoomTaskHeading icon={<svg />} title="把这句话画出来" content="月球上的猫" />);
    expect(screen.getByTestId(TESTIDS.roomTaskHeading)).toHaveAttribute('data-has-content', 'true');
    expect(screen.getByTestId(TESTIDS.roomTaskHeadingContent)).toHaveTextContent('月球上的猫');
  });

  it('lends its title to a field named by aria-labelledby', () => {
    render(
      <>
        <RoomTaskHeading icon={<svg />} title="故事续写" titleId="story-title" />
        <textarea aria-labelledby="story-title" />
      </>,
    );
    expect(screen.getByRole('textbox', { name: '故事续写' })).toBeInTheDocument();
  });

  it('takes its level from where it is placed', () => {
    render(
      <HeadingsUnderTitle>
        <RoomTaskHeading icon={<svg />} title="本局结束" />
      </HeadingsUnderTitle>,
    );
    expect(screen.getByRole('heading', { level: 3, name: '本局结束' })).toBeInTheDocument();
  });
});
