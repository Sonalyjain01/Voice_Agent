export interface IndustryBlueprint {
  id: string;
  name: string;
  tagline: string;
  sampleOrgName: string;
  defaultSegments: string[];
  sourceSystem: string;
  agent: {
    name: string;
    jobRole: string;
    voiceName: string;
    language: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
    objective: string;
    greeting: string;
    instructions: string;
    unknownAnswerFallback: string;
    allowedTools: string[];
  };
  knowledgeDoc: {
    title: string;
    sourceType: string;
    content: string;
  };
  sampleContacts: {
    fullName: string;
    phone: string;
    company: string;
    segment: string;
    preferredLanguage: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
    consentStatus: 'granted' | 'pending' | 'revoked';
    suppressed: boolean;
    preferences: string;
  }[];
  businessActions: {
    name: string;
    displayName: string;
    category:
      | 'Customer Management'
      | 'Scheduling'
      | 'Sales & Marketing'
      | 'Finance'
      | 'Support'
      | 'HR'
      | 'Operations'
      | 'Custom Integration';
    description: string;
    requiresApproval: boolean;
    inputFields: string[];
  }[];
  workflow: {
    name: string;
    description: string;
    triggerType: 'schedule' | 'event' | 'rule';
    triggerDetail: string;
  };
}

