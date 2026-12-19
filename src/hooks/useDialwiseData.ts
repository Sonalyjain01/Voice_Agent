import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { toast } from 'sonner';
import {
  auth,
  createOwnedDoc,
  deleteOwnedDoc,
  ensureUserProfile,
  listOwnedCollection,
  makeSafeId,
  testConnection,
  updateOwnedDoc,
} from '../lib/firebase';
import { AGENT_TEMPLATES, STARTER_CONTACTS } from '../lib/starterTemplates';
import { type IndustryBlueprint } from '../lib/industryTemplates';
import {
  ActionRecord,
  ApprovalRequest,
  AuditLog,
  AutomationStateSnapshot,
  BusinessActionDefinition,
  BusinessOrder,
  CallRecord,
  Campaign,
  ComplianceEvent,
  Contact,
  DeveloperAppRecord,
  DeveloperWebhookRecord,
  FollowupTask,
  KnowledgeDoc,
  LiveOpsCall,
  MarketplaceConnectorRecord,
  OrgSettings,
  Organization,
  PurchaseOrder,
  SiteVisit,
  SuppressionEntry,
  UserProfile,
  VendorRecord,
  VoiceAgent,
  VoiceWidgetRecord,
  WorkflowDefinition,
  WorkflowNode,
} from '../types/dialwise';

export interface ProviderDiagnosticsResponse {
  appUrl: string;
  gcpProjectId: string;
  gcpRegion: string;
  geminiLiveRegion: string;
  providers: {
    geminiLive: { name: string; configured: boolean; missingEnvVars: string[]; mode: string; notes: string };
    geminiFlash: { name: string; configured: boolean; missingEnvVars: string[]; mode: string; notes: string };
    twilio: {
      name: string;
      configured: boolean;
      missingEnvVars: string[];
      supportsMediaStreams: boolean;
      supportsHumanTakeover: boolean;
      callerIdMasked: string | null;
      notes: string;
    };
    exotel: {
      name: string;
      configured: boolean;
      missingEnvVars: string[];
      supportsMediaStreams: boolean;
      supportsHumanTakeover: boolean;
      notes: string;
    };
    sip: {
      name: string;
      configured: boolean;
      missingEnvVars: string[];
      supportsMediaStreams: boolean;
      supportsHumanTakeover: boolean;
      notes: string;
    };
  };
}

