/** The sample tenders behind state-portals.ts: illustrative ids, values and texts from real public buyers. */

export type Portal = 'mahatenders' | 'nprocure';

export interface StateTender {
  portal: Portal;
  id: string; // the portal's own tender id
  ref: string; // the buyer's reference number
  title: string;
  buyer: string;
  department: string;
  office: string;
  valueRupees: number | null;
  emdRupees: number | null;
  publishH: number; // hours from the start of today (IST); negative = published earlier
  closeH: number;
  queued?: boolean; // published later through the control endpoint
  software?: {
    scope: string[];
    turnoverLakh?: number;
    experienceYears?: number;
    contractMonths: number;
    documents: string[];
    prebidH?: number;
  };
  corrigendumShiftH?: number; // a change notice already published for this tender
}

export const D = 24;

// ---------- software tenders (the ones the connectors must not miss) ----------

const SOFTWARE: StateTender[] = [
  {
    // The same project as GeM bid GEM/2026/B/7740311, posted again on the state portal under its own number.
    // Same buyer, near-identical title, value within 2% and close dates within 3 days: rule 3 suggests a match.
    portal: 'mahatenders',
    id: '2026_PMC_904211_1',
    ref: 'PMC/IT/2026-27/18',
    title: 'Development of Mobile Application and Web Portal for Citizen Grievance Redressal',
    buyer: 'Pune Municipal Corporation',
    department: 'Information Technology Department',
    office: 'Pune',
    valueRupees: 4_250_000,
    emdRupees: 42_500,
    publishH: -6,
    closeH: 13 * D + 15,
    software: {
      contractMonths: 18,
      turnoverLakh: 50,
      experienceYears: 2,
      prebidH: 4 * D + 11,
      documents: ['Experience Certificates', 'Turnover Certificate', 'Technical Proposal', 'Udyam Registration'],
      scope: [
        'Design and development of an Android and iOS mobile app and a web portal for citizens to register grievances with photo and location, and track their status.',
        'Officer workflow modules with escalation, an analytics dashboard and integration with the existing ERP using REST API.',
        'Maintenance and support for 12 months after go-live.',
      ],
    },
  },
  {
    portal: 'mahatenders',
    id: '2026_NMC_887302_1',
    ref: 'NMC/TAX/IT/2026/41',
    title: 'Design, Development and Maintenance of Property Tax Web Portal and Mobile App',
    buyer: 'Nagpur Municipal Corporation',
    department: 'Property Tax Department',
    office: 'Nagpur',
    valueRupees: 18_500_000,
    emdRupees: 185_000,
    publishH: -26,
    closeH: 9 * D + 15,
    corrigendumShiftH: 72,
    software: {
      contractMonths: 36,
      turnoverLakh: 150,
      experienceYears: 3,
      documents: [
        'Experience Certificates',
        'Audited Balance Sheets',
        'Technical Proposal',
        'CMMI Level 3 Certificate',
      ],
      scope: [
        'Development of a web portal and mobile application for property tax assessment, online payment and receipts, integrated with the payment gateway.',
        'Data migration of 6 lakh property records from the existing database and a GIS-based property search.',
        'Annual maintenance and support of the software for 3 years after go-live.',
      ],
    },
  },
  {
    portal: 'mahatenders',
    id: '2026_NSK_912877_1',
    ref: 'NSK/GRV/2026-27/07',
    queued: true,
    title: 'Development of Online Grievance Redressal System for Nashik Municipal Corporation',
    buyer: 'Nashik Municipal Corporation',
    department: 'Information Technology Cell',
    office: 'Nashik',
    valueRupees: 4_800_000,
    emdRupees: 48_000,
    publishH: 0,
    closeH: 15 * D + 15,
    software: {
      contractMonths: 24,
      turnoverLakh: 40,
      experienceYears: 2,
      documents: ['Experience Certificates', 'Turnover Certificate', 'Technical Proposal'],
      scope: [
        'Development of a web application and mobile app for grievance registration, tracking and escalation, with SMS alerts and an officer dashboard.',
        'Maintenance and support for 24 months.',
      ],
    },
  },
  {
    // "Software" in the title, but the work is cameras and cabling (EC-35): rejected on the title.
    portal: 'mahatenders',
    id: '2026_POL_879910_1',
    ref: 'SP/SOL/CCTV/2026/12',
    title: 'Supply and Installation of CCTV Cameras with Video Management Software at Police Stations',
    buyer: 'Superintendent of Police, Solapur Rural',
    department: 'Home Department',
    office: 'Solapur',
    valueRupees: 9_600_000,
    emdRupees: 96_000,
    publishH: -9,
    closeH: 11 * D + 15,
  },
  {
    portal: 'nprocure',
    id: '521407',
    ref: 'GUDM/IT/IFMS/2026/03',
    title:
      'Design, Development, Implementation and Maintenance of Integrated Financial Management System (IFMS) for Urban Local Bodies',
    buyer: 'Gujarat Urban Development Mission',
    department: 'Urban Development and Urban Housing Department',
    office: 'Gandhinagar',
    valueRupees: 24_000_000,
    emdRupees: 480_000,
    publishH: -30,
    closeH: 16 * D + 18,
    software: {
      contractMonths: 60,
      turnoverLakh: 500,
      experienceYears: 5,
      documents: [
        'Audited Balance Sheets',
        'Experience Certificates',
        'CMMI Level 3 Certificate',
        'Technical Proposal',
      ],
      scope: [
        'Design, development and implementation of an integrated financial management system for 170 urban local bodies: budgeting, accounting, payroll and pension modules.',
        'Integration with the state treasury system and payment gateways using API, and a management dashboard.',
        'Operation and maintenance of the application for five years.',
      ],
    },
  },
  {
    portal: 'nprocure',
    id: '521893',
    ref: 'GIL/eNagar/AMC/2026/11',
    title: 'Annual Maintenance and Enhancement of e-Nagar Citizen Services Application',
    buyer: 'Gujarat Informatics Limited',
    department: 'Department of Science and Technology',
    office: 'Gandhinagar',
    valueRupees: 3_600_000,
    emdRupees: 72_000,
    publishH: -14,
    closeH: 10 * D + 18,
    software: {
      contractMonths: 24,
      turnoverLakh: 50,
      experienceYears: 2,
      documents: ['Experience Certificates', 'Turnover Certificate', 'Technical Proposal', 'GST Registration'],
      scope: [
        'Maintenance and enhancement of the existing e-Nagar web application for citizen services: bug fixes, change requests and new modules.',
        'Upgrade of the application framework and database, and support for the mobile app.',
      ],
    },
  },
  {
    portal: 'nprocure',
    id: '522140',
    ref: 'GTU/ADM/2026/22',
    queued: true,
    title: 'Development of Online Admission Portal for Affiliated Colleges',
    buyer: 'Gujarat Technological University',
    department: 'Education Department',
    office: 'Ahmedabad',
    valueRupees: 1_850_000,
    emdRupees: 37_000,
    publishH: 0,
    closeH: 12 * D + 18,
    software: {
      contractMonths: 12,
      turnoverLakh: 25,
      experienceYears: 1,
      documents: ['Experience Certificates', 'Turnover Certificate', 'Technical Proposal'],
      scope: [
        'Development of an online admission portal with application forms, merit lists, fee payment and an admin dashboard for affiliated colleges.',
        'Hosting support and maintenance for 12 months.',
      ],
    },
  },
];

