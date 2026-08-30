import { normalizeForMatch } from "../analysis/text";

/**
 * Career themes — the domains a person's evidence actually places them in.
 *
 * This is a lookup table, not a model. That matters commercially as much as
 * technically: the preview tells a prospect "your evidence reads as fintech
 * and digital banking", and the operator has to be able to point at the exact
 * words that produced that. A theme is only ever claimed when a term from its
 * list appears in the person's own text.
 *
 * Terms are matched against `normalizeForMatch` output, so the Arabic
 * literals here are written in folded form.
 */

export interface Theme {
  id: string;
  en: string;
  ar: string;
  terms: readonly string[];
}

export const THEMES: readonly Theme[] = [
  {
    id: "fintech",
    en: "Fintech & digital payments",
    ar: "التقنية المالية والمدفوعات",
    terms: [
      "fintech", "payments", "payment gateway", "wallet", "e-wallet", "mada",
      "sadad", "stc pay", "tap payments", "hyperpay", "checkout", "pos",
      "acquiring", "issuing", "open banking", "remittance", "لمدفوعات",
      "محفظه", "التقنيه الماليه",
    ],
  },
  {
    id: "banking",
    en: "Banking & financial services",
    ar: "الخدمات المصرفية والمالية",
    terms: [
      "bank", "banking", "retail banking", "corporate banking", "treasury",
      "credit", "lending", "mortgage", "islamic finance", "murabaha", "sama",
      "compliance", "aml", "kyc", "بنك", "مصرف", "تمويل", "ائتمان",
    ],
  },
  {
    id: "ecommerce",
    en: "E-commerce & marketplaces",
    ar: "التجارة الإلكترونية",
    terms: [
      "e-commerce", "ecommerce", "marketplace", "shopify", "salla", "zid",
      "noon", "amazon", "checkout funnel", "conversion rate", "merchandising",
      "التجاره الالكترونيه", "متجر الكتروني",
    ],
  },
  {
    id: "healthcare",
    en: "Healthcare",
    ar: "الرعاية الصحية",
    terms: [
      "healthcare", "hospital", "clinic", "patient", "medical", "pharmacy",
      "his", "emr", "ehr", "moh", "seha", "صحه", "مستشفى", "عياده", "مرضى",
    ],
  },
  {
    id: "government",
    en: "Government & public sector",
    ar: "القطاع الحكومي",
    terms: [
      "government", "ministry", "public sector", "authority", "municipality",
      "vision 2030", "digital transformation programme", "absher", "yesser",
      "حكومي", "وزاره", "هيئه", "امانه", "القطاع العام",
    ],
  },
  {
    id: "telecom",
    en: "Telecom",
    ar: "الاتصالات",
    terms: [
      "telecom", "telecommunications", "stc", "mobily", "zain", "network operator",
      "5g", "bss", "oss", "اتصالات",
    ],
  },
  {
    id: "energy",
    en: "Energy & industrial",
    ar: "الطاقة والصناعة",
    terms: [
      "oil", "gas", "petrochemical", "aramco", "sabic", "refinery", "upstream",
      "downstream", "energy", "utilities", "hse", "plant", "طاقه", "بترول",
      "مصفاه", "صناعي",
    ],
  },
  {
    id: "logistics",
    en: "Logistics & supply chain",
    ar: "اللوجستيات وسلاسل الإمداد",
    terms: [
      "logistics", "supply chain", "warehouse", "fleet", "last mile",
      "procurement", "inventory", "shipment", "freight", "customs",
      "لوجستيات", "سلسله الامداد", "مستودع", "مشتريات",
    ],
  },
  {
    id: "realestate",
    en: "Real estate & construction",
    ar: "العقار والإنشاءات",
    terms: [
      "real estate", "construction", "contracting", "civil", "project site",
      "bim", "facility management", "عقار", "مقاولات", "انشاءات",
    ],
  },
  {
    id: "education",
    en: "Education",
    ar: "التعليم",
    terms: [
      "education", "school", "university", "curriculum", "student", "teaching",
      "e-learning", "lms", "تعليم", "مدرسه", "جامعه", "منهج", "طلاب",
    ],
  },
  {
    id: "engineering",
    en: "Software engineering",
    ar: "هندسة البرمجيات",
    terms: [
      "software", "developer", "engineer", "backend", "frontend", "full stack",
      "api", "microservices", "architecture", "code review", "deployment",
      "ci/cd", "devops", "mobile app", "react", "node.js", "python", "java",
      "برمجه", "مطور", "تطبيق",
    ],
  },
  {
    id: "data",
    en: "Data & analytics",
    ar: "البيانات والتحليلات",
    terms: [
      "data", "analytics", "bi", "power bi", "tableau", "sql", "dashboard",
      "reporting", "machine learning", "data warehouse", "etl", "kpi",
      "بيانات", "تحليلات", "لوحه معلومات", "تقارير",
    ],
  },
  {
    id: "product",
    en: "Product management",
    ar: "إدارة المنتجات",
    terms: [
      "product manager", "product owner", "roadmap", "backlog", "user story",
      "discovery", "product strategy", "mvp", "a/b test", "ux research",
      "مدير منتج", "خارطه طريق",
    ],
  },
  {
    id: "design",
    en: "Design & user experience",
    ar: "التصميم وتجربة المستخدم",
    terms: [
      "ux", "ui", "user experience", "design system", "figma", "prototype",
      "wireframe", "usability", "brand identity", "تصميم", "تجربه المستخدم",
    ],
  },
  {
    id: "marketing",
    en: "Marketing & growth",
    ar: "التسويق والنمو",
    terms: [
      "marketing", "campaign", "seo", "sem", "social media", "content",
      "brand", "growth", "acquisition", "crm", "email marketing", "influencer",
      "تسويق", "حمله", "علامه تجاريه", "محتوى",
    ],
  },
  {
    id: "sales",
    en: "Sales & business development",
    ar: "المبيعات وتطوير الأعمال",
    terms: [
      "sales", "business development", "account management", "quota", "pipeline",
      "b2b", "client acquisition", "negotiation", "tender", "مبيعات",
      "تطوير الاعمال", "عملاء",
    ],
  },
  {
    id: "hr",
    en: "HR & talent",
    ar: "الموارد البشرية",
    terms: [
      "human resources", "recruitment", "talent acquisition", "onboarding",
      "payroll", "performance management", "employee engagement", "gosi",
      "موارد بشريه", "توظيف", "رواتب",
    ],
  },
  {
    id: "finance",
    en: "Finance & accounting",
    ar: "المالية والمحاسبة",
    terms: [
      "accounting", "financial reporting", "ifrs", "audit", "budgeting",
      "forecasting", "vat", "zakat", "reconciliation", "cost control",
      "محاسبه", "ميزانيه", "تدقيق", "زكاه", "ضريبه",
    ],
  },
  {
    id: "security",
    en: "Cybersecurity",
    ar: "الأمن السيبراني",
    terms: [
      "cybersecurity", "information security", "soc", "siem", "penetration test",
      "vulnerability", "iso 27001", "nca", "incident response", "امن سيبراني",
      "امن المعلومات",
    ],
  },
  {
    id: "operations",
    en: "Operations & service delivery",
    ar: "العمليات وتقديم الخدمة",
    terms: [
      "operations", "service delivery", "sla", "process improvement", "lean",
      "six sigma", "quality assurance", "iso 9001", "customer service",
      "عمليات", "جوده", "تحسين العمليات", "خدمه العملاء",
    ],
  },
] as const;

