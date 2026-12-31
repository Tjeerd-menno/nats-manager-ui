import { Suspense, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { AppShell, NavLink, Group, Text, ActionIcon, Divider, Burger, useMantineColorScheme, useComputedColorScheme } from '@mantine/core';
import { useDisclosure, useDocumentTitle, useReducedMotion } from '@mantine/hooks';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { QueryClientProvider } from '@tanstack/react-query';
import { Link, useLocation, useMatch, useNavigationType } from 'react-router-dom';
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
import { useEnvironmentLabel } from './useEnvironmentLabel';
import { ROLES } from '../features/auth/roles';
import { useAuth } from '../features/auth/useAuth';
import { ResourceOutlet } from '../features/environments/ResourceOutlet';
import { EnvironmentSelector } from '../features/environments/components/EnvironmentSelector';
import { useEnvironmentContext } from '../features/environments/EnvironmentContext';
import { BookmarkSearch } from '../features/search/SearchPage';
import { queryClient } from '../api/queryClient';
import '@mantine/notifications/styles.css';

function environmentPageTitle(group: string | undefined, item: string | undefined, query: URLSearchParams) {
  if (item === 'relationships') {
    return [query.get('resourceId') ?? query.get('id'), 'Relationship map'].filter(Boolean).join(' · ');
  }
  if (item === 'monitoring') return 'Cluster observability';
  return group ? 'Environment' : 'Environments';
}

function jetStreamPageTitle(stream?: string, consumer?: string) {
  if (consumer) return consumer + ' in ' + stream + ' · Consumer';
  return stream ? stream + ' · Stream' : 'JetStream';
}

function useWorkspaceTitle(selectedId: string | null) {
  const match = useMatch('/:section/:group?/:item?/:kind?/:child?');
  const { section, group, item, child } = match?.params ?? {};
  const query = new URLSearchParams(useLocation().search);
  let scope = useEnvironmentLabel(section === 'environments' && group ? group : selectedId);
  const path = [item, child].filter(Boolean).join('/');
  let page: string;
  switch (section) {
    case 'dashboard': page = 'Dashboard'; break;
    case 'environments': page = environmentPageTitle(group, item, query); break;
    case 'jetstream': page = jetStreamPageTitle(item, child); break;
    case 'kv': page = path ? path + ' · Key-Value' : 'Key-Value'; break;
    case 'objectstore': page = path ? path + ' · Object Store' : 'Object Store'; break;
    case 'services': page = [group, query.get('instance'), 'Services'].filter(Boolean).join(' · '); break;
    case 'core-nats': page = 'Core NATS'; break;
    case 'monitoring': page = 'Monitoring'; break;
    case 'audit':
      page = 'Audit Log';
      if (!selectedId || query.get('scope') === 'all') scope = 'All environments and global events';
      break;
    case 'admin': page = 'Users'; break;
    default: page = 'Page not found';
  }
  const global = section === 'admin' || (section === 'environments' && !group);
  useDocumentTitle([page, !global && scope, 'NATS Manager'].filter(Boolean).join(' · '));
}

export default function AuthenticatedLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <Notifications />
      <AppLayout />
    </QueryClientProvider>
  );
}

