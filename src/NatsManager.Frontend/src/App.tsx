import { lazy, Suspense } from 'react';
import { Center, Loader } from '@mantine/core';
import { Routes, Route, Navigate, Link } from 'react-router-dom';
import { lazyRoute } from './shared/lazyRoute';
import { LoadingState } from './shared/LoadingState';
import { ProtectedRoute } from './features/auth/ProtectedRoute';
import { ROLES } from './features/auth/roles';
import { loadAppLayout } from './features/auth/loadAppLayout';
import { LoginPage } from './features/auth/LoginPage';

const AppLayout = lazyRoute(loadAppLayout);
const Dashboard = lazy(() => import('./features/dashboard/DashboardPage'));
const Environments = lazy(() => import('./features/environments/EnvironmentsPage'));
const JetStream = lazy(() => import('./features/jetstream/JetStreamPage'));
const Kv = lazy(() => import('./features/kv/KvPage'));
const ObjectStore = lazy(() => import('./features/objectstore/ObjectStorePage'));
const Services = lazy(() => import('./features/services/ServicesPage'));
const CoreNats = lazy(() => import('./features/corenats/CoreNatsPage'));
const Audit = lazy(() => import('./features/audit/AuditPage'));
const Users = lazy(() => import('./features/admin/UsersPage'));
const Monitoring = lazyRoute(() => import('./features/monitoring/MonitoringPage'));
const ClusterObservability = lazy(() => import('./features/monitoring/cluster-observability/ClusterObservabilityPage'));
const ResourceRelationshipMap = lazy(() => import('./features/relationships/ResourceRelationshipMapPage'));

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <ProtectedRoute>
            <Suspense fallback={<Center h="100vh"><Loader size="lg" role="status" aria-label="Loading workspace" /></Center>}>
              <AppLayout />
            </Suspense>
          </ProtectedRoute>
        }
      >
        <Route
          path="/dashboard"
          element={
            <Suspense fallback={<LoadingState view="dashboard" route />}>
              <Dashboard />
            </Suspense>
          }
        />
        <Route
          path="/environments"
          element={
            <Suspense fallback={<LoadingState view="environments" route />}>
              <Environments />
            </Suspense>
          }
        />
        <Route
          path="/environments/:id"
          element={
            <Suspense fallback={<LoadingState view="environment" route />}>
              <Environments />
            </Suspense>
          }
        />
        <Route
          path="/jetstream/streams"
          element={
            <Suspense fallback={<LoadingState view="streams" route />}>
              <JetStream />
            </Suspense>
          }
        />
        <Route
          path="/jetstream/streams/:streamName"
          element={
            <Suspense fallback={<LoadingState view="stream" route />}>
              <JetStream />
            </Suspense>
          }
        />
        <Route
          path="/jetstream/streams/:streamName/consumers/:consumerName"
          element={
            <Suspense fallback={<LoadingState view="consumer" route />}>
              <JetStream />
            </Suspense>
          }
        />
        <Route
          path="/kv/buckets"
          element={
            <Suspense fallback={<LoadingState view="buckets" route />}>
              <Kv />
            </Suspense>
          }
        />
        <Route
          path="/kv/buckets/:bucketName"
          element={
            <Suspense fallback={<LoadingState view="bucket" route />}>
              <Kv />
            </Suspense>
          }
        />
        <Route
          path="/kv/buckets/:bucketName/keys/:keyName"
          element={
            <Suspense fallback={<LoadingState view="key" route />}>
              <Kv />
            </Suspense>
          }
        />
        <Route
          path="/objectstore/buckets"
          element={
            <Suspense fallback={<LoadingState view="objectBuckets" route />}>
              <ObjectStore />
            </Suspense>
          }
        />
        <Route
          path="/objectstore/buckets/:bucketName"
          element={
            <Suspense fallback={<LoadingState view="objects" route />}>
              <ObjectStore />
            </Suspense>
          }
        />
        <Route
          path="/objectstore/buckets/:bucketName/objects/:objectName"
          element={
            <Suspense fallback={<LoadingState view="object" route />}>
              <ObjectStore />
            </Suspense>
          }
        />
        <Route
          path="/services"
          element={
            <Suspense fallback={<LoadingState view="services" route />}>
              <Services />
            </Suspense>
          }
        />
        <Route
          path="/services/:serviceName"
          element={
            <Suspense fallback={<LoadingState view="service" route />}>
              <Services />
            </Suspense>
          }
        />
        <Route
          path="/core-nats"
          element={
            <Suspense fallback={<LoadingState view="core" route />}>
              <CoreNats />
            </Suspense>
          }
        />
        <Route
          path="/monitoring"
          element={
            <Suspense fallback={<LoadingState view="monitoring" route />}>
              <Monitoring />
            </Suspense>
          }
        />
        <Route
          path="/environments/:envId/monitoring/cluster"
          element={
            <Suspense fallback={<LoadingState view="cluster" route />}>
              <ClusterObservability />
            </Suspense>
          }
        />
        <Route
          path="/environments/:envId/relationships"
          element={
            <Suspense fallback={<LoadingState view="relationships" route />}>
              <ResourceRelationshipMap />
            </Suspense>
          }
        />
        <Route
          path="/audit"
          element={
            <ProtectedRoute requiredRoles={[ROLES.Administrator, ROLES.Auditor]}>
              <Suspense fallback={<LoadingState view="audit" route />}>
                <Audit />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute requiredRoles={[ROLES.Administrator]}>
              <Suspense fallback={<LoadingState view="users" route />}>
                <Users />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<><h1>Page not found</h1><Link to="/dashboard">Return to dashboard</Link></>} />
      </Route>
    </Routes>
  );
}

export default App;
