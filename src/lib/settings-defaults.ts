/** Kept separate from settings.ts (which is server-only) so scripts and client code can read the defaults. */
export type AttendanceSettings = {
  shiftStart: string; // HH:MM:SS
  shiftEnd: string;
  /** Minutes after shift start before someone counts as late. */
  graceMinutes: number;
  /** Planned break inside the shift, shown on the Timings bar. */
  breakMinutes: number;
  /** 0 = Sunday … 6 = Saturday */
  weeklyOffs: number[];
  webClockIn: boolean;
  /** Comp-off credits expire this many days after the day worked. */
  compOffExpiryDays: number;
};

export const DEFAULT_SETTINGS: AttendanceSettings = {
  shiftStart: "10:00:00",
  shiftEnd: "19:00:00",
  graceMinutes: 0,
  breakMinutes: 60,
  weeklyOffs: [0, 6],
  webClockIn: true,
  compOffExpiryDays: 90,
};