export const UNIVERSAL_INDUSTRY_BLUEPRINTS: IndustryBlueprint[] = [
  {
    id: 'healthcare',
    name: 'Healthcare',
    tagline: 'Patient coordination, appointment reminders & post-visit follow-ups',
    sampleOrgName: 'Apex Care Multispecialty Hospital',
    defaultSegments: ['Patients', 'Follow-Up Visits', 'Lab Reports'],
    sourceSystem: 'Hospital EHR / FHIR Sync',
    agent: {
      name: 'Apex Care Patient Coordinator',
      jobRole: 'Patient Appointment & Follow-Up Coordinator',
      voiceName: 'Zephyr',
      language: 'en-IN',
      objective: 'Confirm upcoming doctor appointments, share pre-visit prep instructions, and reschedule if needed.',
      greeting: 'Hello, I am an AI patient coordinator calling on behalf of Apex Care Hospital regarding your upcoming appointment.',
      instructions:
        'Verify patient comfort, confirm appointment slot, share fasting/report requirements strictly from verified clinic docs, never provide medical diagnoses, and escalate clinical symptoms to a nurse immediately.',
      unknownAnswerFallback: 'I cannot provide clinical advice. Let me connect you with our nursing desk right away.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: 'Apex Care Cardiology & Diagnostics Prep Policy',
      sourceType: 'policy',
      content: [
        'OPD Hours: Monday to Saturday, 8:30 AM to 6:30 PM at Indiranagar Main Wing.',
        'Fasting Lipid Profile & Glucose Test: Patients should fast for 10-12 hours (plain water allowed).',
        'Rescheduling Policy: Free rescheduling up to 4 hours before slot time via AI assistant or front desk.',
        'Emergency Rule: Any mention of chest pain, breathlessness, or acute distress must immediately trigger human nurse escalation.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Meera Krishnan',
        phone: '+919845102030',
        company: 'Outpatient #PT-8821',
        segment: 'Patients',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Cardiology review with Dr. Rao tomorrow 10:30 AM',
      },
      {
        fullName: 'Suresh Iyer',
        phone: '+919845102044',
        company: 'Outpatient #PT-8890',
        segment: 'Patients',
        preferredLanguage: 'hinglish',
        consentStatus: 'pending',
        suppressed: false,
        preferences: 'Awaiting SMS/verbal call consent',
      },
    ],
    businessActions: [
      {
        name: 'confirm_patient_appointment',
        displayName: 'Confirm / Reschedule Appointment',
        category: 'Scheduling',
        description: 'Updates appointment slot status in the Hospital EHR.',
        requiresApproval: false,
        inputFields: ['patientName', 'appointmentDate', 'doctorName', 'status'],
      },
      {
        name: 'escalate_clinical_nurse',
        displayName: 'Clinical Nurse Escalation',
        category: 'Support',
        description: 'Alerts on-duty clinical nurse for medical symptoms or urgent care.',
        requiresApproval: true,
        inputFields: ['patientName', 'urgency', 'notes'],
      },
    ],
    workflow: {
      name: '24-Hour Appointment Reminder & Reschedule Flow',
      description: 'Automatically contacts consented patients 24 hours before scheduled OPD visits.',
      triggerType: 'schedule',
      triggerDetail: 'Daily at 09:30 Asia/Kolkata for T+1 appointments',
    },
  },
  {
    id: 'banking_finance',
    name: 'Banking & Finance',
    tagline: 'EMI payment reminders, KYC follow-ups & account service workflows',
    sampleOrgName: 'FinTrust Capital Services',
    defaultSegments: ['EMI Reminders', 'KYC Pending', 'Wealth Clients'],
    sourceSystem: 'Core Banking / Loan Servicing ERP',
    agent: {
      name: 'FinTrust Payment & Service Advisor',
      jobRole: 'Loan Servicing & Payment Reminder Assistant',
      voiceName: 'Charon',
      language: 'en-IN',
      objective: 'Politely remind customers of upcoming EMI due dates, answer grace-period FAQs, and arrange authorized payment callbacks.',
      greeting: 'Hello, I am an AI service assistant calling on behalf of FinTrust Capital regarding your upcoming payment schedule.',
      instructions:
        'Be respectful and compliant with RBI fair-practice guidelines. Never ask for OTPs, PINs, or CVVs. Route fee waivers or restructuring requests to human approval.',
      unknownAnswerFallback: 'Let me have a licensed relationship officer review your account and call you back.',
      allowedTools: ['send_authorized_payment_link', 'create_approval_request', 'schedule_callback'],
    },
    knowledgeDoc: {
      title: 'FinTrust EMI Grace Period & Payment Policy',
      sourceType: 'policy',
      content: [
        'Auto-debit runs on the 5th of every month; 3-day grace window applies before late fees.',
        'Security Policy: FinTrust agents NEVER request OTP, card CVV, or netbanking passwords over phone.',
        'Restructuring or late-fee waiver requests require branch supervisor approval.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Vikramaditya Bose',
        phone: '+919830114422',
        company: 'Account #LN-4490',
        segment: 'EMI Reminders',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Upcoming installment INR 14,200 due in 3 days',
      },
    ],
    businessActions: [
      {
        name: 'record_payment_promise',
        displayName: 'Record Payment Commitment',
        category: 'Finance',
        description: 'Logs customer-confirmed payment date into Loan Servicing CRM.',
        requiresApproval: false,
        inputFields: ['accountRef', 'promisedDate', 'amount'],
      },
      {
        name: 'request_fee_waiver',
        displayName: 'Request Late Fee Waiver',
        category: 'Finance',
        description: 'Routes fee waiver request for mandatory supervisor approval.',
        requiresApproval: true,
        inputFields: ['accountRef', 'waiverAmount', 'reason'],
      },
    ],
    workflow: {
      name: 'Upcoming EMI Courtesy Reminder Workflow',
      description: 'Calls consented borrowers 3 days prior to EMI date and records payment commitments.',
      triggerType: 'event',
      triggerDetail: 'Event: invoice_due_in_3_days',
    },
  },
  {
    id: 'education',
    name: 'Education',
    tagline: 'Admission enquiries, counselor bookings & semester fee reminders',
    sampleOrgName: 'Nalanda Global Institute',
    defaultSegments: ['Admission Leads', 'Enrolled Students', 'Parents'],
    sourceSystem: 'Student SIS / Admissions CRM',
    agent: {
      name: 'Nalanda Admissions Counselor AI',
      jobRole: 'Admissions & Student Follow-Up Assistant',
      voiceName: 'Aoede',
      language: 'hinglish',
      objective: 'Answer course, scholarship, and deadline questions accurately and book 1-on-1 campus/online counseling sessions.',
      greeting: 'Hello! I am the AI admissions assistant calling from Nalanda Global Institute regarding your program enquiry.',
      instructions:
        'Quote tuition fees and eligibility only from official admissions brochures. Book counseling appointments and flag scholarship exceptions for admissions dean review.',
      unknownAnswerFallback: 'Let me schedule a call with our senior admissions counselor to give you the exact details.',
      allowedTools: ['schedule_callback', 'send_authorized_brochure', 'create_followup_task'],
    },
    knowledgeDoc: {
      title: '2026 Admissions Programs, Fees & Scholarship Guide',
      sourceType: 'faq',
      content: [
        'B.Tech Computer Science (4 Years): Annual tuition INR 2.4 Lakhs; merit scholarship up to 35% for 92%+ scores.',
        'MBA Analytics (2 Years): Annual tuition INR 3.8 Lakhs; application deadline March 31.',
        'Campus tours run Monday to Saturday from 10 AM to 4 PM.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Aarav Kulkarni',
        phone: '+919822334455',
        company: 'Applicant #ADM-2026-119',
        segment: 'Admission Leads',
        preferredLanguage: 'hinglish',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Enquired about B.Tech CS & hostel facilities',
      },
    ],
    businessActions: [
      {
        name: 'book_counseling_slot',
        displayName: 'Book Admissions Counseling',
        category: 'Scheduling',
        description: 'Reserves a counselor slot and sends course brochure.',
        requiresApproval: false,
        inputFields: ['applicantName', 'program', 'slotTime'],
      },
    ],
    workflow: {
      name: 'New Admission Enquiry Instant Follow-Up',
      description: 'Calls newly registered prospective students within 5 minutes of portal enquiry.',
      triggerType: 'event',
      triggerDetail: 'Event: admission_enquiry_created',
    },
  },
  {
    id: 'it_software',
    name: 'IT & Software',
    tagline: 'SaaS lead qualification, support triage & renewal outreach',
    sampleOrgName: 'CloudPulse Technologies',
    defaultSegments: ['Trial Signups', 'Enterprise Accounts', 'Support Tickets'],
    sourceSystem: 'HubSpot / Zendesk Sync',
    agent: {
      name: 'CloudPulse Solutions Qualifier',
      jobRole: 'SaaS SDR & Support Triage Agent',
      voiceName: 'Puck',
      language: 'en-US',
      objective: 'Qualify B2B product trial signups, gather team size and integration needs, and book solution-engineer demos.',
      greeting: 'Hi, I am an AI solutions assistant calling from CloudPulse Technologies following up on your workspace trial.',
      instructions:
        'Keep responses crisp. Quote standard pricing tiers only; route custom enterprise SLA/discounts to account executive approval.',
      unknownAnswerFallback: 'Great technical question—I will loop in a solutions architect for your demo call.',
      allowedTools: ['schedule_callback', 'create_approval_request', 'create_followup_task'],
    },
    knowledgeDoc: {
      title: 'CloudPulse SaaS Plans & SLA Overview',
      sourceType: 'pricing',
      content: [
        'Growth Plan: $99/month up to 15 seats, SSO optional, 99.9% uptime SLA.',
        'Enterprise Plan: Custom annual pricing, dedicated VPC peering, SOC2 Type II report, 24/7 support.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Nikhil Menon',
        phone: '+919900112233',
        company: 'FinStack Labs',
        segment: 'Trial Signups',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: '45 engineers evaluating observability connectors',
      },
    ],
    businessActions: [
      {
        name: 'create_support_ticket',
        displayName: 'Create Support Ticket',
        category: 'Support',
        description: 'Opens a tracked engineering support ticket in Zendesk/Jira.',
        requiresApproval: false,
        inputFields: ['accountName', 'severity', 'issueSummary'],
      },
      {
        name: 'book_saas_demo',
        displayName: 'Schedule Solutions Demo',
        category: 'Sales & Marketing',
        description: 'Qualifies lead and schedules a solutions-engineer call.',
        requiresApproval: false,
        inputFields: ['leadName', 'teamSize', 'preferredDate'],
      },
    ],
    workflow: {
      name: 'Inactive Trial Qualification Rule',
      description: 'Automatically calls consented trial signups inactive for 72 hours.',
      triggerType: 'rule',
      triggerDetail: 'Rule: trial_age > 3d AND onboarding_incomplete == true',
    },
  },
  {
    id: 'hr_recruitment',
    name: 'HR & Recruitment',
    tagline: 'Automated candidate screening & interview scheduling',
    sampleOrgName: 'TalentBridge Staffing',
    defaultSegments: ['Candidates', 'Shortlisted', 'Hiring Managers'],
    sourceSystem: 'Greenhouse / Workday HRMS',
    agent: {
      name: 'TalentBridge Screening Coordinator',
      jobRole: 'Technical Recruiter Assistant',
      voiceName: 'Kore',
      language: 'en-IN',
      objective: 'Conduct structured initial candidate screening (experience, notice period, location) and book hiring-manager interviews.',
      greeting: 'Hello, I am an AI recruiting coordinator calling on behalf of TalentBridge regarding your recent job application.',
      instructions:
        'Follow fair, unbiased structured screening questions. Never negotiate compensation beyond published bands; escalate offer exceptions to HR manager.',
      unknownAnswerFallback: 'I will note that for the hiring manager so they can cover it during your interview.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'create_approval_request'],
    },
    knowledgeDoc: {
      title: 'Senior Full-Stack Engineer Role Brief & Interview Process',
      sourceType: 'faq',
      content: [
        'Role: Senior Full-Stack Engineer (Hybrid Bangalore, 3 days/week).',
        'Required Experience: 4+ years TypeScript, React, cloud backend services.',
        'Interview Stages: 1) AI Screening (5 min), 2) Technical Pairing (45 min), 3) System Design & Culture Fit.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Sneha Joshi',
        phone: '+919765432109',
        company: 'Applicant #JOB-509',
        segment: 'Candidates',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: '5 yrs React/Node, 30-day notice period',
      },
    ],
    businessActions: [
      {
        name: 'schedule_candidate_interview',
        displayName: 'Schedule Candidate Interview',
        category: 'HR',
        description: 'Records screening outcome and books technical interview slot.',
        requiresApproval: false,
        inputFields: ['candidateName', 'role', 'interviewSlot', 'noticePeriod'],
      },
    ],
    workflow: {
      name: 'New Job Application Screening Flow',
      description: 'Calls consented applicants automatically after application submission.',
      triggerType: 'event',
      triggerDetail: 'Event: job_application_received',
    },
  },
  {
    id: 'retail_ecommerce',
    name: 'Retail & E-commerce',
    tagline: 'Wholesale restock orders, delivery updates & post-order CSAT',
    sampleOrgName: 'Veda Fresh Wholesale & Retail',
    defaultSegments: ['Retailers', 'Online Buyers', 'VIP Accounts'],
    sourceSystem: 'Shopify / ERP Order Sync',
    agent: {
      name: 'Veda Order & CSAT Desk',
      jobRole: 'Retail Order & Customer Experience Assistant',
      voiceName: 'Aoede',
      language: 'hinglish',
      objective: 'Confirm wholesale restock orders, resolve delivery queries, and capture post-delivery customer feedback.',
      greeting: 'Namaste! I am the AI order assistant calling from Veda Fresh regarding your store restock and recent delivery.',
      instructions:
        'Verify SKU quantities from catalog. Orders above INR 50,000 or discounts above 10% require human supervisor approval.',
      unknownAnswerFallback: 'Let me have our regional distributor confirm stock availability and call you back.',
      allowedTools: ['get_product_details', 'create_order', 'create_customer_feedback', 'create_approval_request'],
    },
    knowledgeDoc: {
      title: 'Veda Fresh Wholesale SKU Catalog & Discount Policy',
      sourceType: 'catalog',
      content: [
        'Classic Assam Tea 500g Carton (24 packs): INR 4,200/carton. Dispatch within 24 hours.',
        'Cold-Pressed Almond Oil 1L Case (12 bottles): INR 7,800/case.',
        'Standard volume discount up to 8%; anything above 10% requires regional manager approval.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Ananya Verma',
        phone: '+919811223344',
        company: 'Metro Mart Retail',
        segment: 'Retailers',
        preferredLanguage: 'hinglish',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Bi-weekly restock of Tea & Oils',
      },
    ],
    businessActions: [
      {
        name: 'create_retail_order',
        displayName: 'Create Verified Order',
        category: 'Operations',
        description: 'Submits validated SKU order to ERP; auto-routes orders >₹50,000 for approval.',
        requiresApproval: false,
        inputFields: ['retailerName', 'itemsSummary', 'totalAmount'],
      },
    ],
    workflow: {
      name: 'Weekly Retailer Restock Call Schedule',
      description: 'Calls opted-in partner stores every Monday morning to confirm restock quantities.',
      triggerType: 'schedule',
      triggerDetail: 'Weekly Mon 10:00 Asia/Kolkata',
    },
  },
  {
    id: 'logistics',
    name: 'Logistics',
    tagline: 'Delivery slot confirmation, freight dispatch & exception coordination',
    sampleOrgName: 'SwiftHaul Express Logistics',
    defaultSegments: ['Consignees', 'Fleet Partners', 'Warehouse Hubs'],
    sourceSystem: 'TMS / Shipment Webhook',
    agent: {
      name: 'SwiftHaul Dispatch Coordinator',
      jobRole: 'Delivery & Shipment Coordination AI',
      voiceName: 'Fenrir',
      language: 'hinglish',
      objective: 'Confirm recipient availability before heavy-freight dispatch and reschedule failed delivery attempts.',
      greeting: 'Hello, I am an AI dispatch coordinator calling from SwiftHaul Express regarding your scheduled shipment delivery.',
      instructions:
        'Confirm delivery address readiness and gate-pass requirements. Log reschedules immediately into TMS.',
      unknownAnswerFallback: 'Let me check with our hub supervisor and send you an updated ETA.',
      allowedTools: ['check_delivery_status', 'schedule_callback', 'create_followup_task'],
    },
    knowledgeDoc: {
      title: 'SwiftHaul Delivery Windows & Freight Policy',
      sourceType: 'policy',
      content: [
        'Delivery Slots: Morning (9 AM - 1 PM) and Afternoon (2 PM - 6 PM).',
        'Re-attempt Policy: Up to 3 free delivery attempts before hub hold.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Rajeshwari Logistics Desk',
        phone: '+919740556677',
        company: 'AWB #SH-99301',
        segment: 'Consignees',
        preferredLanguage: 'hinglish',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Heavy pallet delivery requires loading dock slot',
      },
    ],
    businessActions: [
      {
        name: 'confirm_delivery_slot',
        displayName: 'Confirm Delivery Slot',
        category: 'Operations',
        description: 'Locks confirmed delivery window and gate instructions in TMS.',
        requiresApproval: false,
        inputFields: ['awbNumber', 'recipientName', 'confirmedWindow'],
      },
    ],
    workflow: {
      name: 'Out-for-Delivery Confirmation Trigger',
      description: 'Calls consignees automatically when shipment status shifts to out_for_delivery.',
      triggerType: 'event',
      triggerDetail: 'Event: shipment_out_for_delivery',
    },
  },
  {
    id: 'manufacturing',
    name: 'Manufacturing',
    tagline: 'Preventive maintenance reminders, supplier PO follow-ups & dealer sync',
    sampleOrgName: 'Kaveri Industrial Systems',
    defaultSegments: ['Vendors', 'Industrial Dealers', 'Plant Clients'],
    sourceSystem: 'SAP / Procurement ERP',
    agent: {
      name: 'Kaveri Supply & Maintenance AI',
      jobRole: 'Supplier PO & Equipment Maintenance Coordinator',
      voiceName: 'Charon',
      language: 'en-IN',
      objective: 'Confirm supplier PO dispatch dates, capture price-change alerts, and schedule preventive machine servicing.',
      greeting: 'Hello, I am an AI procurement and service coordinator calling on behalf of Kaveri Industrial Systems.',
      instructions:
        'Confirm exact PO numbers and dispatch dates. Any raw material price increase must be routed to procurement approval.',
      unknownAnswerFallback: 'I will escalate this specification query to our plant engineering lead.',
      allowedTools: ['check_delivery_status', 'create_vendor_quote_request', 'create_approval_request'],
    },
    knowledgeDoc: {
      title: 'Preventive Maintenance & Supplier SLA Guide',
      sourceType: 'policy',
      content: [
        'CNC Press Preventive Maintenance: Required every 1,000 operating hours; service duration 3 hours.',
        'Supplier PO Variance: Price revisions above 3% require procurement head sign-off.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Nandini Kulkarni',
        phone: '+919740334455',
        company: 'Deccan Pack Solutions',
        segment: 'Vendors',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Active supplier for PO-4082',
      },
    ],
    businessActions: [
      {
        name: 'schedule_machine_maintenance',
        displayName: 'Schedule Preventive Maintenance',
        category: 'Operations',
        description: 'Books field technician visit for industrial equipment.',
        requiresApproval: false,
        inputFields: ['plantName', 'machineId', 'serviceDate'],
      },
    ],
    workflow: {
      name: 'PO Dispatch Verification Workflow',
      description: 'Automatically follows up with vendors 48 hours before PO due dates.',
      triggerType: 'schedule',
      triggerDetail: 'Daily 10:00 AM for POs due in 48h',
    },
  },
  {
    id: 'hospitality',
    name: 'Hospitality',
    tagline: 'Hotel reservations, check-in preferences & VIP guest communication',
    sampleOrgName: 'Serene Palms Resort & Suites',
    defaultSegments: ['Upcoming Guests', 'Event Bookings', 'Loyalty Members'],
    sourceSystem: 'Opera PMS / Booking Engine',
    agent: {
      name: 'Serene Palms Guest Concierge',
      jobRole: 'Reservation & Pre-Arrival Concierge AI',
      voiceName: 'Zephyr',
      language: 'en-IN',
      objective: 'Confirm check-in ETA, airport pickup needs, dietary preferences, and room upgrades.',
      greeting: 'Warm greetings! I am the AI guest concierge calling from Serene Palms Resort regarding your upcoming stay.',
      instructions:
        'Deliver warm hospitality tone. Confirm arrival time and airport transfer; route complimentary upgrades to duty manager approval.',
      unknownAnswerFallback: 'Let me check with our front office manager and confirm that for you shortly.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'create_approval_request'],
    },
    knowledgeDoc: {
      title: 'Serene Palms Resort Check-In & Amenities Guide',
      sourceType: 'faq',
      content: [
        'Standard Check-in: 2:00 PM | Check-out: 11:00 AM. Early check-in subject to availability.',
        'Airport Sedan Transfer: INR 1,800 one-way; complimentary for Suite bookings.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Devika Sharma',
        phone: '+919820778899',
        company: 'Reservation #SP-7721',
        segment: 'Upcoming Guests',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Ocean Suite, arriving Friday evening',
      },
    ],
    businessActions: [
      {
        name: 'update_guest_reservation',
        displayName: 'Update Reservation Preferences',
        category: 'Customer Management',
        description: 'Saves ETA, airport transfer, and dietary preferences in PMS.',
        requiresApproval: false,
        inputFields: ['guestName', 'eta', 'airportPickup', 'specialRequests'],
      },
    ],
    workflow: {
      name: 'Pre-Arrival Guest Concierge Call',
      description: 'Calls upcoming consented guests 24 hours before check-in.',
      triggerType: 'schedule',
      triggerDetail: 'Daily at 11:00 AM for T+1 check-ins',
    },
  },
  {
    id: 'insurance',
    name: 'Insurance',
    tagline: 'Policy enquiries, renewal reminders & claim status updates',
    sampleOrgName: 'ShieldGuard Insurance Advisors',
    defaultSegments: ['Renewal Due', 'New Policy Leads', 'Active Claims'],
    sourceSystem: 'Policy Admin System',
    agent: {
      name: 'ShieldGuard Renewal Advisor AI',
      jobRole: 'Policy Renewal & Service Assistant',
      voiceName: 'Kore',
      language: 'hinglish',
      objective: 'Remind policyholders of upcoming policy renewals, explain coverage basics from policy sheets, and arrange advisor callbacks.',
      greeting: 'Hello, I am an AI policy assistant calling from ShieldGuard Insurance regarding your upcoming renewal.',
      instructions:
        'Disclose AI identity clearly. Never guarantee claim payouts or alter underwriting terms; route coverage changes to licensed advisor approval.',
      unknownAnswerFallback: 'Let me schedule a call with a licensed insurance advisor to review your exact policy terms.',
      allowedTools: ['send_authorized_payment_link', 'schedule_callback', 'create_approval_request'],
    },
    knowledgeDoc: {
      title: 'Health & Motor Policy Renewal FAQ',
      sourceType: 'policy',
      content: [
        'No-Claim Bonus (NCB): Up to 50% renewal discount for claim-free policy years.',
        'Grace Period: 30 days for health policies; motor policies must renew before expiry for continuous cover.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Prakash Nair',
        phone: '+919845667788',
        company: 'Policy #SG-HL-9021',
        segment: 'Renewal Due',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Family Floater renewal due in 10 days',
      },
    ],
    businessActions: [
      {
        name: 'send_renewal_quote',
        displayName: 'Send Authorized Renewal Quote',
        category: 'Finance',
        description: 'Dispatches official renewal quote & payment link after approval.',
        requiresApproval: true,
        inputFields: ['policyNumber', 'holderName', 'premiumAmount'],
      },
    ],
    workflow: {
      name: '15-Day Policy Renewal Outreach Rule',
      description: 'Calls opted-in policyholders 15 days before policy expiration.',
      triggerType: 'rule',
      triggerDetail: 'Rule: days_to_expiry <= 15 AND renewal_paid == false',
    },
  },
  {
    id: 'real_estate',
    name: 'Real Estate',
    tagline: 'Property buyer qualification, RERA Q&A & site-visit scheduling',
    sampleOrgName: 'Horizon Estates India',
    defaultSegments: ['Property Leads', 'Site Visits', 'Channel Partners'],
    sourceSystem: 'Real Estate CRM / Portal Leads',
    agent: {
      name: 'Horizon Property Qualifier',
      jobRole: 'Lead Qualification & Site-Visit Agent',
      voiceName: 'Zephyr',
      language: 'en-IN',
      objective: 'Qualify residential buyers on budget, BHK preference, and possession timeline, then schedule weekend site visits.',
      greeting: 'Hello, I am an AI property advisor calling on behalf of Horizon Estates regarding your apartment enquiry.',
      instructions:
        'Quote RERA numbers, carpet area, and base prices strictly from verified property sheets. Never promise unapproved price discounts.',
      unknownAnswerFallback: 'Let me have our senior property specialist verify that and get back to you.',
      allowedTools: ['get_property_details', 'schedule_site_visit', 'send_authorized_brochure'],
    },
    knowledgeDoc: {
      title: 'Horizon Greens Whitefield RERA & Pricing Sheet',
      sourceType: 'property_sheet',
      content: [
        '2 BHK (1,240 sq.ft): Starting INR 88 Lakhs | 3 BHK (1,680 sq.ft): Starting INR 1.18 Crore.',
        'RERA ID: PRM/KA/RERA/1251/446. Ready-to-move with clubhouse, pool & EV charging.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Rohan Mehta',
        phone: '+919820112233',
        company: 'Portal Lead #RE-402',
        segment: 'Property Leads',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Interested in 3 BHK Whitefield, budget ~₹1.1Cr',
      },
    ],
    businessActions: [
      {
        name: 'book_property_site_visit',
        displayName: 'Book Property Site Visit',
        category: 'Scheduling',
        description: 'Schedules guided site tour and assigns relationship manager.',
        requiresApproval: false,
        inputFields: ['leadName', 'propertyName', 'visitDate', 'bhkPreference'],
      },
    ],
    workflow: {
      name: 'Instant Property Lead Qualification Flow',
      description: 'Automatically detects new portal enquiries, validates consent, qualifies buyer, and books site visit.',
      triggerType: 'event',
      triggerDetail: 'Event: property_lead_created',
    },
  },
  {
    id: 'professional_services',
    name: 'Professional Services',
    tagline: 'Client follow-ups, tax/legal consultation booking & document collection',
    sampleOrgName: 'Veritas Advisory & Legal LLP',
    defaultSegments: ['Advisory Clients', 'Consultation Leads', 'Compliance Deadlines'],
    sourceSystem: 'Practice Management CRM',
    agent: {
      name: 'Veritas Client Coordinator AI',
      jobRole: 'Client Consultation & Document Follow-Up Agent',
      voiceName: 'Charon',
      language: 'en-IN',
      objective: 'Schedule partner consultations and follow up on pending compliance/filing documents before deadlines.',
      greeting: 'Good day, I am an AI client coordinator calling on behalf of Veritas Advisory regarding your upcoming filing consultation.',
      instructions:
        'Be concise and confidential. Never give formal legal or tax opinions; schedule partner consultations for advisory questions.',
      unknownAnswerFallback: 'I will note that question for our managing partner ahead of your scheduled consultation.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: 'Client Consultation & Document Checklist',
      sourceType: 'faq',
      content: [
        'Initial 30-minute partner consultation slots available Mon-Fri 10 AM - 5 PM.',
        'Quarterly GST / Corporate Compliance checklist must be uploaded 5 business days before filing date.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Siddharth Malhotra',
        phone: '+919810998877',
        company: 'Apex Exports Pvt Ltd',
        segment: 'Advisory Clients',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Quarterly audit consultation',
      },
    ],
    businessActions: [
      {
        name: 'book_partner_consultation',
        displayName: 'Book Partner Consultation',
        category: 'Scheduling',
        description: 'Reserves calendar slot with senior legal/tax partner.',
        requiresApproval: false,
        inputFields: ['clientName', 'practiceArea', 'slotDate'],
      },
    ],
    workflow: {
      name: 'Pending Document Deadline Reminder',
      description: 'Calls consented advisory clients with pending compliance documents 5 days before deadline.',
      triggerType: 'rule',
      triggerDetail: 'Rule: docs_pending == true AND deadline_days <= 5',
    },
  },
  {
    id: 'gyms_fitness',
    name: 'Gyms & Fitness Centers',
    tagline: 'Membership renewals, personal training upsells, trial follow-ups & reactivation',
    sampleOrgName: 'IronPulse Fitness Studio',
    defaultSegments: ['Expiring Members', 'Trial Visitors', 'Inactive Members'],
    sourceSystem: 'Gym Management / Mindbody Sync',
    agent: {
      name: 'IronPulse Membership Advisor',
      jobRole: 'Fitness Membership Renewal & Trial Coordinator',
      voiceName: 'Puck',
      language: 'hinglish',
      objective:
        'Remind members whose memberships expire within 15 days, share authorized renewal discounts, answer plan questions, and schedule a trainer callback.',
      greeting:
        'Hi! I am an AI fitness coordinator calling on behalf of IronPulse Fitness Studio regarding your upcoming membership renewal.',
      instructions:
        'Be energetic, friendly, and concise. Share only verified membership tiers and renewal offers from uploaded gym knowledge docs. Book a front-desk or trainer callback when interested. Respect opt-outs immediately.',
      unknownAnswerFallback:
        'Let me have our club manager confirm that personal training package and call you back shortly.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'send_authorized_payment_link', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: 'IronPulse Membership Tiers & Renewal Offers',
      sourceType: 'pricing',
      content: [
        'Quarterly Plan: ₹4,999 (Early Renewal Offer: ₹4,299 + 1 free body composition assessment if renewed before expiry).',
        'Annual All-Access Plan: ₹14,999 (Early Renewal Offer: 2 bonus months free + 2 complimentary PT sessions).',
        'Club Timings: 5:30 AM to 10:30 PM daily across Indiranagar & Koramangala branches.',
        'Freeze Policy: Annual members can pause membership up to 30 days with 48-hour notice.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Rohan Malhotra',
        phone: '+919845301122',
        company: 'Member #GYM-402 · Annual Plan',
        segment: 'Expiring Members',
        preferredLanguage: 'hinglish',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Membership expires in 10 days; evening strength training; Bengaluru',
      },
      {
        fullName: 'Sneha Deshmukh',
        phone: '+919845309988',
        company: 'Trial Pass #TR-91',
        segment: 'Trial Visitors',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Attended Zumba trial class; interested in quarterly renewal; Bengaluru',
      },
    ],
    businessActions: [
      {
        name: 'schedule_membership_renewal_callback',
        displayName: 'Schedule Renewal / Trainer Callback',
        category: 'Scheduling',
        description: 'Books a renewal consultation or free PT assessment in the gym booking calendar.',
        requiresApproval: false,
        inputFields: ['memberName', 'planInterest', 'preferredCallbackSlot'],
      },
      {
        name: 'apply_renewal_offer_link',
        displayName: 'Send Authorized Renewal Offer Link',
        category: 'Sales & Marketing',
        description: 'Dispatches the verified early-renewal payment link to a consented member.',
        requiresApproval: false,
        inputFields: ['memberName', 'planName', 'offerCode'],
      },
    ],
    workflow: {
      name: '15-Day Membership Expiry Renewal Flow',
      description: 'Automatically contacts eligible members expiring within 15 days with early renewal perks.',
      triggerType: 'rule',
      triggerDetail: 'Rule: membership_status == expiring_soon AND days_left <= 15',
    },
  },
  {
    id: 'beauty_salons',
    name: 'Beauty Salons & Parlours',
    tagline: 'Appointment confirmations, festive grooming offers & loyal client reactivation',
    sampleOrgName: 'Velvet Bloom Salon & Spa',
    defaultSegments: ['VIP Clients', 'Festive Offer List', 'Upcoming Appointments'],
    sourceSystem: 'Salon POS / Zenoti Booking Sync',
    agent: {
      name: 'Velvet Bloom Concierge',
      jobRole: 'Salon Booking & Festive Offer Specialist',
      voiceName: 'Aoede',
      language: 'en-IN',
      objective:
        'Confirm salon bookings, invite opted-in regulars to seasonal spa & styling offers, and book preferred stylist slots.',
      greeting:
        'Hello! I am an AI concierge calling on behalf of Velvet Bloom Salon and Spa to share your appointment and seasonal privilege details.',
      instructions:
        'Use a warm, polite tone. Quote only published service packages from uploaded salon menus. Confirm stylist availability via callback or booking tool, and honor DNC requests immediately.',
      unknownAnswerFallback:
        'Let me check with our senior stylist at the reception desk and confirm your exact slot shortly.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: 'Velvet Bloom Services & Festive Glow Packages',
      sourceType: 'catalog',
      content: [
        'Festive Glow Combo: Hair Spa + Organic Facial + Manicure at ₹2,999 (regularly ₹4,200) valid Tue–Fri.',
        'Bridal Pre-Grooming Trial: Complimentary 30-min consultation with Senior Stylist Ananya.',
        'Salon Hours: 10:00 AM to 8:30 PM, Tuesday to Sunday (Closed Mondays).',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Nisha Kapoor',
        phone: '+919820776611',
        company: 'Gold Member · 6 Visits',
        segment: 'VIP Clients',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Last visit 45 days ago; prefers weekend keratin & facial; Mumbai',
      },
    ],
    businessActions: [
      {
        name: 'book_salon_appointment',
        displayName: 'Book / Confirm Salon Slot',
        category: 'Scheduling',
        description: 'Reserves a service slot with the requested stylist.',
        requiresApproval: false,
        inputFields: ['clientName', 'servicePackage', 'preferredSlot'],
      },
    ],
    workflow: {
      name: 'Festive Salon Package & Slot Booking Flow',
      description: 'Reaches opted-in loyal salon clients with seasonal offers and confirms stylist slots.',
      triggerType: 'schedule',
      triggerDetail: 'Schedule: Thu 11:00 Asia/Kolkata',
    },
  },
  {
    id: 'restaurants_cafes',
    name: 'Restaurants & Cafes',
    tagline: 'Table reservations, catering follow-ups, festive tasting invites & diner feedback',
    sampleOrgName: 'Saffron Courtyard Kitchen',
    defaultSegments: ['Loyalty Diners', 'Table Reservations', 'Private Event Leads'],
    sourceSystem: 'Restaurant POS / Table Reservation Sync',
    agent: {
      name: 'Saffron Courtyard Host AI',
      jobRole: 'Reservation & Diner Experience Host',
      voiceName: 'Kore',
      language: 'hinglish',
      objective:
        'Confirm weekend table bookings, invite loyalty guests to festive tasting menus, and collect post-dining CSAT feedback.',
      greeting:
        'Namaste! I am an AI host calling on behalf of Saffron Courtyard Kitchen regarding your reservation and dining experience.',
      instructions:
        'Be hospitable and brief. Share only verified seating timings, festive menu prices, and dietary options from uploaded restaurant docs. Escalate large corporate catering quotes over ₹50,000 for manager approval.',
      unknownAnswerFallback:
        'Let me connect you with our restaurant manager to confirm custom menu or allergy requests.',
      allowedTools: ['schedule_callback', 'create_customer_feedback', 'create_approval_request', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: 'Saffron Courtyard Menu, Timings & Group Dining Policy',
      sourceType: 'catalog',
      content: [
        'Dining Hours: Lunch 12:00 PM – 3:30 PM, Dinner 7:00 PM – 11:30 PM daily.',
        'Weekend Chef Tasting Menu: ₹1,499 per guest (Veg & Non-Veg options, live acoustic music Fri–Sun).',
        'Private Dining Room: Seats up to 24 guests; advance deposit required for groups above 12.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Kabir Sethi',
        phone: '+919811442290',
        company: 'Loyalty Diner · 4 Visits',
        segment: 'Loyalty Diners',
        preferredLanguage: 'hinglish',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Booked anniversary dinner last month; prefers outdoor seating; Delhi NCR',
      },
    ],
    businessActions: [
      {
        name: 'confirm_table_reservation',
        displayName: 'Confirm Table Reservation',
        category: 'Scheduling',
        description: 'Updates party size, seating preference, and confirmation status.',
        requiresApproval: false,
        inputFields: ['guestName', 'partySize', 'reservationTime'],
      },
    ],
    workflow: {
      name: 'Weekend Reservation Confirmation & CSAT Flow',
      description: 'Confirms evening reservations 4 hours ahead and sends post-dinner feedback calls.',
      triggerType: 'schedule',
      triggerDetail: 'Schedule: Fri-Sun 14:30 Asia/Kolkata',
    },
  },
  {
    id: 'coaching_institutes',
    name: 'Coaching Institutes',
    tagline: 'Demo class scheduling, batch counseling, scholarship invites & parent updates',
    sampleOrgName: 'Vertex JEE & UPSC Academy',
    defaultSegments: ['Admission Leads', 'Demo Class Attendees', 'Enrolled Parents'],
    sourceSystem: 'EdTech LeadSquared / Admissions CRM',
    agent: {
      name: 'Vertex Academic Counselor AI',
      jobRole: 'Admissions & Demo Class Counselor',
      voiceName: 'Zephyr',
      language: 'hinglish',
      objective:
        'Follow up with students/parents who inquired about new batches, explain scholarship test dates, and book free demo classes.',
      greeting:
        'Hello, I am an AI academic counselor calling from Vertex Academy regarding your recent batch inquiry.',
      instructions:
        'Answer batch schedules, fee structures, and scholarship dates strictly from verified academy brochures. Never promise guaranteed ranks or unauthorized fee waivers. Book counseling callbacks for fee installment queries.',
      unknownAnswerFallback:
        'Let me have our senior academic counselor call you with exact batch and scholarship eligibility details.',
      allowedTools: ['schedule_callback', 'send_authorized_brochure', 'create_followup_task', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: 'Vertex Academy 2027 Batch Schedule & Scholarship Policy',
      sourceType: 'faq',
      content: [
        'Foundation & Target Batches: Morning (7:30 AM) and Evening (4:30 PM), Offline + Hybrid modes.',
        'National Scholarship Test: Next Sunday at 10:00 AM — up to 60% tuition scholarship based on score.',
        'Free Demo Class: 2 complimentary trial sessions available before enrollment.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Ananya Verma (Parent Inquiry)',
        phone: '+919833221144',
        company: 'Class 11 JEE Aspirant',
        segment: 'Admission Leads',
        preferredLanguage: 'hinglish',
        consentStatus: 'granted',
        suppressed: false,
        preferences: 'Downloaded brochure yesterday; prefers evening hybrid batch; Pune',
      },
    ],
    businessActions: [
      {
        name: 'book_demo_class_slot',
        displayName: 'Book Free Demo Class / Counseling',
        category: 'Scheduling',
        description: 'Registers an eligible student for an upcoming demo lecture or counseling session.',
        requiresApproval: false,
        inputFields: ['studentName', 'targetExam', 'preferredSlot'],
      },
    ],
    workflow: {
      name: 'Inquiry-to-Demo Class Conversion Flow',
      description: 'Calls newly registered coaching inquiries within 15 minutes to book a free demo class.',
      triggerType: 'event',
      triggerDetail: 'Event: brochure_downloaded_with_consent',
    },
  },
];

export const UNIVERSAL_CAMPAIGN_OBJECTIVES: string[] = [
  'New Customer Acquisition',
  'Product Promotion',
  'Service Promotion',
  'Seasonal & Festive Offers',
  'Membership Renewal',
  'Appointment Reminders',
  'Customer Reactivation',
  'Lead Qualification',
  'Customer Feedback',
  'Customer Satisfaction Surveys',
  'Event Invitations',
  'Payment Reminders',
  'Subscription Renewal',
  'Booking Confirmations',
  'Follow-Up Calls',
  'Customer Retention',
  'Upselling & Cross-Selling',
  'Custom Business Campaign',
];

export interface UniversalCampaignTemplate {
  id: string;
  businessCategory: string;
  title: string;
  objective: string;
  promptExample: string;
  defaultHours: { start: string; end: string };
}

export const UNIVERSAL_CAMPAIGN_TEMPLATES: UniversalCampaignTemplate[] = [
  {
    id: 'gym_renewal',
    businessCategory: 'Gyms & Fitness Centers',
    title: 'Gym 15-Day Membership Renewal',
    objective: 'Membership Renewal',
    promptExample:
      'Create a campaign for my gym. Contact eligible existing members whose memberships expire in the next 15 days. Tell them about our early renewal offer, answer questions from gym pricing docs, and schedule a trainer callback if they are interested.',
    defaultHours: { start: '09:30', end: '20:30' },
  },
  {
    id: 'salon_festive',
    businessCategory: 'Beauty Salons & Parlours',
    title: 'Salon Festive Glow Promotion',
    objective: 'Seasonal & Festive Offers',
    promptExample:
      'Create a festive offer campaign for my beauty salon targeting opted-in VIP clients who have not visited in 30 days. Share our Festive Glow Combo package and book a preferred stylist slot.',
    defaultHours: { start: '10:00', end: '19:30' },
  },
  {
    id: 'restaurant_reactivation',
    businessCategory: 'Restaurants & Cafes',
    title: 'Weekend Tasting Menu & Table Booking',
    objective: 'Event Invitations',
    promptExample:
      'Invite our opted-in loyalty diners to our weekend chef tasting menu at Saffron Courtyard, answer dietary or timing questions, and confirm table reservations.',
    defaultHours: { start: '11:00', end: '19:00' },
  },
  {
    id: 'coaching_demo',
    businessCategory: 'Coaching Institutes',
    title: 'Scholarship & Free Demo Class Drive',
    objective: 'Lead Qualification',
    promptExample:
      'Follow up with eligible student and parent inquiries from our coaching institute CRM, explain Sunday scholarship test timings, and book a free demo class callback.',
    defaultHours: { start: '10:00', end: '20:00' },
  },
  {
    id: 'clinic_reminders',
    businessCategory: 'Hospitals & Clinics',
    title: 'OPD Appointment & Prep Reminder',
    objective: 'Appointment Reminders',
    promptExample:
      'Call consented patients with upcoming clinic appointments tomorrow, confirm attendance, share fasting instructions from verified clinic policy, and escalate clinical questions to a nurse.',
    defaultHours: { start: '09:00', end: '18:30' },
  },
  {
    id: 'ecommerce_upsell',
    businessCategory: 'E-Commerce & Retail',
    title: 'Repeat Buyer Reorder & Cross-Sell',
    objective: 'Upselling & Cross-Selling',
    promptExample:
      'Contact eligible repeat buyers and retailers to check delivery satisfaction, share new seasonal catalog bundles, and capture reorder quantities with approval for orders above ₹50,000.',
    defaultHours: { start: '10:00', end: '19:00' },
  },
];

export function buildCustomIndustryBlueprint(customIndustryName: string, orgName: string): IndustryBlueprint {
  const cleanIndustry = customIndustryName.trim() || 'Custom Enterprise';
  const cleanOrg = orgName.trim() || `${cleanIndustry} Operations`;
  return {
    id: `custom_${cleanIndustry.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name: cleanIndustry,
    tagline: `Custom configured autonomous voice workflows for ${cleanIndustry}`,
    sampleOrgName: cleanOrg,
    defaultSegments: ['Registered Customers', 'Priority Leads', 'Operations Partners'],
    sourceSystem: 'Connected Business CRM / API',
    agent: {
      name: `${cleanOrg} AI Voice Agent`,
      jobRole: `${cleanIndustry} Specialist Assistant`,
      voiceName: 'Zephyr',
      language: 'en-IN',
      objective: `Engage registered ${cleanIndustry} stakeholders, answer domain FAQs from uploaded knowledge, and execute authorized business actions.`,
      greeting: `Hello, I am an AI voice assistant calling on behalf of ${cleanOrg}. How can I assist you today?`,
      instructions: `Operate strictly within ${cleanOrg} policies and uploaded knowledge documents. Never fabricate facts. Route sensitive commitments to human approval.`,
      unknownAnswerFallback: 'Let me have a team specialist verify that information and follow up with you.',
      allowedTools: ['schedule_callback', 'create_followup_task', 'create_approval_request', 'transfer_to_human'],
    },
    knowledgeDoc: {
      title: `${cleanOrg} Core Service & Policy Guide`,
      sourceType: 'faq',
      content: [
        `${cleanOrg} operates in the ${cleanIndustry} domain with automated customer coordination.`,
        'Business Hours: Monday to Saturday, 9:00 AM to 6:00 PM local time.',
        'Escalation Rule: Complex requests, pricing exceptions, or complaints route immediately to human operators.',
      ].join('\n\n'),
    },
    sampleContacts: [
      {
        fullName: 'Aisha Kapoor',
        phone: '+919820445566',
        company: `${cleanIndustry} Client #101`,
        segment: 'Registered Customers',
        preferredLanguage: 'en-IN',
        consentStatus: 'granted',
        suppressed: false,
        preferences: `Opted in for ${cleanIndustry} updates and follow-ups`,
      },
    ],
    businessActions: [
      {
        name: 'record_custom_workflow_outcome',
        displayName: `Record ${cleanIndustry} Outcome`,
        category: 'Custom Integration',
        description: `Persists structured conversation outcomes for ${cleanOrg}.`,
        requiresApproval: false,
        inputFields: ['contactName', 'outcome', 'nextAction'],
      },
    ],
    workflow: {
      name: `${cleanIndustry} Autonomous Outreach Flow`,
      description: `Detects eligible ${cleanIndustry} contacts, verifies consent/DNC, runs AI call, and executes business action.`,
      triggerType: 'event',
      triggerDetail: 'Event: new_registered_contact',
    },
  };
}
