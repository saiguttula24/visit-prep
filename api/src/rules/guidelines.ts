import type { Guideline } from '../contract';

// Where the rules come from. Every page was opened on December 27, 2026. The comments say what it states, with the grade of the
// recommendation, so that the next edition is quick to compare. The ADA, GOLD and GINA publish a new one every year.

// Sections 10 and 11 could not be opened directly. Their wording was read in the slides that the ADA offers on the page linked here.
const adaOverview = 'https://professional.diabetes.org/standards-of-care';
const uspstf = 'https://uspstf.ahrq.gov/uspstf/recommendation';
const label = 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid';
const gina = 'https://ginasthma.org/wp-content/uploads/2026/07/GINA-Summary-Guide-2026-WEB-WMS.pdf';
const kdigo = 'https://kdigo.org/wp-content/uploads/2026/04/KDIGO-2024-CKD-Guideline.pdf';

export const guidelines = {
  // 6.2 (E): at least twice a year, and more often, for example every 3 months, for people who do not meet their goal.
  // 6.4a (A): below 7 % fits many adults. 6.5 and 6.6 (B): the goal can be lower or higher for a person.
  a1c: { name: 'ADA Standards of Care 2027, 6.2', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13875141/' },

  // 11.1 (B): urine albumin and eGFR at least every year in type 2 diabetes
  urineAlbumin: { name: 'ADA Standards of Care 2027, 11.1', url: adaOverview },

  // 12.5b (B): every 2 years may be enough after an exam without retinopathy and with glucose at goal. 12.5a (B): with retinopathy at
  // least every year.
  eyes: { name: 'ADA Standards of Care 2027, 12.5', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13875137/' },

  // 12.22 (A): foot evaluation at least every year. 12.23 (B): ask about pain, burning and numbness.
  feet: { name: 'ADA Standards of Care 2027, 12.22 and 12.23', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13875137/' },

  // 10.19 (A): a statin for people with diabetes from 40 to 75, whatever their calculated risk. 10.21a (A): a high dose with further
  // risk factors. 10.24 (B): lipid-lowering medicines are usually stopped before a pregnancy.
  statin: { name: 'ADA Standards of Care 2027, 10.19', url: adaOverview },

  // 5.2 and 7.3: NSAIDs together with apixaban raise the risk of bleeding. Revised August 2026.
  bloodThinnerWithNsaid: { name: 'FDA label of Eliquis (apixaban), 5.2 and 7.3', url: `${label}=e9481622-7cc6-418a-acb6-c5450daae9b0` },

  // 5.2: a drop in hemoglobin is a sign of blood loss and has to be evaluated promptly. The label of apixaban also asks to evaluate
  // signs of blood loss, but does not name hemoglobin. Revised June 2025.
  bloodLoss: { name: 'FDA label of Pradaxa (dabigatran), 5.2', url: `${label}=ba74e3cd-b06f-4145-b284-5fd6b84ff3c9` },

  // Practice points 4.1.1 and 4.1.3 and table 31: NSAIDs can harm the kidneys, weigh the benefit against the harm. The label of
  // losartan (7.3) adds that an NSAID with an ARB can make reduced kidney function worse, the label of lisinopril says the same.
  kidneysWithNsaid: { name: 'KDIGO 2024 CKD guideline, 4.1.1 and 4.1.3', url: `${kdigo}#page=131` },

  // Practice point 2.1.3: in chronic kidney disease, a change of more than 20 % is more than chance and calls for an evaluation. The text
  // below it says that the first step is to repeat the test.
  kidneysFalling: { name: 'KDIGO 2024 CKD guideline, 2.1.3', url: `${kdigo}#page=81` },

  // Boxed warning: can harm the unborn child, to be stopped as soon as a pregnancy is known. ARBs carry the same warning. Revised 2024.
  pregnancy: { name: 'FDA label of Zestril (lisinopril), boxed warning', url: `${label}=838c2d78-d2d8-4981-9ec9-e50ef9e1a5d8` },

  // Section 4: not after a serious allergic reaction to penicillins or other beta-lactam antibiotics. Revised 2024. The labels of Bactrim
  // and Azulfidine say the same about sulfonamides.
  allergy: { name: 'FDA label of amoxicillin, 4', url: `${label}=13bd4214-9b7f-425b-af5f-fc1ddc678230` },

  // Page 45: one moderate flare-up in the past year already means group E, high risk. Up to the 2025 report it took two.
  // Page 44: it counts from a flare-up that is treated with steroids or antibiotics.
  // Page 70: after a flare-up on a single long-acting bronchodilator, a second one is recommended.
  copd: { name: 'GOLD Report 2027, pages 45 and 70', url: 'https://goldcopd.org/2027-gold-report-and-pocket-guide/' },

  // Page 15: three or more rescue inhalers a year go with a higher risk of severe attacks, twelve or more with a higher risk of death.
  rescueInhaler: { name: 'GINA Summary Guide 2026, page 15', url: `${gina}#page=15` },

  // Page 20: use dispensing records to find out who does not take the controller. Page 12: gaps raise the risk of attacks.
  controllerInhaler: { name: 'GINA Summary Guide 2026, page 20', url: `${gina}#page=20` },

  // Grade B: every year from 50 to 80, with 20 pack-years, for people who smoke or quit within the past 15 years
  lungCancer: { name: 'USPSTF 2021, lung cancer screening', url: `${uspstf}/lung-cancer-screening` },

  // Grade B: one ultrasound for men from 65 to 75 who have ever smoked. Grade C, so no finding: men who have never smoked.
  aorta: { name: 'USPSTF 2019, abdominal aortic aneurysm screening', url: `${uspstf}/abdominal-aortic-aneurysm-screening` },

  // Grade A from 50 to 75, grade B from 45 to 49. A colonoscopy counts for 10 years.
  colon: { name: 'USPSTF 2021, colorectal cancer screening', url: `${uspstf}/colorectal-cancer-screening` },

  // One conjugate vaccine for all adults from 50 on who never had one. Page of February 2026.
  pneumococcal: { name: 'CDC 2026, pneumococcal vaccine', url: 'https://www.cdc.gov/pneumococcal/hcp/vaccine-recommendations/index.html' },

  // From 19 to 49 with a risk condition: chronic lung disease including COPD and asthma, diabetes, smoking and others. Page of May 2026.
  pneumococcalByRisk: {
    name: 'CDC 2026, pneumococcal vaccine by risk',
    url: 'https://www.cdc.gov/pneumococcal/hcp/vaccine-recommendations/risk-indications.html',
  },
} satisfies Record<string, Guideline>;
