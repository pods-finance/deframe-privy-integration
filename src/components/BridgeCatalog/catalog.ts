import reference from './catalog-3500.json'
import eurc from './catalog-3561.json'
import { targetId } from '../../preview'

const catalogs: Record<string, typeof reference> = { '3500': reference, '3561': eurc }
const catalogByTarget: Record<string, string> = {
  'pr-3500': '3500',
  'pr-3561': '3561',
  'pr-3824': '3561',
  prod: '3561',
}
export const catalogPr = catalogByTarget[targetId] ?? '3500'
export const snapshot = catalogs[catalogPr]

export const assets: Record<string, { chain: string; contract: string; decimals: number }> = snapshot.assets
export function label(key: string) {
  const [chain, token] = key.split('/')
  return chain === 'fiat' ? (token === 'BRL' ? 'Pix BRL' : 'USD bank') : token + ' · ' + chain
}

function family(from: string, to: string, provider: string) {
  const ends = [from, to]
  if (ends.includes('fiat/BRL')) return 'Pix'
  if (ends.includes('fiat/USD')) return 'USD bank'
  if (ends.includes('base/EURC')) return 'EURC inventory'
  if (from === 'stellar/USDC') return 'Stellar CCTP'
  if (provider === 'cctp') return 'Circle CCTP'
  const tokens = ends.map(key => key.split('/')[1])
  const isReal = (token: string) => ['BRLA', 'BRS', 'BRZ', 'tBRL'].includes(token)
  const isDollar = (token: string) => token === 'USDC' || token === 'USDT0'
  if (tokens.every(token => token === 'USDC')) return 'USDC inventory'
  if (tokens.every(isReal)) return 'BRL token parity'
  if (tokens.every(isDollar)) return 'USD token parity'
  if (tokens.some(isReal) && tokens.some(isDollar)) return 'BRL ↔ USD tokens'
  return 'Specialist markets'
}

export const selections = snapshot.selections.map(id => {
  const [from, to, provider, method] = id.split(' ')
  const rampProvider = method === '-' ? undefined : provider
  const swapProvider = provider === 'cctp' ? 'cctp' : 'pods'
  return { id, from, to, provider, method, rampProvider, swapProvider, family: family(from, to, provider) }
})
export type Selection = typeof selections[number]

// Bridge swap signs EVM funding calls with the connected Privy smart wallet.
const fundingChains: Record<string, number> = { arbitrum: 42161, base: 8453, bsc: 56, ethereum: 1, gnosis: 100, polygon: 137, stable: 988 }
const dollarPeers = ['gnosis/USDC', 'stable/USDT0']
const realPeers = ['polygon/BRLA', 'base/BRS']
export const walletSwapRoutes = selections.filter(({ from, to, provider }) =>
  provider === 'pods' && Object.hasOwn(fundingChains, assets[from].chain) &&
  !['fiat', 'solana', 'stellar'].includes(assets[to].chain) &&
  (from === 'base/EURC' || to === 'base/EURC' ||
    (dollarPeers.includes(from) && realPeers.includes(to)) ||
    (realPeers.includes(from) && dollarPeers.includes(to))))
  .map(row => {
    const endpoint = (key: string) => ({ ...assets[key], symbol: key.split('/')[1], token: assets[key].contract, label: label(key) })
    return { selectionId: row.id, from: { ...endpoint(row.from), id: fundingChains[assets[row.from].chain] }, to: endpoint(row.to) }
  })

export function quoteParams(row: Selection, amountIn: string) {
  const source = assets[row.from]
  const target = assets[row.to]
  const params = new URLSearchParams({ originChain: source.chain, tokenIn: source.contract, destinationChain: target.chain, tokenOut: target.contract, amountIn, preferredProvider: row.swapProvider })
  if (row.rampProvider) params.set('rampProvider', row.rampProvider)
  if (row.method === 'ACH' || row.method === 'WIRE') params.set('usdPaymentMethod', row.method)
  return params
}