export function AppLayout() {
  const location = useLocation();
  const { user, logout, hasRole } = useAuth();
  const { selectedEnvironmentId, selectEnvironment } = useEnvironmentContext();
  useWorkspaceTitle(selectedEnvironmentId);
  const { setColorScheme } = useMantineColorScheme();
  // getInitialValueInEffect: false resolves the scheme synchronously from the DOM attribute
  // (set by Mantine's ColorSchemeScript before React mounts), avoiding an icon/theme flicker
  // on first render in this SPA (no SSR).
  const computedColorScheme = useComputedColorScheme('light', { getInitialValueInEffect: false });
  const [opened, { toggle, close }] = useDisclosure();
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 47.99em)').matches);
  const header = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion(undefined, { getInitialValueInEffect: false });
  const menuButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const previousPath = useRef(location.pathname);
  const navigationType = useNavigationType();

  useLayoutEffect(() => {
    // The header's height tracks rem changes even when text resizing leaves the viewport unchanged.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      setMobile(entry.contentRect.width < 48 * rem);
    });
    observer.observe(header.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (mobile && opened) navigation.current?.querySelector('a')?.focus();
  }, [mobile, opened]);

  useLayoutEffect(() => {
    if (previousPath.current === location.pathname) return;
    previousPath.current = location.pathname;
    main.current?.focus({ preventScroll: true });
    // Let the browser restore the original scroll position on Back and Forward.
    if (navigationType !== 'POP' && window.scrollY) window.scrollTo(0, 0);
  }, [location.pathname, navigationType]);

  useEffect(() => {
    const page = main.current;
    if (!page || document.activeElement !== page) return;

    // Lazy routes may finish loading after the user has already moved focus.
    const observer = new MutationObserver(focusHeading);
    function focusHeading() {
      const heading = page?.querySelector('h1');
      if (!heading && document.activeElement === page) return;
      observer.disconnect();
      if (heading && document.activeElement === page) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
    observer.observe(page, { childList: true, subtree: true });
    focusHeading();
    return () => observer.disconnect();
  }, [location.pathname]);

  const [monitoringPreloadFailed, setMonitoringPreloadFailed] = useState(false);
  // Reset both open confirmations and local drafts when their write target changes.
  const section = useMatch('/:section/*')?.params.section?.toLowerCase();
  const target = section && ['jetstream', 'kv', 'objectstore', 'services', 'core-nats'].includes(section)
    ? `${selectedEnvironmentId}:${location.pathname}`
    : undefined;
  const environmentPage = useMatch('/environments/:id?');
  const canViewAudit = hasRole(ROLES.Administrator) || hasRole(ROLES.Auditor);

  function preloadMonitoring(event: PointerEvent<HTMLAnchorElement>) {
    // Tabbing past the link, hovering or scrolling over it should not fetch the charts.
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    void import('../features/monitoring/MonitoringPage').catch(() => setMonitoringPreloadFailed(true));
  }

  // Some browsers cache a failed module even after the connection recovers.
  const monitoringLinkProps = monitoringPreloadFailed
    ? { reloadDocument: true }
    : { onPointerDown: preloadMonitoring };

  function navLink(label: string, path: string, Icon: typeof IconServer) {
    const active = path === '/environments' ? !!environmentPage : location.pathname.startsWith(path);
    return (
      <NavLink
        label={label}
        leftSection={<Icon size={18} stroke={1.5} />}
        active={active}
        aria-current={active ? 'page' : undefined}
        component={Link}
        to={path}
        {...(path === '/monitoring' && monitoringLinkProps)}
        onClick={close}
      />
    );
  }

  return (
    <AppShell
      transitionDuration={reducedMotion ? 0 : undefined}
      navbar={{ width: 260, breakpoint: 'sm', collapsed: { mobile: !opened, desktop: mobile && !opened } }}
      header={{ height: mobile ? 108 : 60 }}
      padding="md"
      onKeyDown={event => {
        if (event.key !== 'Escape' || !mobile || !opened || event.defaultPrevented) return;
        if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="combobox"][aria-expanded="true"]')) return;
        close();
        menuButton.current?.focus();
      }}
    >
      <AppShell.Header ref={header}>
        {(!mobile || !opened) && <a className="workspace-skip" href="#workspace-main">Skip to main content</a>}
        <div className="workspace-header">
          <Group gap="xs" wrap="nowrap">
            {mobile && (
              <Burger
                ref={menuButton}
                opened={opened}
                transitionDuration={reducedMotion ? 0 : undefined}
                aria-controls="workspace-nav"
                onClick={toggle}
                size="sm"
                aria-label="Toggle navigation"
                aria-expanded={opened}
              />
            )}
            <Text size="lg" fw={700} c="indigo">NATS Manager</Text>
          </Group>
          <div className="workspace-environment">
            <EnvironmentSelector selectedId={selectedEnvironmentId} onSelect={selectEnvironment} />
          </div>
          <Group gap="xs" wrap="nowrap" justify="flex-end" miw={0}>
            <BookmarkSearch environmentId={selectedEnvironmentId} />
            <Text visibleFrom="md" size="sm" truncate="end" c="dimmed">{user?.displayName}</Text>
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
        </div>
      </AppShell.Header>

      <AppShell.Navbar
        id="workspace-nav"
        ref={navigation}
        p="xs"
        aria-label="Workspace"
        inert={mobile && !opened}
        style={{ overflowY: 'auto' }}
      >
        {navLink('Dashboard', '/dashboard', IconLayoutDashboard)}
        {navLink('Environments', '/environments', IconServer)}
        {navLink('Monitoring', '/monitoring', IconActivity)}
        {selectedEnvironmentId && navLink('Cluster Observability', '/environments/' + selectedEnvironmentId + '/monitoring/cluster', IconNetwork)}

        <Divider my="xs" label="Resources" labelPosition="left" />
        {navLink('JetStream', '/jetstream/streams', IconBolt)}
        {navLink('Key-Value', '/kv/buckets', IconKey)}
        {navLink('Object Store', '/objectstore/buckets', IconPackage)}
        {navLink('Services', '/services', IconSettings)}
        {navLink('Core NATS', '/core-nats', IconBroadcast)}

        {canViewAudit && <Divider my="xs" label="Administration" labelPosition="left" />}
        {canViewAudit && navLink('Audit Log', '/audit', IconFileText)}
        {hasRole(ROLES.Administrator) && navLink('Users', '/admin/users', IconUser)}
      </AppShell.Navbar>

      <AppShell.Main id="workspace-main" ref={main} tabIndex={-1} inert={mobile && opened}>
        <ModalsProvider key={target}>
          <Suspense fallback={<Text role="status">Loading…</Text>}>
            <ResourceOutlet />
          </Suspense>
        </ModalsProvider>
      </AppShell.Main>
    </AppShell>
  );
}
