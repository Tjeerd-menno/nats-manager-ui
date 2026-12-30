import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Controls,
  MiniMap,
  Background,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type NodeMouseHandler,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './graph.css';
import { relationshipLabels, resourceLabels } from './labels';
import { Box, Text } from '@mantine/core';
import type { RelationshipMap, ResourceNode } from './types';
import { WarningOverlay } from './components/WarningOverlay';

interface RelationshipFlowProps {
  map: RelationshipMap;
  selectedNode: ResourceNode | null;
  onNodeSelect: (node: ResourceNode | null) => void;
  onEdgeSelect: (edgeId: string) => void;
  onRecenter: (node: ResourceNode) => void;
}

const COLORS: Record<string, string> = {
  Stream: 'var(--mantine-color-blue-9)',
  Consumer: 'var(--mantine-color-violet-8)',
  KvBucket: 'var(--graph-kv)',
  ObjectBucket: 'var(--graph-object)',
  Service: 'var(--mantine-color-pink-9)',
  Subject: 'var(--graph-subject)',
  Alert: 'var(--mantine-color-red-9)',
  Event: 'var(--mantine-color-red-9)',
};

const SELECTED_BOX_SHADOW = '0 0 0 1px var(--mantine-color-body), 0 0 0 4px var(--graph-selection)';

