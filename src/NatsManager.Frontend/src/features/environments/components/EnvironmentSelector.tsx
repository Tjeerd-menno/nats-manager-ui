import { useEffect } from 'react';
import { Select, Group } from '@mantine/core';
import { useEnvironmentChoices } from '../hooks/useEnvironmentChoices';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import type { ConnectionStatus } from '../types';

interface EnvironmentSelectorProps {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export function EnvironmentSelector({ selectedId, onSelect }: Readonly<EnvironmentSelectorProps>) {
  const environments = useEnvironmentChoices([selectedId]);

  const options = environments.map((env) => ({
    value: env.id,
    label: env.name,
    status: env.connectionStatus,
  }));
  const onlyEnvironmentId = environments.length === 1 ? (environments[0]?.id ?? null) : null;

  useEffect(() => {
    if (!selectedId && onlyEnvironmentId) {
      onSelect(onlyEnvironmentId);
    }
  }, [onSelect, onlyEnvironmentId, selectedId]);

  return (
    <Select
      placeholder="Select environment"
      data={options.map((o) => ({ value: o.value, label: o.label }))}
      value={selectedId}
      onChange={onSelect}
      clearable
      searchable
      size="sm"
      renderOption={({ option }) => {
        const envOption = options.find((o) => o.value === option.value);
        return (
          <Group gap="sm">
            <span>{option.label}</span>
            {envOption && <ConnectionStatusBadge status={envOption.status as ConnectionStatus} />}
          </Group>
        );
      }}
    />
  );
}
