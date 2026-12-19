export type Programme = {
  slug: string;
  name: string;
  level: string;
  duration: string;
  mode: string;
  summary: string;
  units: string[];
  outcomes: string[];
};

export const programmes: Programme[] = [
  {
    slug: "diploma-business-management",
    name: "Diploma in Business Management",
    level: "Diploma (TVET Level 6)",
    duration: "2 years, 4 semesters",
    mode: "Online, with a work attachment",
    summary:
      "Learn how a business runs: finance, marketing, people and operations. You'll work through cases from Kenyan businesses and finish with a supervised attachment.",
    units: [
      "Principles of Management",
      "Business Communication",
      "Financial Accounting",
      "Entrepreneurship",
      "Marketing Management",
      "Business Law",
      "Human Resource Management",
      "Industrial Attachment",
    ],
    outcomes: [
      "Plan and run the main functions of a small or medium-sized business",
      "Prepare and interpret basic financial statements",
      "Design a viable business plan and pitch it to financiers",
    ],
  },
  {
    slug: "certificate-digital-marketing",
    name: "Certificate in Digital Marketing",
    level: "Certificate (TVET Level 5)",
    duration: "1 year, 2 semesters",
    mode: "Online",
    summary:
      "Learn to run social media, search, content and analytics for Kenyan businesses. You'll work on live campaigns, not just read about them.",
    units: [
      "Digital Marketing Foundations",
      "Social Media Strategy",
      "Search Engine Optimisation",
      "Content Creation",
      "Marketing Analytics",
      "Capstone Campaign Project",
    ],
    outcomes: [
      "Plan and run a multi-channel digital campaign end to end",
      "Read and act on campaign analytics",
      "Build a portfolio of live campaign work",
    ],
  },
  {
    slug: "diploma-accounting-finance",
    name: "Diploma in Accounting & Finance",
    level: "Diploma (TVET Level 6)",
    duration: "2 years, 4 semesters",
    mode: "Online, with a work attachment",
    summary:
      "From bookkeeping to management accounting. You'll practise on simulated ledgers and audit exercises as well as studying the theory.",
    units: [
      "Financial Accounting I & II",
      "Cost Accounting",
      "Taxation",
      "Auditing Principles",
      "Management Accounting",
      "Industrial Attachment",
    ],
    outcomes: [
      "Maintain a full set of books for a small business",
      "Prepare statutory tax computations",
      "Support an internal or external audit process",
    ],
  },
  {
    slug: "certificate-office-digital-skills",
    name: "Certificate in Office & Digital Skills",
    level: "Certificate (TVET Level 4)",
    duration: "6 months",
    mode: "Online",
    summary:
      "A good first step after secondary school. You'll learn office software, email and everyday digital skills, and get ready for a diploma or a job.",
    units: [
      "Computer Applications",
      "Business Communication",
      "Digital Literacy",
      "Records Management",
    ],
    outcomes: [
      "Use common office and cloud tools with confidence",
      "Write and speak professionally at work",
    ],
  },
];

export function getProgrammeBySlug(slug: string) {
  return programmes.find((p) => p.slug === slug);
}
