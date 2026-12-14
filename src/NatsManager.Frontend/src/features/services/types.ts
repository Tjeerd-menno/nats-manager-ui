export interface ServiceInfo {
  name: string;
  id: string;
  version: string;
  description: string;
  endpoints: ServiceEndpoint[];
  /** Null when the backend has no statistics for the service. */
  stats: ServiceStats | null;
}

export interface ServiceEndpoint {
  name: string;
  subject: string;
  queueGroup: string | null;
}

export interface ServiceStats {
  numRequests: number;
  numErrors: number;
  processingTime: string;
  started: string;
}
