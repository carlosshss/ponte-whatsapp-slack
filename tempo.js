// Previsão do dia (Open-Meteo: gratuita, sem chave). Usada no resumo da manhã. Local: cfg.cidade {lat, lon, nome}.
const CODIGOS = { 0: 'céu limpo', 1: 'quase limpo', 2: 'parcialmente nublado', 3: 'nublado', 45: 'neblina', 48: 'neblina', 51: 'garoa', 53: 'garoa', 55: 'garoa forte', 61: 'chuva fraca', 63: 'chuva', 65: 'chuva forte', 80: 'pancadas de chuva', 81: 'pancadas de chuva', 82: 'pancadas fortes', 95: 'trovoadas', 96: 'trovoadas com granizo', 99: 'trovoadas com granizo' };
let cache = { em: 0, texto: '' };
async function previsaoDoDia(cfg = {}) {
  if (Date.now() - cache.em < 30 * 60000 && cache.texto) return cache.texto;
  const c = cfg.cidade || { lat: -27.2142, lon: -49.6431, nome: 'Rio do Sul' };
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode&timezone=America%2FSao_Paulo&forecast_days=1`;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(u, { signal: ctl.signal }); if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
    const d = (await r.json()).daily; if (!d || !d.temperature_2m_max) throw new Error('resposta sem dados');
    const chuva = d.precipitation_probability_max[0];
    cache = { em: Date.now(), texto: `🌤️ ${c.nome || 'Hoje'}: ${Math.round(d.temperature_2m_min[0])}–${Math.round(d.temperature_2m_max[0])}°C, ${CODIGOS[d.weathercode[0]] || 'tempo variável'}${chuva != null ? `, chuva ${chuva}%${chuva >= 60 ? ' ☔ leve o guarda-chuva' : ''}` : ''}` };
    return cache.texto;
  } finally { clearTimeout(t); }
}
module.exports = { previsaoDoDia };
