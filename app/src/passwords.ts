// Contraseña fácil de dictar o escribir: dos palabras y cuatro números (ej. gozo-roca-4821).
const WORDS = [
  'luz', 'paz', 'gozo', 'roca', 'vid', 'pan', 'sal', 'fe', 'cielo', 'monte', 'rio', 'olivo', 'trigo', 'miel', 'nube', 'lluvia',
  'faro', 'puerto', 'barca', 'red', 'arbol', 'fruto', 'semilla', 'campo', 'valle', 'fuente', 'pozo', 'huerto', 'cedro', 'palma', 'lirio', 'rosa',
  'estrella', 'aurora', 'manto', 'corona', 'arpa', 'salmo', 'canto', 'puerta', 'casa', 'mesa', 'camino', 'puente', 'aceite', 'lampara', 'oveja', 'paloma',
  'arca', 'torre', 'muro', 'piedra', 'perla', 'oro', 'plata', 'cobre', 'viento', 'mar', 'isla', 'playa', 'verano', 'abril', 'jardin', 'rocio'
]

export function suggestPassword() {
  const n = crypto.getRandomValues(new Uint32Array(3))
  return `${WORDS[n[0] % WORDS.length]}-${WORDS[n[1] % WORDS.length]}-${String(1000 + (n[2] % 9000))}`
}
