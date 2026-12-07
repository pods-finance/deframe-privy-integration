import { createPublicClient, erc20Abi, formatUnits, http, type Address } from 'viem'
import { gnosis } from 'viem/chains'
import { Horizon } from '@stellar/stellar-sdk'
import { assets } from '../BridgeCatalog/catalog'
import { quoteHeaders } from '../../preview'

export type Network = 'evm' | 'solana' | 'stellar'
export interface Holding { network: string; token: string; asset: string; amount: string }
export interface Inventory { rows: Holding[]; notes: string[] }

const chains: Record<number, string> = { 1: 'Ethereum', 10: 'Optimism', 56: 'BNB Chain', 100: 'Gnosis', 137: 'Polygon', 143: 'Monad', 8453: 'Base', 42161: 'Arbitrum', 43114: 'Avalanche', 988: 'Stable', 999: 'HyperEVM', 4663: 'Robinhood', 5042: 'Arc' }
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Balance request failed'

async function portfolio(address: string, signal: AbortSignal): Promise<Inventory> {
  const response = await fetch('/v2/wallets/' + address, { headers: quoteHeaders, cache: 'no-store', signal })
  const body = await response.json()
  if (!response.ok || !Array.isArray(body.tokens?.positions)) {
    throw Error(body.tokens?.error?.message ?? body.error?.message ?? 'Wallet portfolio unavailable (HTTP ' + response.status + ')')
  }
  const rows = body.tokens.positions.filter((p: {amount: string}) => BigInt(p.amount) > 0n)
    .map((p: {chainId: number; address: string; symbol: string; amount: string; decimals: number}) => ({
      network: chains[p.chainId] ?? 'Chain ' + p.chainId, asset: p.address, token: p.symbol, amount: formatUnits(BigInt(p.amount), p.decimals)
    }))
  return { rows, notes: body.tokens.staleness ? ['Cached portfolio as of ' + body.tokens.staleness.oldestAsOf] : [] }
}

async function gnosisHoldings(address: Address): Promise<Holding[]> {
  // Gnosis bridge balances can be missing from the indexed EVM portfolio.
  const client = createPublicClient({chain: gnosis, transport: http(undefined, {timeout: 8000, retryCount: 0})})
  const stable = assets['gnosis/USDC']
  const [gas, usdc] = await Promise.all([client.getBalance({address}), client.readContract({
    address: stable.contract as Address, abi: erc20Abi, functionName: 'balanceOf', args: [address]
  })])
  return [
    { network: 'Gnosis', asset: '0x' + '0'.repeat(40), token: 'XDAI', amount: formatUnits(gas, 18) },
    { network: 'Gnosis', asset: stable.contract, token: 'USDC', amount: formatUnits(usdc, stable.decimals) }
  ]
}

export async function readHoldings(network: Network, address: string, signal: AbortSignal): Promise<Inventory> {
  if (network === 'solana') {
    const response = await fetch('/tester/solana-balances/' + address, {headers: quoteHeaders, cache: 'no-store', signal})
    if (!response.ok) throw Error('Solana balances unavailable (HTTP ' + response.status + ')')
    const positions: {asset: string; amount: string}[] = await response.json()
    const rows = positions.map(p => {
      const symbol = Object.entries(assets).find(([, asset]) => asset.chain === 'solana' && asset.contract === p.asset)?.[0].split('/')[1]
      return {...p, network: 'Solana', token: p.asset === 'native' ? 'SOL' : symbol ?? p.asset}
    })
    return {rows, notes: []}
  }
  if (network === 'stellar') {
    const account = await new Horizon.Server('https://horizon.stellar.org').loadAccount(address)
    return {rows: account.balances.filter(b => /[1-9]/.test(b.balance)).map(b => ({
      network: 'Stellar', amount: b.balance, token: 'asset_code' in b ? b.asset_code : b.asset_type === 'native' ? 'XLM' : 'Pool share',
      asset: 'asset_issuer' in b ? b.asset_issuer : 'liquidity_pool_id' in b ? b.liquidity_pool_id : 'native'
    })), notes: []}
  }
  const [indexed, gnosisResult] = await Promise.allSettled([portfolio(address, signal), gnosisHoldings(address as Address)])
  const result: Inventory = indexed.status === 'fulfilled' ? indexed.value : {rows: [], notes: ['EVM portfolio: ' + errorText(indexed.reason)]}
  if (gnosisResult.status === 'rejected') result.notes.push('Gnosis live balances unavailable: ' + errorText(gnosisResult.reason))
  else for (const row of gnosisResult.value) {
    result.rows = result.rows.filter(r => !(r.network === row.network && r.asset.toLowerCase() === row.asset.toLowerCase()))
    if (row.amount !== '0') result.rows.push(row)
  }
  return result
}
