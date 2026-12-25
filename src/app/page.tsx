'use client';

import React, { useMemo, useEffect, useState, useCallback, useRef, createContext, useContext, type ReactNode } from 'react';
import { Box, Text, Heading, Badge, Flex, Card, Separator, Button } from '@radix-ui/themes';
import { ChevronLeftIcon } from '@radix-ui/react-icons';
import {
  WorkbenchProvider,
  Shell,
  useWindowManager,
  type TabState,
} from '@orcher/workbench-core';
import type { ActivityBarItem } from '@orcher/workbench-ui';
import { CommandPalette, useCommandPalette, Drawer, ToastProvider, type CommandItem } from '@orcher/workbench-ui';

// Platform built-in plugins
import { headerDefinition, headerModule, Header } from '@orcher/workbench-plugin-header';
import {
  breadcrumbBarDefinition,
  breadcrumbBarModule,
  BreadcrumbBar,
} from '@orcher/workbench-plugin-breadcrumb-bar';
import { explorerDefinition, explorerModule } from '@orcher/workbench-plugin-explorer';
import {
  settingsDefinition,
  settingsModule,
} from '@orcher/workbench-plugin-settings';
import { OrcherSettingsEditor, SettingsMenu } from '@/plugins/settings';
import { OrcherFooterLeft, OrcherFooterRight } from '@/plugins/footer';
import { WelcomePage, shouldShowWelcome, markWelcomeSeen } from '@/plugins/welcome';
import { GlobalNamespaceSelector } from '@/plugins/header';
import { NamespaceProvider, useGlobalNamespace } from '@/contexts/namespace-context';
import { ConnectionBanner } from '@/components/connection-banner';

// Orcher plugins
import {
  orcherConnectionDefinition,
  orcherConnectionModule,
} from '@/plugins/connection';
import {
  orcherWorkflowsDefinition,
  orcherWorkflowsModule,
  WorkflowDetailEditor,
  WorkflowsPage,
  type RunsView,
} from '@/plugins/workflows';
import { SchedulesTable, ScheduleDetail } from '@/plugins/schedules';
import { WorkersTable, WorkerDetail } from '@/plugins/workers';
import { ReleasesPage } from '@/plugins/releases';
import { BatchOperationsTable } from '@/plugins/batch';
import { ApiKeysPage, EnginePage } from '@/plugins/engine';
import { WorkflowsOverview } from '@/plugins/overview';
import { NamespacesTable } from '@/plugins/namespaces';
import {
  orcherJournalDefinition,
  orcherJournalModule,
  JournalTimeline,
} from '@/plugins/journal';

// ============ ICON RESOLVER ============

// Icon resolver imported from @/icons (shared via @orcher-io/ui package)

// ============ EDITORS ============

// Workflow detail is opened dynamically with props from the tab's data field.
// The editor registry handles passing the workflowId from the tab state.
function WorkflowDetailEditorWrapper({ workflowId }: { workflowId?: string }) {
  return <WorkflowDetailEditor workflowId={workflowId ?? '(select a workflow)'} />;
}

function JournalTimelineWrapper() {
  return <JournalTimeline executionId="(select an execution)" />;
}

function WelcomeEditor() {
  const { openTab } = useWindowManager();

  return (
    <Box p="6" style={{ maxWidth: 720, margin: '0 auto' }}>
      <Flex direction="column" gap="4">
        <Heading size="7">Orcher Dashboard</Heading>
        <Text size="3" color="gray">
          Workflow orchestration dashboard. Connect to an Orcher server to view
          and manage workflow executions.
        </Text>

        <Separator size="4" />

        <Heading size="4">Getting Started</Heading>

        <Card
          style={{ cursor: 'pointer' }}
          onClick={() =>
            openTab({
              title: 'Settings',
              editorId: 'settings',
              uri: 'orcher://settings',
              icon: 'settings',
            })
          }
        >
          <Flex direction="column" gap="1">
            <Text weight="bold">1. Configure Connection</Text>
            <Text size="2" color="gray">
              Open Settings to configure the Orcher server URL and namespace.
            </Text>
          </Flex>
        </Card>

        <Card>
          <Flex direction="column" gap="1">
            <Text weight="bold">2. Browse Workflows</Text>
            <Text size="2" color="gray">
              Open Workflows in the left bar to list runs by namespace and status.
            </Text>
          </Flex>
        </Card>

        <Card>
          <Flex direction="column" gap="1">
            <Text weight="bold">3. Inspect Executions</Text>
            <Text size="2" color="gray">
              Click a workflow to view its execution details, journal timeline,
              and task states.
            </Text>
          </Flex>
        </Card>

        <Separator size="4" />

        <Flex gap="2">
          <Badge color="green" variant="soft">
            Orcher v2.0
          </Badge>
          <Badge color="blue" variant="soft">
            Platform Shell
          </Badge>
        </Flex>
      </Flex>
    </Box>
  );
}

