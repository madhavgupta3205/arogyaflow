import type { DeptCode } from '../../models/enums.js';

// PRD §5.3 doctors, §5.4 default room mapping, §24 login emails ({firstname}@arogya.demo).
export const DOCTORS: { name: string; deptCode: DeptCode; defaultRoom: string; email: string }[] = [
  { name: 'Dr. Anil Sharma', deptCode: 'M', defaultRoom: '101', email: 'anil@arogya.demo' },
  { name: 'Dr. Harpreet Kaur', deptCode: 'M', defaultRoom: '102', email: 'harpreet@arogya.demo' },
  { name: 'Dr. Rajeev Singh', deptCode: 'M', defaultRoom: '103', email: 'rajeev@arogya.demo' },
  { name: 'Dr. Simran Gill', deptCode: 'O', defaultRoom: '201', email: 'simran@arogya.demo' },
  { name: 'Dr. Vikram Verma', deptCode: 'O', defaultRoom: '202', email: 'vikram@arogya.demo' },
  { name: 'Dr. Neha Mehta', deptCode: 'N', defaultRoom: '301', email: 'neha@arogya.demo' },
];
