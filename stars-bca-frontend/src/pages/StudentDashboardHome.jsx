import React, { useEffect, useMemo, useState } from 'react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell } from 'recharts'
import { StatCard, ProgressRing, PageHeader, Card, EmptyState, Button, Toast } from '../components/UI.jsx'
import { downloadProgressCard, getStudentLeaderboard } from '../utils/api.js'

/* Hallmark · genre: editorial · macrostructure: Workbench · design-system: design.md · designed-as-app */

const DEFAULT_VERTICALS = [
  { key: 'academic', label: 'Vertical 1 - Academic Performance' },
  { key: 'innovation', label: 'Vertical 2 - Innovation & Research' },
  { key: 'leadership', label: 'Vertical 3 - Leadership & Governance' },
  { key: 'community', label: 'Vertical 4 - Community Engagement' },
  { key: 'culture', label: 'Vertical 5 - Cultural & Sports' },
  { key: 'professional', label: 'Vertical 6 - Professional Development' },
  { key: 'entrepreneurship', label: 'Vertical 7 - Entrepreneurship' },
  { key: 'global', label: 'Vertical 8 - Global Exposure' },
  { key: 'social', label: 'Vertical 9 - Social Responsibility' },
  { key: 'digital', label: 'Vertical 10 - Digital Skills' },
]

function normalizeVerticalKey(value = '') {
  const text = String(value || '').toLowerCase()
  if (text.includes('academic')) return 'academic'
  if (text.includes('innovation') || text.includes('research')) return 'innovation'
  if (text.includes('leadership') || text.includes('governance')) return 'leadership'
  if (text.includes('community') || text.includes('engagement')) return 'community'
  if (text.includes('culture') || text.includes('sports')) return 'culture'
  if (text.includes('professional') || text.includes('development')) return 'professional'
  if (text.includes('entrepreneur')) return 'entrepreneurship'
  if (text.includes('global') || text.includes('international')) return 'global'
  if (text.includes('social') || text.includes('responsibility')) return 'social'
  if (text.includes('digital') || text.includes('technology')) return 'digital'
  return null
}

function activityStatus(activity) {
  if (activity.status === 'Completed') return { label: 'Completed', badge: 'bg-leaf-100 text-leaf-700' }
  if (activity.status === 'Pending') return { label: 'Pending', badge: 'bg-amber-50 text-amber-700' }
  if (activity.status === 'Rejected' || activity.status === 'HODRejected') return { label: 'Rejected', badge: 'bg-rose-50 text-rose-600' }
  return { label: 'Not submitted', badge: 'bg-slate-100 text-slate-500' }
}

