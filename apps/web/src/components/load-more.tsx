'use client';

import { Button } from './ui';

/** The "Load more" row under a list read with `usePagedApi`; nothing when there is no next page. */
export function LoadMore({
  list,
}: {
  list: { hasMore: boolean; loadMore: () => Promise<void>; loadingMore: boolean };
}) {
  if (!list.hasMore) return null;
  return (
    <div className="flex justify-center border-t border-line px-5 py-3">
      <Button size="sm" onClick={() => void list.loadMore()} loading={list.loadingMore}>
        Load more
      </Button>
    </div>
  );
}
