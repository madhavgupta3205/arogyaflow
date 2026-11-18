import type { DeptCode, ROOM_TYPES, FLOORS } from '../../models/enums.js';

type RoomType = (typeof ROOM_TYPES)[number];
type Floor = (typeof FLOORS)[number];

// PRD §5.2. mapX/mapY are placeholder grid coordinates (§24).
export const ROOMS: {
  code: string;
  name: string;
  nameHi: string;
  type: RoomType;
  deptCode?: DeptCode;
  floor: Floor;
  mapX: number;
  mapY: number;
}[] = [
  {
    code: 'G-REG',
    name: 'Registration Desk',
    nameHi: 'पंजीकरण (पर्ची) काउंटर',
    type: 'REGISTRATION',
    floor: 'Ground',
    mapX: 0,
    mapY: 0,
  },
  {
    code: 'G-WAIT',
    name: 'Waiting Hall (TV)',
    nameHi: 'प्रतीक्षा कक्ष',
    type: 'WAITING',
    floor: 'Ground',
    mapX: 1,
    mapY: 0,
  },
  {
    code: 'E-1',
    name: 'Emergency',
    nameHi: 'आपातकालीन विभाग',
    type: 'EMERGENCY',
    floor: 'Ground',
    mapX: 2,
    mapY: 0,
  },
  {
    code: '101',
    name: 'Room 101',
    nameHi: 'कमरा 101',
    type: 'CONSULT',
    deptCode: 'M',
    floor: 'Ground',
    mapX: 0,
    mapY: 1,
  },
  {
    code: '102',
    name: 'Room 102',
    nameHi: 'कमरा 102',
    type: 'CONSULT',
    deptCode: 'M',
    floor: 'Ground',
    mapX: 1,
    mapY: 1,
  },
  {
    code: '103',
    name: 'Room 103',
    nameHi: 'कमरा 103',
    type: 'CONSULT',
    deptCode: 'M',
    floor: 'Ground',
    mapX: 2,
    mapY: 1,
  },
  {
    code: '201',
    name: 'Room 201',
    nameHi: 'कमरा 201',
    type: 'CONSULT',
    deptCode: 'O',
    floor: 'First',
    mapX: 0,
    mapY: 0,
  },
  {
    code: '202',
    name: 'Room 202',
    nameHi: 'कमरा 202',
    type: 'CONSULT',
    deptCode: 'O',
    floor: 'First',
    mapX: 1,
    mapY: 0,
  },
  {
    code: '301',
    name: 'Room 301',
    nameHi: 'कमरा 301',
    type: 'CONSULT',
    deptCode: 'N',
    floor: 'First',
    mapX: 2,
    mapY: 0,
  },
  {
    code: 'L-1',
    name: 'Sample Collection Lab',
    nameHi: 'नमूना संग्रह प्रयोगशाला',
    type: 'LAB',
    floor: 'Ground',
    mapX: 0,
    mapY: 2,
  },
  {
    code: 'R-1',
    name: 'Radiology – X-ray',
    nameHi: 'रेडियोलॉजी – एक्स-रे',
    type: 'RADIOLOGY',
    floor: 'Ground',
    mapX: 1,
    mapY: 2,
  },
  {
    code: 'R-2',
    name: 'Radiology – CT/MRI',
    nameHi: 'रेडियोलॉजी – सीटी/एमआरआई',
    type: 'RADIOLOGY',
    floor: 'Ground',
    mapX: 2,
    mapY: 2,
  },
  {
    code: 'R-3',
    name: 'Radiology – PET',
    nameHi: 'रेडियोलॉजी – पीईटी',
    type: 'RADIOLOGY',
    floor: 'First',
    mapX: 0,
    mapY: 1,
  },
];
