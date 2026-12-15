export default function HospitalIncomingCases({coordination, hospitals}) {
  const incoming = coordination.incidents.filter(item => !['COMPLETED', 'CANCELLED', 'REJECTED', 'REASSIGNMENT_REQUIRED', 'HANDOVER_COMPLETED'].includes(item.status))
  return <section aria-label="Incoming patients" className="mb-4 rounded-xl border border-blue-400/15 bg-blue-400/[.045] p-4">
    <div className="flex items-center justify-between gap-3">
      <div><h2 className="text-xs font-semibold">Incoming patients · {incoming.length}</h2>
        <p className="mt-1 text-[10px] text-slate-400">Eligible beds and specialists are reserved during allocation. No separate hospital acceptance is required.</p></div>
      <button type="button" onClick={() => document.querySelector('[aria-label="Operational workflow"]')?.scrollIntoView({behavior:'smooth', block:'start'})} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] text-blue-200">View incoming cases and handovers</button>
    </div>
    {incoming.slice(0, 6).map(item => <div key={item.id} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-white/[.06] pt-2 text-[10px] text-slate-300">
      <span>{item.incident_number} · Rescue {item.ambulance_unit} → {hospitals.find(h => h.id === item.hospital_code)?.name || item.hospital_code}</span>
      <span>{item.status} · {item.reservation_status === 'OCCUPIED' ? 'Patient admitted' : 'Capacity reserved'}</span>
    </div>)}
  </section>
}