// ============ DRAWER CONTEXT ============

interface DrawerState {
  type: 'workflow' | 'schedule' | 'worker' | null;
  id: string | null;
  title: string;
  subtitle?: string;
}

import { DrawerContext, useDrawer } from '@/contexts/drawer-context';
import { orcherIconResolver, orcherActivityIcon } from '@/icons';
import { useActivityBarLabels } from '@/lib/activity-bar-labels';
import { ErrorBoundary } from '@/components/error-boundary';
import { EngineSignInGate } from '@/components/engine-sign-in';
import { apiFetch, setApiTransport, engineTransport } from '@/lib/api-transport';
import { configureEngine } from '@/lib/gateway-client';
import { recordedEngine } from '@/lib/recorded-engine';
import { notifySignInRequired, signOut, storedApiKey } from '@/lib/engine-auth';

// The standalone dashboard is static files the engine serves: its data routes
// run in the browser against the engine's REST API, with the API key the user
// signed in with when the engine asks for one.
configureEngine({ apiKey: storedApiKey, onUnauthorized: notifySignInRequired });
// A pull request's preview build has no engine: it answers from a recording
// of one, which ships beside it (src/lib/recorded-engine.ts)
const PREVIEW = process.env.NEXT_PUBLIC_ORCHER_PREVIEW === 'recorded';
if (PREVIEW) configureEngine({ fetch: recordedEngine('./recording.json'), address: 'preview, recorded data' });
if (typeof window !== 'undefined') setApiTransport(engineTransport());
import { TableSkeleton, PageSkeleton } from '@/components/loading-skeleton';

// ============ EDITOR REGISTRY ============

function openWorkflowDetail(
  openDrawer: (wf: { executionId: string; workflowId: string; workflowType: string }) => void,
  wf: { executionId: string; workflowId: string; workflowType: string },
) {
  openDrawer(wf);
}

function WorkflowsPageWrapper({ initialView }: { initialView?: RunsView }) {
  const { openDrawer } = useDrawer();
  return <WorkflowsPage initialView={initialView} onSelect={(wf) => openWorkflowDetail(openDrawer, wf)} />;
}

function SchedulesTableWrapper() {
  const { openScheduleDrawer } = useDrawer();
  return <SchedulesTable onSelectSchedule={(s) => openScheduleDrawer({ id: s.id, name: s.name })} />;
}

function WorkersTableWrapper() {
  const { openWorkerDrawer } = useDrawer();
  return <WorkersTable onSelectWorker={(w) => openWorkerDrawer({ id: w.id, name: w.name || w.workerId })} />;
}

function renderEditor(tab: TabState): ReactNode {
  const content = (() => {
    switch (tab.editorId) {
      case 'orcher.welcome':
        return <WelcomePage />;
      case 'orcher.workflows-overview':
        return <WorkflowsOverview />;
      // Executions and Timelines were pages of their own; tabs kept from then open Workflows
      case 'orcher.workflows-table':
      case 'orcher.executions-table':
        return <WorkflowsPageWrapper />;
      case 'orcher.workflows-timelines':
        return <WorkflowsPageWrapper initialView="timeline" />;
      case 'orcher.namespaces-table':
        return <NamespacesTable />;
      case 'orcher.schedules-table':
        return <SchedulesTableWrapper />;
      case 'orcher.workers-table':
        return <WorkersTableWrapper />;
      case 'orcher.releases':
        return <ReleasesPage />;
      case 'orcher.batch-operations':
        return <BatchOperationsTable />;
      case 'orcher.engine':
        return <EnginePage />;
      case 'orcher.api-keys':
        return <ApiKeysPage />;
      case 'orcher.workflow-detail':
        return <WorkflowDetailEditorWrapper workflowId={workflowIdFromUri(tab.uri)} />;
      case 'orcher.journal-viewer':
        return <JournalTimelineWrapper />;
      case 'settings':
        return <OrcherSettingsEditor />;
      default:
        return (
          <Box p="4">
            <Text color="gray">Unknown editor: {tab.editorId}</Text>
          </Box>
        );
    }
  })();

  return (
    <ErrorBoundary pluginName={tab.title}>
      {content}
    </ErrorBoundary>
  );
}

