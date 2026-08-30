/**
 * Synthetic lead profiles used only by the test suite.
 *
 * These are invented people. They exist to exercise the three commercial
 * cases the funnel has to get right — and, just as importantly, the two it
 * has to *refuse* to get wrong: an honest recommendation for someone who
 * needs little, and a hard stop when there is nothing to analyse.
 *
 * They are written as pasted-LinkedIn text rather than as structured objects
 * on purpose, so the tests exercise the real acquisition path.
 */

/**
 * Lead A — strong experience, weak positioning.
 *
 * Fifteen years and clear ownership, behind a headline that says "Software
 * Engineer" and bullets that open with "Responsible for". The archetype the
 * whole product exists for.
 */
export const LEAD_A_STRONG_WEAK_POSITIONING = `Faisal Al-Harbi
Software Engineer
Riyadh, Saudi Arabia · 500+ connections

About
Software engineer working in banking technology.

Experience

Senior Software Engineer
Senior Software Engineer
Riyad Bank · Full-time
Jan 2019 - Present · 6 yrs
Responsible for the digital banking platform used by retail customers.
Responsible for leading the payments integration team and coordinating with
product and QA.
Worked on migrating the core transfers service from a monolith to microservices.
Managed the release process across four squads.
Owned the incident response rota for the payments domain.

Software Engineer
Software Engineer
Elm Company · Full-time
Mar 2014 - Dec 2018 · 4 yrs 10 mos
Responsible for developing government service portals using Java and Spring.
Worked with the integration team on Absher service connections.
Participated in code reviews and release planning.

Junior Developer
Junior Developer
Al Rajhi Bank · Full-time
Jun 2010 - Feb 2014 · 3 yrs 9 mos
Assisted in maintaining internal reporting tools.
Helped to build SQL reports for the finance department.

Education
King Saud University
Bachelor of Science, Computer Science
2006 - 2010

Licenses & Certifications
AWS Certified Solutions Architect - Associate
2021

Skills
Java · Spring · Microservices · SQL · Payments · REST API · Kafka · Docker
Show all 14 skills`;

/**
 * Lead B — a thin, duty-shaped CV behind a decent professional record.
 *
 * Real work, described as tasks. The case where the rewrite itself is the
 * product.
 */
export const LEAD_B_WEAK_CV = `Noura Al-Dossari
Marketing Coordinator
Jeddah, Saudi Arabia

About
Marketing coordinator with experience in campaigns and social media.

Experience

Marketing Coordinator
Marketing Coordinator
Jarir Marketing Company · Full-time
Feb 2021 - Present
Responsible for social media accounts and content calendar.
Responsible for coordinating with the design team on campaign assets.
Helped to prepare monthly performance reports.
Worked on email marketing campaigns for seasonal promotions.

Marketing Assistant
Marketing Assistant
Nahdi Medical Company · Full-time
Sep 2018 - Jan 2021
Assisted with campaign execution and vendor coordination.
Participated in market research activities.

Education
King Abdulaziz University
Bachelor of Business Administration, Marketing
2014 - 2018

Skills
Social Media · Content Marketing · SEO · Email Marketing · CRM · Canva`;

/**
 * Lead C — a strong senior professional with good fundamentals.
 *
 * Quantified results, a real level in the title, and a headline that already
 * works. The offer engine must not sell this person a rewrite; the honest
 * remaining opportunity is presence, not repair.
 */
export const LEAD_C_STRONG_SENIOR = `Khalid Al-Mutairi
Director of Engineering | Fintech & Digital Payments | Scaling Platforms
Riyadh, Saudi Arabia · 500+ connections

About
Engineering leader with 14 years building payment platforms in Saudi Arabia.
Scaled a payments platform from 40,000 to 2,400,000 monthly transactions and
grew the engineering organisation from 8 to 62 people across four squads.

Experience

Director of Engineering
Director of Engineering
STC Pay · Full-time
Apr 2020 - Present · 5 yrs
Scaled the payments platform from 40,000 to 2,400,000 monthly transactions
while reducing p99 latency by 61%.
Grew the engineering organisation from 8 to 62 engineers across four squads.
Delivered the mada integration that now handles 38% of platform volume.
Cut infrastructure cost per transaction by 44% through a migration to
event-driven services.

Engineering Manager
Engineering Manager
Tap Payments · Full-time
Jun 2016 - Mar 2020 · 3 yrs 10 mos
Led a team of 12 engineers delivering merchant onboarding, reducing onboarding
time from 9 days to 4 hours.
Launched the recurring billing product that reached SAR 18M annualised volume
within 11 months.

Senior Software Engineer
Senior Software Engineer
Elm Company · Full-time
Aug 2011 - May 2016 · 4 yrs 10 mos
Built payment reconciliation services processing 120,000 daily records.

Education
King Fahd University of Petroleum and Minerals
Bachelor of Science, Computer Engineering
2007 - 2011

Licenses & Certifications
AWS Certified Solutions Architect - Professional
2022
Certified Kubernetes Administrator
2021

Projects
Payment Orchestration Layer: routing engine handling 2.4M monthly transactions
Merchant Analytics Dashboard: self-service reporting for 3,100 merchants

Skills
Payments · Microservices · Kubernetes · Go · Java · Kafka · PostgreSQL
Engineering Leadership · Platform Architecture · AWS`;

/**
 * Lead D — nothing usable.
 *
 * A name and a headline. The quality gate must refuse this rather than
 * produce a confident, empty preview.
 */
export const LEAD_D_INSUFFICIENT = `Omar Alsaeed
Consultant
Riyadh

Experience
Consultant`;
