import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import {
  BiArrowBack,
  BiCalendar,
  BiPlay,
  BiSearch,
  BiStar,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { formatBytes } from '@aiostreams/ui/core/format';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { TextInput } from '@aiostreams/ui/text-input';
import { Anchor } from '@/components/anchor';
import { Artwork } from '@/components/media/cards';
import { PageBody } from '@/components/shell/page';
import { PillTabs } from '@/components/pill-tabs';
import { useSearchParam } from '@/hooks/use-search-param';
import { goBackInApp, href, navigate, to } from '@/lib/paths';
import { usePageShown } from '@/lib/page-shown';
import { settings, useSetting } from '@/lib/settings';
import { parseLink } from '@/lib/playback/links';
import { TorrentSwitch } from '@/app/settings/streaming';
import {
  poster,
  useAnimeCatalog,
  useAnimeGenres,
  useAnimeRelease,
  type Details,
  type Release,
} from './api';

const selectStyle =
  'h-10 min-w-0 max-w-full rounded-xl border border-white/10 bg-gray-900 px-3 text-sm text-white';

function Cover({ item }: { item: Release }) {
  return (
    <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-gray-900">
      <Artwork src={poster(item)} alt={item.name.main} />
      {!!item.rating?.average && (
        <span className="absolute start-2 top-2 flex items-center gap-1 rounded-md bg-black/80 px-1.5 py-1 text-xs font-semibold tabular-nums">
          <BiStar className="text-amber-300" />
          {item.rating.average.toFixed(1)}
        </span>
      )}
    </div>
  );
}

function Failure({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p>
        <Trans>Could not load AniLiberty.</Trans>
      </p>
      <Button intent="gray-outline" onClick={retry}>
        <Trans>Retry</Trans>
      </Button>
    </div>
  );
}

export function AnimePage() {
  const [sort, setSort] = useSearchParam('sort');
  const [genre, setGenre] = useSearchParam('genre');
  const [query, setQuery] = useSearchParam('q');
  const [text, setText] = React.useState(query ?? '');
  const shown = usePageShown();
  React.useEffect(() => {
    if (!shown || text.trim() === (query ?? '')) return;
    const timer = setTimeout(() => setQuery(text.trim() || undefined), 350);
    return () => clearTimeout(timer);
  }, [text, query, setQuery, shown]);
  const genres = useAnimeGenres();
  const tab = sort === 'ongoing' || sort === 'popular' ? sort : 'latest';
  const catalog = useAnimeCatalog(tab, genre ?? '', query ?? '');
  const titles = new Map(
    catalog.data?.pages.flatMap((page) =>
      page.data.map((item) => [item.id, item] as const)
    )
  );
  return (
    <PageBody>
      <div className="space-y-4">
        <div
          data-ui="page-header"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <h1 data-ui="page-title" className="text-3xl font-bold">
            <Trans>Anime</Trans>
          </h1>
          <Button
            size="sm"
            intent="gray-outline"
            className="rounded-full"
            leftIcon={<BiCalendar />}
            onClick={() => navigate(to.calendar(undefined, 'anime'))}
          >
            <Trans>Calendar</Trans>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TextInput
            type="search"
            value={text}
            onValueChange={setText}
            leftIcon={<BiSearch />}
            fieldClass="min-w-36 flex-1 sm:max-w-sm"
            placeholder={t`Search`}
            aria-label={t`Search AniLiberty`}
          />
          <select
            className={selectStyle + ' w-32 sm:w-52'}
            aria-label={t`Genre`}
            value={genre ?? ''}
            onChange={(e) => setGenre(e.target.value || undefined)}
          >
            <option value="">
              <Trans>All genres</Trans>
            </option>
            {genres.data?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        {genres.isError && (
          <Button
            size="sm"
            intent="gray-subtle"
            onClick={() => void genres.refetch()}
          >
            <Trans>Reload genres</Trans>
          </Button>
        )}
        <PillTabs
          name="anime-sort"
          value={tab}
          options={[
            { value: 'latest', label: t`New releases` },
            { value: 'ongoing', label: t`Ongoing` },
            { value: 'popular', label: t`Popular` },
          ]}
          onChange={(value) => setSort(value === 'latest' ? undefined : value)}
        />
        {tab === 'popular' && (
          <p className="text-sm text-[--muted]">
            <Trans>Most favourited among the 50 latest updates.</Trans>
          </p>
        )}
      </div>
      {catalog.isLoading && <LoadingSpinner />}
      {catalog.isSuccess && !titles.size && (
        <p>
          <Trans>Nothing matches.</Trans>
        </p>
      )}
      <div
        data-ui="anime-grid"
        className="grid grid-cols-2 gap-x-3 gap-y-5 min-[480px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
      >
        {[...titles.values()].map((item) => (
          <Anchor
            key={item.id}
            href={href(to.animeRelease(item.id))}
            className="min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <Cover item={item} />
            <h2 className="mt-2 line-clamp-2 text-sm font-semibold leading-snug">
              {item.name.main}
            </h2>
            <p className="mt-1 truncate text-xs text-[--muted]">
              {[item.year, item.type?.description, item.age_rating?.label]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </Anchor>
        ))}
      </div>
      {catalog.isError ? (
        <Failure retry={() => void catalog.refetch()} />
      ) : (
        catalog.hasNextPage && (
          <Button
            className="w-full rounded-full"
            intent="gray-outline"
            loading={catalog.isFetchingNextPage}
            onClick={() => void catalog.fetchNextPage()}
          >
            <Trans>Show more</Trans>
          </Button>
        )
      )}
    </PageBody>
  );
}

function Episodes({ item }: { item: Details }) {
  const [selected, setSelected] = useSearchParam('episode');
  const episodes = (item.episodes ?? []).filter(
    (ep) => ep.hls_1080 || ep.hls_720 || ep.hls_480
  );
  const episode =
    episodes.find((ep) => ep.ordinal === Number(selected)) ?? episodes[0];
  if (!episode) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">
        <Trans>Episodes</Trans>
      </h2>
      <select
        aria-label={t`Episodes`}
        value={episode.ordinal}
        onChange={(e) => setSelected(e.target.value)}
        className={selectStyle + ' w-full'}
      >
        {episodes.map((ep) => (
          <option key={ep.ordinal} value={ep.ordinal}>
            {[ep.ordinal, ep.name].filter(Boolean).join(' · ')}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2">
        {([1080, 720, 480] as const).map((quality) => {
          const url = episode[`hls_${quality}`];
          if (!url?.startsWith('https://')) return null;
          return (
            <Button
              key={quality}
              leftIcon={<BiPlay />}
              size="sm"
              intent="gray-outline"
              className="rounded-full"
              onClick={() =>
                navigate(
                  to.link(url, {
                    name: `${item.name.main} · ${episode.ordinal}`,
                  })
                )
              }
            >
              {quality}p
            </Button>
          );
        })}
      </div>
    </section>
  );
}

function seedersLabel(seeders: number) {
  return t`Seeders: ${seeders}`;
}

function Torrents({ item }: { item: Details }) {
  const [enabled] = useSetting(settings.p2p.enabled);
  const torrents = (item.torrents ?? []).filter(
    (row) => row.magnet && parseLink(row.magnet)?.kind === 'torrent'
  );
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">
        <Trans>Torrents</Trans>
      </h2>
      {!torrents.length ? (
        <p className="text-sm text-[--muted]">
          <Trans>No torrents available.</Trans>
        </p>
      ) : (
        <>
          {!enabled && <TorrentSwitch />}
          {torrents.map((row) => (
            <button
              type="button"
              key={row.id}
              disabled={!enabled}
              onClick={() =>
                navigate(to.link(row.magnet, { name: item.name.main }))
              }
              className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-start enabled:hover:bg-white/10 disabled:opacity-70"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {[row.quality?.value, row.type?.value, row.codec?.label]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p className="text-sm text-[--muted]">
                  {[
                    row.description,
                    formatBytes(row.size),
                    seedersLabel(row.seeders),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {enabled && <BiPlay className="text-2xl" />}
            </button>
          ))}
        </>
      )}
    </section>
  );
}

export function AnimeReleasePage({ id }: { id: number }) {
  const release = useAnimeRelease(id);
  const item = release.data;
  return (
    <PageBody>
      <Button
        size="sm"
        className="rounded-full"
        intent="gray-subtle"
        leftIcon={<BiArrowBack />}
        onClick={() => goBackInApp(to.anime)}
      >
        <Trans>Back</Trans>
      </Button>
      {release.isLoading ? (
        <LoadingSpinner />
      ) : !item ? (
        <Failure retry={() => void release.refetch()} />
      ) : (
        <div className="max-w-3xl space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-[30%] max-w-48 flex-none">
              <Cover item={item} />
            </div>
            <div className="min-w-0 space-y-2">
              <h1
                data-ui="page-title"
                className="text-xl font-bold leading-tight [overflow-wrap:anywhere] sm:text-3xl"
              >
                {item.name.main}
              </h1>
              <p className="text-sm text-[--muted]">
                {[item.year, item.type?.description, item.age_rating?.label]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="text-sm">
                {item.genres?.map((g) => g.name).join(' · ')}
              </p>
            </div>
          </div>
          <Button
            intent="gray-outline"
            className="rounded-full"
            leftIcon={<BiSearch />}
            onClick={() => navigate(to.search(item.name.main))}
          >
            <Trans>Find on my server</Trans>
          </Button>
          {item.description && (
            <details>
              <summary className="cursor-pointer font-medium">
                <Trans>Synopsis</Trans>
              </summary>
              <p className="mt-2 whitespace-pre-line text-sm text-[--muted]">
                {item.description}
              </p>
            </details>
          )}
          {item.is_blocked_by_geo || item.is_blocked_by_copyrights ? (
            <p>
              <Trans>This release is unavailable on AniLiberty.</Trans>
            </p>
          ) : (
            <>
              <Episodes item={item} />
              <Torrents item={item} />
            </>
          )}
        </div>
      )}
    </PageBody>
  );
}
