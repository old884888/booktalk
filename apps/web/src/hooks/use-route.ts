import { useCallback, useEffect, useState } from 'react'

export type Route = { name: 'shelf' } | { name: 'settings' } | { name: 'book'; id: string }

const BOOK_HASH = /^#\/book\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

function parse(hash: string): Route {
  if (hash === '#/settings') return { name: 'settings' }
  const matched = BOOK_HASH.exec(hash)
  const id = matched?.[1]
  return id ? { name: 'book', id } : { name: 'shelf' }
}

/** 自研 20 行 hash 路由：只有一个列表页和一个详情页，不值得引一个路由库 */
export function useRoute(): { route: Route; navigate: (path: string) => void } {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash))

  useEffect(() => {
    const onChange = (): void => setRoute(parse(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const navigate = useCallback((path: string) => {
    window.location.hash = path
  }, [])

  return { route, navigate }
}