function ActivityCard({ activity }) {
  const { label, badge } = activityStatus(activity)
  return (
    <li className="rounded-md border border-rule bg-paper p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{activity.name}</p>
          {activity.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{activity.description}</p>}
          {activity.deadline && (
            <p className="mt-1 font-mono text-[11px] text-slate-400">Due {new Date(activity.deadline).toLocaleDateString()}</p>
          )}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] ${badge}`}>
          {label}
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs">
        <span className="text-slate-500">Max {activity.maxPoints} pts</span>
        {activity.status === 'Completed' && (
          <span className="tabular font-mono font-semibold text-leaf-700">{activity.points} pts earned</span>
        )}
      </div>
    </li>
  )
}

export default function StudentDashboardHome({ student, points, completed, pendingTasks, pendingReview, submissions, recent, activities = [] }) {
  const percent = Math.min(100, Math.round((points / 500) * 100))
  const [streak, setStreak] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const [toast, setToast] = useState('')
  const [selectedVerticalKey, setSelectedVerticalKey] = useState('all')

  useEffect(() => {
    getStudentLeaderboard()
      .then((res) => setStreak(res.data?.streak || 0))
      .catch(() => {})
  }, [])

  async function handleDownloadCard() {
    setDownloading(true)
    try {
      await downloadProgressCard()
    } catch (error) {
      setToast(error.message || 'Unable to download progress card')
    } finally {
      setDownloading(false)
    }
  }

  const verticalAnalytics = useMemo(() => {
    const activityLookup = activities.reduce((acc, activity) => {
      const key = activity._id || activity.activityId || activity.activityName
      if (key) acc[key] = activity
      return acc
    }, {})

    const metrics = DEFAULT_VERTICALS.map((vertical) => {
      const matchingActivities = activities.filter((activity) => normalizeVerticalKey(activity.vertical) === vertical.key)
      const totalActivities = matchingActivities.length
      const approvedActivityIds = new Set()
      const EARNED_STATUSES = ['FacultyApproved', 'HODApproved', 'Approved']
      const approvedPoints = submissions.reduce((sum, submission) => {
        if (!EARNED_STATUSES.includes(submission.status)) return sum
        const activityId = submission.activityId?._id || submission.activityId || submission.activity?.id || submission.activityId?.activityName
        const activity = activityId ? activityLookup[activityId] : null
        const verticalName = activity?.vertical || submission.activityId?.vertical || submission.vertical || ''
        const activityVerticalKey = normalizeVerticalKey(verticalName)
        if (activityVerticalKey !== vertical.key) return sum
        approvedActivityIds.add(activityId || verticalName)
        const awarded = Number(submission.pointsAwarded ?? submission.suggestedPoints ?? 0)
        return sum + (Number.isFinite(awarded) ? awarded : 0)
      }, 0)

      const completedCount = approvedActivityIds.size
      const participation = totalActivities > 0 ? Math.round((completedCount / totalActivities) * 100) : 0

      return {
        key: vertical.key,
        name: vertical.label,
        completed: completedCount,
        points: approvedPoints,
        participation,
        totalActivities,
      }
    })

    return metrics
  }, [activities, submissions])

  const summaryStats = useMemo(() => {
    const participated = verticalAnalytics.filter((item) => item.completed > 0).length
    const mostActive = [...verticalAnalytics].sort((a, b) => (b.completed === a.completed ? b.points - a.points : b.completed - a.completed))[0]
    const leastActive = [...verticalAnalytics].sort((a, b) => (a.completed === b.completed ? a.points - b.points : a.completed - b.completed))[0]
    const overallParticipation = verticalAnalytics.length > 0
      ? Math.round(verticalAnalytics.reduce((sum, item) => sum + item.participation, 0) / verticalAnalytics.length)
      : 0

    return {
      mostActive,
      leastActive,
      participated,
      remaining: Math.max(0, DEFAULT_VERTICALS.length - participated),
      overallParticipation,
    }
  }, [verticalAnalytics])

  const chartData = verticalAnalytics.map((item) => ({
    key: item.key,
    name: item.name.replace('Vertical ', '').split(' - ')[0],
    completed: item.completed,
    points: item.points,
    participation: item.participation,
  }))

  const filteredChartData = selectedVerticalKey === 'all'
    ? chartData
    : chartData.filter((item) => item.key === selectedVerticalKey)

  const selectedVerticalData = selectedVerticalKey === 'all'
    ? null
    : verticalAnalytics.find((item) => item.key === selectedVerticalKey)

  const panelRows = selectedVerticalData
    ? [
        ['Selected Vertical', selectedVerticalData.name, `${selectedVerticalData.completed} completed · ${selectedVerticalData.points} pts`],
        ['Activities Completed', `${selectedVerticalData.completed} of ${selectedVerticalData.totalActivities}`, `${selectedVerticalData.totalActivities} total in vertical`],
        ['Participation', `${selectedVerticalData.participation}%`, 'in this vertical'],
      ]
    : [
        ['Most Active Vertical', summaryStats.mostActive?.name || '—', `${summaryStats.mostActive?.completed || 0} activities · ${summaryStats.mostActive?.points || 0} pts`],
        ['Least Active Vertical', summaryStats.leastActive?.name || '—', `${summaryStats.leastActive?.completed || 0} activities · ${summaryStats.leastActive?.points || 0} pts`],
        ['Participation', `${summaryStats.participated} of ${DEFAULT_VERTICALS.length}`, `${summaryStats.remaining} remaining · ${summaryStats.overallParticipation}% overall`],
      ]

  const enrichedActivities = useMemo(() => {
    const EARNED_STATUSES = ['FacultyApproved', 'HODApproved', 'Approved']
    return activities.map((activity, index) => {
      const activityId = activity._id || activity.activityId || activity.activityName
      const submission = submissions.find((sub) => {
        const subActivityId = sub.activityId?._id || sub.activityId
        return subActivityId && activityId && subActivityId.toString() === activityId.toString()
      })
      const earned = submission && EARNED_STATUSES.includes(submission.status)
      return {
        id: activity._id || activity.activityId || `${activity.activityName}-${index}`,
        key: normalizeVerticalKey(activity.vertical),
        name: activity.activityName || 'Unnamed activity',
        description: activity.description || '',
        deadline: activity.deadline || '',
        maxPoints: activity.maximumPoints || 0,
        status: earned ? 'Completed' : submission ? submission.status : 'Not submitted',
        points: earned ? Number(submission.pointsAwarded ?? submission.suggestedPoints ?? 0) : 0,
      }
    })
  }, [activities, submissions])

  const selectedVerticalActivities = selectedVerticalKey === 'all'
    ? []
    : enrichedActivities.filter((activity) => activity.key === selectedVerticalKey)

  const verticalActivityChartData = selectedVerticalActivities.map((activity) => ({
    name: activity.name,
    points: activity.points,
    completed: activity.status === 'Completed' ? 1 : 0,
  }))

  return (
    <div className="space-y-8">
      {toast && <Toast message={toast} tone="error" onDismiss={() => setToast('')} />}
      <PageHeader
        title="Your STAR Dashboard"
        subtitle={`Register No. ${student.registerNumber || student.regNo || student.register || '—'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={handleDownloadCard} loading={downloading}>⬇ Progress Card (PDF)</Button>
            <span className="inline-flex rounded-full border border-rule bg-card px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-slate-500">
              {summaryStats.participated} of {DEFAULT_VERTICALS.length} verticals active
            </span>
          </div>
        }
      />

      {/* Meter-led stat row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="p-6 lg:col-span-4">
          <p className="font-display text-[11px] uppercase tracking-[0.18em] text-slate-500">STAR %</p>
          <div className="mt-4 max-w-[220px]">
            <ProgressRing percent={percent} />
          </div>
          <p className="mt-3 text-xs text-slate-400">Overall achievement on a 500-point scale</p>
          {streak > 0 && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-[11px] font-medium text-amber-700">
              🔥 {streak} week{streak === 1 ? '' : 's'} streak
            </p>
          )}
        </Card>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-8">
          <StatCard label="Total Points" value={points} sub="Earned so far" accent="brand" />
          <StatCard label="Completed Tasks" value={completed} sub={`${submissions.length} total submitted`} accent="leaf" />
          <StatCard label="Pending Tasks" value={pendingTasks.length} sub={`${pendingReview} awaiting review`} accent="amber" />
        </div>
      </div>

      {/* Vertical performance */}
      <Card className="p-6">
        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink">STAR Vertical Performance</h2>
            <p className="mt-1 text-sm text-slate-400">
              {selectedVerticalData
                ? `Live activity data for ${selectedVerticalData.name}.`
                : 'Participation across all 10 STAR Framework Verticals, from live activity data.'}
            </p>
          </div>
          <select
            value={selectedVerticalKey}
            onChange={(e) => setSelectedVerticalKey(e.target.value)}
            className="rounded-md border border-rule bg-card px-3 py-1.5 text-xs font-medium text-ink focus-ring focus:border-brand-400"
            aria-label="Filter vertical"
          >
            <option value="all">All Verticals</option>
            {DEFAULT_VERTICALS.map((vertical) => (
              <option key={vertical.key} value={vertical.key}>{vertical.label}</option>
            ))}
          </select>
        </div>
        <div className="mt-6 grid gap-8 xl:grid-cols-[1.65fr_0.9fr]">
          <div className="h-80 w-full rounded-md border border-rule bg-paper p-4">
            <ResponsiveContainer width="100%" height="100%">
              {selectedVerticalKey === 'all' ? (
                <BarChart data={filteredChartData} barGap={8}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-rule)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(value, name) => [value, name === 'completed' ? 'Completed Activities' : name === 'points' ? 'Points Earned' : 'Participation %']}
                    contentStyle={{ borderRadius: 8, border: '1px solid var(--color-rule)', background: 'var(--color-card)' }}
                  />
                  <Legend />
                  <Bar dataKey="completed" radius={[3, 3, 0, 0]} fill="var(--color-brand-500)">
                    {filteredChartData.map((entry, index) => (
                      <Cell key={`${entry.name}-${index}`} fill={entry.completed > 0 ? 'var(--color-brand-500)' : 'var(--color-slate-300)'} />
                    ))}
                  </Bar>
                  <Bar dataKey="points" radius={[3, 3, 0, 0]} fill="var(--color-leaf-500)" />
                </BarChart>
              ) : (
                <BarChart data={verticalActivityChartData} layout="vertical" margin={{ left: 8, right: 24 }} barCategoryGap={8}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-rule)" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={230} tick={{ fill: 'var(--color-slate-500)', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(value, name) => [value, name === 'completed' ? 'Completed' : 'Points Earned']}
                    contentStyle={{ borderRadius: 8, border: '1px solid var(--color-rule)', background: 'var(--color-card)' }}
                  />
                  <Legend />
                  <Bar dataKey="points" name="Points Earned" radius={[0, 3, 3, 0]}>
                    {verticalActivityChartData.map((entry, index) => (
                      <Cell key={`${entry.name}-${index}`} fill={entry.points > 0 ? 'var(--color-leaf-500)' : 'var(--color-slate-300)'} />
                    ))}
                  </Bar>
                  <Bar dataKey="completed" name="Completed" radius={[0, 3, 3, 0]}>
                    {verticalActivityChartData.map((entry, index) => (
                      <Cell key={`completed-${entry.name}-${index}`} fill={entry.completed > 0 ? 'var(--color-brand-500)' : 'var(--color-slate-200)'} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          <div className="xl:border-l xl:border-rule xl:pl-8">
            <dl>
              {panelRows.map(([label, value, sub]) => (
                <div key={label} className="border-t border-rule py-3">
                  <dt className="font-display text-[11px] uppercase tracking-[0.18em] text-slate-400">{label}</dt>
                  <dd className="mt-1 font-display text-lg font-semibold text-ink">{value}</dd>
                  <dd className="text-sm text-slate-500">{sub}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        {selectedVerticalData && (
          <div className="mt-6 border-t border-rule pt-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[11px] uppercase tracking-[0.18em] text-slate-500">Activities in this vertical</h3>
              <span className="font-mono text-xs text-slate-400">{selectedVerticalActivities.length} activities</span>
            </div>
            {selectedVerticalActivities.length > 0 ? (
              <ul className="mt-3 grid gap-3 md:grid-cols-2">
                {selectedVerticalActivities.map((activity) => (
                  <ActivityCard key={activity.id} activity={activity} />
                ))}
              </ul>
            ) : (
              <div className="mt-3">
                <EmptyState icon="·" title="No activities in this vertical" description="No STAR activities are available for this vertical yet." />
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Performance summary + recent activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">Performance Summary</h2>
          <dl className="mt-2">
            <div className="flex items-baseline justify-between border-t border-rule py-4">
              <dt className="text-sm text-slate-500">Approved submissions</dt>
              <dd className="tabular font-display text-2xl font-semibold text-ink">{completed}</dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-rule py-4">
              <dt className="text-sm text-slate-500">Pending review</dt>
              <dd className="tabular font-display text-2xl font-semibold text-ink">{pendingReview}</dd>
            </div>
          </dl>
        </Card>

        <Card className="p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">Recent Activity</h2>
          {recent.length > 0 ? (
            <ul className="mt-2">
              {recent.map((item) => (
                <li key={item._id} className="border-t border-rule py-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-paper font-mono text-[11px] text-brand-500">
                      {item.status === 'Approved' ? '✓' : item.status === 'Rejected' ? '✕' : '…'}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{item.activityId?.activityName || 'Activity'}</p>
                      <p className="font-mono text-xs text-slate-400">{item.status} · {new Date(item.submittedAt).toLocaleDateString()}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2">
              <EmptyState icon="·" title="No recent activity" description="Your latest submission updates will show up here." />
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}