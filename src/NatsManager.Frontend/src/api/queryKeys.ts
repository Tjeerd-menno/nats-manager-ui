import type { PaginatedQueryParams } from './types';
import type { RelationshipConfidence, ResourceType } from '../features/relationships/types';

export interface RelationshipMapQueryKeyParams {
  environmentId: string | null;
  resourceType: ResourceType | null;
  resourceId: string | null;
  depth: number;
  maxNodes: number;
  maxEdges: number;
  minimumConfidence: RelationshipConfidence;
  includeInferred: boolean;
  includeStale: boolean;
  resourceTypes: string;
  relationshipTypes: string;
  healthStates: string;
}

const environmentListRoot =() => ['environments', 'list'] as const;
const kvKeysRoot = (environmentId: string | null, bucketName?: string) => ['kv', 'keys', environmentId, bucketName ?? null] as const;

export const queryKeys = {
  environments: () => ['environments'] as const,
  environmentListRoot,
  environmentList: (params?: PaginatedQueryParams) => [...environmentListRoot(), params ?? null] as const,
  environmentDetail: (id?: string) => ['environments', 'detail', id ?? null] as const,
  dashboardRoot: () => ['dashboard'] as const,
  dashboard: (environmentId: string | null) => ['dashboard', environmentId] as const,
  streamsRoot: (environmentId: string | null) => ['jetstream', 'streams', environmentId] as const,
  streams: (environmentId: string | null, params?: PaginatedQueryParams) => ['jetstream', 'streams', environmentId, params ?? null] as const,
  streamDetail: (environmentId: string | null, streamName?: string) => ['jetstream', 'stream', environmentId, streamName ?? null] as const,
  consumerDetail: (environmentId: string | null, streamName?: string, consumerName?: string) => ['jetstream', 'consumer', environmentId, streamName ?? null, consumerName ?? null] as const,
  streamMessagesRoot: (environmentId: string | null, streamName: string) => ['jetstream', 'messages', environmentId, streamName] as const,
  streamMessages: (environmentId: string | null, streamName?: string, startSequence?: number, count?: number) => ['jetstream', 'messages', environmentId, streamName ?? null, startSequence ?? null, count ?? null] as const,
  kvBuckets: (environmentId: string | null) => ['kv', 'buckets', environmentId] as const,
  kvBucket: (environmentId: string | null, bucketName?: string) => ['kv', 'bucket', environmentId, bucketName ?? null] as const,
  kvKeysRoot,
  kvKeys: (environmentId: string | null, bucketName?: string, search?: string) => [...kvKeysRoot(environmentId, bucketName), search ?? null] as const,
  kvKey: (environmentId: string | null, bucketName?: string, key?: string) => ['kv', 'key', environmentId, bucketName ?? null, key ?? null] as const,
  kvKeyHistory: (environmentId: string | null, bucketName?: string, key?: string) => ['kv', 'key-history', environmentId, bucketName ?? null, key ?? null] as const,
  objectBuckets: (environmentId: string | null) => ['objectstore', 'buckets', environmentId] as const,
  objects: (environmentId: string | null, bucketName?: string) => ['objectstore', 'objects', environmentId, bucketName ?? null] as const,
  objectInfo: (environmentId: string | null, bucketName?: string, objectName?: string) => ['objectstore', 'object', environmentId, bucketName ?? null, objectName ?? null] as const,
  coreNatsStatus: (environmentId: string | null) => ['core-nats', 'status', environmentId] as const,
  coreNatsSubjects: (environmentId: string | null) => ['core-nats', 'subjects', environmentId] as const,
  auditEvents: (params: Record<string, unknown>) => ['audit', 'events', params] as const,
  users: () => ['admin', 'users'] as const,
  roles: () => ['admin', 'roles'] as const,
  userRoles: (userId?: string) => ['admin', 'user-roles', userId ?? null] as const,
  clusterOverview: (environmentId: string | null) => ['monitoring', 'cluster-overview', environmentId] as const,
  searchRoot: () => ['search'] as const,
  search: (query: string, resourceType?: string) => ['search', query, resourceType] as const,
  bookmarks: () => ['bookmarks'] as const,
  preferences: () => ['preferences'] as const,
  services: (environmentId: string | null) => ['services', environmentId] as const,
  serviceDetail: (environmentId: string, serviceName: string, instanceId: string | null) => ['services', environmentId, serviceName, instanceId] as const,
  relationshipMap: ({
    environmentId,
    resourceType,
    resourceId,
    depth,
    maxNodes,
    maxEdges,
    minimumConfidence,
    includeInferred,
    includeStale,
    resourceTypes,
    relationshipTypes,
    healthStates,
  }: RelationshipMapQueryKeyParams) => ['relationship-map', environmentId, resourceType, resourceId, depth, maxNodes, maxEdges, minimumConfidence, includeInferred, includeStale, resourceTypes, relationshipTypes, healthStates] as const,
} as const;
