export const CITIES = {
  Bengaluru: { center:[12.9716,77.5946] },
  Delhi: { center:[28.6139,77.2090] },
  Mumbai: { center:[19.0760,72.8777] },
  Srinagar: { center:[34.0837,74.7973] },
  Hyderabad: { center:[17.3850,78.4867] },
  Chennai: { center:[13.0827,80.2707] },
  Kolkata: { center:[22.5726,88.3639] },
  Pune: { center:[18.5204,73.8567] },
}
export const TRIAGE = { Critical:{color:'#fb7185',label:'CRITICAL'}, Urgent:{color:'#fbbf24',label:'URGENT'}, Standard:{color:'#34d399',label:'STANDARD'} }
export const CARTO_TILE_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=' + encodeURIComponent(import.meta.env.VITE_CARTO_API_KEY || '')
export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
