import type { RelationshipType, ResourceType } from './types';

export const resourceLabels: Record<ResourceType, string> = {
  Server: 'Server',
  Subject: 'Subject',
  Stream: 'Stream',
  Consumer: 'Consumer',
  KvBucket: 'KV bucket',
  KvKey: 'KV key',
  ObjectBucket: 'Object Store bucket',
  Object: 'Object',
  ObjectStoreObject: 'Object Store object',
  Service: 'Service',
  Endpoint: 'Endpoint',
  ServiceEndpoint: 'Service endpoint',
  Alert: 'Alert',
  Event: 'Event',
  External: 'External',
  JetStreamAccount: 'JetStream account',
  Client: 'Client',
};

export const relationshipLabels: Record<RelationshipType, string> = {
  Contains: 'Contains',
  ConsumesFrom: 'Consumes from',
  PublishesTo: 'Publishes to',
  SubscribesTo: 'Subscribes to',
  UsesSubject: 'Uses subject',
  BackedByStream: 'Backed by stream',
  HostedOn: 'Hosted on',
  RoutedThrough: 'Routed through',
  HostsJetStream: 'Hosts JetStream',
  AffectedBy: 'Affected by',
  RelatedEvent: 'Related event',
  DependsOn: 'Depends on',
  ExternalReference: 'External reference',
};
