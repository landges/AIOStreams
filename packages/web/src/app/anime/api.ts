import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

const ORIGIN = 'https://aniliberty.top';
const FIELDS =
  'id,name.main,poster.optimized.preview,poster.preview,year,type.description,age_rating.label,rating.average,added_in_users_favorites';
const DETAILS =
  FIELDS +
  ',description,genres.name,is_blocked_by_geo,is_blocked_by_copyrights,torrents.id,torrents.magnet,torrents.quality.value,torrents.codec.label,torrents.description,torrents.size,torrents.seeders,torrents.type.value,episodes.ordinal,episodes.name,episodes.hls_1080,episodes.hls_720,episodes.hls_480';

interface Title {
  id: number;
  name: { main: string };
  poster?: { optimized?: { preview?: string }; preview?: string };
}

export interface Release extends Title {
  year: number;
  type: { description: string };
  age_rating?: { label: string };
  rating?: { average: number };
  added_in_users_favorites: number;
}

export interface Details extends Release {
  genres: { name: string }[];
  description?: string;
  is_blocked_by_geo: boolean;
  is_blocked_by_copyrights: boolean;
  episodes: {
    ordinal: number;
    name?: string;
    hls_1080?: string;
    hls_720?: string;
    hls_480?: string;
  }[];
  torrents: {
    id: number;
    magnet: string;
    quality?: { value: string };
    codec?: { label: string };
    type?: { value: string };
    description?: string;
    size: number;
    seeders: number;
  }[];
}

interface Catalog {
  data: Release[];
  meta: { pagination: { current_page: number; total_pages: number } };
}

export interface ScheduleEntry {
  release: Title & { publish_day?: { value: number } };
  next_release_episode_number?: number;
  full_season_is_released: boolean;
  published_release_episode?: { ordinal: number; published_at: string };
}

export function poster(title: Title) {
  return [title.poster?.optimized?.preview, title.poster?.preview]
    .filter((path): path is string => !!path?.startsWith('/storage/'))
    .map((path) => ORIGIN + path);
}

// Keep server tokens and cookies out of public catalogue requests.
async function get<T>(
  path: string,
  params: Record<string, string>,
  signal: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 15000);
  signal.addEventListener('abort', cancel);
  try {
    const response = await fetch(
      `${ORIGIN}/api/v1/anime/${path}?${new URLSearchParams(params)}`,
      {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      }
    );
    if (!response.ok) throw new Error(String(response.status));
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

export function useAnimeGenres() {
  return useQuery({
    queryKey: ['aniliberty', 'genres'],
    queryFn: ({ signal }) =>
      get<{ id: number; name: string }[]>(
        'catalog/references/genres',
        {},
        signal
      ),
    staleTime: 86400000,
  });
}

export function useAnimeCatalog(tab: string, genre: string, term: string) {
  const popular = tab === 'popular';
  return useInfiniteQuery({
    queryKey: ['aniliberty', 'catalog', tab, genre, term],
    initialPageParam: 1,
    staleTime: 300000,
    queryFn: async ({ signal, pageParam }) => {
      const params: Record<string, string> = {
        limit: popular ? '50' : '24',
        page: String(pageParam),
        include: FIELDS,
        'f[sorting]': 'FRESH_AT_DESC',
      };
      if (genre) params['f[genres]'] = genre;
      if (term) params['f[search]'] = term;
      if (tab === 'ongoing') params['f[publish_statuses]'] = 'IS_ONGOING';
      const page = await get<Catalog>('catalog/releases', params, signal);
      // The service sorts by rating or date, not by the number of favourites.
      if (popular)
        page.data.sort(
          (a, b) => b.added_in_users_favorites - a.added_in_users_favorites
        );
      return page;
    },
    getNextPageParam: ({ meta: { pagination: p } }) =>
      !popular && p.current_page < p.total_pages
        ? p.current_page + 1
        : undefined,
  });
}

export function useAnimeRelease(id: number) {
  return useQuery({
    queryKey: ['aniliberty', 'release', id],
    queryFn: ({ signal }) =>
      get<Details>(`releases/${id}`, { include: DETAILS }, signal),
    enabled: Number.isSafeInteger(id) && id > 0,
    staleTime: 300000,
  });
}

export function useAnimeWeek(enabled: boolean, monday: string) {
  return useQuery({
    queryKey: ['aniliberty', 'week', monday],
    enabled,
    queryFn: ({ signal }) =>
      get<ScheduleEntry[]>(
        'schedule/week',
        {
          include:
            'release.id,release.name.main,release.poster.optimized.preview,release.poster.preview,release.publish_day.value,next_release_episode_number,published_release_episode.ordinal,published_release_episode.published_at,full_season_is_released',
        },
        signal
      ),
    staleTime: 600000,
  });
}