// ---------- works and goods (most of every state portal) ----------

/** Small deterministic generator, so the same rows (and document hashes) come back after a restart. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 2 ** 32;
  };
}

const MAHA_PLACES = [
  'Pune',
  'Nashik',
  'Satara',
  'Kolhapur',
  'Solapur',
  'Nagpur',
  'Amravati',
  'Latur',
  'Jalna',
  'Ratnagiri',
  'Sangli',
  'Ahmednagar',
];

const GUJ_PLACES = [
  'Ahmedabad',
  'Surat',
  'Vadodara',
  'Rajkot',
  'Bhavnagar',
  'Jamnagar',
  'Gandhinagar',
  'Anand',
  'Bharuch',
  'Mehsana',
  'Junagadh',
  'Kutch',
];

// Every template names works, goods or a non-software service, as almost all real state portal rows do.
const WORKS: { title: string; buyer: (p: string) => string; department: string; min: number; max: number }[] = [
  {
    title: 'Construction of CC Road from {p} Bus Stand to Market Yard',
    buyer: (p) => `Executive Engineer, Public Works Division ${p}`,
    department: 'Public Works Department',
    min: 30,
    max: 400,
  },
  {
    title: 'Repair of Building of Zilla Parishad School at {p}',
    buyer: (p) => `Zilla Parishad ${p}`,
    department: 'Rural Development Department',
    min: 5,
    max: 60,
  },
  {
    title: 'Supply of Medicines and Surgical Items for District Hospital {p}',
    buyer: (p) => `Civil Surgeon, District Hospital ${p}`,
    department: 'Public Health Department',
    min: 10,
    max: 200,
  },
  {
    title: 'Providing and Laying Drainage Line in Ward No. 7, {p}',
    buyer: (p) => `${p} Municipal Council`,
    department: 'Urban Development Department',
    min: 8,
    max: 120,
  },
  {
    title: 'Electrical Works for Taluka Office Building, {p}',
    buyer: (p) => `Executive Engineer, PWD Electrical Division ${p}`,
    department: 'Public Works Department',
    min: 4,
    max: 40,
  },
  {
    title: 'Hiring of Vehicle for Taluka Health Office {p}',
    buyer: (p) => `District Health Officer ${p}`,
    department: 'Public Health Department',
    min: 2,
    max: 15,
  },
  {
    title: 'Housekeeping Services for Civil Hospital {p}',
    buyer: (p) => `Civil Surgeon, District Hospital ${p}`,
    department: 'Public Health Department',
    min: 10,
    max: 90,
  },
  {
    title: 'Annual Maintenance Contract of Lifts at Collectorate, {p}',
    buyer: (p) => `Collector Office ${p}`,
    department: 'Revenue Department',
    min: 2,
    max: 12,
  },
  {
    title: 'Supply of Furniture for Anganwadi Centres in {p} Block',
    buyer: (p) => `Child Development Project Officer, ${p}`,
    department: 'Women and Child Development Department',
    min: 5,
    max: 50,
  },
  {
    title: 'Painting Work of Primary Health Centre at {p}',
    buyer: (p) => `Zilla Parishad ${p}`,
    department: 'Rural Development Department',
    min: 2,
    max: 20,
  },
  {
    title: 'Supply of Desktop Computers and Printers for Tahsil Office {p}',
    buyer: (p) => `Tahsildar ${p}`,
    department: 'Revenue Department',
    min: 5,
    max: 40,
  },
  {
    title: 'Security Guard Services for Market Yard, {p}',
    buyer: (p) => `Agricultural Produce Market Committee ${p}`,
    department: 'Cooperation Department',
    min: 6,
    max: 60,
  },
  {
    title: 'Construction of Minor Bridge on Village Road near {p}',
    buyer: (p) => `Executive Engineer, Public Works Division ${p}`,
    department: 'Public Works Department',
    min: 80,
    max: 600,
  },
  {
    title: 'Supply of Chemicals for Water Treatment Plant, {p}',
    buyer: (p) => `Water Supply and Sanitation Division ${p}`,
    department: 'Water Supply Department',
    min: 5,
    max: 80,
  },
];

function worksFor(portal: Portal, count: number, seed: number, firstId: number): StateTender[] {
  const r = rng(seed);
  const places = portal === 'mahatenders' ? MAHA_PLACES : GUJ_PLACES;
  const out: StateTender[] = [];
  for (let i = 0; i < count; i++) {
    const w = WORKS[Math.floor(r() * WORKS.length)]!;
    const p = places[Math.floor(r() * places.length)]!;
    const lakh = Math.round(w.min + r() * (w.max - w.min));
    const value = lakh * 100_000;
    const n = firstId + i;
    const id =
      portal === 'mahatenders' ? `2026_MAH_${String(800_000 + n * 37).padStart(6, '0')}_1` : String(500_000 + n);
    out.push({
      portal,
      id,
      ref: `${portal === 'mahatenders' ? 'MH' : 'GJ'}/${p.slice(0, 3).toUpperCase()}/2026-27/${100 + i}`,
      title: w.title.replace('{p}', p),
      buyer: w.buyer(p),
      department: w.department,
      office: p,
      // About a third of Gujarat rows and most NIC rows show no value in the list.
      valueRupees: portal === 'nprocure' && r() < 0.7 ? value : null,
      emdRupees: Math.round(value * 0.01),
      publishH: -Math.round(1 + r() * 70),
      closeH: Math.round((4 + r() * 20) * D) + 15,
    });
  }
  return out;
}

export const STATE_TENDERS: StateTender[] = [
  ...SOFTWARE,
  ...worksFor('mahatenders', 14, 11, 1), // published before today: more than one home page's worth
  ...worksFor('mahatenders', 30, 23, 100).map((t) => ({ ...t, queued: true, publishH: 0 })), // the churn that can outrun a 10-row feed
  ...worksFor('nprocure', 160, 37, 1),
  ...worksFor('nprocure', 12, 41, 400).map((t) => ({ ...t, queued: true, publishH: 0 })),
];
