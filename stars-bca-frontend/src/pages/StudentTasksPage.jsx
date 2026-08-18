import React, { useState, useEffect, useCallback } from 'react'
import { Button, CategoryTag, Card, Select, EmptyState } from '../components/UI.jsx'

/* Hallmark · genre: editorial · macrostructure: Workbench · design-system: design.md · designed-as-app */

export default function StudentTasksPage({
  selectedVertical,
  setSelectedVertical,
  verticalOptions,
  groupedTasks,
  pendingTasks,
  activityMeta,
  activityPage,
  totalActivityPages,
  setActivityPage,
  openUpload,
  categoryById,
}) {
  const [searchText, setSearchText] = useState('')
  const [debouncedSearchText, setDebouncedSearchText] = useState('')

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchText(searchText)
    }, 150)
    return () => clearTimeout(timer)
  }, [searchText])

  // Filter tasks based on search text
  const filteredGroupedTasks = useCallback(() => {
    if (!debouncedSearchText.trim()) {
      return groupedTasks
    }

    const searchLower = debouncedSearchText.toLowerCase()
    return groupedTasks
      .map((group) => ({
        ...group,
        items: group.items.filter((task) => {
          const nameMatch = task.name.toLowerCase().includes(searchLower)
          const descMatch = task.description?.toLowerCase().includes(searchLower)
          const categoryMatch = categoryById(task.category)?.name?.toLowerCase().includes(searchLower)
          return nameMatch || descMatch || categoryMatch
        }),
      }))
      .filter((group) => group.items.length > 0)
  }, [debouncedSearchText, groupedTasks, categoryById])

  const displayedTasks = filteredGroupedTasks()
  const hasSearchResults = debouncedSearchText.trim().length === 0 || displayedTasks.length > 0

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-ink md:text-3xl">STAR Tasks</h1>
          <p className="mt-1.5 text-sm text-slate-500">Select a vertical and submit supporting evidence for the next activity.</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:gap-4">
        <div className="flex-1">
          <label className="mb-1.5 block font-display text-[11px] uppercase tracking-[0.18em] text-slate-400">Search</label>
          <div className="relative">
            <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Search activities..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-full rounded-lg border border-rule bg-white py-2 pl-9 pr-9 font-mono text-sm text-black placeholder-slate-400 transition-colors focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {searchText && (
              <button
                onClick={() => setSearchText('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-600"
              >
                ×
              </button>
            )}
          </div>
        </div>
        <div className="w-full max-w-xs md:w-auto md:max-w-none">
          <label className="mb-1.5 block font-display text-[11px] uppercase tracking-[0.18em] text-slate-400">Vertical</label>
          <Select value={selectedVertical} onChange={(e) => setSelectedVertical(e.target.value)}>
            {verticalOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </Select>
        </div>
      </div>

      <Card>
        <div className="border-b border-rule px-6 py-3">
          <div className="flex flex-wrap gap-2">
            {['Academic Performance', 'Co-curricular', 'Extension', 'Research'].map((tag) => (
              <span key={tag} className="rounded-full border border-rule bg-paper px-3 py-0.5 font-mono text-[11px] text-slate-500">{tag}</span>
            ))}
          </div>
        </div>

        <div className="px-6 py-2">
          {!hasSearchResults && (
            <div className="py-8">
              <EmptyState
                icon="🔍"
                title={`No activities found for "${debouncedSearchText}"`}
                description="Try a different keyword or clear the search."
              />
            </div>
          )}

          {hasSearchResults && displayedTasks.map((group) => (
            <section key={group.key}>
              <h3 className="border-t border-rule py-4 font-display text-base font-semibold tracking-tight text-ink">{group.heading}</h3>
              {group.items.length > 0 ? group.items.map((task) => {
                const cat = categoryById(task.category)
                return (
                  <div key={task.id} className="flex flex-col gap-3 border-t border-rule py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CategoryTag category={cat} />
                        {task.deadline && (
                          <span className={`font-mono text-xs ${task.important ? 'font-medium text-amber-600' : 'text-slate-400'}`}>
                            {task.important && <span className="mr-1 uppercase tracking-[0.1em]">Important</span>}Due {new Date(task.deadline).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 truncate font-display text-base font-semibold text-ink">{task.name}</p>
                      <p className="mt-0.5 truncate text-sm text-slate-500">{task.description}</p>
                      <p className="tabular mt-1 font-mono text-xs text-slate-400">Max {task.maxPoints} pts · Max {task.maxStarPct}% STAR</p>
                    </div>
                    <Button onClick={() => openUpload(task)} className="shrink-0 self-start sm:self-auto">Upload</Button>
                  </div>
                )
              }) : null}
            </section>
          ))}

          {hasSearchResults && pendingTasks.length === 0 && debouncedSearchText.trim() === '' && (
            <div className="py-6">
              <EmptyState
                icon="★"
                title="All caught up"
                description="You've submitted evidence for every available task — new tasks will appear here."
              />
            </div>
          )}

          {hasSearchResults && activityMeta.total > activityMeta.limit && (
            <div className="flex items-center justify-between gap-3 border-t border-rule py-4">
              <Button variant="ghost" onClick={() => setActivityPage((page) => Math.max(1, page - 1))} disabled={activityPage <= 1}>
                Previous
              </Button>
              <span className="font-mono text-sm text-slate-400">Page {activityPage} of {totalActivityPages}</span>
              <Button variant="ghost" onClick={() => setActivityPage((page) => Math.min(totalActivityPages, page + 1))} disabled={activityPage >= totalActivityPages}>
                Next
              </Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}
