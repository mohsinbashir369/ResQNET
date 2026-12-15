import {useEffect, useState} from 'react'
import {apiRequest} from '../services/api'

export default function DemoDispatchControls({session, unit, context}) {
  const [settings, setSettings] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = session.serverId
  useEffect(() => {
    let alive = true
    const refresh = () => apiRequest(`/api/incidents/${id}/demo-control`)
      .then(value => { if (alive) setSettings(value) })
      .catch(() => { if (alive) setSettings(null) })
    refresh()
    const timer = setInterval(refresh, 3000)
    return () => { alive = false; clearInterval(timer) }
  }, [id])
  if (unit?.gpsSource !== 'DEMO' || !settings?.enabled ||
      !['DISPATCHER', 'SYSTEM_ADMIN', 'Dispatcher', 'System Administrator'].includes(context.user?.role)) return null

  const state = session.status
  const action = ['EN_ROUTE', 'TRANSPORTING'].includes(state) ? 'REACH'
      : state === 'ARRIVED_AT_SCENE' ? 'PICKUP'
        : ['ARRIVED_AT_HOSPITAL', 'HANDOVER_COMPLETED'].includes(state) ? 'COMPLETE' : null
  const label = action === 'START' ? 'Accept & start demo response'
    : action === 'REACH' ? (state === 'TRANSPORTING' ? 'Reach hospital now' : 'Reach incident now')
      : action === 'PICKUP' ? 'Confirm demo patient pickup'
        : action === 'COMPLETE' ? 'Complete demo task' : 'Starting response…'
  async function control(command, multiplier) {
    setBusy(true); setError('')
    try {
      await apiRequest(`/api/incidents/${id}/demo-control`, {
        method: 'POST', body: JSON.stringify({action: command, multiplier}),
      })
      if (command === 'SPEED') setSettings(value => ({...value, multiplier}))
      else context.notify(command === 'REACH' ? 'Demo journey will advance to its road destination.' : 'Demo confirmation saved.')
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  return <div className="flex max-w-xs flex-col gap-2 text-[10px]">
    <div className="flex flex-wrap items-center gap-1" aria-label="Demo simulation speed">
      <span className="mr-1 text-amber-200">Demo speed</span>
      {[1, 2, 5, 10, 20].map(speed => <button key={speed} type="button" disabled={busy}
        aria-pressed={settings.multiplier === speed} onClick={() => control('SPEED', speed)}
        className={`rounded border px-2 py-1 disabled:opacity-50 ${settings.multiplier === speed ? 'border-blue-300 bg-blue-500/30 text-white' : 'border-white/10 text-slate-300 hover:bg-white/10'}`}>{speed}×</button>)}
    </div>
    <button type="button" disabled={busy || !action} onClick={() => control(action)}
      className="rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 font-semibold text-amber-100 hover:bg-amber-300/20 disabled:opacity-50">{busy ? 'Saving…' : label}</button>
    {state === 'ARRIVED_AT_SCENE' && <span className="text-slate-400">Bed and specialist eligibility are confirmed by the backend reservation.</span>}
    {error && <span role="alert" className="text-rose-300">{error}</span>}
  </div>
}
