/** The moon phase of a bar: +1 waxing (after a new moon), −1 waning. */
export type MoonPhase = 1 | -1;

export type MoonPhasesOutput = {
  phase: MoonPhase;
  /** +1 on the bar of a new moon, −1 on the bar of a full moon. */
  event: MoonPhase | undefined;
};

const DAY_MS = 86_400_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

function dayOfYear(time: number): number {
  const date = new Date(time);
  return (
    Math.round(
      (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) -
        Date.UTC(date.getUTCFullYear(), 0, 1)) /
        DAY_MS
    ) + 1
  );
}

/** The UTC time (ms) of a Julian day, to the second. */
export function julianDayToTime(julianDay: number): number {
  const z = Math.floor(julianDay + 0.5);
  const f = (julianDay + 0.5) % 1;
  const alpha = Math.floor((z - 1867216.25) / 36524.25);
  const a = z < 2299161 ? z : z + 1 + alpha - Math.floor(alpha / 4.0);
  const b = a + 1524;
  const c = Math.floor((b - 122.1) / 365.25);
  const d = Math.floor(365.25 * c);
  const e = Math.floor((b - d) / 30.6001);
  const dayFloat = b - d - Math.floor(30.6001 * e) + f;
  const day = Math.trunc(dayFloat);
  const month = e < 13.5 ? Math.trunc(e - 1) : Math.trunc(e - 13);
  const year = month > 2.5 ? Math.trunc(c - 4716) : Math.trunc(c - 4715);
  const secondTotal = Math.trunc((dayFloat % 1) * 60 * 60 * 24);
  const hour = Math.trunc(secondTotal / 3600);
  const minute = Math.trunc((secondTotal - hour * 3600) / 60);
  const second = secondTotal % 60;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/**
 * The phase TradingView's Moon phases estimates for `time` (ms, UTC): the
 * nearest lunation index k (whole for a new moon, half for a full moon)
 * and the time of that phase from the mean lunation and its periodic terms.
 */
export function moonPhaseNear(time: number): { phase: MoonPhase; at: number } {
  const year = new Date(time).getUTCFullYear();
  let k = (dayOfYear(time) / 364.25 + year - 1900) * 12.3685;
  let phase: MoonPhase;
  if (k % 1.0 < 0.5) {
    k = Math.floor(k);
    phase = 1;
  } else {
    k = Math.floor(k) + 0.5;
    phase = -1;
  }
  const t = k / 1236.85;
  const anomalySun = toRadians(
    359.2242 + 29.10535608 * k - 0.0000333 * t ** 2 - 0.00000347 * t ** 3
  );
  const anomalyMoon = toRadians(
    306.0253 + 385.81691806 * k + 0.0107306 * t ** 2 + 0.00001236 * t ** 3
  );
  const f = toRadians(
    21.2964 + (390.67050646 * k - 0.0016528 * t ** 2 - 0.00000239 * t ** 3)
  );
  const deviation =
    (0.1734 - 0.000393 * t) * Math.sin(anomalySun) +
    0.0021 * Math.sin(2 * anomalySun) -
    0.4068 * Math.sin(anomalyMoon) +
    0.0161 * Math.sin(2 * anomalyMoon) -
    0.0004 * Math.sin(3 * anomalyMoon) +
    0.0104 * Math.sin(2 * f) -
    0.0051 * Math.sin(anomalySun + anomalyMoon) -
    0.0074 * Math.sin(anomalySun - anomalyMoon) +
    0.0004 * Math.sin(2 * f + anomalySun) -
    0.0004 * Math.sin(2 * f - anomalySun) -
    0.0006 * Math.sin(2 * f + anomalyMoon) +
    0.001 * Math.sin(2 * f - anomalyMoon) +
    0.0005 * Math.sin(anomalySun + 2 * anomalyMoon);
  const julianDate =
    2415020.75933 +
    29.53058868 * k +
    0.0001178 * t ** 2 -
    0.000000155 * t ** 3 +
    0.00033 *
      Math.sin(
        toRadians(166.56) + toRadians(132.87) * t - toRadians(0.009173) * t ** 2
      ) +
    deviation;
  return { phase, at: julianDayToTime(julianDate) };
}

/**
 * Moon phases (TradingView built-in), read with each bar's close time. A
 * phase time that is not yet past the bar keeps the previous bar's phase
 * time; a bar where the phase time changes takes the new phase, and the bar
 * where the phase flips marks a new moon (+1) or full moon (−1).
 */
export class MoonPhases {
  private previousAt: number | undefined;
  private previousPhase: MoonPhase | undefined;
  private first = true;

  next(closeTime: number): MoonPhasesOutput {
    const near = moonPhaseNear(closeTime);
    const at = near.at >= closeTime ? this.previousAt : near.at;
    const changed =
      at !== undefined &&
      this.previousAt !== undefined &&
      at - this.previousAt !== 0;
    const previousPhase = this.previousPhase;
    const phase =
      this.first || changed || previousPhase === undefined
        ? near.phase
        : previousPhase;
    const event =
      previousPhase !== undefined && phase !== previousPhase
        ? near.phase
        : undefined;
    this.first = false;
    this.previousAt = at;
    this.previousPhase = phase;
    return { phase, event };
  }
}