/** A workflow detail tab's URI is `orcher://workflows/<execution id>`. */
function workflowIdFromUri(uri: string): string | undefined {
  const match = uri.match(/^orcher:\/\/workflows\/(.+)$/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

// ============ COMMAND PALETTE ============

function OrcherCommandPalette() {
  const { isOpen, close } = useCommandPalette();
  const { openTab } = useWindowManager();

  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'orcher.journal.open',
        title: 'Orcher: View Execution Journal',
        onSelect: () =>
          openTab({
            title: 'Journal',
            editorId: 'orcher.journal-viewer',
            uri: 'orcher://journal',
            icon: 'journal',
          }),
      },
      {
        id: 'orcher.workers.open',
        title: 'Orcher: View Workers',
        onSelect: () =>
          openTab({
            title: 'Workers',
            editorId: 'orcher.workers-table',
            uri: 'orcher://workers',
            icon: 'workers',
          }),
      },
      {
        id: 'orcher.releases.open',
        title: 'Orcher: Check and Promote Releases',
        onSelect: () =>
          openTab({
            title: 'Releases',
            editorId: 'orcher.releases',
            uri: 'orcher://releases',
            icon: 'releases',
          }),
      },
      {
        id: 'orcher.welcome',
        title: 'Orcher: Welcome',
        onSelect: () =>
          openTab({ title: 'Welcome', editorId: 'orcher.welcome', uri: 'orcher://welcome', icon: 'rocket' }),
      },
      {
        id: 'settings.open',
        title: 'Open Settings',
        onSelect: () =>
          openTab({ title: 'Settings', editorId: 'settings', uri: 'orcher://settings', icon: 'settings' }),
      },
    ],
    [openTab],
  );

  return <CommandPalette isOpen={isOpen} onClose={close} commands={commands} />;
}

// ============ MAIN APP ============

const plugins = [
  // Platform built-in
  { definition: headerDefinition, module: headerModule },
  { definition: breadcrumbBarDefinition, module: breadcrumbBarModule },
  { definition: explorerDefinition, module: explorerModule },
  { definition: settingsDefinition, module: settingsModule },
  // Orcher plugins
  { definition: orcherConnectionDefinition, module: orcherConnectionModule },
  { definition: orcherWorkflowsDefinition, module: orcherWorkflowsModule },
  { definition: orcherJournalDefinition, module: orcherJournalModule },
];


// Breadcrumb names for path segments that don't read well capitalised
const BREADCRUMB_LABELS: Record<string, string> = {
  'api-keys': 'API keys',
  'batch-operations': 'Batch operations',
};

/** A tab address's segment as its breadcrumb shows it */
function breadcrumbLabel(segment: string, index: number): string {
  const known = BREADCRUMB_LABELS[segment];
  if (known) return known;
  const label = segment.charAt(0).toUpperCase() + segment.slice(1);
  return index > 0 && segment.length > 20 ? `${label.slice(0, 12)}...` : label;
}

const HOME_TAB = { title: 'Home', editorId: 'orcher.workflows-overview', icon: 'home' };
const WORKFLOWS_TAB = { title: 'Workflows', editorId: 'orcher.workflows-table', icon: 'workflows' };

