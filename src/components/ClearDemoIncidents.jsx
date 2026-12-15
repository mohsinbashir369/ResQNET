import {useState} from 'react'
import {apiRequest} from '../services/api'

export default function ClearDemoIncidents({context}) {
  const [busy, setBusy] = useState(false)
  const {city, coordination, demoGps, notify, clearDemoView} = context
  if (!['DISPATCHER', 'SYSTEM_ADMIN'].includes(coordination.scope?.role)) return null
  async function clear() {
    if (!window.confirm(`Clear current DEMO incidents and pending reports in ${city}? History will be kept. LIVE ambulance assignments will stay active.`)) return
    setBusy(true)
    try {
      const result = await apiRequest(`/api/zones/${encodeURIComponent(city)}/demo/clear`, {method:'POST'})
      clearDemoView(result.incidentIds)
      notify(`Cleared ${result.clearedIncidents} demo incidents and ${result.clearedReports} pending reports.${result.remainingIncidents ? ` ${result.remainingIncidents} other assignments remain active.` : ' Ready for a new demonstration.'}`)
    } catch (error) { notify(error.message) }
    finally { setBusy(false) }
  }
  return <button type="button" disabled={busy || !demoGps} onClick={clear}
    title="Clear demo cases in this zone, release their resources and retain history. Start demo GPS first."
    className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-40">
    {busy ? 'Clearing incidents…' : 'Clear current incidents'}
  </button>
}
