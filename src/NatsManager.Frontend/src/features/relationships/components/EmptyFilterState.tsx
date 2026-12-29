import { Button } from '@mantine/core';
import { IconFilterOff } from '@tabler/icons-react';
import { EmptyState } from '../../../shared/EmptyState';

interface EmptyFilterStateProps {
  onClearFilters: () => void;
}

export function EmptyFilterState({ onClearFilters }: Readonly<EmptyFilterStateProps>) {
  return (
    <EmptyState
      icon={IconFilterOff}
      message="No relationships match the current filters."
      action={<Button onClick={onClearFilters} variant="light">Clear filters</Button>}
    />
  );
}
