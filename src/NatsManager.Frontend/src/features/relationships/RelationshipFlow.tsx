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
  Stream: '#228be6',
  Consumer: '#7950f2',
  KvBucket: '#40c057',
  ObjectBucket: '#fd7e14',
  Service: '#e64980',
  Server: '#868e96',
  Subject: '#fab005',
  Alert: '#fa5252',
  Event: '#f03e3e',
  External: '#ced4da',
};

const SELECTED_BOX_SHADOW = '0 0 0 3px #fab005';

function buildFlowNodes(map: RelationshipMap): Node[] {
  const count = map.nodes.length;
  return map.nodes.map((node, index) => {
    const angle = count > 1 ? (2 * Math.PI * index) / count : 0;
    const radius = Math.max(200, count * 40);
    const status = node.status === 'Healthy' ? '' : ` — ${node.status}`;
    return {
      id: node.nodeId,
      position: node.isFocal ? { x: 0, y: 0 } : { x: radius * Math.cos(angle), y: radius * Math.sin(angle) },
      data: {
        label: (
          <Box>
            <Text size="xs" fw={node.isFocal ? 700 : 500}>{node.displayName}</Text>
            <Box mt={4} style={{ display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap' }}>
              <WarningOverlay status={node.status} />
            </Box>
          </Box>
        ),
        node,
      },
      style: {
        background: COLORS[node.resourceType] ?? '#868e96',
        color: '#fff',
        border: node.isFocal ? '3px solid #fff' : '1px solid rgba(255,255,255,0.3)',
        borderRadius: 8,
        padding: '6px 10px',
        fontWeight: node.isFocal ? 700 : 400,
        boxShadow: undefined,
        opacity: node.status === 'Unavailable' ? 0.5 : 1,
      },
      type: 'default',
      ariaLabel: `${node.resourceType} ${node.displayName}${node.isFocal ? ' (focal)' : ''}${status}`,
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

const confidenceColors = { High: '#40c057', Medium: '#fab005', Low: '#868e96', Unknown: '#868e96' };

function buildFlowEdges(map: RelationshipMap): Edge[] {
  return map.edges.map((edge) => ({
    id: edge.edgeId,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    label: edge.relationshipType,
    animated: edge.observationKind === 'Inferred',
    style: {
      stroke: confidenceColors[edge.confidence],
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
    <div style={{ width: '100%', height: '520px' }}>
      <Text aria-live="polite" className="sr-only" style={{ position: 'absolute', left: -10000 }}>{announcement}</Text>
      <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onNodeClick={handleNodeClick} onEdgeClick={handleEdgeClick} onNodeDoubleClick={handleNodeDoubleClick} fitView aria-label="Resource relationship graph">
        <Controls />
        <MiniMap />
        <Background />
      </ReactFlow>
    </div>
  );
}

export function RelationshipFlow(props: Readonly<RelationshipFlowProps>) {
  return <ReactFlowProvider><RelationshipFlowInner {...props} /></ReactFlowProvider>;
}
