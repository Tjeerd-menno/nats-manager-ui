import { useEffect, useRef } from 'react';
import { Badge, Select, Group } from '@mantine/core';
import { useEnvironmentChoiceState } from '../hooks/useEnvironmentChoices';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';

interface EnvironmentSelectorProps {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export function EnvironmentSelector({ selectedId, onSelect }: Readonly<EnvironmentSelectorProps>) {
  const input = useRef<HTMLInputElement>(null);
  const { items: environments, isPending } = useEnvironmentChoiceState([selectedId]);

  const selected = environments.find(env => env.id === selectedId);
  const options = environments.map(env => ({ value: env.id, label: env.name }));
  if (selectedId && !selected && !isPending) options.unshift({ value: selectedId, label: 'Unverified · ' + selectedId });
  const onlyEnvironmentId = environments.length === 1 ? (environments[0]?.id ?? null) : null;

  useEffect(() => {
    if (!selectedId && onlyEnvironmentId) {
      onSelect(onlyEnvironmentId);
    }
  }, [onSelect, onlyEnvironmentId, selectedId]);

  return (
    <>
      {selected?.isProduction && <Badge className="environment-production" color="red" variant="light">Prod</Badge>}
      <Select
        ref={input}
        aria-label="Select environment"
        placeholder="Select environment"
        data={options}
        value={selectedId}
        onChange={onSelect}
        clearable
        clearButtonProps={{
          'aria-label': 'Clear environment selection',
          'aria-hidden': false,
          tabIndex: 0,
          onClick: event => { if (event.detail === 0) input.current?.focus(); },
        }}
        searchable
        size="sm"
        renderOption={({ option }) => {
          const envOption = environments.find(env => env.id === option.value);
          return (
            <Group gap="sm">
              <span>{option.label}</span>
              {envOption?.isProduction && <Badge color="red" variant="light">Prod</Badge>}
              {envOption && <ConnectionStatusBadge status={envOption.connectionStatus} />}
            </Group>
          );
        }}
      />
    </>
  );
}