function buildFlowNodes(map: RelationshipMap): Node[] {
  const count = map.nodes.length;
  // Default handles connect bottom to top. Keep the label between the two nodes.
  const sourceId = map.edges[0]?.sourceNodeId ?? map.nodes[0]?.nodeId;
  const radius = Math.max(200, count * 40);

  function position(node: ResourceNode, index: number) {
    if (count === 2) return { x: 0, y: node.nodeId === sourceId ? 0 : radius };
    if (node.isFocal) return { x: 0, y: 0 };
    const angle = (2 * Math.PI * index) / count;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  }

  return map.nodes.map((node, index) => {
    const status = node.status === 'Healthy' ? '' : ` — ${node.status}`;
    return {
      id: node.nodeId,
      position: position(node, index),
      data: {
        label: (
          <Box>
            <Text size="xs">{resourceLabels[node.resourceType]}</Text>
            <Text size="sm" fw={node.isFocal ? 700 : 500}>{node.displayName}</Text>
            <Box mt={4} style={{ display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap' }}>
              <WarningOverlay status={node.status} />
            </Box>
          </Box>
        ),
        node,
      },
      style: {
        background: COLORS[node.resourceType] ?? 'var(--mantine-color-gray-7)',
        color: 'var(--graph-label)',
        overflowWrap: 'anywhere',
        border: node.isFocal ? '3px solid var(--graph-label)' : '1px solid var(--graph-border)',
        borderRadius: 8,
        padding: '6px 10px',
        fontWeight: node.isFocal ? 700 : 400,
        boxShadow: undefined,
      },
      type: 'default',
      ariaLabel: `${resourceLabels[node.resourceType]} ${node.displayName}${node.isFocal ? ' (focal)' : ''}${status}`,
    };
  });
}

function applySelectionStyle(nodes: Node[], prevId: string | undefined, nextId: string | undefined): Node[] {
  if (prevId === nextId) return nodes;
  let changed = false;
  const updated = nodes.map((node) => {
    if (node.id !== prevId && node.id !== nextId) return node;
    changed = true;
    return {
      ...node,
      style: {
        ...node.style,
        boxShadow: node.id === nextId ? SELECTED_BOX_SHADOW : undefined,
      },
    };
  });
  return changed ? updated : nodes;
}

const confidenceColors = {
  High: 'var(--mantine-color-green-light-color)',
  Medium: 'var(--mantine-color-yellow-light-color)',
  Low: 'var(--mantine-color-dimmed)',
  Unknown: 'var(--mantine-color-dimmed)',
};

function buildFlowEdges(map: RelationshipMap): Edge[] {
  const names = new Map(map.nodes.map(node => [node.nodeId, node.displayName]));
  return map.edges.map((edge) => ({
    id: edge.edgeId,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    label: relationshipLabels[edge.relationshipType],
    ariaLabel: `${names.get(edge.sourceNodeId)} ${relationshipLabels[edge.relationshipType]} ${names.get(edge.targetNodeId)}`,
    animated: edge.observationKind === 'Inferred',
    style: {
      stroke: confidenceColors[edge.confidence],
      strokeWidth: 2,
      strokeDasharray: edge.observationKind === 'Inferred' ? '5,3' : undefined,
    },
    data: { edge },
  }));
}

function RelationshipFlowInner({ map, selectedNode, onNodeSelect, onEdgeSelect, onRecenter }: Readonly<RelationshipFlowProps>) {
  const baseNodes = useMemo(() => buildFlowNodes(map), [map]);
  const initialEdges = useMemo(() => buildFlowEdges(map), [map]);
  const selectedNodeId = selectedNode?.nodeId;

  const [nodes, setNodes, onNodesChange] = useNodesState(baseNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [announcement, setAnnouncement] = useState('');
  const prevBaseNodesRef = useRef(baseNodes);
  const prevSelectedIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (prevBaseNodesRef.current !== baseNodes) {
      prevBaseNodesRef.current = baseNodes;
      prevSelectedIdRef.current = selectedNodeId;
      setNodes(applySelectionStyle(baseNodes, undefined, selectedNodeId));
      return;
    }

    const prevId = prevSelectedIdRef.current;
    if (prevId !== selectedNodeId) {
      prevSelectedIdRef.current = selectedNodeId;
      setNodes((current) => applySelectionStyle(current, prevId, selectedNodeId));
    }
  }, [baseNodes, selectedNodeId, setNodes]);

  useEffect(() => setEdges(initialEdges), [initialEdges, setEdges]);

  const handleSelection = useCallback(({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) => {
    if (nodes[0]) onNodeSelect(nodes[0].data.node as ResourceNode);
    else if (edges[0]) onEdgeSelect(edges[0].id);
    else onNodeSelect(null);
  }, [onEdgeSelect, onNodeSelect]);

  const handleNodeClick: NodeMouseHandler = useCallback((_, flowNode) => {
    const relationshipNode = (flowNode.data as { node?: ResourceNode }).node ?? null;
    onNodeSelect(relationshipNode);
  }, [onNodeSelect]);

  const handleEdgeClick = useCallback((_: unknown, edge: Edge) => {
    onEdgeSelect(edge.id);
  }, [onEdgeSelect]);

  const handleNodeDoubleClick: NodeMouseHandler = useCallback((_, flowNode) => {
    const relationshipNode = (flowNode.data as { node?: ResourceNode }).node;
    if (relationshipNode) {
      setAnnouncement(`Recentering relationship map on ${relationshipNode.displayName}`);
      onRecenter(relationshipNode);
    }
  }, [onRecenter]);

  return (
    <Box h={{ base: 'clamp(220px, 42svh, 420px)', md: 520 }}>
      <Text aria-live="polite" className="sr-only" style={{ position: 'absolute', left: -10000 }}>{announcement}</Text>
      <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onNodeClick={handleNodeClick} onEdgeClick={handleEdgeClick} onNodeDoubleClick={handleNodeDoubleClick}
        onSelectionChange={handleSelection} multiSelectionKeyCode={null} deleteKeyCode={null} fitView aria-label="Resource relationship graph">
        <Controls />
        {nodes.length > 10 && <MiniMap />}
        <Background />
      </ReactFlow>
    </Box>
  );
}

export function RelationshipFlow(props: Readonly<RelationshipFlowProps>) {
  return <ReactFlowProvider><RelationshipFlowInner {...props} /></ReactFlowProvider>;
}
