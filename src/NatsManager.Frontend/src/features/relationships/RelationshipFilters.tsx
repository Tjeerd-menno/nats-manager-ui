import { Button, Card, Checkbox, Group, MultiSelect, NumberInput, Select, Slider, Stack, Text } from '@mantine/core';
import { relationshipLabels, resourceLabels } from './labels';
import type {
  MapFilter,
  RelationshipConfidence,
  RelationshipType,
  ResourceHealthStatus,
  ResourceType,
} from './types';

const resourceTypeOptions = Object.entries(resourceLabels).map(([value, label]) => ({ value, label }));
const relationshipTypeOptions = Object.entries(relationshipLabels).map(([value, label]) => ({ value, label }));

const healthStateOptions: ResourceHealthStatus[] = [
  'Healthy',
  'Warning',
  'Degraded',
  'Stale',
  'Unavailable',
  'Unknown',
];

const confidenceOptions: RelationshipConfidence[] = ['High', 'Medium', 'Low', 'Unknown'];

interface RelationshipFiltersProps {
  filters: MapFilter;
  onChange: (filters: MapFilter) => void;
  onClear: () => void;
}

function emptyToNull<T>(value: string[]): T[] | null {
  return value.length === 0 ? null : (value as T[]);
}

export function RelationshipFilters({ filters, onChange, onClear }: Readonly<RelationshipFiltersProps>) {
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Text fw={600}>Filters</Text>
          <Button onClick={onClear} size="xs" variant="subtle">
            Clear
          </Button>
        </Group>

        <Stack gap={4}>
          <Text size="sm" fw={500}>Depth: {filters.depth}</Text>
          <Slider
            thumbLabel="Relationship depth"
            mb="md"
            styles={{ markLabel: { color: 'var(--mantine-color-text)' } }}
            label={(value) => `${value} hop${value === 1 ? '' : 's'}`}
            marks={[
              { value: 1, label: '1' },
              { value: 2, label: '2' },
              { value: 3, label: '3' },
            ]}
            max={3}
            min={1}
            onChange={(depth) => onChange({ ...filters, depth })}
            value={filters.depth}
          />
        </Stack>

        <MultiSelect
          clearable
          data={resourceTypeOptions}
          label="Resource types"
          onChange={(value) => onChange({ ...filters, resourceTypes: emptyToNull<ResourceType>(value) })}
          placeholder="All resources"
          searchable
          value={filters.resourceTypes ?? []}
        />

        <MultiSelect
          clearable
          data={relationshipTypeOptions}
          label="Relationship types"
          onChange={(value) => onChange({ ...filters, relationshipTypes: emptyToNull<RelationshipType>(value) })}
          placeholder="All relationships"
          searchable
          value={filters.relationshipTypes ?? []}
        />

        <MultiSelect
          clearable
          data={healthStateOptions}
          label="Health states"
          onChange={(value) => onChange({ ...filters, healthStates: emptyToNull<ResourceHealthStatus>(value) })}
          placeholder="All health states"
          value={filters.healthStates ?? []}
        />

        <Select
          allowDeselect={false}
          data={confidenceOptions}
          label="Minimum confidence"
          description="Hide links with weaker evidence."
          onChange={(value) =>
            onChange({ ...filters, minimumConfidence: (value ?? 'Low') as RelationshipConfidence })
          }
          value={filters.minimumConfidence}
        />

        <Stack gap="sm">
          <Checkbox
            description="Show links inferred from configuration or subject matches."
            styles={{ description: { lineHeight: 1.4, textWrap: 'pretty' } }}
            checked={filters.includeInferred}
            label="Include inferred"
            onChange={(event) => onChange({ ...filters, includeInferred: event.currentTarget.checked })}
          />
          <Checkbox
            checked={filters.includeStale}
            label="Include stale"
            description="Show links from earlier observations."
            onChange={(event) => onChange({ ...filters, includeStale: event.currentTarget.checked })}
          />
        </Stack>

        <details>
          <summary>Advanced limits</summary>
          <Group grow mt="xs">
            <NumberInput
              clampBehavior="strict"
              label="Max nodes"
              max={500}
              min={1}
              onChange={(value) => onChange({ ...filters, maxNodes: Number(value) || 100 })}
              value={filters.maxNodes}
            />
            <NumberInput
              clampBehavior="strict"
              label="Max edges"
              max={2000}
              min={1}
              onChange={(value) => onChange({ ...filters, maxEdges: Number(value) || 500 })}
              value={filters.maxEdges}
            />
          </Group>
        </details>
      </Stack>
    </Card>
  );
}
