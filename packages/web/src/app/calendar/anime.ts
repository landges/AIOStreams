import type { BaseItemDto } from '@/lib/jellyfin/types';
import { poster, type ScheduleEntry } from '../anime/api';

export type CalendarEntry = BaseItemDto & {
  anime?: { id: number; image: string[]; published: boolean };
};

// AniLiberty provides weekdays for the current week, not a recurring schedule.
// Use Moscow's calendar for those weekdays and the viewer's time for actual releases.
export function scheduleMonday(now: Date) {
  const local = new Date(now.getTime() + 3 * 3600000);
  return new Date(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() - ((local.getUTCDay() + 6) % 7)
  );
}

export function animeEntries(
  week: ScheduleEntry[],
  monday: Date
): CalendarEntry[] {
  const entries = new Map<number, CalendarEntry>();
  for (const row of week) {
    const { release, published_release_episode: published } = row;
    const weekday = release.publish_day?.value;
    const number = published?.ordinal ?? row.next_release_episode_number;
    if (!number) continue;
    let date = published?.published_at;
    if (!date) {
      if (row.full_season_is_released || !weekday || weekday < 1 || weekday > 7)
        continue;
      date = new Date(
        Date.UTC(
          monday.getFullYear(),
          monday.getMonth(),
          monday.getDate() + weekday - 1
        )
      )
        .toISOString()
        .slice(0, 10);
    }
    if (!Number.isFinite(Date.parse(date))) continue;
    entries.set(release.id, {
      Id: `aniliberty-${release.id}-${number}`,
      Type: 'Episode',
      SeriesName: release.name.main,
      Name: 'AniLiberty',
      IndexNumber: number,
      PremiereDate: date,
      anime: {
        id: release.id,
        image: poster(release),
        published: !!published?.published_at,
      },
    });
  }
  return [...entries.values()];
}
