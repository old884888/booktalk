import { ServiceBadge } from './components/service-badge'
import { useRoute } from './hooks/use-route'
import { Segmented } from './motion'
import type { SegmentedItem } from './motion'
import { BookPage } from './pages/book-page'
import { BookshelfPage } from './pages/bookshelf-page'
import { SettingsPage } from './pages/settings-page'

type NavId = 'shelf' | 'settings'

const NAV_ITEMS: readonly SegmentedItem<NavId>[] = [
  { id: 'shelf', label: '书架' },
  { id: 'settings', label: '模型设置' },
]

export function App() {
  const { route, navigate } = useRoute()
  const onShelf = route.name !== 'settings'

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1560px] flex-col px-6 py-8 xl:px-10">
      <header className="mb-8 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => navigate('#/')} className="text-[21px] font-semibold tracking-tight">
          书说 BookTalk
        </button>
        <span className="pill pill-blue">M4.8 二次复核</span>

        <Segmented
          className="ml-auto"
          ariaLabel="页面"
          items={NAV_ITEMS}
          value={onShelf ? 'shelf' : 'settings'}
          onChange={(id) => navigate(id === 'shelf' ? '#/' : '#/settings')}
        />
      </header>

      <main className="flex-1">
        {route.name === 'settings' ? (
          <SettingsPage onBack={() => navigate('#/')} />
        ) : route.name === 'book' ? (
          <BookPage bookId={route.id} onBack={() => navigate('#/')} onNeedSettings={() => navigate('#/settings')} />
        ) : (
          <BookshelfPage onOpen={(id) => navigate(`#/book/${id}`)} />
        )}
      </main>

      <footer className="hairline mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-5 text-[11px] faint">
        <ServiceBadge />
        <span>·</span>
        <span>下一步：事实锚点（数字 / 专名覆盖）</span>
        <span>·</span>
        <span>只在本机处理，正文不上传任何第三方</span>
      </footer>
    </div>
  )
}
