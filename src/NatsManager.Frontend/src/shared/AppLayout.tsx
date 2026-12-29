import { Suspense, useState } from 'react';
import { AppShell, NavLink, Group, Text, ActionIcon, Divider, Burger, Box, useMantineColorScheme, useComputedColorScheme } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { QueryClientProvider } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useMatch } from 'react-router-dom';
import { useAppNavigate } from './useAppNavigate';
import {
  IconLayoutDashboard,
  IconServer,
  IconBolt,
  IconKey,
  IconPackage,
  IconSettings,
  IconBroadcast,
  IconFileText,
  IconUser,
  IconLogout,
  IconSun,
  IconMoon,
  IconActivity,
  IconNetwork,
} from '@tabler/icons-react';
import { useAuth } from '../features/auth/useAuth';
import { EnvironmentSelector } from '../features/environments/components/EnvironmentSelector';
import { useEnvironmentContext } from '../features/environments/EnvironmentContext';
import { GlobalSearch } from '../features/search/SearchPage';
import { queryClient } from '../api/queryClient';
import '@mantine/notifications/styles.css';

const navItems = [
  { label: 'Dashboard', path: '/dashboard', icon: IconLayoutDashboard },
  { label: 'Environments', path: '/environments', icon: IconServer },
  { label: 'Monitoring', path: '/monitoring', icon: IconActivity },
  { label: 'JetStream', path: '/jetstream/streams', icon: IconBolt },
  { label: 'Key-Value', path: '/kv/buckets', icon: IconKey },
  { label: 'Object Store', path: '/objectstore/buckets', icon: IconPackage },
  { label: 'Services', path: '/services', icon: IconSettings },
  { label: 'Core NATS', path: '/core-nats', icon: IconBroadcast },
  { label: 'Audit Log', path: '/audit', icon: IconFileText },
];

const adminNavItems = [
  { label: 'Users', path: '/admin/users', icon: IconUser },
];

export default function AuthenticatedLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <Notifications />
      <AppLayout />
    </QueryClientProvider>
  );
}

export function AppLayout() {
  const navigate = useAppNavigate();
  const location = useLocation();
  const { user, logout, hasRole } = useAuth();
  const { selectedEnvironmentId, selectEnvironment } = useEnvironmentContext();
  const { setColorScheme } = useMantineColorScheme();
  // getInitialValueInEffect: false resolves the scheme synchronously from the DOM attribute
  // (set by Mantine's ColorSchemeScript before React mounts), avoiding an icon/theme flicker
  // on first render in this SPA (no SSR).
  const computedColorScheme = useComputedColorScheme('light', { getInitialValueInEffect: false });
  const [opened, { toggle, close }] = useDisclosure();
  const [monitoringPreloadFailed, setMonitoringPreloadFailed] = useState(false);
  // Reset both open confirmations and local drafts when their write target changes.
  const section = useMatch('/:section/*')?.params.section?.toLowerCase();
  const target = section && ['jetstream', 'kv', 'objectstore', 'services', 'core-nats'].includes(section)
    ? `${selectedEnvironmentId}:${location.pathname}`
    : undefined;
  const canViewAudit = hasRole('Administrator') || hasRole('Auditor');
  const visibleNavItems = canViewAudit ? navItems : navItems.filter((item) => item.path !== '/audit');

  function preloadMonitoring() {
    void import('../features/monitoring/MonitoringPage').catch(() => setMonitoringPreloadFailed(true));
  }

  // Some browsers cache a failed module even after the connection recovers.
  const monitoringLinkProps = monitoringPreloadFailed
    ? { reloadDocument: true }
    : { onPointerEnter: preloadMonitoring, onFocus: preloadMonitoring, onTouchStart: preloadMonitoring };

  const handleNavigate = (path: string) => {
    navigate(path);
    close();
  };

  return (
    <AppShell
      navbar={{ width: 260, breakpoint: 'sm', collapsed: { mobile: !opened } }}
      header={{ height: 60 }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group>
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Toggle navigation" />
            <Text size="lg" fw={700} c="indigo">NATS Manager</Text>
          </Group>
          <Group>
            <GlobalSearch />
            <Text size="sm" c="dimmed">{user?.displayName}</Text>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Toggle color scheme"
              onClick={() => setColorScheme(computedColorScheme === 'light' ? 'dark' : 'light')}
            >
              {computedColorScheme === 'dark' ? <IconSun size={18} data-testid="icon-sun" /> : <IconMoon size={18} data-testid="icon-moon" />}
            </ActionIcon>
            <ActionIcon variant="subtle" color="gray" aria-label="Logout" onClick={() => void logout()}>
              <IconLogout size={18} />
            </ActionIcon>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        <Box mb="xs">
          <EnvironmentSelector
            selectedId={selectedEnvironmentId}
            onSelect={selectEnvironment}
          />
        </Box>
        <Divider my="xs" />
        {visibleNavItems.map((item) => (
          <NavLink
            key={item.path}
            label={item.label}
            leftSection={<item.icon size={18} stroke={1.5} />}
            active={location.pathname.startsWith(item.path)}
            component={Link}
            to={item.path}
            replace={false}
            {...(item.path === '/monitoring' && monitoringLinkProps)}
            onClick={close}
          />
        ))}
        {selectedEnvironmentId && (
          <NavLink
            key="cluster-observability"
            label="Cluster Observability"
            leftSection={<IconNetwork size={18} stroke={1.5} />}
            active={location.pathname.startsWith(`/environments/${selectedEnvironmentId}/monitoring/cluster`)}
            onClick={() => handleNavigate(`/environments/${selectedEnvironmentId}/monitoring/cluster`)}
            pl="xl"
          />
        )}

        {hasRole('Administrator') && (
          <>
            <Divider my="xs" label="Admin" labelPosition="left" />
            {adminNavItems.map((item) => (
              <NavLink
                key={item.path}
                label={item.label}
                leftSection={<item.icon size={18} stroke={1.5} />}
                active={location.pathname.startsWith(item.path)}
                onClick={() => handleNavigate(item.path)}
              />
            ))}
          </>
        )}
      </AppShell.Navbar>

      <AppShell.Main>
        <ModalsProvider key={target}>
          <Suspense fallback={<Text role="status">Loading…</Text>}>
            <Outlet />
          </Suspense>
        </ModalsProvider>
      </AppShell.Main>
    </AppShell>
  );
}
