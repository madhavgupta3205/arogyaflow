import type { PatientSpec } from './types.js';

// PRD §8A.10: 3 story patients with 4–6 rich past visits each.
// Covers: typed notes, advice with medicine names, tests with technician result notes,
// one referral (M → N, §6.4 step 7), one expired review, one pending test.
// #3 is Gurpreet (45, Neurology), the MRI + PET patient of §6.4 step 4; MRI/PET are
// ordered live in the demo, so the seeded history has none.
export const STORY_PATIENTS: PatientSpec[] = [
  {
    name: 'Kamla Devi',
    age: 62,
    gender: 'F',
    phone: '9876511001',
    visits: [
      {
        dept: 'M',
        daysAgo: 150,
        time: '09:20',
        doctor: 'Dr. Harpreet Kaur',
        band: 'PRIORITY',
        chips: ['DIZZINESS'],
        freeText: 'bahut pyaas lagti hai, thakaan rehti hai',
        duration: '>1 week',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'Excess thirst, frequent urination and tiredness for a month',
          notes:
            'Polyuria, polydipsia. Weight loss 3 kg in 2 months. BP 142/90. Suspect type 2 diabetes.',
          advice: 'Get blood sugar, kidney function and urine tests done. Return with reports.',
        },
        tests: [
          {
            key: 'SUGAR',
            note: 'Fasting and post-prandial',
            resultNote: 'Fasting 168 mg/dL, PP 254 mg/dL (high).',
          },
          { key: 'KFT', resultNote: 'Creatinine 0.9 mg/dL, urea 28 mg/dL. Within normal limits.' },
          { key: 'URINE', resultNote: 'Urine sugar ++, no protein, no pus cells.' },
        ],
        review: {
          daysAfter: 2,
          time: '10:00',
          notes: 'Reports confirm type 2 diabetes. Kidney function normal.',
          advice:
            'Tab. Metformin 500 mg BD after meals. Diabetic diet chart given. Walk 30 min daily. Review in 1 month.',
        },
      },
      {
        dept: 'M',
        daysAgo: 110,
        time: '09:45',
        doctor: 'Dr. Harpreet Kaur',
        band: 'ROUTINE',
        chips: ['HEADACHE'],
        duration: '4–7 days',
        severity: 'Mild',
        consult: {
          chiefComplaint: 'Diabetes follow-up; occasional headache',
          notes:
            'Thirst better on Metformin. Home sugar readings 130–150 fasting. BP 150/95 on two readings.',
          advice:
            'Continue Tab. Metformin 500 mg BD. Start Tab. Amlodipine 5 mg OD for blood pressure. Reduce salt.',
        },
      },
      {
        dept: 'M',
        daysAgo: 70,
        time: '10:30',
        doctor: 'Dr. Anil Sharma',
        band: 'PRIORITY',
        chips: ['DIZZINESS'],
        freeText: 'chakkar aate hain, kamzori',
        duration: '4–7 days',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'Giddiness and weakness for a week',
          notes: 'Pallor present. BP 128/80. Possible anaemia; rule out liver cause of fatigue.',
          advice:
            'Get CBC and liver function tests. Continue Metformin and Amlodipine. Return with reports.',
        },
        tests: [
          { key: 'CBC', resultNote: 'Hb 9.8 g/dL (low), MCV 72 fL. Microcytic picture.' },
          { key: 'LFT', resultNote: 'Bilirubin, SGOT, SGPT within normal limits.' },
        ],
        expired: true,
      },
      {
        dept: 'M',
        daysAgo: 38,
        time: '09:10',
        doctor: 'Dr. Harpreet Kaur',
        band: 'ROUTINE',
        chips: ['COUGH'],
        duration: '4–7 days',
        severity: 'Mild',
        consult: {
          chiefComplaint: 'Dry cough for 5 days; diabetes and BP follow-up',
          notes:
            'Chest clear. Did not return last time; CBC from 70 days ago shows Hb 9.8 – anaemia not yet treated. BP 134/84.',
          advice:
            'Tab. Ferrous sulphate 200 mg OD after lunch for 3 months. Syp. Dextromethorphan 5 ml TDS for 3 days. Continue Metformin 500 mg BD and Amlodipine 5 mg OD.',
        },
      },
      {
        dept: 'M',
        daysAgo: 3,
        time: '09:35',
        doctor: 'Dr. Harpreet Kaur',
        band: 'PRIORITY',
        chips: ['FEVER'],
        duration: '1–3 days',
        severity: 'Mild',
        consult: {
          chiefComplaint: 'Mild fever for 2 days; routine diabetes check',
          notes: 'Temp 99.4°F. Throat mildly congested. Sugar control to be rechecked.',
          advice: 'Tab. Paracetamol 650 mg SOS. Repeat blood sugar and return with report.',
        },
        tests: [{ key: 'SUGAR', note: 'Fasting', pending: true }],
      },
    ],
  },
  {
    name: 'Harjit Singh',
    age: 52,
    gender: 'M',
    phone: '9876511002',
    visits: [
      {
        dept: 'O',
        daysAgo: 200,
        time: '10:15',
        doctor: 'Dr. Simran Gill',
        band: 'PRIORITY',
        changeReason: 'Patient clarified pain is manageable, walked in unaided',
        chips: ['BACK_PAIN'],
        freeText: 'kamar mein dard, bhaari saaman uthaya tha',
        duration: '4–7 days',
        severity: 'Severe',
        consult: {
          chiefComplaint: 'Low back pain after lifting a gas cylinder',
          notes: 'Paraspinal spasm, SLR 70° bilaterally, no neuro deficit.',
          advice: 'X-ray lumbar spine. Tab. Diclofenac 50 mg BD after food for 5 days.',
        },
        tests: [
          {
            key: 'XRAY',
            note: 'Lumbosacral spine AP/lateral',
            resultNote: 'Mild lumbar spondylosis L4–L5. No fracture.',
          },
        ],
        review: {
          daysAfter: 1,
          time: '11:00',
          notes: 'X-ray: mild spondylosis L4–L5, no fracture.',
          advice:
            'Tab. Diclofenac 50 mg BD for 5 more days, then SOS. Physiotherapy for 2 weeks. Avoid lifting heavy objects.',
        },
      },
      {
        dept: 'O',
        daysAgo: 120,
        time: '09:50',
        doctor: 'Dr. Vikram Verma',
        band: 'PRIORITY',
        chips: ['JOINT_PAIN'],
        duration: '>1 week',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'Right knee pain on walking for 3 weeks',
          notes: 'Medial joint line tenderness, crepitus. No effusion.',
          advice: 'X-ray right knee standing. Tab. Paracetamol 650 mg SOS.',
        },
        tests: [
          {
            key: 'XRAY',
            note: 'Right knee AP/lateral, standing',
            resultNote: 'Medial joint space narrowing, osteophytes. Osteoarthritis grade 2.',
          },
        ],
        review: {
          daysAfter: 1,
          time: '10:20',
          notes: 'X-ray shows grade 2 osteoarthritis right knee.',
          advice:
            'Tab. Paracetamol 650 mg SOS (max 3/day). Quadriceps strengthening exercises. Reduce weight by 5 kg.',
        },
      },
      {
        dept: 'O',
        daysAgo: 60,
        time: '10:40',
        doctor: 'Dr. Vikram Verma',
        band: 'PRIORITY',
        chips: ['JOINT_PAIN', 'BACK_PAIN'],
        duration: '>1 week',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'Persistent knee and back ache, generalised body pain',
          notes: 'Diffuse bony aches. Check blood counts before starting supplements.',
          advice: 'CBC. Continue exercises.',
        },
        tests: [{ key: 'CBC', resultNote: 'Hb 13.6 g/dL, counts normal.' }],
        review: {
          daysAfter: 1,
          time: '09:30',
          notes: 'CBC normal.',
          advice:
            'Tab. Calcium 500 mg + Vitamin D3 OD for 3 months. Continue Paracetamol 650 mg SOS and knee exercises.',
        },
      },
      {
        dept: 'O',
        daysAgo: 20,
        time: '11:15',
        doctor: 'Dr. Simran Gill',
        band: 'ROUTINE',
        chips: ['BACK_PAIN'],
        duration: '>1 week',
        severity: 'Mild',
        consult: {
          chiefComplaint: 'Follow-up back and knee',
          notes: 'Back pain 2/10. Knee pain only on stairs. Taking Calcium + D3 regularly.',
          advice:
            'Continue Calcium + Vitamin D3. Continue exercises. Paracetamol 650 mg only if needed.',
        },
      },
    ],
  },
  {
    name: 'Gurpreet Singh',
    age: 45,
    gender: 'M',
    phone: '9876511003',
    visits: [
      {
        dept: 'M',
        daysAgo: 300,
        time: '09:30',
        doctor: 'Dr. Rajeev Singh',
        band: 'PRIORITY',
        chips: ['HEADACHE'],
        freeText: 'sir dard aur baayein haath mein jhunjhuni',
        duration: '4–7 days',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'Headache with tingling in left hand',
          notes:
            'Intermittent left hand paraesthesia for a week with headache. BP 128/82. Needs neurology opinion.',
          advice: 'Referred to Neurology today.',
        },
        referTo: {
          dept: 'N',
          doctor: 'Dr. Neha Mehta',
          consult: {
            chiefComplaint: 'Referred from Medicine: headache with left hand tingling',
            notes:
              'Neuro exam: power normal, sensation subtly reduced left fingertips. Fundus normal. CT head to rule out structural cause.',
            advice: 'CT head. Tab. Paracetamol 500 mg SOS for headache.',
          },
          tests: [
            {
              key: 'CT',
              note: 'Non-contrast CT head',
              resultNote: 'No intracranial bleed, mass or infarct. Normal study.',
            },
          ],
          review: {
            daysAfter: 1,
            time: '10:15',
            notes: 'CT head normal. Tingling settling.',
            advice:
              'Tab. Paracetamol 500 mg SOS. Maintain a headache diary. Review if weakness or tingling returns.',
          },
        },
      },
      {
        dept: 'N',
        daysAgo: 200,
        time: '10:05',
        doctor: 'Dr. Neha Mehta',
        band: 'PRIORITY',
        chips: ['HEADACHE', 'DIZZINESS'],
        duration: '>1 week',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'Recurrent headaches with dizziness',
          notes:
            'Headaches 3–4 times a week, some with dizziness. Neuro exam normal. Rule out anaemia and sugar.',
          advice: 'CBC and blood sugar. Continue headache diary.',
        },
        tests: [
          { key: 'CBC', resultNote: 'Hb 14.1 g/dL. Normal counts.' },
          { key: 'SUGAR', note: 'Random', resultNote: 'Random blood sugar 112 mg/dL. Normal.' },
        ],
        review: {
          daysAfter: 1,
          time: '09:40',
          notes: 'Bloods normal. Pattern suggests chronic tension-type headache.',
          advice:
            'Tab. Amitriptyline 10 mg at bedtime for 3 months. Limit painkillers to 2 days a week. Regular sleep.',
        },
      },
      {
        dept: 'N',
        daysAgo: 90,
        time: '11:20',
        doctor: 'Dr. Neha Mehta',
        band: 'URGENT',
        chips: ['FAINTING'],
        freeText: 'ghar par ek baar daura jaisa pada tha, ab hosh mein hain',
        duration: '<1 day',
        severity: 'Moderate',
        consult: {
          chiefComplaint: 'One episode of passing out at home',
          notes:
            'Wife reports he was unresponsive for about a minute, no jerking seen. Recovered fully. Taking Amitriptyline 10 mg HS.',
          advice:
            'Continue Amitriptyline 10 mg HS. Do not drive for now. Come immediately if another episode, jerking or tongue bite.',
        },
      },
      {
        dept: 'N',
        daysAgo: 30,
        time: '09:55',
        doctor: 'Dr. Neha Mehta',
        band: 'ROUTINE',
        chips: ['HEADACHE'],
        duration: '>1 week',
        severity: 'Mild',
        consult: {
          chiefComplaint: 'Headache follow-up',
          notes: 'Headaches down to once a week. No further blackouts reported.',
          advice:
            'Continue Tab. Amitriptyline 10 mg HS for 2 more months. If any seizure or blackout, come the same day; MRI brain will be needed.',
        },
      },
    ],
  },
];