// The pages a link can name, by the path after `/orcher/`
const LINKABLE_TABS: Record<string, { title: string; editorId: string; icon: string }> = {
  welcome: { title: 'Welcome', editorId: 'orcher.welcome', icon: 'rocket' },
  home: HOME_TAB,
  workflows: WORKFLOWS_TAB,
  // Older addresses, kept so that links to them still open the right page
  'workflows/overview': HOME_TAB,
  'workflows/timelines': { title: 'Workflows', editorId: 'orcher.workflows-timelines', icon: 'workflows' },
  executions: WORKFLOWS_TAB,
  namespaces: { title: 'Namespaces', editorId: 'orcher.namespaces-table', icon: 'namespaces' },
  schedules: { title: 'Schedules', editorId: 'orcher.schedules-table', icon: 'schedules' },
  workers: { title: 'Workers', editorId: 'orcher.workers-table', icon: 'workers' },
  releases: { title: 'Releases', editorId: 'orcher.releases', icon: 'releases' },
  'batch-operations': { title: 'Batch Operations', editorId: 'orcher.batch-operations', icon: 'batch' },
  engine: { title: 'Engine', editorId: 'orcher.engine', icon: 'engine' },
  'api-keys': { title: 'API keys', editorId: 'orcher.api-keys', icon: 'api-keys' },
  journal: { title: 'Journal', editorId: 'orcher.journal-viewer', icon: 'journal' },
  settings: { title: 'Settings', editorId: 'settings', icon: 'settings' },
};

