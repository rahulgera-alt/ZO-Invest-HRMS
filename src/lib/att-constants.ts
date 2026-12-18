/** Shared by server actions and client forms. */
export const REG_STATUSES = ["Present", "WFH", "On Duty", "Absent", "Leave", "Leave - First Half", "Leave - Second Half", "Holiday", "Cosec issue"] as const;
export const REQUEST_KIND_NAME = { regularize: "Regularization", wfh: "Work from home", on_duty: "On duty", partial_day: "Partial day", comp_off: "Comp off", remote: "Remote clock-in" } as const;
