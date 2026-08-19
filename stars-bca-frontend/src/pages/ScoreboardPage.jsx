import React, { useEffect, useMemo, useState, useCallback } from 'react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell, Legend } from 'recharts'
import Shell from '../components/Shell.jsx'
import { PageHeader, Card, LoadingState, EmptyState, Toast, Input, Field } from '../components/UI.jsx'
import { getScoreboard } from '../utils/api.js'

export default function ScoreboardPage() {
  const [scoreboard, setScoreboard] = useState({ students: [], topStudents: [] })
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [expandedRows, setExpandedRows] = useState(new Set())
  const [toast, setToast] = useState(null)

  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('stars_user') || '{}') } catch { return {} }
  }, [])

  const notify = useCallback((message, tone = 'success') => {
    setToast({ message, tone })
    window.setTimeout(() => setToast(null), 3200)
  }, [])

  const loadScoreboard = useCallback(async () => {
    try {
      setLoading(true)
      const data = await getScoreboard()
      setScoreboard(data.data || { students: [], topStudents: [] })
    } catch (error) {
      notify(error.message || 'Failed to load scoreboard', 'error')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    loadScoreboard()
  }, [loadScoreboard])

  const filteredStudents = useMemo(() => {
    if (!search.trim()) return scoreboard.students
    const term = search.toLowerCase().trim()
    return scoreboard.students.filter((student) =>
      student.name.toLowerCase().includes(term) ||
      student.registerNumber.toLowerCase().includes(term)
    )
  }, [scoreboard.students, search])

  const progressData = useMemo(() =>
    filteredStudents.map((student) => ({
      name: student.registerNumber || student.name,
      points: student.totalPoints || 0,
      submissions: student.submissions?.length || 0,
    }))
  , [filteredStudents])

  function toggleRow(studentId) {
    setExpandedRows((prev) => {
      const next = new Set(prev)
      if (next.has(studentId)) next.delete(studentId)
      else next.add(studentId)
      return next
    })
  }

  if (loading) {
    return (
      <Shell role="faculty" userName={currentUser.name || 'Faculty'} department={currentUser.department || 'Department'}>
        <LoadingState rows={3} />
      </Shell>
    )
  }

  return (
    <Shell role="faculty" userName={currentUser.name || 'Faculty'} department={currentUser.department || 'Department'}>
      <div className="max-w-7xl space-y-6">
        <PageHeader
          title="Scoreboard"
          subtitle="Ranked view of student STAR points with submission breakdown."
        />

        {toast && <Toast message={toast.message} tone={toast.tone} onDismiss={() => setToast(null)} />}

        <Card className="p-6">
          <Field label="Search students" hint="Type name or register number to filter the list.">
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or reg no..."
              className="max-w-md"
            />
          </Field>
        </Card>

        {progressData.length > 0 && (
          <Card className="p-6">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">Student Progress Report</h2>
              <p className="mt-1 text-sm text-slate-400">Total STAR points earned per student.</p>
            </div>
            <div className="mt-5 overflow-x-auto">
              <div className="h-72 min-w-[640px] rounded-md border border-rule bg-paper p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={progressData} barGap={8}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-rule)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--color-slate-400)', fontSize: 10 }} axisLine={false} tickLine={false} interval={0} />
                    <YAxis allowDecimals={false} tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'var(--color-paper)' }}
                      contentStyle={{ borderRadius: 8, border: '1px solid var(--color-rule)', background: 'var(--color-card)', color: 'var(--color-ink)' }}
                      formatter={(value, name) => [value, name === 'points' ? 'STAR Points' : 'Submissions']}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="points" name="STAR Points" radius={[4, 4, 0, 0]}>
                      {progressData.map((entry, index) => (
                        <Cell key={`${entry.name}-${index}`} fill={index === 0 ? 'var(--color-amber-500)' : 'var(--color-brand-500)'} />
                      ))}
                    </Bar>
                    <Bar dataKey="submissions" name="Submissions" radius={[4, 4, 0, 0]} fill="var(--color-slate-300)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </Card>
        )}

        {scoreboard.topStudents.length > 0 && (
          <div>
            <h2 className="font-display text-lg font-semibold text-ink mb-4">Top Students</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {scoreboard.topStudents.map((student) => (
                <Card key={student._id} className="p-5 relative">
                  <span className="absolute -top-3 -right-3 flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 font-display text-lg font-semibold text-brand-600">
                    #{student.rank}
                  </span>
                  <div className="text-center">
                    <p className="font-display text-xl font-semibold text-ink">{student.name}</p>
                    <p className="text-sm text-slate-400 mt-1">{student.registerNumber}</p>
                    <div className="mt-3 flex items-center justify-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 font-mono text-brand-600 font-medium">
                        {student.totalPoints} SP
                      </span>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead className="bg-paper/60 text-slate-400 text-[11px] uppercase tracking-[0.14em]">
                <tr>
                  <th className="w-14 px-5 py-3 text-center">Rank</th>
                  <th className="w-10 px-5 py-3">
                    <button
                      type="button"
                      aria-label="Expand all"
                      onClick={() => setExpandedRows(new Set(filteredStudents.map(s => s._id)))}
                      className="flex h-6 w-6 items-center justify-center mx-auto text-slate-400 hover:text-ink transition-colors"
                    >
                      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                        <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.1 1.04l-4.25 4.5a.75.75 0 01-1.1 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                      </svg>
                    </button>
                  </th>
                  <th className="text-left font-medium px-5 py-3">Student</th>
                  <th className="text-right font-medium px-5 py-3">Total STAR Points</th>
                  <th className="text-right font-medium px-5 py-3">Submissions</th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.length > 0 ? (
                  filteredStudents.map((student) => {
                    const isExpanded = expandedRows.has(student._id)
                    return (
                      <React.Fragment key={student._id}>
                        <tr className="border-b border-rule transition-colors hover:bg-paper/60">
                          <td className="px-5 py-3 text-center tabular font-mono text-ink">{student.rank}</td>
                          <td className="px-5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => toggleRow(student._id)}
                              aria-expanded={isExpanded}
                              className="flex h-6 w-6 items-center justify-center mx-auto rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                            >
                              <svg viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}>
                                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.1 1.04l-4.25 4.5a.75.75 0 01-1.1 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                              </svg>
                            </button>
                          </td>
                          <td className="px-5 py-3">
                            <div>
                              <p className="font-medium text-ink">{student.name}</p>
                              <p className="text-xs text-slate-400">{student.registerNumber}</p>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right tabular font-display text-xl font-semibold text-ink">{student.totalPoints}</td>
                          <td className="px-5 py-3 text-right font-mono text-slate-600">{student.submissions?.length || 0}</td>
                        </tr>

                        {isExpanded && student.submissions?.length > 0 && (
                          <tr className="bg-paper/50">
                            <td colSpan={5} className="px-5 py-3">
                              <div className="ml-14 border-l-2 border-rule pl-4 space-y-2">
                                {student.submissions.map((submission) => (
                                  <div key={submission._id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-2 border-b border-rule/50 last:border-0">
                                    <div className="flex-1 min-w-0">
                                      <p className="font-medium text-ink truncate">{submission.activityName}</p>
                                      <p className="text-xs text-slate-400 flex flex-wrap gap-3">
                                        <span className="flex items-center gap-1">
                                          <span className="h-1.5 w-1.5 rounded-full bg-brand-300" />
                                          {submission.vertical}
                                        </span>
                                        <span className="font-mono text-slate-500">
                                          {new Date(submission.submittedAt).toLocaleDateString()}
                                        </span>
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-4 sm:ml-4">
                                      <StatusBadge status={submission.status} />
                                      <span className="tabular font-mono font-medium text-brand-600">
                                        +{submission.pointsAwarded} SP
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="px-5 py-12 text-center">
                      <EmptyState
                        icon="🔍"
                        title="No students found"
                        description={search ? 'Try adjusting your search terms.' : 'No students assigned to you yet.'}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </Shell>
  )
}

function StatusBadge({ status }) {
  const STATUS_TONES = {
    Approved: 'bg-leaf-100 text-leaf-600 border-leaf-300/50',
    Pending: 'bg-amber-50 text-amber-700 border-amber-200',
    FacultyApproved: 'bg-brand-50 text-brand-700 border-brand-200',
    HODApproved: 'bg-leaf-100 text-leaf-600 border-leaf-300/50',
    Rejected: 'bg-rose-50 text-rose-600 border-rose-200',
    HODRejected: 'bg-rose-50 text-rose-600 border-rose-200',
  }
  const tone = STATUS_TONES[status] || 'bg-slate-100 text-slate-600 border-slate-200'
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${tone}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  )
}