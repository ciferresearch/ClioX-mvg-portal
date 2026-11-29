export const OCEAN_DISPLAY_SYMBOL = 'credit'

export function getTokenDisplaySymbol(symbol?: string): string | undefined {
  return symbol?.toUpperCase() === 'OCEAN' ? OCEAN_DISPLAY_SYMBOL : symbol
}