/** Whether the engine holds any run; an engine that doesn't answer counts as empty */
async function engineHasRuns(): Promise<boolean> {
  try {
    const res = await apiFetch('/api/workflows/counts');
    return res.ok && ((await res.json()).total ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * The tab a browser path names: the reverse of useTabUrlSync, so that a link
 * to `/orcher/executions`, or a reload there, opens that page.
 */
function tabForPath(pathname: string) {
  const match = pathname.match(/^\/orcher\/(.+?)\/?$/);
  if (!match) return null;
  const rest = match[1];
  const known = LINKABLE_TABS[rest];
  if (known) return { ...known, uri: `orcher://${rest}` };
  const run = rest.match(/^workflows\/([^/]+)$/);
  if (run) {
    const id = decodeURIComponent(run[1]);
    return {
      title: id.slice(0, 16),
      editorId: 'orcher.workflow-detail',
      uri: `orcher://workflows/${run[1]}`,
      icon: 'workflow-detail',
    };
  }
  return null;
}

// Sync active tab URI to browser URL
function useTabUrlSync() {
  const { layout } = useWindowManager();

  useEffect(() => {
    // A preview is served from a path of its own, which a tab's path would replace
    if (!layout?.root || PREVIEW) return;

    const findActiveTab = (node: any): any => {
      if (node.type === 'tabGroup' && node.id === layout.activePaneId) {
        return node.tabs?.find((t: any) => t.id === node.activeTabId);
      }
      if (node.children) {
        for (const child of node.children) {
          const found = findActiveTab(child);
          if (found) return found;
        }
      }
      return null;
    };

    const activeTab = findActiveTab(layout.root);
    if (activeTab?.uri) {
      // Convert "orcher://workflows" -> "/orcher/workflows"
      const match = activeTab.uri.match(/^([^:]+):\/\/(.+)$/);
      if (match) {
        const path = '/' + match[1] + '/' + match[2];
        if (window.location.pathname !== path) {
          window.history.replaceState({}, '', path);
        }
      }
    }
  }, [layout, layout?.activePaneId]);
}

// ============ SIDEBAR MENUS ============


// ============ MAIN SHELL ============

function OrcherShell() {
  const { openTab } = useWindowManager();
  // Read before useTabUrlSync rewrites the address to the active tab's
  const initialPathRef = useRef(typeof window === 'undefined' ? '' : window.location.pathname);
  useTabUrlSync();

  // Show Welcome tab on first visit or version update, then the page the
  // address names, opened last so that it is the one in front
  const welcomeCheckedRef = useRef(false);
  useEffect(() => {
    if (welcomeCheckedRef.current) return;
    welcomeCheckedRef.current = true;
    (async () => {
      if (shouldShowWelcome()) {
        markWelcomeSeen();
        // An engine with runs opens on the overview; the setup guide is for an empty one
        const start = (await engineHasRuns()) ? 'home' : 'welcome';
        openTab({ ...LINKABLE_TABS[start], uri: `orcher://${start}` });
      }
      const linked = tabForPath(initialPathRef.current);
      if (linked) openTab(linked);
    })();
  }, [openTab]);
  const drawerStackRef = useRef<DrawerState[]>([]);
  const [drawerState, setDrawerState] = useState<DrawerState>({ type: null, id: null, title: '' });
  const drawerStateRef = useRef<DrawerState>({ type: null, id: null, title: '' });

  // Restore drawer state from sessionStorage after hydration
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem('orcher-drawer');
      if (stored) {
        const parsed = JSON.parse(stored);
        drawerStateRef.current = parsed;
        setDrawerState(parsed);
      }
    } catch { /* ignore */ }
  }, []);
  const [, forceUpdate] = useState(0);
  const { layout } = useWindowManager();

  // Persist drawer state to sessionStorage
  useEffect(() => {
    try {
      if (drawerState.type) {
        sessionStorage.setItem('orcher-drawer', JSON.stringify(drawerState));
      } else {
        sessionStorage.removeItem('orcher-drawer');
      }
    } catch { /* ignore */ }
  }, [drawerState]);

  const canGoBack = drawerStackRef.current.length > 0;

  const openDrawerImpl = useCallback((next: DrawerState) => {
    const prev = drawerStateRef.current;
    if (prev.type !== null) {
      drawerStackRef.current = [...drawerStackRef.current, prev];
    } else {
      drawerStackRef.current = [];
    }
    drawerStateRef.current = next;
    setDrawerState(next);
    forceUpdate((n) => n + 1);
  }, []);

  const openDrawer = useCallback((wf: { executionId: string; workflowId: string; workflowType: string }) => {
    openDrawerImpl({ type: 'workflow', id: wf.executionId, title: wf.workflowType, subtitle: wf.executionId.slice(0, 20) });
  }, [openDrawerImpl]);

  const openScheduleDrawer = useCallback((s: { id: string; name: string }) => {
    openDrawerImpl({ type: 'schedule', id: s.id, title: s.name, subtitle: s.id.slice(0, 20) });
  }, [openDrawerImpl]);

  const openWorkerDrawer = useCallback((w: { id: string; name: string }) => {
    openDrawerImpl({ type: 'worker', id: w.id, title: w.name || 'Worker', subtitle: w.id.slice(0, 20) });
  }, [openDrawerImpl]);

  const closeDrawer = useCallback(() => {
    drawerStackRef.current = [];
    drawerStateRef.current = { type: null, id: null, title: '' };
    setDrawerState({ type: null, id: null, title: '' });
    forceUpdate((n) => n + 1);
  }, []);

  const goBackDrawer = useCallback(() => {
    const stack = drawerStackRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    drawerStackRef.current = stack.slice(0, -1);
    drawerStateRef.current = prev;
    setDrawerState(prev);
    forceUpdate((n) => n + 1);
  }, []);

  const openInTab = useCallback(() => {
    if (drawerState.type === 'workflow' && drawerState.id) {
      openTab({
        title: drawerState.title || drawerState.id.slice(0, 16),
        editorId: 'orcher.workflow-detail',
        uri: `orcher://workflows/${drawerState.id}`,
        icon: 'workflow-detail',
        groupId: 'workflows',
      });
    }
  }, [drawerState, openTab]);

  const activityBarItems: ActivityBarItem[] = useMemo(
    () => [
      {
        id: 'home',
        icon: orcherActivityIcon('home'),
        label: 'Home',
        onClick: () => openTab({ ...HOME_TAB, uri: 'orcher://home' }),
      },
      {
        id: 'namespaces',
        icon: orcherActivityIcon('namespaces'),
        label: 'Namespaces',
        onClick: () => {
          openTab({
            title: 'Namespaces',
            editorId: 'orcher.namespaces-table',
            uri: 'orcher://namespaces',
            icon: 'namespaces',
          });
        },
      },
      {
        id: 'workflows',
        icon: orcherActivityIcon('workflows'),
        label: 'Workflows',
        onClick: () => openTab({ ...WORKFLOWS_TAB, uri: 'orcher://workflows' }),
      },
      {
        id: 'schedules',
        icon: orcherActivityIcon('schedules'),
        label: 'Schedules',
        onClick: () => {
          openTab({
            title: 'Schedules',
            editorId: 'orcher.schedules-table',
            uri: 'orcher://schedules',
            icon: 'schedules',
          });
        },
      },
      {
        id: 'workers',
        icon: orcherActivityIcon('workers'),
        label: 'Workers',
        onClick: () => {
          openTab({
            title: 'Workers',
            editorId: 'orcher.workers-table',
            uri: 'orcher://workers',
            icon: 'workers',
          });
        },
      },
      {
        id: 'releases',
        icon: orcherActivityIcon('releases'),
        label: 'Releases',
        onClick: () => {
          openTab({
            title: 'Releases',
            editorId: 'orcher.releases',
            uri: 'orcher://releases',
            icon: 'releases',
          });
        },
      },
      {
        id: 'batch',
        icon: orcherActivityIcon('batch'),
        label: 'Batch Operations',
        onClick: () => {
          openTab({
            title: 'Batch Operations',
            editorId: 'orcher.batch-operations',
            uri: 'orcher://batch-operations',
            icon: 'batch',
          });
        },
      },
    ],
    [openTab],
  );

  const openSettingsTab = useCallback(() => {
    openTab({
      title: 'Settings',
      editorId: 'settings',
      uri: 'orcher://settings',
      icon: 'settings',
    });
  }, [openTab]);

  const openApiKeysTab = useCallback(() => {
    openTab({ title: 'API keys', editorId: 'orcher.api-keys', uri: 'orcher://api-keys', icon: 'api-keys' });
  }, [openTab]);

  const openEngineTab = useCallback(() => {
    openTab({ title: 'Engine', editorId: 'orcher.engine', uri: 'orcher://engine', icon: 'engine' });
  }, [openTab]);

  const activityBarBottomItems: ActivityBarItem[] = useMemo(
    () => [
      {
        id: 'settings',
        icon: orcherActivityIcon('settings'),
        label: 'Settings',
        content: (
          <SettingsMenu
            onOpenSettings={openSettingsTab}
            onOpenApiKeys={openApiKeysTab}
            onOpenEngine={openEngineTab}
            onSignOut={storedApiKey() ? signOut : undefined}
          />
        ),
      },
    ],
    [openSettingsTab, openApiKeysTab, openEngineTab],
  );

  const [activityBarLabels] = useActivityBarLabels();
  const drawerElement = (
    <Drawer
      open={drawerState.type !== null}
      onClose={closeDrawer}
      title={drawerState.title || 'Detail'}
      subtitle={drawerState.subtitle}
      onOpenInTab={drawerState.type === 'workflow' ? openInTab : undefined}
      width={560}
      headerActions={canGoBack ? (
        <Button size="1" variant="ghost" color="gray" onClick={goBackDrawer} title="Back">
          <ChevronLeftIcon width={14} height={14} />
        </Button>
      ) : undefined}
    >
      {drawerState.type === 'workflow' && drawerState.id && (
        <WorkflowDetailEditor workflowId={drawerState.id} />
      )}
      {drawerState.type === 'schedule' && drawerState.id && (
        <ScheduleDetail scheduleId={drawerState.id} onClose={closeDrawer} onSelectWorkflow={(wf) => openDrawer(wf)} />
      )}
      {drawerState.type === 'worker' && drawerState.id && (
        <WorkerDetail workerId={drawerState.id} onSelectWorkflow={(wf) => {
          openDrawer(wf);
        }} />
      )}
    </Drawer>
  );

  return (
    <DrawerContext.Provider value={{ openDrawer, openScheduleDrawer, openWorkerDrawer, closeDrawer, activeDrawerId: drawerState.id, activeDrawerType: drawerState.type }}>
      <Shell
        renderEditor={renderEditor}
        header={
          <>
            <Header left={<GlobalNamespaceSelector />} />
            <ConnectionBanner />
          </>
        }
        breadcrumbBar={<BreadcrumbBar formatLabel={breadcrumbLabel} />}
        activityBarItems={activityBarItems}
        activityBarBottomItems={activityBarBottomItems}
        activityBarLabels={activityBarLabels}
        showLeftSidebar={false}
        iconResolver={orcherIconResolver}
        drawer={drawerElement}
        statusBarLeft={<OrcherFooterLeft />}
        statusBarRight={<OrcherFooterRight />}
      />
      <OrcherCommandPalette />
    </DrawerContext.Provider>
  );
}

export default function OrcherDashboard() {
  return (
    <EngineSignInGate>
    <WorkbenchProvider
      config={{
        theme: {
          appearance: 'dark',
          accentColor: 'gray',
        },
        plugins,
      }}
    >
      <ToastProvider position="bottom-right" defaultDuration={8000}>
        <NamespaceProvider>
          <OrcherShell />
        </NamespaceProvider>
      </ToastProvider>
    </WorkbenchProvider>
    </EngineSignInGate>
  );
}
