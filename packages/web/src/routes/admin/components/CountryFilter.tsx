import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { OptionRow } from '@/components/OptionRow';
import { PickerSheet } from '@/components/PickerSheet';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { fetchUserCountries } from '@/features/admin/services/adminApi';
import IconChevronDown from '~icons/ion/chevron-down';

import { AsyncBoundary } from './Primitives';

const countryNames = new Intl.DisplayNames(['zh-CN'], { type: 'region' });

function countryLabel(country: string): string {
  if (country === '') return '全部国家';
  return /^[A-Z]{2}$/.test(country)
    ? `${countryNames.of(country) ?? country} · ${country}`
    : country;
}

/** Fetch country choices only on opening; retain the shared five-minute admin cache policy. */
export function CountryFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (country: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    ...adminQueryOptions('user-countries', null, fetchUserCountries),
    enabled: open,
  });
  function choose(country: string) {
    setOpen(false);
    onChange(country);
  }
  function option(country: string) {
    return (
      <OptionRow
        key={country}
        label={countryLabel(country)}
        selected={value === country}
        onPress={() => choose(country)}
      />
    );
  }
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-label={`国家：${countryLabel(value)}`}
        title={countryLabel(value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="admin-filter-value">{countryLabel(value)}</span>
        <IconChevronDown aria-hidden />
      </Button>
      {open && (
        <PickerSheet
          title="选择国家"
          header={{ description: '按用户最近一次接入地区筛选。', closeLabel: '关闭选择国家' }}
          onClose={() => setOpen(false)}
        >
          <div className="admin-choice-list">
            {option('')}
            <AsyncBoundary query={query}>{(data) => data.countries.map(option)}</AsyncBoundary>
          </div>
        </PickerSheet>
      )}
    </>
  );
}
