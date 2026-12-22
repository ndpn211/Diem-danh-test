import {
  AttendanceWeekDoc,
  isAttending,
  MeetingKey,
  Member,
  MemberCategory,
} from '../types';

export type { AttendanceWeekDoc, MeetingKey, Member, MemberCategory };
export { isAttending };

export const MEETING_KEY_ORDER: MeetingKey[] = [
  'prayer',
  'gospel',
  'homeMeeting',
  'smallGroup',
  'lordsTable',
  'prophesying',
  'lifeStudy',
];