/**
 * The Arabic label for a theme stored by its English name.
 *
 * `careerThemes` holds English labels because they are the stable key the
 * rest of the pipeline matches on. Rendering that key inside an Arabic
 * sentence produced "خبرتك تجمع بين Fintech & digital payments و…", which
 * tells an Arabic-speaking reader immediately that the page was written for
 * somebody else.
 */
export function themeLabel(englishLabel: string, locale: "en" | "ar"): string {
  if (locale === "en") return englishLabel;
  return THEMES.find((theme) => theme.en === englishLabel)?.ar ?? englishLabel;
}

export interface ThemeHit {
  theme: Theme;
  /** Distinct matching terms, verbatim from the table. */
  matched: string[];
  /** How many lines of the person's own text matched. */
  lines: number;
}

/**
 * Letters and digits in both scripts, used to bound a term match.
 *
 * A plain `includes` is not good enough here, and the failure is not
 * theoretical: "soc" (a security operations centre) is a substring of
 * "Social Media", so a marketing coordinator's skills list was reading as
 * cybersecurity experience. A theme goes onto the preview as a claim about
 * the person, so a term has to match as a term.
 */
const TERM_CHAR = "a-z0-9\\u0600-\\u06ff";

const TERM_PATTERNS = new Map<string, RegExp>();

function termPattern(term: string): RegExp {
  const cached = TERM_PATTERNS.get(term);
  if (cached) return cached;

  const escaped = normalizeForMatch(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(?<![${TERM_CHAR}])${escaped}(?![${TERM_CHAR}])`,
  );
  TERM_PATTERNS.set(term, pattern);
  return pattern;
}

/** Whether a folded line contains the term as a whole token. */
export function lineMatchesTerm(foldedLine: string, term: string): boolean {
  return termPattern(term).test(foldedLine);
}

/**
 * Ranks the themes present in a body of evidence.
 *
 * Scored by distinct matched terms first and line coverage second, so a
 * profile that mentions "payments" fifteen times in one bullet does not
 * outrank one whose fintech vocabulary is genuinely spread across their
 * career.
 */
export function detectThemes(lines: readonly string[], limit = 4): ThemeHit[] {
  const normalizedLines = lines.map((line) => normalizeForMatch(line));

  const hits: ThemeHit[] = [];

  for (const theme of THEMES) {
    const matched = new Set<string>();
    let matchedLines = 0;

    for (const line of normalizedLines) {
      let lineMatched = false;
      for (const term of theme.terms) {
        if (lineMatchesTerm(line, term)) {
          matched.add(term);
          lineMatched = true;
        }
      }
      if (lineMatched) matchedLines += 1;
    }

    if (matched.size > 0) {
      hits.push({ theme, matched: [...matched], lines: matchedLines });
    }
  }

  return hits
    .sort((a, b) => b.matched.length - a.matched.length || b.lines - a.lines)
    .slice(0, limit);
}
