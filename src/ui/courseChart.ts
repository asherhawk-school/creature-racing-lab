import { COURSES, COURSE_IDS } from '../core/courses.ts';
import type { CourseId, Level } from '../core/courses.ts';
import { raceLength, raceTimeLimit } from '../core/courses.ts';
import type { RaceResult } from '../core/race.ts';
import { h } from './dom.ts';

export type Report = Partial<Record<CourseId, RaceResult>>;

/**
 * Average speed over a whole course. A creature that did not finish gets its
 * distance over the full time limit, so a quick start that ends in a ditch
 * does not look good.
 */
export function courseSpeed(course: CourseId, level: Level, { time, distance }: RaceResult): number {
  return time !== null ? raceLength(course, level) / time : distance / raceTimeLimit(course, level);
}

/** Bars that show how good one creature is at each course. */
export class CourseChart {
  readonly element = h('figure', { class: 'course-chart' });

  update(report: Report | null, level: Level): void {
    if (!report) {
      this.element.replaceChildren();
      return;
    }
    const speeds = COURSE_IDS.map((id) => (report[id] ? courseSpeed(id, level, report[id]) : null));
    // A fixed smallest scale, so that a slow creature does not look fast.
    const top = Math.max(1, Math.ceil(Math.max(...speeds.map((s) => s ?? 0)) * 2) / 2);
    this.element.replaceChildren(
      h('figcaption', {}, h('strong', {}, 'Average speed on each course')),
      ...COURSE_IDS.map((id, i) => {
        const result = report[id];
        const speed = speeds[i];
        const done = result?.time != null;
        const text = !result || speed == null ? 'Testing…'
          : result.time !== null ? `${speed.toFixed(1)} m/s, ${result.time.toFixed(1)} s`
          : `stopped at ${Math.max(0, result.distance).toFixed(0)} of ${raceLength(id, level)} m`;
        const bar = h('i', { class: done ? '' : 'unfinished' });
        bar.style.width = `${(100 * (speed ?? 0)) / top}%`;
        return h('div', { class: 'course-bar', title: `${COURSES[id].name}: ${text}` },
          h('span', {}, COURSES[id].name), h('div', {}, bar), h('small', {}, text));
      }),
      h('p', { class: 'hint' }, `The longest bar possible is ${top} m/s. Pale bars did not reach the finish.`));
  }
}