export function useDialwiseData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [firestoreConnected, setFirestoreConnected] = useState(true);

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('all');
  const [orgSettings, setOrgSettings] = useState<OrgSettings | null>(null);

  const [allAgents, setAllAgents] = useState<VoiceAgent[]>([]);
  const [allKnowledgeDocs, setAllKnowledgeDocs] = useState<KnowledgeDoc[]>([]);
  const [allContacts, setAllContacts] = useState<Contact[]>([]);
  const [suppressionList, setSuppressionList] = useState<SuppressionEntry[]>([]);
  const [allCampaigns, setAllCampaigns] = useState<Campaign[]>([]);
  const [allCalls, setAllCalls] = useState<CallRecord[]>([]);
  const [allWorkflows, setAllWorkflows] = useState<WorkflowDefinition[]>([]);
  const [allBusinessActions, setAllBusinessActions] = useState<BusinessActionDefinition[]>([]);
  const [allActionRecords, setAllActionRecords] = useState<ActionRecord[]>([]);

  const [orders, setOrders] = useState<BusinessOrder[]>([]);
  const [siteVisits, setSiteVisits] = useState<SiteVisit[]>([]);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [followupTasks, setFollowupTasks] = useState<FollowupTask[]>([]);
  const [complianceEvents, setComplianceEvents] = useState<ComplianceEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [teamMembers, setTeamMembers] = useState<UserProfile[]>([]);
  const [developerApps, setDeveloperApps] = useState<DeveloperAppRecord[]>([]);
  const [developerWebhooks, setDeveloperWebhooks] = useState<DeveloperWebhookRecord[]>([]);
  const [voiceWidgets, setVoiceWidgets] = useState<VoiceWidgetRecord[]>([]);
  const [marketplaceConnectors, setMarketplaceConnectors] = useState<MarketplaceConnectorRecord[]>([]);

  const [liveCalls, setLiveCalls] = useState<LiveOpsCall[]>([]);
  const [automationState, setAutomationState] = useState<AutomationStateSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [diagnostics, setDiagnostics] = useState<ProviderDiagnosticsResponse | null>(null);
  const [skillsStatus, setSkillsStatus] = useState<{
    installed: boolean;
    repository?: string;
    commitShort?: string;
    totalSkills: number;
    totalPlugins: number;
    installPath?: string;
  } | null>(null);

  const opsWsRef = useRef<WebSocket | null>(null);

  // Startup Firestore connectivity probe
  useEffect(() => {
    testConnection().then((ok) => setFirestoreConnected(ok));
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        try {
          const p = (await ensureUserProfile({
            uid: fbUser.uid,
            email: fbUser.email,
            displayName: fbUser.displayName,
          })) as UserProfile;
          setProfile(p);
        } catch (err) {
          console.error(err);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const fetchServerStatus = useCallback(async () => {
    try {
      const [diagRes, skillsRes, autoRes] = await Promise.all([
        fetch('/api/integrations/status'),
        fetch('/api/skills-status'),
        fetch('/api/automation/state'),
      ]);
      if (diagRes.ok) setDiagnostics(await diagRes.json());
      if (skillsRes.ok) setSkillsStatus(await skillsRes.json());
      if (autoRes.ok) setAutomationState(await autoRes.json());
    } catch {
      // ignore transient network errors
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const uid = user.uid;
      const [
        orgList,
        settingsList,
        agentList,
        docList,
        contactList,
        suppList,
        campList,
        callList,
        workflowList,
        actionDefList,
        actionRecList,
        orderList,
        visitList,
        vendorList,
        poList,
        approvalList,
        taskList,
        compList,
        auditList,
        devAppsList,
        devWebhooksList,
        widgetsList,
        connectorsList,
      ] = await Promise.all([
        listOwnedCollection<Organization>('organizations', uid, 30),
        listOwnedCollection<OrgSettings>('org_settings', uid, 5),
        listOwnedCollection<VoiceAgent>('agents', uid, 50),
        listOwnedCollection<KnowledgeDoc>('knowledge_docs', uid, 50),
        listOwnedCollection<Contact>('contacts', uid, 100),
        listOwnedCollection<SuppressionEntry>('suppression_list', uid, 50),
        listOwnedCollection<Campaign>('campaigns', uid, 50),
        listOwnedCollection<CallRecord>('calls', uid, 50),
        listOwnedCollection<WorkflowDefinition>('workflows', uid, 50),
        listOwnedCollection<BusinessActionDefinition>('business_actions', uid, 50),
        listOwnedCollection<ActionRecord>('action_records', uid, 50),
        listOwnedCollection<BusinessOrder>('orders', uid, 50),
        listOwnedCollection<SiteVisit>('site_visits', uid, 50),
        listOwnedCollection<VendorRecord>('vendors', uid, 50),
        listOwnedCollection<PurchaseOrder>('purchase_orders', uid, 50),
        listOwnedCollection<ApprovalRequest>('approvals', uid, 50),
        listOwnedCollection<FollowupTask>('followup_tasks', uid, 50),
        listOwnedCollection<ComplianceEvent>('compliance_events', uid, 50),
        listOwnedCollection<AuditLog>('audit_logs', uid, 50),
        listOwnedCollection<DeveloperAppRecord>('developer_apps', uid, 50),
        listOwnedCollection<DeveloperWebhookRecord>('developer_webhooks', uid, 50),
        listOwnedCollection<VoiceWidgetRecord>('voice_widgets', uid, 50),
        listOwnedCollection<MarketplaceConnectorRecord>('integration_connectors', uid, 50),
      ]);

      setOrganizations(orgList);
      setOrgSettings(settingsList[0] || null);
      setAllAgents(agentList);
      setAllKnowledgeDocs(docList);
      setAllContacts(contactList);
      setSuppressionList(suppList);
      setAllCampaigns(campList);
      setAllCalls(callList);
      setAllWorkflows(workflowList);
      setAllBusinessActions(actionDefList);
      setAllActionRecords(actionRecList);
      setOrders(orderList);
      setSiteVisits(visitList);
      setVendors(vendorList);
      setPurchaseOrders(poList);
      setApprovals(approvalList);
      setFollowupTasks(taskList);
      setComplianceEvents(compList);
      setAuditLogs(auditList);
      setDeveloperApps(devAppsList);
      setDeveloperWebhooks(devWebhooksList);
      setVoiceWidgets(widgetsList);
      setMarketplaceConnectors(connectorsList);
      if (profile) {
        setTeamMembers([profile]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoading(false);
    }
  }, [user, profile]);

  useEffect(() => {
    fetchServerStatus();
  }, [fetchServerStatus]);

  useEffect(() => {
    if (authReady && user) {
      refreshAll();
    }
  }, [authReady, user, refreshAll]);

  // Tenant-isolated views based on activeOrgId ('all' shows across all organizations)
  const activeOrg = useMemo(
    () => (activeOrgId === 'all' ? null : organizations.find((o) => o.id === activeOrgId) || null),
    [organizations, activeOrgId]
  );

  const filterByOrg = useCallback(
    <T extends { orgId?: string }>(items: T[]): T[] => {
      if (activeOrgId === 'all') return items;
      return items.filter((item) => item.orgId === activeOrgId);
    },
    [activeOrgId]
  );

  const agents = useMemo(() => filterByOrg(allAgents), [allAgents, filterByOrg]);
  const knowledgeDocs = useMemo(() => filterByOrg(allKnowledgeDocs), [allKnowledgeDocs, filterByOrg]);
  const contacts = useMemo(() => filterByOrg(allContacts), [allContacts, filterByOrg]);
  const campaigns = useMemo(() => filterByOrg(allCampaigns), [allCampaigns, filterByOrg]);
  const calls = useMemo(() => filterByOrg(allCalls), [allCalls, filterByOrg]);
  const workflows = useMemo(() => filterByOrg(allWorkflows), [allWorkflows, filterByOrg]);
  const businessActions = useMemo(
    () => filterByOrg(allBusinessActions),
    [allBusinessActions, filterByOrg]
  );
  const actionRecords = useMemo(
    () => filterByOrg(allActionRecords),
    [allActionRecords, filterByOrg]
  );

  // Real-time /ws/ops connection for Live Calling Center
  useEffect(() => {
    if (!authReady || !user) return;
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/ops`);
      opsWsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ops:snapshot') {
            if (Array.isArray(msg.calls)) setLiveCalls(msg.calls);
            if (msg.automation) setAutomationState(msg.automation);
          } else if (msg.type === 'queue:snapshot' && msg.automation) {
            setAutomationState(msg.automation);
          } else if (msg.type === 'call:upserted' && msg.call) {
            const incoming: LiveOpsCall = msg.call;
            setLiveCalls((prev) => {
              const idx = prev.findIndex((c) => c.id === incoming.id);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = incoming;
                return copy;
              }
              return [incoming, ...prev];
            });
          } else if (msg.type === 'call:opt_out') {
            toast.warning('Caller opt-out detected during live call. Suppression updated.');
          }
        } catch {
          // ignore malformed WS frames
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      opsWsRef.current?.close();
    };
  }, [authReady, user]);

  const logAudit = useCallback(
    async (action: string, resourceType: string, detail: string, resourceId?: string) => {
      if (!user) return;
      const id = makeSafeId('audit');
      await createOwnedDoc(
        'audit_logs',
        id,
        user.uid,
        {
          ...(activeOrgId !== 'all' ? { orgId: activeOrgId } : {}),
          actorEmail: user.email || 'operator@dialwise.local',
          action,
          resourceType,
          resourceId: resourceId || '',
          detail: detail.slice(0, 580),
        },
        false
      );
    },
    [user, activeOrgId]
  );

  const logComplianceEvent = useCallback(
    async (
      eventType: ComplianceEvent['eventType'],
      detail: string,
      contactName?: string,
      phoneMasked?: string
    ) => {
      if (!user) return;
      const id = makeSafeId('comp');
      await createOwnedDoc(
        'compliance_events',
        id,
        user.uid,
        {
          eventType,
          contactName: contactName || '',
          phoneMasked: phoneMasked || '',
          detail: detail.slice(0, 480),
        },
        false
      );
    },
    [user]
  );

  /** Provisions any of the 12 industries or a brand-new Custom Industry as a live tenant organization. */
  const provisionIndustryOrganization = useCallback(
    async (blueprint: IndustryBlueprint, customOrgName?: string) => {
      if (!user) return null;
      setSeeding(true);
      try {
        const uid = user.uid;
        const orgId = makeSafeId('org');
        const orgName = (customOrgName || blueprint.sampleOrgName).trim();

        // 1. Organization tenant record
        await createOwnedDoc('organizations', orgId, uid, {
          name: orgName,
          industry: blueprint.name,
          description: blueprint.tagline,
          timezone: orgSettings?.timezone || 'Asia/Kolkata',
          callingWindowStart: orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
          jurisdiction: orgSettings?.jurisdiction || 'India (TRAI / DLT)',
          disclosureText: `Hello, I am an AI voice assistant calling on behalf of ${orgName}.`,
          defaultTelephonyProvider: diagnostics?.providers.twilio.configured ? 'twilio' : 'demo',
          planTier: 'Universal Enterprise',
        });

        // 2. Domain-specific AI Agent
        const agentId = makeSafeId('agent');
        await createOwnedDoc('agents', agentId, uid, {
          orgId,
          industry: blueprint.name,
          jobRole: blueprint.agent.jobRole,
          version: 1,
          versionHistory: [],
          name: blueprint.agent.name,
          templateType: blueprint.id,
          description: blueprint.tagline,
          segment: blueprint.defaultSegments[0] || 'Registered Customers',
          businessName: orgName,
          objective: blueprint.agent.objective,
          voiceName: blueprint.agent.voiceName,
          language: blueprint.agent.language,
          personality: 'Clear, empathetic, domain-grounded',
          speakingSpeed: 1.0,
          greeting: blueprint.agent.greeting,
          instructions: blueprint.agent.instructions,
          unknownAnswerFallback: blueprint.agent.unknownAnswerFallback,
          maxCallDurationSec: 420,
          silenceTimeoutSec: 8,
          allowedTools: blueprint.agent.allowedTools,
          restrictedTools: [],
          approvalRequiredTools: ['create_approval_request', 'send_authorized_payment_link'],
          validated: true,
          lastEvalScore: 94,
        });

        // 3. Domain-specific Knowledge Document
        await createOwnedDoc('knowledge_docs', makeSafeId('kdoc'), uid, {
          orgId,
          industry: blueprint.name,
          agentId,
          title: blueprint.knowledgeDoc.title,
          sourceType: blueprint.knowledgeDoc.sourceType,
          content: blueprint.knowledgeDoc.content,
          version: 1,
          status: 'indexed',
          chunkCount: Math.max(1, blueprint.knowledgeDoc.content.split('\n\n').length),
        });

        // 4. Sample Registered Contacts
        const createdContactIds: string[] = [];
        for (const c of blueprint.sampleContacts) {
          const cid = makeSafeId('contact');
          await createOwnedDoc('contacts', cid, uid, {
            orgId,
            sourceSystem: blueprint.sourceSystem,
            contactStatus: 'active',
            fullName: c.fullName,
            phone: c.phone,
            company: c.company,
            segment: c.segment,
            preferredLanguage: c.preferredLanguage,
            consentStatus: c.consentStatus,
            suppressed: c.suppressed,
            preferences: c.preferences,
            notes: `Provisioned via ${blueprint.name} blueprint`,
          });
          createdContactIds.push(cid);
        }

        // 5. Universal Business Actions
        for (const act of blueprint.businessActions) {
          await createOwnedDoc('business_actions', makeSafeId('act'), uid, {
            orgId,
            industry: blueprint.name,
            name: act.name,
            displayName: act.displayName,
            category: act.category,
            description: act.description,
            requiresApproval: act.requiresApproval,
            enabled: true,
            inputFields: act.inputFields,
          });
        }

        // 6. Visual Automation Workflow (9 nodes)
        const triggerNodeType =
          blueprint.workflow.triggerType === 'schedule'
            ? 'schedule_trigger'
            : blueprint.workflow.triggerType === 'event'
              ? 'event_trigger'
              : 'start_trigger';

        const starterNodes: WorkflowNode[] = [
          {
            id: 'n1',
            type: triggerNodeType,
            label:
              blueprint.workflow.triggerType === 'schedule'
                ? 'Schedule Trigger'
                : blueprint.workflow.triggerType === 'event'
                  ? 'Business Event Trigger'
                  : 'Rule Trigger',
            config: {
              schedule: blueprint.workflow.triggerDetail,
              eventName: blueprint.workflow.triggerDetail,
            },
          },
          {
            id: 'n2',
            type: 'contact_source',
            label: 'Detect Registered Contacts',
            config: { source: blueprint.sourceSystem },
          },
          {
            id: 'n3',
            type: 'contact_filter',
            label: 'Segment Filter',
            config: { segment: blueprint.defaultSegments[0] || 'All' },
          },
          {
            id: 'n4',
            type: 'consent_validation',
            label: '8-Rule Consent & DNC Gate',
            config: { strictCompliance: true },
          },
          {
            id: 'n5',
            type: 'ai_agent',
            label: `Assign ${blueprint.agent.name}`,
            config: { agentId },
          },
          {
            id: 'n6',
            type: 'knowledge_retrieval',
            label: 'Tenant RAG Grounding',
            config: { query: blueprint.agent.objective.slice(0, 80) },
          },
          {
            id: 'n7',
            type: 'make_phone_call',
            label: 'Autonomous AI Voice Call',
            config: { maxRetries: 2 },
          },
          {
            id: 'n8',
            type: 'execute_business_tool',
            label: blueprint.businessActions[0]?.displayName || 'Execute Business Action',
            config: { actionName: blueprint.businessActions[0]?.name || 'update_record' },
          },
          {
            id: 'n9',
            type: 'end_workflow',
            label: 'Archive & Sync Analytics',
            config: { logAudit: true },
          },
        ];

        await createOwnedDoc('workflows', makeSafeId('wf'), uid, {
          orgId,
          industry: blueprint.name,
          name: blueprint.workflow.name,
          description: blueprint.workflow.description,
          triggerType: blueprint.workflow.triggerType,
          enabled: true,
          version: 1,
          nodes: starterNodes,
          lastRunStatus: 'ready',
          runCount: 0,
        });

        // 7. Starter Campaign
        await createOwnedDoc('campaigns', makeSafeId('camp'), uid, {
          orgId,
          industry: blueprint.name,
          name: `${orgName} — ${blueprint.defaultSegments[0] || 'Core'} Outreach`,
          campaignType: blueprint.name,
          agentId,
          agentName: blueprint.agent.name,
          objective: blueprint.agent.objective,
          mode: 'demo',
          status: 'active',
          contactIds: createdContactIds,
          callingHoursStart: orgSettings?.callingWindowStart || '09:00',
          callingHoursEnd: orgSettings?.callingWindowEnd || '21:00',
          maxRetries: 2,
          dailyCallLimit: 100,
          attemptedCount: 0,
          connectedCount: 0,
          completedCount: 0,
          convertedCount: 0,
        });

        await logAudit(
          'provision_organization',
          'organizations',
          `Provisioned ${blueprint.name} organization "${orgName}" with agent, knowledge, contacts, business actions, and visual workflow.`,
          orgId
        );

        setActiveOrgId(orgId);
        await refreshAll();
        toast.success(`Launched ${blueprint.name} workspace: ${orgName}`);
        return orgId;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to provision organization.');
        return null;
      } finally {
        setSeeding(false);
      }
    },
    [user, orgSettings, diagnostics, logAudit, refreshAll]
  );

  /** Explicit user-triggered starter workspace initialization (never auto-runs on mount). */
  const seedStarterWorkspace = useCallback(async () => {
    if (!user) return;
    setSeeding(true);
    try {
      const uid = user.uid;

      if (!orgSettings) {
        await createOwnedDoc('org_settings', `settings_${uid.slice(0, 12)}`, uid, {
          orgName: 'Dialwise Universal Operations',
          timezone: 'Asia/Kolkata',
          callingWindowStart: '09:00',
          callingWindowEnd: '21:00',
          jurisdiction: 'India (TRAI / DLT)',
          dltEntityId: '',
          recordingEnabled: false,
          disclosureText:
            'Hello, I am an AI calling assistant calling on behalf of our organization.',
          defaultTelephonyProvider: diagnostics?.providers.twilio.configured ? 'twilio' : 'demo',
          defaultVoiceModel: 'gemini-4-live',
        });
      }

      const defaultOrgId = makeSafeId('org');
      await createOwnedDoc('organizations', defaultOrgId, uid, {
        name: 'Dialwise Multi-Domain Starter',
        industry: 'Cross-Industry',
        description: 'Pre-configured multi-domain starter workspace covering Sales, Retail, Procurement, and CSAT.',
        timezone: 'Asia/Kolkata',
        callingWindowStart: '09:00',
        callingWindowEnd: '21:00',
        jurisdiction: 'India (TRAI / DLT)',
        disclosureText:
          'Hello, I am an AI calling assistant calling on behalf of our organization.',
        defaultTelephonyProvider: diagnostics?.providers.twilio.configured ? 'twilio' : 'demo',
        planTier: 'Universal Enterprise',
      });

      const createdAgents: { id: string; name: string }[] = [];
      for (const tpl of AGENT_TEMPLATES) {
        const agentId = makeSafeId('agent');
        await createOwnedDoc('agents', agentId, uid, {
          orgId: defaultOrgId,
          industry: tpl.segment,
          jobRole: tpl.templateType.replace(/_/g, ' '),
          version: 1,
          versionHistory: [],
          name: tpl.name,
          templateType: tpl.templateType,
          description: tpl.description,
          segment: tpl.segment,
          businessName: tpl.businessName,
          objective: tpl.objective,
          voiceName: tpl.voiceName,
          language: tpl.language,
          personality: tpl.personality,
          speakingSpeed: 1.0,
          greeting: tpl.greeting,
          instructions: tpl.instructions,
          unknownAnswerFallback: tpl.unknownAnswerFallback,
          maxCallDurationSec: tpl.maxCallDurationSec,
          silenceTimeoutSec: 8,
          allowedTools: tpl.allowedTools,
          restrictedTools: tpl.restrictedTools,
          approvalRequiredTools: tpl.approvalRequiredTools,
          validated: true,
          lastEvalScore: 92,
        });
        createdAgents.push({ id: agentId, name: tpl.name });

        const docId = makeSafeId('kdoc');
        await createOwnedDoc('knowledge_docs', docId, uid, {
          orgId: defaultOrgId,
          industry: tpl.segment,
          agentId,
          title: tpl.starterKnowledge.title,
          sourceType: tpl.starterKnowledge.sourceType,
          content: tpl.starterKnowledge.content,
          version: 1,
          status: 'indexed',
          chunkCount: 2,
        });
      }

      const contactIds: string[] = [];
      for (const c of STARTER_CONTACTS) {
        const cid = makeSafeId('contact');
        await createOwnedDoc('contacts', cid, uid, {
          ...c,
          orgId: defaultOrgId,
          sourceSystem: 'Connected CRM Sync',
          contactStatus: 'active',
        });
        contactIds.push(cid);
      }

      await createOwnedDoc('vendors', makeSafeId('vendor'), uid, {
        vendorName: 'Deccan Pack Solutions',
        contactPerson: 'Nandini Kulkarni',
        phone: '+919740334455',
        category: 'Corrugated Packaging',
        deliveryStatus: 'on_track',
        latestQuoteAmount: 60000,
        expectedDeliveryDate: '2026-12-19',
        notes: 'Primary supplier for PO-4082.',
      });

      await createOwnedDoc('purchase_orders', makeSafeId('po'), uid, {
        poNumber: 'PO-4082',
        vendorName: 'Deccan Pack Solutions',
        itemsSummary: '2,000x Corrugated Packaging Cartons (Grade B)',
        amount: 60000,
        expectedDate: '2026-12-19',
        status: 'issued',
      });

      await createOwnedDoc('campaigns', makeSafeId('camp'), uid, {
        orgId: defaultOrgId,
        industry: 'Real Estate',
        name: 'Whitefield Q4 Ready-to-Move Leads',
        campaignType: 'Property Qualification',
        agentId: createdAgents[0].id,
        agentName: createdAgents[0].name,
        objective: 'Qualify 3 BHK Whitefield enquiries and book weekend site visits.',
        mode: 'demo',
        status: 'active',
        contactIds: contactIds.slice(0, 2),
        callingHoursStart: '09:00',
        callingHoursEnd: '21:00',
        maxRetries: 2,
        dailyCallLimit: 100,
        attemptedCount: 0,
        connectedCount: 0,
        completedCount: 0,
        convertedCount: 0,
      });

      await logAudit(
        'seed_starter_workspace',
        'workspace',
        'Loaded multi-domain starter workspace with 4 AI agents, knowledge sheets, 5 contacts, vendor PO, and starter campaign.'
      );
      setActiveOrgId('all');
      toast.success('Starter workspace initialized in Firestore.');
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load starter workspace.');
    } finally {
      setSeeding(false);
    }
  }, [user, orgSettings, diagnostics, logAudit, refreshAll]);

  /** Cleanly resets owned demo organizations/workflows/actions/agents/contacts for clean demos. */
  const resetDemoWorkspace = useCallback(async () => {
    if (!user) return;
    setSeeding(true);
    try {
      const deletableBatches: { col: string; ids: string[] }[] = [
        { col: 'workflows', ids: allWorkflows.map((x) => x.id) },
        { col: 'business_actions', ids: allBusinessActions.map((x) => x.id) },
        { col: 'action_records', ids: allActionRecords.map((x) => x.id) },
        { col: 'campaigns', ids: allCampaigns.map((x) => x.id) },
        { col: 'knowledge_docs', ids: allKnowledgeDocs.map((x) => x.id) },
        { col: 'agents', ids: allAgents.map((x) => x.id) },
        { col: 'contacts', ids: allContacts.map((x) => x.id) },
        { col: 'organizations', ids: organizations.map((x) => x.id) },
      ];
      for (const batch of deletableBatches) {
        for (const id of batch.ids) {
          await deleteOwnedDoc(batch.col, id);
        }
      }
      setActiveOrgId('all');
      await logAudit(
        'reset_demo_workspace',
        'workspace',
        'Cleared demo organizations, agents, knowledge, contacts, workflows, and action records.'
      );
      await refreshAll();
      toast.success('Workspace reset cleanly. Launch any industry blueprint to begin.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reset workspace.');
    } finally {
      setSeeding(false);
    }
  }, [
    user,
    allWorkflows,
    allBusinessActions,
    allActionRecords,
    allCampaigns,
    allKnowledgeDocs,
    allAgents,
    allContacts,
    organizations,
    logAudit,
    refreshAll,
  ]);

  const persistToolSideEffect = useCallback(
    async (sideEffect: { collection: string; record: Record<string, unknown> }) => {
      if (!user) return;
      const id = makeSafeId(sideEffect.collection.slice(0, 4));
      await createOwnedDoc(sideEffect.collection, id, user.uid, sideEffect.record);
      await logAudit(
        'tool_side_effect_persisted',
        sideEffect.collection,
        `Persisted validated AI tool output to ${sideEffect.collection}`,
        id
      );
      await refreshAll();
    },
    [user, logAudit, refreshAll]
  );

  const saveCompletedLiveCall = useCallback(
    async (
      live: LiveOpsCall,
      summaryData?: {
        summary?: string;
        outcome?: string;
        sentiment?: CallRecord['sentiment'];
        intent?: string;
        extractedDetails?: string;
      }
    ) => {
      if (!user) return;
      await createOwnedDoc('calls', live.id, user.uid, {
        ...(activeOrgId !== 'all' ? { orgId: activeOrgId } : {}),
        ...(activeOrg?.industry ? { industry: activeOrg.industry } : {}),
        campaignId: live.campaignId || '',
        campaignName: live.campaignName || '',
        contactId: live.contactId || '',
        contactName: live.contactName,
        contactPhoneMasked: live.contactPhoneMasked,
        segment: live.segment,
        agentId: live.agentId,
        agentName: live.agentName,
        mode: live.mode,
        provider: live.provider,
        providerCallId: live.providerCallId || '',
        status: live.status,
        durationSec: live.durationSec,
        outcome: summaryData?.outcome || (live.optOutDetected ? 'Opted Out' : 'Completed'),
        sentiment: summaryData?.sentiment || 'neutral',
        intent: summaryData?.intent || live.intent,
        summary: summaryData?.summary || 'Call completed and archived.',
        humanTakeover: live.humanTakeover,
        optOutDetected: live.optOutDetected,
        transcript: live.transcript.slice(0, 150),
        toolExecutions: live.toolExecutions.slice(0, 40),
        extractedDetails: summaryData?.extractedDetails || JSON.stringify(live.extractedDetails || {}),
        operatorNotes: live.operatorNotes || '',
      });

      if (live.optOutDetected && live.contactId) {
        const contact = allContacts.find((c) => c.id === live.contactId);
        if (contact) {
          await updateOwnedDoc('contacts', contact.id, {
            suppressed: true,
            consentStatus: 'revoked',
            lastCallOutcome: 'Opted Out',
          });
          await createOwnedDoc(
            'suppression_list',
            makeSafeId('supp'),
            user.uid,
            {
              ...(activeOrgId !== 'all' ? { orgId: activeOrgId } : {}),
              phone: contact.phone,
              reason: `Caller opt-out detected during call ${live.id}`,
              source: 'caller_opt_out',
            },
            false
          );
          await logComplianceEvent(
            'opt_out_detected',
            `Automatic suppression applied for ${contact.fullName} after opt-out during call ${live.id}.`,
            contact.fullName,
            live.contactPhoneMasked
          );
        }
      }
      await refreshAll();
    },
    [user, activeOrgId, activeOrg, allContacts, logComplianceEvent, refreshAll]
  );

  return {
    user,
    authReady,
    profile,
    loading,
    seeding,
    firestoreConnected,
    wsConnected,
    diagnostics,
    skillsStatus,
    organizations,
    activeOrgId,
    setActiveOrgId,
    activeOrg,
    orgSettings,
    agents,
    allAgents,
    knowledgeDocs,
    contacts,
    suppressionList,
    campaigns,
    calls,
    allCalls,
    workflows,
    businessActions,
    actionRecords,
    orders,
    siteVisits,
    vendors,
    purchaseOrders,
    approvals,
    followupTasks,
    complianceEvents,
    auditLogs,
    teamMembers,
    developerApps,
    developerWebhooks,
    voiceWidgets,
    marketplaceConnectors,
    liveCalls,
    automationState,
    setAutomationState,
    refreshAll,
    fetchServerStatus,
    seedStarterWorkspace,
    provisionIndustryOrganization,
    resetDemoWorkspace,
    logAudit,
    logComplianceEvent,
    persistToolSideEffect,
    saveCompletedLiveCall,
    createOwnedDoc: async (
      col: string,
      id: string,
      data: Record<string, unknown>,
      includeUpdatedAt = true
    ) => {
      if (!user) return;
      const scopedCols = [
        'agents',
        'knowledge_docs',
        'contacts',
        'campaigns',
        'calls',
        'workflows',
        'business_actions',
        'action_records',
        'suppression_list',
      ];
      const payload =
        activeOrgId !== 'all' && scopedCols.includes(col) && !data.orgId
          ? { ...data, orgId: activeOrgId }
          : data;
      await createOwnedDoc(col, id, user.uid, payload, includeUpdatedAt);
      await refreshAll();
    },
    updateOwnedDoc: async (col: string, id: string, patch: Record<string, unknown>) => {
      await updateOwnedDoc(col, id, patch);
      await refreshAll();
    },
    deleteOwnedDoc: async (col: string, id: string) => {
      await deleteOwnedDoc(col, id);
      await refreshAll();
    },
  };
}
