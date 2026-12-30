import { useEffect, useRef } from 'react';
import { Stack, Text, Group, Badge, Title, Divider, ScrollArea, Button } from '@mantine/core';
import { relationshipLabels, resourceLabels } from './labels';
import { OpenDetailsButton } from './components/OpenDetailsButton';
import type { ResourceNode, RelationshipEdge, RelationshipFreshness } from './types';

const freshnessColor: Record<RelationshipFreshness, string> = {
  Live: 'green',
  Stale: 'gray',
  Partial: 'yellow',
  Unavailable: 'red',
};

interface RelationshipEvidencePanelProps {
  selectedNode: ResourceNode | null;
  selectedEdge?: RelationshipEdge | null;
  onRecenter?: (node: ResourceNode) => void;
  onOpenDetails?: (node: ResourceNode) => void;
}

const statusColor: Record<string, string> = {
  Healthy: 'green',
  Warning: 'yellow',
  Degraded: 'orange',
  Stale: 'gray',
  Unavailable: 'red',
  Unknown: 'gray',
};

const confidenceColor: Record<string, string> = {
  High: 'green',
  Medium: 'yellow',
  Low: 'red',
  Unknown: 'gray',
};

export function RelationshipEvidencePanel({
  selectedNode,
  selectedEdge,
  onOpenDetails,
  onRecenter,
}: Readonly<RelationshipEvidencePanelProps>) {
  const actions = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const group = actions.current;
    const active = document.activeElement;
    // A filter refresh also remounts this panel. Keep the operator at the filter.
    if (!group || !active?.matches('body, .react-flow__node')) return;
    if (active.matches('.react-flow__node:focus-visible')) {
      group.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
    }
    group.scrollIntoView?.({ block: 'nearest' });
  }, [selectedNode?.nodeId]);

  if (!selectedNode && !selectedEdge) {
    return (
      <Stack p="md">
        <Text c="dimmed" size="sm">
          Click or press Enter to inspect a node or edge.
        </Text>
      </Stack>
    );
  }

  if (selectedNode) {
    return (
      <ScrollArea.Autosize mah={360} p="sm" aria-live="polite">
        <Stack gap="xs">
          <Group justify="space-between">
            <Title order={2} size="h5">{selectedNode.displayName}</Title>
            {selectedNode.status === 'Healthy' ? <span>{selectedNode.status}</span> : <Badge color={statusColor[selectedNode.status] ?? 'gray'}>{selectedNode.status}</Badge>}
          </Group>
          <Group ref={actions} gap="xs" style={{ scrollMarginBlock: 8 }}>
            {onOpenDetails && (
              <OpenDetailsButton node={selectedNode} onOpenDetails={onOpenDetails} />
            )}
            {onRecenter && !selectedNode.isFocal && (
              <Button size="xs" onClick={() => onRecenter(selectedNode)}>Recenter map</Button>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {resourceLabels[selectedNode.resourceType]} · {selectedNode.resourceId}
          </Text>
          {selectedNode.freshness === 'Live' ? <span>{selectedNode.freshness}</span> : <Badge color={freshnessColor[selectedNode.freshness]} variant="dot">{selectedNode.freshness}</Badge>}
          {selectedNode.isFocal && <Text size="sm">Focal</Text>}
          {Object.keys(selectedNode.metadata).length > 0 && (
            <>
              <Divider label="Metadata" labelPosition="left" mt="xs" />
              {Object.entries(selectedNode.metadata).map(([k, v]) => (
                <Group key={k} gap="xs">
                  <Text size="xs" fw={600} c="dimmed">
                    {k}:
                  </Text>
                  <Text size="xs">{v}</Text>
                </Group>
              ))}
            </>
          )}
        </Stack>
      </ScrollArea.Autosize>
    );
  }

  if (selectedEdge) {
    return (
      <ScrollArea.Autosize mah={360} p="sm" aria-live="polite">
        <Stack gap="xs">
          <Group justify="space-between">
            <Title order={2} size="h5">{relationshipLabels[selectedEdge.relationshipType]}</Title>
            {selectedEdge.confidence === 'High' ? <span>{selectedEdge.confidence}</span> : <Badge color={confidenceColor[selectedEdge.confidence] ?? 'gray'}>{selectedEdge.confidence}</Badge>}
          </Group>
          <Text size="xs" c="dimmed">
            {selectedEdge.direction} · {selectedEdge.observationKind}
          </Text>
          {selectedEdge.freshness === 'Live' ? <span>{selectedEdge.freshness}</span> : <Badge color={freshnessColor[selectedEdge.freshness]} variant="dot">{selectedEdge.freshness}</Badge>}
          <Divider label={`Evidence (${selectedEdge.evidence.length})`} labelPosition="left" mt="xs" />
          {selectedEdge.evidence.map((ev) => (
            <Stack key={`${ev.sourceModule}-${ev.evidenceType}-${ev.observedAt}-${JSON.stringify(ev.safeFields)}`} gap={2}>
              <Group gap="xs">
                <Text size="xs" fw={500}>{ev.sourceModule}</Text>
                <Text size="xs">{ev.evidenceType}</Text>
              </Group>
              <Text size="xs" c="dimmed">
                {ev.summary}
              </Text>
            </Stack>
          ))}
        </Stack>
      </ScrollArea.Autosize>
    );
  }

  return null;
}
