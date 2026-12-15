// Group nearby symbols across adjacent cells; screen-grid boundaries must not
// produce overlapping clusters. World pixels keep membership stable on pan.
export function groupMapItems(map, items, position, radius) {
  if (!radius) return items.map(item => [String(item.id), [item]])
  const cells = new Map(), groups = []
  const sorted = [...items].sort((a,b) => String(a.id).localeCompare(String(b.id)))
  for (const item of sorted) {
    const point = map.project(position(item), map.getZoom())
    const x = Math.floor(point.x / radius), y = Math.floor(point.y / radius)
    let closest, best = radius
    for (let dx=-1; dx<=1; dx++) for (let dy=-1; dy<=1; dy++) {
      for (const group of cells.get(`${x+dx}:${y+dy}`) || []) {
        const distance = Math.hypot(point.x-group.point.x, point.y-group.point.y)
        if (distance < best) { closest = group; best = distance }
      }
    }
    if (closest) closest.items.push(item)
    else {
      const group = {point, items:[item]}
      groups.push(group)
      const key = `${x}:${y}`
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push(group)
    }
  }
  return groups.map(group => [`group-${group.items[0].id}`, group.items])
}
